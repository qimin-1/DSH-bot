import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { apply } from '../lib/index.js'
import { RoomStore } from '../lib/store.js'
import { parseTemplate } from '../lib/template.js'
import { SuperWorkStore } from '../lib/super-work.js'
import { autoApprovable } from '../lib/approvals.js'
import { AcpManager } from '../lib/acp.js'
import { SUPER_BOT_NAME } from '../lib/superbot.js'
import { productClient } from './_client-build.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ACP_FIXTURE = path.join(HERE, 'fixtures', 'fake-acp-agent.mjs')

async function waitFor(fn, timeout = 5000) {
  const until = Date.now() + timeout
  while (Date.now() < until) {
    const hit = await fn()
    if (hit) return hit
    await delay(15)
  }
  throw new Error('timed out waiting for condition')
}

function host(dataDir, opts = {}) {
  const routes = new Map()
  const listeners = []
  const tools = new Map()
  let childSeq = 0
  const fire = (type, ...args) => { for (const l of [...listeners]) if (l.type === type) l.fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  const ctx = {
    effect(fn) { const d = fn(); return () => { if (typeof d === 'function') d() } },
    on(type, fn) { listeners.push({ type, fn }); return () => {} },
    emit(n, e) { if (opts.onEvent) opts.onEvent(n, e) },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'subagents') {
        return {
          startActivation(spec) {
            childSeq += 1
            const childId = 'child-' + childSeq
            const agent = { session: { id: childId }, options: { provider: 'vendor', model: 'm' } }
            const result = (async () => {
              await delay(5)
              if (opts.onActivation) {
                return await opts.onActivation({ spec, childId, fire, agent, tools, seq: childSeq })
              }
              fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
              fire('session/event', { id: childId }, {
                type: 'assistant/message',
                data: { message: { role: 'assistant', content: [{ type: 'text', text: 'ok ' + spec.label }] } },
              })
              fire('agent/turn-stopping', { agent: { session: { id: childId } } })
              fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
              return { text: 'ok ' + spec.label }
            })()
            return { childId, result }
          },
          async sendMessage(agent, childId, content) {
            if (opts.onMessage) return opts.onMessage({ childId, content, fire, agent, tools })
            return { ok: true }
          },
        }
      }
      if (opts.extra && name in opts.extra) return opts.extra[name]
      return undefined
    },
    tools: { register(t) { tools.set(t.name, t) }, guard() { return () => {} } },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, {
    dataDir, contextBankDir: path.join(dataDir, 'bank'), workspace: path.join(dataDir, 'shared'),
    routinesEnabled: false, hookSecret: '', sendTimeoutMs: 60000, deliveryStartMs: 60000,
    ...(opts.config || {}),
  })
  const request = async (p, body, method) => {
    const url = '/api/teamkit/' + p
    const init = { method: method || (body === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json' } }
    if (body !== undefined) init.body = JSON.stringify(body)
    const res = await routes.get(url.split('?')[0]).fetch(new Request('http://local' + url, init))
    return { status: res.status, ...(await res.json()) }
  }
  const get = (p) => request(p, undefined, 'GET')
  return { request, get, tools, routes, fire, listeners, dataDir }
}

test('local task board works when native Agent Teams mode is disabled', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v63-tasks-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const nativeCalls = []
  const h = host(dir, {
    extra: {
      agentTeams: {
        isEnabled: () => false,
        listTasks() { nativeCalls.push('list'); return [] },
        createTask() { nativeCalls.push('create'); throw new Error('native board must not be called') },
        updateTask() { nativeCalls.push('update'); throw new Error('native board must not be called') },
      },
    },
  })
  const imported = await h.request('import', {
    template: JSON.stringify({
      name: 'boardroom', lead: 'chief',
      bots: [{ name: 'chief', persona: 'Coordinate the work.' }, { name: 'worker', persona: 'Do the tasks.' }],
    }),
  })
  assert.equal(imported.ok, true, JSON.stringify(imported))
  const first = await h.request('task', { room: 'boardroom', subject: '第一步' })
  assert.equal(first.ok, true, JSON.stringify(first))
  assert.equal(first.task.status, 'pending')
  assert.equal(first.task.revision, 1)
  assert.equal(first.task.ready, true)
  const second = await h.request('task', { room: 'boardroom', subject: '第二步', blockedBy: [first.task.id] })
  assert.equal(second.ok, true, JSON.stringify(second))
  assert.equal(second.task.ready, false)
  const listed = await h.get('tasks?room=boardroom')
  assert.equal(listed.ok, true)
  assert.equal(listed.tasks.length, 2)
  const blocked = await h.request('task/update', {
    room: 'boardroom', taskId: second.task.id, revision: second.task.revision, op: 'claim',
  })
  assert.equal(blocked.ok, false)
  assert.match(blocked.error, /依赖/)
  const claim = await h.request('task/update', {
    room: 'boardroom', taskId: first.task.id, revision: first.task.revision, op: 'claim',
  })
  assert.equal(claim.ok, true, JSON.stringify(claim))
  assert.equal(claim.task.status, 'in_progress')
  assert.equal(claim.task.ownerName, '操作者')
  const stale = await h.request('task/update', {
    room: 'boardroom', taskId: first.task.id, revision: first.task.revision, op: 'complete',
  })
  assert.equal(stale.ok, false)
  assert.match(stale.error, /更新/)
  const complete = await h.request('task/update', {
    room: 'boardroom', taskId: first.task.id, revision: claim.task.revision, op: 'complete',
  })
  assert.equal(complete.ok, true)
  assert.equal(complete.task.status, 'completed')
  const secondClaim = await h.request('task/update', {
    room: 'boardroom', taskId: second.task.id, revision: second.task.revision, op: 'claim',
  })
  assert.equal(secondClaim.ok, true)
  assert.equal(secondClaim.task.status, 'in_progress')
  const reloaded = await h.get('tasks?room=boardroom')
  assert.equal(reloaded.tasks.find((x) => x.id === first.task.id).status, 'completed')
  assert.equal(reloaded.tasks.find((x) => x.id === second.task.id).status, 'in_progress')
  assert.deepEqual(nativeCalls, [], 'the native board was never touched')
})

async function supervisorCall(t, opts, call) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v63-ask-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const events = []
  const captured = { result: null }
  const h = host(dir, {
    onEvent: (n, e) => { if (n === 'teamkit/event') events.push(e) },
    ...opts,
    onActivation: async ({ spec, childId, fire, tools }) => {
      if (spec.label === 'atlas') {
        captured.result = await tools.get('supervisor').execute(call, {
          agent: { session: { id: childId } }, signal: spec.signal,
        })
      }
      fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
      fire('session/event', { id: childId }, {
        type: 'assistant/message',
        data: { message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
      })
      fire('agent/turn-stopping', { agent: { session: { id: childId } } })
      fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
      return { text: 'ok' }
    },
  })
  return { h, events, captured }
}

test('operator can cancel an ask and the event distinguishes selected from custom answers', async (t) => {
  {
    const { h, events, captured } = await supervisorCall(
      t, { config: { askTimeoutMs: 5000 } },
      { action: 'ask-user', questions: [{ title: '继续吗', options: ['继续', '停'] }] },
    )
    const pending = h.request('send', { room: 'supervisor', message: '问一下' })
    const ask = await waitFor(async () => {
      const r = await h.get('asks')
      return r.ok && r.asks.length ? r.asks[0] : null
    })
    const cancelled = await h.request('ask/answer', { id: ask.id, cancel: true })
    assert.equal(cancelled.ok, true, JSON.stringify(cancelled))
    assert.equal(cancelled.cancelled, true)
    await pending
    await waitFor(() => captured.result)
    assert.equal(captured.result.ok, false)
    assert.equal(captured.result.cancelled, true)
    assert.match(captured.result.error, /取消/)
    assert.equal((await h.get('asks')).asks.length, 0)
    assert.ok(events.some((e) => e.kind === 'ask-cancelled' && e.detail.id === ask.id && e.detail.reason === 'operator'))
  }
  {
    const { h, events, captured } = await supervisorCall(
      t, { config: { askTimeoutMs: 5000 } },
      { action: 'ask-user', questions: [{ title: '发布范围', options: ['全部', '部分'], allowCustom: true }] },
    )
    const pending = h.request('send', { room: 'supervisor', message: '问发布范围' })
    const ask = await waitFor(async () => {
      const r = await h.get('asks')
      return r.ok && r.asks.length ? r.asks[0] : null
    })
    const answered = await h.request('ask/answer', {
      id: ask.id, answers: [{ id: 'q1', selected: ['部分'], custom: '只发第二页' }],
    })
    assert.equal(answered.ok, true, JSON.stringify(answered))
    await pending
    await waitFor(() => captured.result)
    const ev = events.find((e) => e.kind === 'ask-answered')
    assert.ok(ev)
    assert.deepEqual(ev.detail.answers[0].selected, [{ label: '部分', value: '部分' }])
    assert.equal(ev.detail.answers[0].custom, '只发第二页')
    assert.equal(ev.detail.answers[0].text, '部分；只发第二页')
  }
})

test('auto-approval refuses read-only verbs that carry writing options', () => {
  const ws = '/w/room'
  for (const command of [
    'find . -delete',
    'find . -name x -exec rm {} +',
    'date -s 2020-01-01',
    'date --set=2020-01-01',
    'git diff --output=out.patch',
    'git --ext-diff',
  ]) {
    assert.equal(autoApprovable({ kind: 'command', command }, { workspaceDir: ws }), false, command)
  }
  assert.equal(autoApprovable({ kind: 'command', command: 'find . -name "*.md"' }, { workspaceDir: ws }), true)
  assert.equal(autoApprovable({ kind: 'command', command: 'date' }, { workspaceDir: ws }), true)
  assert.equal(autoApprovable({ kind: 'command', command: 'git diff' }, { workspaceDir: ws }), true)
})

test('re-import keeps room policy, workspace, execution locks and paused turns', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v63-import-'))
  try {
    const store = new RoomStore({ dataDir: dir })
    const raw = {
      name: 'keep', lead: 'chief', bots: [
        { name: 'chief', persona: 'Coordinate the room.' },
        { name: 'worker', persona: 'Do the work.' },
      ],
    }
    const template = JSON.stringify(raw)
    const room = store.upsert(parseTemplate(template).room)
    assert.equal(room.responder, 'auto')
    assert.equal(room.relayDepth, 4)
    assert.equal(room.workspaceDir, '')
    const pinned = store.upsert({
      ...parseTemplate(JSON.stringify({ ...raw, name: 'pinned' })).room, workspaceDir: '/tmp/pinned-project',
    })
    assert.equal(pinned.workspaceDir, '/tmp/pinned-project')
    store.updateRoom(room.id, { responder: 'mentions', relayDepth: 2 })
    store.setExecution(room.id, 'full', 'user')
    store.setBotExecution(room.id, 'worker', 'sandbox', 'user')
    store.setPendingTurn(room.id, 'worker', {
      id: 'turn-paused', status: 'paused', message: 'continue', pausedAt: 123, workId: 'work-9',
    })
    const again = store.upsert(parseTemplate(template).room)
    assert.equal(again.responder, 'mentions')
    assert.equal(again.relayDepth, 2)
    assert.equal(again.execution, 'full')
    const worker = again.bots.find((b) => b.name === 'worker')
    assert.equal(worker.execution, 'sandbox')
    assert.equal(worker.pendingTurn.id, 'turn-paused')
    assert.equal(worker.pendingTurn.workId, 'work-9')
    // A template that explicitly names the policy still updates it.
    const explicit = store.upsert(parseTemplate(JSON.stringify({ ...raw, responder: 'everyone', relayDepth: 1 })).room)
    assert.equal(explicit.responder, 'everyone')
    assert.equal(explicit.relayDepth, 1)
    // Unpinned pinned workspace survives re-import of a later template too.
    const pinnedAgain = store.upsert(parseTemplate(JSON.stringify({ ...raw, name: 'pinned' })).room)
    assert.equal(pinnedAgain.workspaceDir, '/tmp/pinned-project')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('supervisor plain work orders reopen for resume and resume through the real route', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v63-resume-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  // Unit: only a plain failed order of the matching room can reopen.
  const works = new SuperWorkStore(path.join(dir, 'unit-work.json'))
  const one = works.create({ room: 'ops', chief: 'chief', message: '整理证据' }).work
  works.markRunning(one.id)
  works.markFailed(one.id, 'timeout')
  assert.equal(works.reopen(one.id, 'other').ok, false)
  assert.equal(works.reopen(one.id, 'ops').ok, true)
  assert.equal(works.get(one.id).status, 'running')
  assert.equal(works.get(one.id).lastError, '')
  const assignment = works.create({
    room: 'ops', chief: 'chief', message: '派工', assignment: { roster: ['chief'], roomId: 1 },
  }).work
  assert.equal(works.reopen(assignment.id, 'ops').ok, false)

  // Integration: a paused chief turn carrying workId resumes the same order.
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v63-resume-host-'))
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }))
  const resumeWorkId = 'work-resume-1'
  const paused = {
    id: 'turn-paused-1', status: 'paused',
    message: '[来自全局总 Bot · 工作单 ' + resumeWorkId + ']\n把证据整理好',
    childId: 'child-old', dispatch: true, workId: resumeWorkId,
    startedAt: 1, pausedAt: 2, error: '大模型长时间无响应，已自动暂停并重新触发继续',
  }
  fs.writeFileSync(path.join(dataDir, 'rooms.json'), JSON.stringify({
    version: 1, nextId: 2,
    rooms: [{
      id: 1, name: 'ops', title: 'ops', lead: 'chief', responder: 'auto', relayDepth: 4, workspaceDir: '',
      bots: [
        {
          name: 'chief', label: '主 Bot', persona: 'You are the Chief of Staff for this room. Coordinate.',
          provider: '', model: '', contextWindow: 1000000, maxOutputTokens: 110000,
          reasoningEffort: 'medium', agent: 'native', acp: null, cli: null, pendingTurn: paused,
        },
      ],
    }],
  }))
  fs.mkdirSync(path.join(dataDir, 'superbot'), { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'superbot', 'work-orders.json'), JSON.stringify({
    version: 1,
    works: [{
      id: resumeWorkId, room: 'ops', chief: 'chief', message: '把证据整理好',
      objective: '把证据整理好', artifact: '', evidenceRequired: [], status: 'failed',
      revision: 0, additions: [], createdAt: 1, updatedAt: 2, startedAt: 1, reportedAt: 0,
      verifiedAt: 0, deliveredAt: 0, lastError: '大模型长时间无响应，已自动暂停并重新触发继续',
      evidence: '', question: null, cancelReason: '', delivery: { text: '' },
      events: [{ ts: 1, kind: 'created', text: '把证据整理好' }],
    }],
  }))
  const events = []
  const h = host(dataDir, { onEvent: (n, e) => { if (n === 'teamkit/event') events.push(e) } })
  const before = await h.get('rooms')
  const chief = before.rooms.find((r) => r.name === 'ops').bots.find((b) => b.name === 'chief')
  assert.equal(chief.pendingTurn && chief.pendingTurn.workId, resumeWorkId)
  const resumed = await h.request('resume', { room: 'ops', bot: 'chief' })
  assert.equal(resumed.ok, true, JSON.stringify(resumed))
  assert.equal(resumed.workId, resumeWorkId)
  assert.equal(resumed.resumedTurnId, 'turn-paused-1')
  await waitFor(() => {
    try {
      const state = JSON.parse(fs.readFileSync(path.join(dataDir, 'superbot', 'work-orders.json'), 'utf8'))
      return state.works.find((w) => w.id === resumeWorkId).status === 'reported'
    } catch { return false }
  })
  assert.ok(events.some((e) => e.kind === 'supervisor-callback' && e.detail.workId === resumeWorkId))
  assert.ok(events.some((e) => e.kind === 'resume-started' && e.detail.bot === 'chief'))
})

test('supervisor memory route reads the supervisor memory store', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v63-mem-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const events = []
  const h = host(dir, { onEvent: (n, e) => { if (n === 'teamkit/event') events.push(e) } })
  const sent = await h.request('send', { room: 'supervisor', message: '请记住：回答要简短' })
  assert.equal(sent.ok, true, JSON.stringify(sent))
  await waitFor(() => events.some((e) => e.kind === 'reply'))
  const memory = await h.get('memory?room=supervisor&bot=' + encodeURIComponent(SUPER_BOT_NAME))
  assert.equal(memory.ok, true, JSON.stringify(memory))
  assert.ok(Array.isArray(memory.recent) && memory.recent.length > 0, JSON.stringify(memory))
  assert.equal(memory.bot, SUPER_BOT_NAME)
})

test('ACP permission requests become operator approvals and resolve the blocked turn', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v63-acp-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const events = []
  const h = host(dir, { onEvent: (n, e) => { if (n === 'teamkit/event') events.push(e) } })
  const imported = await h.request('import', {
    template: JSON.stringify({
      name: 'acproom', lead: 'chief',
      bots: [{ name: 'chief', persona: 'Coordinate.' }, { name: 'helper', persona: 'Run tools.' }],
    }),
  })
  assert.equal(imported.ok, true, JSON.stringify(imported))
  const bound = await h.request('bot', {
    room: 'acproom', bot: 'helper', agent: 'acp',
    acp: { preset: 'custom', command: process.execPath, args: [ACP_FIXTURE], cwd: '', env: [], permission: 'ask' },
  })
  assert.equal(bound.ok, true, JSON.stringify(bound))
  // The fake session controller does not create workspaces; the real host does.
  fs.mkdirSync(path.join(dir, 'shared'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'workspaces', 'acproom'), { recursive: true })
  let seenRequests = 0
  let seenReplies = 0
  for (const decision of ['approve', 'deny']) {
    const sent = await h.request('send', { room: 'acproom', bot: 'helper', message: 'PERMISSION', detached: true })
    assert.equal(sent.ok, true, JSON.stringify(sent))
    const requested = await waitFor(() => {
      const list = events.filter((e) => e.kind === 'approval-requested'
        && e.detail && e.detail.kind === 'acp-permission')
      return list.length > seenRequests ? list[list.length - 1] : null
    })
    seenRequests += 1
    const pending = await h.get('approvals')
    const record = pending.pending.find((a) => a.id === requested.detail.id)
    assert.ok(record, JSON.stringify(pending))
    assert.equal(record.kind, 'acp-permission')
    assert.equal(record.sessionId.length > 0, true)
    assert.match(record.title, /Run tests/)
    const decided = await h.request('approval', { id: record.id, decision })
    assert.equal(decided.ok, true, JSON.stringify(decided))
    const reply = await waitFor(() => {
      const list = events.filter((e) => e.kind === 'reply' && e.detail.bot === 'helper')
      return list.length > seenReplies ? list[list.length - 1] : null
    })
    seenReplies += 1
    assert.match(reply.detail.text, decision === 'approve' ? /PERMISSION-ALLOWED/ : /PERMISSION-DENIED/)
  }
  // Rebinding resets the bot and closes the fake ACP process so the test exits.
  const closed = await h.request('bot', { room: 'acproom', bot: 'helper', agent: 'native', reset: true })
  assert.equal(closed.ok, true, JSON.stringify(closed))
})

test('ACP manager starts the process in the given room cwd and rebuilds when it changes', async (t) => {
  const dir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v63-acp-cwd1-'))
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v63-acp-cwd2-'))
  const manager = new AcpManager({ timeoutMs: 5000 })
  t.after(async () => {
    await manager.dispose()
    fs.rmSync(dir1, { recursive: true, force: true })
    fs.rmSync(dir2, { recursive: true, force: true })
  })
  const binding = {
    preset: 'custom', command: process.execPath, args: [ACP_FIXTURE], cwd: '', env: [], permission: 'reject',
  }
  const norm = (p) => path.resolve(String(p || '').replace(/^CWD:/, '')).replace(/\\/g, '/').toLowerCase()
  const first = await manager.send('cwdroom', 'bot', binding, 'CWD', { baseCwd: dir1 })
  assert.match(first.text, /^CWD:/)
  assert.equal(norm(first.text), norm(dir1))
  const second = await manager.send('cwdroom', 'bot', binding, 'CWD', { baseCwd: dir2 })
  assert.equal(norm(second.text), norm(dir2))
  assert.notEqual(first.sessionId, second.sessionId, 'a cwd change starts a fresh process')
})

test('unattributed room artifacts open with their recorded root and no bot', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v63-unattr-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const dataDir = path.join(dir, 'data')
  const oldRoot = path.join(dir, 'old-root')
  fs.mkdirSync(dataDir, { recursive: true })
  fs.mkdirSync(path.join(oldRoot, 'notes'), { recursive: true })
  fs.writeFileSync(path.join(oldRoot, 'notes', 'a.md'), '# old\n')
  const room = parseTemplate(JSON.stringify({
    name: 'unattr', bots: [{ name: 'chief', persona: 'Coordinate.' }],
  })).room
  fs.writeFileSync(path.join(dataDir, 'rooms.json'), JSON.stringify({
    version: 1, nextId: 2,
    rooms: [{
      ...room, id: 1, createdAt: 1, updatedAt: 1,
      workspaceDir: path.join(dataDir, 'workspaces', 'unattr'),
      unattributedArtifacts: [{ path: 'notes/a.md', root: oldRoot, size: 6, mtime: 123, updatedAt: 2, ext: 'md' }],
    }],
  }))
  const h = host(dataDir)
  const url = 'workspace/file?room=unattr&path=notes%2Fa.md&root=' + encodeURIComponent(oldRoot)
  const opened = await h.get(url)
  assert.equal(opened.ok, true, JSON.stringify(opened))
  assert.match(opened.text, /# old/)
  const denied = await h.get('workspace/file?room=unattr&path=notes%2Fa.md&root=' + encodeURIComponent(dir))
  assert.equal(denied.ok, false)
  assert.equal(denied.status, 404)
})

test('client carries the v63 fixes and no ES2023-only array calls', () => {
  const client = productClient()
  // @ workspace file picker: keyed by picker open + room, not per keystroke.
  assert.match(client, /const mentionOpen = !!mention/)
  assert.match(client, /mentionRoomName \+ ':' \+ mentionRoomId/)
  assert.match(client, /&roomId=' \+ encodeURIComponent\(mentionRoomId\)/)
  // Editing an old message snapshots and restores the pre-edit draft.
  assert.match(client, /editDraftRef\.current = currentText\.current/)
  assert.match(client, /setMsg\(restore\)/)
  assert.match(client, /if \(wasEditing\) \{\n\s*const restoreDraft/)
  // In-flight sends are tracked per room, so switching rooms is not blocked.
  assert.match(client, /sendingRoomsRef = useRef\(new Set\(\)\)/)
  assert.match(client, /const sending = !!sendingRooms\[sel\]/)
  // Local artifact links carry the bot and root provenance.
  assert.match(client, /botHost=e\.currentTarget\.closest\('\[data-bot\]'\)/)
  assert.match(client, /setArtifact\(\{path:String\(p\|\|''\),owner,bot:String\(botName\|\|''\)\}\)/)
  // Workspace picker refreshes on workspace changes; ask modal owns focus.
  assert.match(client, /function WorkspaceChoice\(\{disabled,rev\}\)/)
  assert.match(client, /useEffect\(\(\)=>\{load\(\)\},\[load,rev\]\)/)
  assert.match(client, /dialogRef=useRef\(null\)/)
  assert.match(client, /postJSON\(API\+'\/ask\/answer',\{id:ask\.id,cancel:true\}\)/)
  // Older Safari/WebKit lacks Array.prototype.at and findLastIndex.
  assert.doesNotMatch(client, /\.findLastIndex\(/)
  assert.doesNotMatch(client, /\.at\(-1\)/)
})
