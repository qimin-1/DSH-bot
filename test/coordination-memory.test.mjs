import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { botPrompt } from '../lib/index.js'
import { BOT_CATALOG, MAIN_BOT, roleEvidence } from '../lib/catalog.js'
import { SUPER_BOT, SuperNotes } from '../lib/superbot.js'
import { roleBrief, rosterBlock } from '../lib/protocol.js'
import { RoomStore } from '../lib/store.js'
import { buildSupervisorBrief } from '../lib/supervisor-brief.js'
import { ContextMemory, boundedText } from '../lib/context-memory.js'
import { llmDigest, parseDigest } from '../lib/memory-digest.js'

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-coordination-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

const sectionText = '1. Goal: ship\n2. Decisions: keep v4\n3. Artifacts: /a.md\n4. Open Issues: check on mobile'
const seeded = (t, count = 6) => {
  const dataDir = scratch(t)
  const mem = new ContextMemory({ dataDir, maxExchanges: 80 })
  for (let i = 1; i <= count; ++i) mem.remember('dev', 'qa', 'question ' + i, 'answer ' + i)
  return { mem, dataDir }
}

test('old chief and supervisor prefixes remain valid when new dispatch rules arrive on resumed turns', (t) => {
  // A change to either 0.52.3 prefix would retire every live coordinator.
  const hash = (bot) => createHash('sha256').update(bot.persona).digest('hex')
  assert.equal(hash(MAIN_BOT), 'ca2f54b1c2b2bbd976517871f8952ceedce829caec6cd25b6a2501bd5f54466e')
  // 0.59.0 grants the supervisor the permission action (execution defaults),
  // so its persona hash moved once on purpose.
  assert.equal(hash(SUPER_BOT), 'a067f291ca53dca2428278651983065ab40292d583323642b506633ed6514afc')
  const dataDir = scratch(t)
  fs.writeFileSync(path.join(dataDir, 'rooms.json'), JSON.stringify({ version: 1, nextId: 2, rooms: [
    { id: 1, name: 'lab', lead: 'chief', bots: [{ ...MAIN_BOT, childId: 'original-child', seq: 8, contextUsed: 7320 }] },
  ] }))
  const room = new RoomStore({ dataDir }).byName('lab')
  assert.equal(room.bots[0].childId, 'original-child')
  assert.equal(room.bots[0].seq, 8)
  assert.equal(room.bots[0].contextUsed, 7320)
  const prompt = botPrompt(room, '', '继续', null, { bot: 'chief', resume: true })
  assert.match(prompt, /non-overlapping scopes/)
  assert.match(prompt, /blockedBy/)
  assert.doesNotMatch(prompt, /TEAM PROTOCOL/)
})

test('current room recipients are visible, bounded, isolated and refreshed after a membership change', () => {
  const bots = Array.from({ length: 80 }, (_, i) => ({
    name: 'agent-' + i, label: '成员' + i, brief: 'Member ' + i + ' '.repeat(10) + 'x'.repeat(130),
    persona: 'PRIVATE_FULL_CARD_' + i, childId: 'private-session-' + i,
  }))
  const room = { name: 'dev', lead: 'chief', bots: [MAIN_BOT, ...bots] }
  const initial = rosterBlock(room, 'agent-60', '@agent-79 请复查')
  assert.ok(initial.length < 2000)
  assert.match(initial, /agent-60 \(you\)/)
  assert.match(initial, /chief \(lead\)/)
  assert.match(initial, /agent-79 /)
  assert.match(initial, /Partial list/)
  assert.doesNotMatch(initial, /PRIVATE_FULL_CARD|private-session/)
  room.bots.pop()
  assert.doesNotMatch(rosterBlock(room, 'agent-60', '@agent-79'), /agent-79/)
  assert.equal(rosterBlock({ ...room, standalone: true }, 'chief', ''), '')
  assert.equal(rosterBlock({ ...room, super: true }, 'atlas', ''), '')
})

test('native, external and supervisor prompts each advertise their actual tool surface', () => {
  const base = { name: 'lab', lead: 'chief', bots: [MAIN_BOT, BOT_CATALOG[0]] }
  const supervisor = botPrompt({ name: 'supervisor', super: true, lead: 'atlas', bots: [SUPER_BOT] },
    SUPER_BOT.persona, '查工作单', null, { bot: 'atlas', archive: { qa: 8, qaRooms: 2 } })
  assert.match(supervisor, /SUPERVISOR PROTOCOL/)
  assert.doesNotMatch(supervisor, /LEAD AUTHORITY|teamkit member-add|teamkit send|archive-search|ROOM ROSTER/)
  const external = botPrompt(base, 'External reviewer', '继续', null, { bot: 'architect', external: true })
  assert.match(external, /cannot call native room tools/)
  assert.doesNotMatch(external, /teamkit send|teamkit member-add/)
  const externalChief = botPrompt(base, MAIN_BOT.persona, '继续', null, { bot: 'chief', external: true })
  assert.match(externalChief, /teamkit tools are unavailable/)
  assert.doesNotMatch(externalChief, /teamkit send|member-config|member-add|task-create/)
  const native = botPrompt(base, '', '继续', null, { bot: 'chief' })
  assert.match(native, /teamkit member-add/)
  assert.match(native, /ROOM ROSTER/)
})

test('catalog handoff evidence is category-specific and never overwrites a custom role', () => {
  const rules = new Set()
  for (const bot of BOT_CATALOG) {
    const evidence = roleEvidence(bot)
    assert.ok(evidence.length > 40, bot.name)
    assert.equal(roleEvidence({ ...bot, persona: bot.persona.replace(/\n/g, ' ') }), evidence)
    rules.add(evidence)
    assert.equal(roleEvidence({ ...bot, persona: 'Use my custom scope' }), '')
  }
  assert.equal(rules.size, new Set(BOT_CATALOG.map((b) => b.category)).size)
  assert.equal(roleBrief('You are a specialist.\n\nMISSION\nMaintain Node.js compatibility. Check APIs.'), 'Maintain Node.js compatibility.')
  assert.equal(roleBrief('自定义侦查员。\n【职责】\n整理数据。核实来源。'), '整理数据。')
  assert.equal(roleBrief('Mission-critical reliability for v1.2. Verify logs.'), 'Mission-critical reliability for v1.2.')
})

test('a late answer resolves only its own issue, including tied timestamps and multiple paused bots', () => {
  const event = (seq, kind, bot) => ({ ts: 10, seq, kind, detail: { bot } })
  const events = [
    event(1, 'send-paused', 'a'), event(2, 'send-paused', 'b'), event(3, 'send-failed', 'c'),
    event(4, 'reply', 'b'), event(5, 'reply', 'other'),
  ].reverse()
  const brief = buildSupervisorBrief({ rows: [{ room: { name: 'lab' }, events }] })
  const row = brief.rooms[0]
  assert.equal(row.status, 'failed')
  assert.equal(brief.totals.pausedBots, 1)
  assert.equal(brief.totals.failedBots, 1)
  assert.deepEqual(row.events.openPauses.map((e) => e.bot), ['a'])
  assert.deepEqual(row.events.openFailures.map((e) => e.bot), ['c'])
  assert.ok(row.signals.includes('paused_turn'))
  assert.equal(events[0].seq, 5)
})

test('supervisor matches callbacks, questions and cancellations by work ID across truncated event windows', () => {
  const events = []
  const emit = (kind, workId) => events.push({ ts: events.length + 1, kind, detail: { workId } })
  const brief = () => buildSupervisorBrief({ rows: [{ room: { name: 'lab' }, events, eventsTruncated: true }] })
  emit('supervisor-callback', 'old')
  emit('supervisor-message', 'alpha')
  emit('supervisor-message', 'beta')
  emit('work-question', 'beta')
  emit('supervisor-callback', 'old')
  assert.deepEqual(brief().rooms[0].events.awaitingWorkIds, ['alpha'])
  assert.deepEqual(brief().rooms[0].events.questionWorkIds, ['beta'])
  assert.equal(brief().totals.awaitingAnswers, 1)
  emit('work-answer', 'beta')
  emit('work-cancel', 'alpha')
  emit('supervisor-callback', 'alpha')
  assert.deepEqual(brief().rooms[0].events.awaitingWorkIds, ['beta'])
  emit('supervisor-callback', 'beta')
  emit('work-append', 'beta')
  assert.equal(brief().totals.awaitingReceipts, 1)
  emit('work-interrupted', 'beta')
  assert.equal(brief().totals.awaitingReceipts, 0)
})

test('a durable paused turn survives feed truncation without leaking its original message into the brief', () => {
  const pendingTurn = { status: 'paused', pausedAt: 12, message: 'private-assignment-body', error: 'timeout' }
  const room = { name: 'lab', bots: [{ name: 'a', pendingTurn }] }
  const brief = buildSupervisorBrief({ rows: [{ room, events: [], eventsTruncated: true }] })
  assert.equal(brief.totals.pausedBots, 1)
  assert.equal(brief.rooms[0].events.openPauses[0].source, 'checkpoint')
  assert.equal(brief.rooms[0].status, 'waiting')
  assert.doesNotMatch(JSON.stringify(brief), /private-assignment-body/)
})

test('task brief prioritizes a blocked dependency beyond the visible rows without overcounting completed work', () => {
  const tasks = Array.from({ length: 18 }, (_, i) => ({ id: 't' + i, status: 'in_progress', owner: 'chief' }))
  tasks.push({ id: 'wait', status: 'pending', blockedBy: ['t0', 'done'] }, { id: 'done', status: 'completed' })
  const board = buildSupervisorBrief({ rows: [{ room: { name: 'lab' }, tasks }] }).rooms[0].tasks
  assert.equal(board.open.length, 12)
  assert.equal(board.open[0].id, 'wait')
  assert.deepEqual(board.open[0].waitingOn, ['t0'])
  assert.equal(board.counts.blocked, 1)
  assert.equal(board.counts.total, 20)
})

test('background summaries merge a covered prefix and preserve later turns and references across restart', (t) => {
  const { mem, dataDir } = seeded(t)
  const snapshot = mem.digestSnapshot('dev', 'qa')
  assert.equal(snapshot.exchanges.length, 4)
  mem.remember('dev', 'qa', 'question 7', 'answer 7')
  assert.equal(mem.setSummary('dev', 'qa', sectionText, { snapshot }).ok, true)
  const fresh = new ContextMemory({ dataDir })
  assert.equal(fresh.digestFor('dev', 'qa'), sectionText)
  assert.deepEqual(fresh.get('dev', 'qa').recent.map((x) => x.question), ['question 5', 'question 6', 'question 7'])
  const folded = fresh.compact('dev', 'qa', { digest: fresh.digestFor('dev', 'qa') })
  assert.match(folded.memory.summary, /question 5/)
  assert.match(folded.memory.summary, /keep v4/)
  assert.equal(fresh.digestFor('dev', 'qa'), '')
  assert.equal(folded.memory.folded, 5)
  assert.equal(fresh.setSummary('dev', 'qa', 'obsolete', { snapshot }).ok, false)
})

test('a late digest cannot recreate a deleted room or overwrite an identically named replacement', (t) => {
  const { mem } = seeded(t)
  const snapshot = mem.digestSnapshot('dev', 'qa')
  mem.forgetRoom('dev')
  assert.equal(mem.setSummary('dev', 'qa', sectionText, { snapshot }).ok, false)
  assert.equal(fs.existsSync(mem.fileFor('dev', 'qa')), false)
  for (let i = 1; i <= 6; ++i) mem.remember('dev', 'qa', 'question ' + i, 'answer ' + i)
  assert.equal(mem.setSummary('dev', 'qa', sectionText, { snapshot }).ok, false)
  assert.equal(mem.get('dev', 'qa').summary, '')
})

test('larger windows survive restart, repeated turn keys deduplicate, and history stays bounded and redacted', (t) => {
  const { mem, dataDir } = seeded(t, 48)
  mem.remember('dev', 'qa', 'api_key=abcdef1234567890', 'answer ' + '>'.repeat(400), { key: 'test' })
  mem.remember('dev', 'qa', 'do not duplicate', 'this turn', { key: 'test' })
  const fresh = new ContextMemory({ dataDir, maxExchanges: 80 })
  assert.equal(fresh.get('dev', 'qa').recent.length, 49)
  assert.doesNotMatch(fs.readFileSync(mem.fileFor('dev', 'qa'), 'utf8'), /abcdef1234567890|do not duplicate/)
  assert.match(fresh.promptBlock('dev', 'qa'), /HISTORY ONLY/)
  for (const limit of [1, 2, 64, 79, 80, 81, 85, 120]) {
    const bounded = boundedText('😀'.repeat(1000), limit)
    assert.ok(bounded.length <= limit)
    assert.equal(bounded.isWellFormed(), true)
  }
})

test('a partial or aborted digest cannot replace an existing decision, and long goals leave space for blockers', async () => {
  const raw = sectionText.replace('ship', 'ship'.repeat(500))
  const bounded = parseDigest(raw, 320)
  assert.ok(bounded.length <= 320)
  assert.match(bounded, /Open Issues: check on mobile/)
  const args = { provider: 'dummy', model: 'dummy', exchanges: [{ question: 'question', answer: 'answer' }], prior: 'keep the old interface' }
  let seen
  const llm = { async *stream(opts) {
    seen = opts.messages[0].content[0].text
    yield { type: 'text-delta', text: sectionText.split('\n').slice(0, 3).join('\n') }
  } }
  assert.equal(await llmDigest({ ...args, llm }), '')
  assert.match(seen, /PREVIOUS DIGEST\nkeep the old interface/)
  assert.match(seen, /NEW EXCHANGES/)
  const ctrl = new AbortController()
  const call = llmDigest({ ...args, signal: ctrl.signal, llm: { async *stream() { await new Promise(() => {}) } } })
  ctrl.abort()
  assert.equal(await call, '')
})

test('forgetting one supervisor note does not discard the history of unrelated decisions', (t) => {
  const notes = new SuperNotes(path.join(scratch(t), 'notes.json'))
  const older = notes.add('first decision').note
  const current = notes.add('updated decision', { supersedes: older.id }).note
  const other = notes.add('unrelated').note
  assert.equal(notes.remove(other.id).ok, true)
  assert.equal(notes.history().length, 2)
  assert.equal(notes.read()[0].id, current.id)
  assert.equal(notes.remove(current.id).ok, true)
  assert.deepEqual(notes.history(), [])
})
