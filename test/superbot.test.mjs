import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient, productClientPath } from './_client-build.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RoomStore } from '../lib/store.js'
import { MAIN_BOT } from '../lib/catalog.js'
import { SUPER_BOT, SUPER_ROOM_NAME, SUPER_BOT_NAME, SuperNotes } from '../lib/superbot.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-'))
const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8')

test('every room keeps the same fixed coordinator, even when a template names another lead', () => {
  const dir = tmp()
  try {
    const store = new RoomStore({ dataDir: dir })
    const room = store.upsert({
      name: 'eng', lead: 'tech-lead',
      bots: [{ name: 'tech-lead', persona: 'You build things.' }],
    })
    assert.equal(room.lead, MAIN_BOT.name)
    assert.equal(room.bots[0].name, MAIN_BOT.name)
    assert.equal(room.bots.filter((b) => b.name === MAIN_BOT.name).length, 1)
    assert.equal(store.setLead(room.id, 'tech-lead').ok, false)
    assert.equal(store.removeBot(room.id, MAIN_BOT.name).ok, false)
    // Both the old stock coordinator and a custom executor prompt become the
    // same coordinator-only card; chief is a fixed role, not a custom persona.
    const upgraded = store.upsert({
      name: 'eng', lead: 'chief',
      bots: [{ name: 'chief', persona: 'You are the Chief of Staff for this room. Own every stage.' }],
    })
    assert.match(upgraded.bots[0].persona, /never do the specialists' work yourself/)
    const custom = store.upsert({
      name: 'eng', lead: 'chief', bots: [{ name: 'chief', persona: '我自己的主 Bot 规则', childId: 'old-chief', seq: 7 }],
    })
    assert.match(custom.bots[0].persona, /never do the specialists' work yourself/)
    assert.equal(custom.bots[0].childId, undefined)
    assert.equal(custom.bots[0].seq, 0)
    const again = new RoomStore({ dataDir: dir })
    assert.equal(again.byName('eng').lead, MAIN_BOT.name)
    assert.equal(again.byName('eng').bots[0].name, MAIN_BOT.name)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the coordinator persona coordinates and never does specialist work', () => {
  assert.match(MAIN_BOT.persona, /never do the specialists' work yourself/)
  assert.match(MAIN_BOT.persona, /completion callback/)
  assert.match(MAIN_BOT.persona, /member-prompt/)
  assert.doesNotMatch(MAIN_BOT.persona, /Green: search, read, summarize/)
  assert.ok(SUPER_BOT.persona.length > 1200)
  assert.match(SUPER_BOT.persona, /exactly one of you/)
  assert.match(SUPER_BOT.persona, /Never delete a room/)
  assert.match(SUPER_BOT.persona, /COMPLETION GATE/)
  assert.match(SUPER_BOT.persona, /supervisor brief/)
  assert.match(SUPER_BOT.persona, /never as completed/)
  assert.match(SUPER_BOT.persona, /supervisor work/)
  assert.match(SUPER_BOT.persona, /delivered to the operator/)
  assert.match(SUPER_BOT.persona, /supersedes=<old note id>/)
  assert.match(SUPER_BOT.persona, /supervisor room-create/)
  assert.match(SUPER_BOT.persona, /supervisor bot-create/)
  assert.match(SUPER_BOT.persona, /standalone one-to-one Bot/)
  assert.match(SUPER_BOT.persona, /supervisor member-add/)
  assert.match(SUPER_BOT.persona, /recorded as an audit event/)
  assert.match(SUPER_BOT.persona, /Never delete a room or a member/)
})

test('the supervisor is one hidden room that no import, list or delete can touch', () => {
  const dir = tmp()
  try {
    const store = new RoomStore({ dataDir: dir })
    store.upsert({ name: 'eng', bots: [{ name: 'chief', persona: 'coordinate' }] })
    const sr = store.upsert({
      name: SUPER_ROOM_NAME, super: true, lead: SUPER_BOT_NAME,
      bots: [{ ...SUPER_BOT }],
    })
    assert.equal(sr.super, true)
    assert.equal(sr.lead, SUPER_BOT_NAME)
    assert.equal(sr.bots.length, 1, 'no chief is injected into the supervisor room')
    assert.equal(store.superRoom().name, SUPER_ROOM_NAME)
    assert.deepEqual(store.list().map((r) => r.name), ['eng'])
    assert.equal(store.stats().rooms, 1)
    assert.equal(store.remove(sr.id).ok, false)
    // A same-name template import must not replace the supervisor.
    const before = store.superRoom()
    store.upsert({ name: SUPER_ROOM_NAME, bots: [{ name: 'evil', persona: 'x' }] })
    assert.equal(store.superRoom().bots[0].name, SUPER_BOT_NAME)
    assert.equal(store.superRoom().super, before.super)
    // Provisioning is idempotent: one supervisor, never two.
    store.upsert({ name: SUPER_ROOM_NAME, super: true, bots: [{ ...SUPER_BOT }] })
    assert.equal(store.list().length, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('supervisor notes are durable, deduplicated, redacted and isolated', () => {
  const dir = tmp()
  const file = path.join(dir, 'superbot', 'notes.json')
  try {
    const notes = new SuperNotes(file)
    assert.deepEqual(notes.read(), [])
    assert.equal(notes.add('用户偏好：先给结论，再给证据').ok, true)
    assert.equal(notes.add('用户偏好：先给结论，再给证据').duplicate, true)
    const secret = notes.add('配置位置 api_key=abcdef1234567890 已告知主 Bot')
    assert.equal(secret.ok, true)
    const all = notes.read()
    assert.equal(all.length, 2)
    assert.ok(!JSON.stringify(all).includes('abcdef1234567890'))
    assert.match(all[1].text, /\[redacted\]/)
    // The file lives under superbot/, never under the room-member memory dir.
    assert.ok(fs.existsSync(file))
    assert.ok(!fs.existsSync(path.join(dir, 'memory')))
    const id = all[0].id
    assert.equal(new SuperNotes(file).remove(id).ok, true)
    assert.equal(new SuperNotes(file).read().length, 1)
    assert.equal(new SuperNotes(file).remove('missing').ok, false)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('supervisor memory keeps source, confirmation and supersession provenance', () => {
  const dir = tmp()
  const file = path.join(dir, 'superbot', 'notes.json')
  try {
    const notes = new SuperNotes(file)
    const first = notes.add('旧结论：research 没有开放任务', { source: 'supervisor brief 2026-12-03T10:00' })
    const id = first.notes[0].id
    const duplicate = notes.add('旧结论：research 没有开放任务', { source: 'supervisor brief 2026-12-03T10:05' })
    assert.equal(duplicate.duplicate, true)
    assert.ok(duplicate.note.lastConfirmedAt >= duplicate.note.firstSeenAt)
    const replaced = notes.add('新结论：research 有 2 条开放任务', { source: 'supervisor brief 2026-12-03T11:00', supersedes: id })
    assert.equal(replaced.ok, true)
    assert.equal(replaced.notes.length, 1)
    assert.equal(replaced.notes[0].supersedes, id)
    const history = notes.history()
    assert.equal(history.length, 2)
    assert.equal(history[0].status, 'superseded')
    assert.equal(history[0].supersededBy, replaced.notes[0].id)
    assert.equal(notes.read().length, 1, 'stale conclusions stay out of active recall')
    assert.equal(notes.add('无来源替代', { supersedes: 'missing' }).ok, false)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a corrupt supervisor note file is quarantined, not silently overwritten', () => {
  const dir = tmp()
  const file = path.join(dir, 'notes.json')
  try {
    fs.writeFileSync(file, '{not json')
    const notes = new SuperNotes(file)
    assert.deepEqual(notes.read(), [])
    assert.equal(fs.existsSync(file), false)
    assert.ok(fs.readdirSync(dir).some((n) => n.startsWith('notes.json.corrupt-')))
    assert.equal(notes.add('恢复后的第一条记忆').ok, true)
    assert.equal(notes.read().length, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('host wiring: member-prompt, completion callbacks and supervisor authorization', () => {
  const index = read('lib/index.js')
  assert.match(index, /'member-prompt'/)
  assert.match(index, /async function promptMember\(room, botName, persona, callerAgent\)/)
  // Only the fixed lead can reconfigure or rewrite another member.
  assert.match(index, /function leadCallerError\(room, callerAgent\)/)
  // A dispatched member's reply AND its failure both wake the coordinator,
  // once per batch of dispatched work rather than once per arrival.
  assert.match(index, /const collectReceipt = \(task, text, error\)/)
  assert.match(index, /const flushReceipts = \(chain\)/)
  assert.match(index, /collectReceipt\(task, r\.text, null\)/)
  assert.match(index, /collectReceipt\(task, '', error\)/)
  // The receipt text is built in the queue policy; the host hands it every
  // report of one batch.
  assert.match(read('lib/queue-policy.js'), /\[任务回执\] 成员 /)
  assert.match(read('lib/queue-policy.js'), /\[并行任务回执\]/)
  assert.match(index, /message: receiptMessage\(items\)/)
  // Supervisor assignments answer back into the supervisor's own room.
  assert.match(index, /const superCallback = \(task, text, error\)/)
  assert.match(index, /supervisor: true/)
  // The tool is gated by the live supervisor child session, not by a name.
  assert.match(index, /function superCallerError\(exec\)/)
  assert.match(index, /String\(bot\.childId \|\| ''\) !== callerId/)
  // The supervisor tool exposes no destructive or arbitrary-execution action.
  const tool = index.slice(index.indexOf("name: 'supervisor'"))
  const enumLine = (tool.match(/action: \{ type: 'string', enum: \[([^\]]+)\]/) || [])[1] || ''
  assert.match(enumLine, /'brief', 'work', 'rooms', 'transcript', 'callbacks', 'tasks', 'message', 'append', 'answer', 'cancel', 'note', 'verify', 'deliver', 'room-create', 'bot-create', 'member-add', 'remember', 'recall', 'forget'/)
  assert.doesNotMatch(enumLine, /delete|remove|shell|exec|http/)
  assert.match(index, /function createRoomFromSupervisor\(a\)/)
  assert.match(index, /function createBotFromSupervisor\(a\)/)
  assert.match(index, /function addMembersFromSupervisor\(a\)/)
  assert.match(index, /parseTemplate\(JSON\.stringify\(\{/)
  assert.match(index, /'supervisor-room-create'/)
  assert.match(index, /'supervisor-bot-create'/)
  assert.match(index, /'supervisor-member-add'/)
  // The supervisor's rolling memory and notes use a separate directory.
  assert.match(index, /path\.join\(store\.dir, 'superbot', 'memory'\)/)
  assert.match(index, /path\.join\(store\.dir, 'superbot', 'notes\.json'\)/)
  assert.match(index, /const memoryFor = \(room\)/)
  // Both native turn paths must use it too; otherwise a live supervisor reply
  // silently lands in the room-member memory directory.
  assert.match(index, /store, memory: memoryFor\(room\), room, bot,/)
  assert.match(index, /store, memory: memoryFor\(w\.room\), room: w\.room, bot: b,/)
})

test('panel wiring: supervisor as a room row, isolated notes view and real token usage', () => {
  const client = productClient()
  // The supervisor is selected like any room, so the panel needs no overlay
  // exit path and no dedicated send route.
  assert.match(client, /const superRoom = room && room\.super === true/)
  assert.match(client, /API \+ '\/superbot'/)
  assert.match(client, /className: 'tk-roomTab' \+ \(isSuper \? ' tk-roomTabSuper' : ''\)/)
  assert.match(client, /'独立记忆'/)
  assert.match(client, /'工作单'/)
  assert.match(client, /workOrders\.open/)
  assert.match(client, /supervisor-delivery/)
  assert.match(client, /supervisor-room-create/)
  assert.match(client, /supervisor-bot-create/)
  assert.match(client, /supervisor-member-add/)
  assert.match(client, /总 Bot 建房间/)
  assert.match(client, /总 Bot 建独立 Bot/)
  assert.match(client, /总 Bot 加成员/)
  // No banner or caption explains the reserved room to the user; the surface
  // shows state only.
  assert.doesNotMatch(client, /tk-superRoomBar/)
  assert.doesNotMatch(client, /全局唯一|全局协调 ·/)
  // The global composer target is labelled 全局, nothing longer.
  assert.match(client, /icon\('users'\), h\('span', null, '全局'\)/)
  assert.doesNotMatch(client, /全局发送|全局（全员回复）/)
  // Context rows show real tokens, not a rounded 0% for a 1M window.
  assert.match(client, /title: p \+ '% · ' \+ fmtTokens\(b\.contextUsed\)/)
  assert.match(client, /fmtTokens\(b\.contextUsed\)\)\)/)
})
