import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'
import { RoomStore } from '../lib/store.js'
import { SUPER_BOT } from '../lib/superbot.js'

/** Fake DSH host: every turn records one reply per targeted bot. */
function host(dataDir, onTurn, tasks = []) {
  const tools = new Map()
  const routes = new Map()
  const turns = []
  const listeners = new Map()
  const fire = (name, ...args) => {
    for (const fn of listeners.get(name) || []) fn(...args)
  }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'test', model: 'mock' } }
  const ctx = {
    effect(fn) { fn() },
    on(name, fn) {
      const list = listeners.get(name) || []
      list.push(fn)
      listeners.set(name, list)
      return () => listeners.set(name, (listeners.get(name) || []).filter((item) => item !== fn))
    },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'agentTeams') {
        return { setEnabled: async () => {}, listTasks: () => tasks, createTask: async () => ({ id: 't1' }) }
      }
      if (name === 'subagents') {
        return {
          startActivation({ name, prompt }) {
            const childId = 'child-' + name
            turns.push({ name: String(name), prompt: String(prompt && prompt[0] && prompt[0].text || '') })
            return {
              childId,
              result: (async () => {
                await new Promise((resolve) => setImmediate(resolve))
                const value = onTurn ? await onTurn({ name, childId }) : 'ok'
                return { text: typeof value === 'string' ? value : JSON.stringify(value) }
              })(),
            }
          },
          async sendMessage(_sender, childId) {
            const value = onTurn ? await onTurn({ name: String(childId).replace(/^child-/, ''), childId }) : 'ok'
            const text = typeof value === 'string' ? value : JSON.stringify(value)
            setImmediate(() => {
              fire('session/event', { id: childId }, {
                type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } },
              })
              fire('agent/turn-stopping', { agent: { session: { id: childId } } })
            })
            return { ok: true }
          },
        }
      }
      return undefined
    },
    tools: { register(tool) { tools.set(tool.name, tool) } },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, {
    dataDir,
    contextBankDir: path.join(dataDir, 'bank'),
    routinesEnabled: false,
    hookSecret: '',
    sendTimeoutMs: 5000,
  })
  return { tools, routes, turns }
}

async function call(route, body, method = 'POST') {
  // Routes are registered under their bare path; query strings belong to the
  // Request URL only, never to the map key.
  const path = String(route.path)
  const url = 'http://local' + path
  const request = new Request(url, method === 'GET'
    ? { method: 'GET' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

/** Fetch a registered route by its bare path, with an optional query string. */
async function get(route, query = '') {
  const request = new Request('http://local' + route.path + query, { method: 'GET' })
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

test('the panel can list the supervisor room but the default list still hides it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-list-'))
  const { routes } = host(dir)
  try {
    await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] }),
    })
    const plain = await get(routes.get('/api/teamkit/rooms'))
    assert.equal(plain.body.ok, true)
    assert.deepEqual(plain.body.rooms.map((r) => r.name), ['research'])
    const withSuper = await get(routes.get('/api/teamkit/rooms'), '?includeSuper=1')
    assert.equal(withSuper.body.ok, true)
    const names = withSuper.body.rooms.map((r) => r.name)
    assert.ok(names.includes('supervisor'), JSON.stringify(names))
    // List order is the store's; the panel pins the supervisor row first itself
    // (asserted by the client contract test). Here only presence matters.
    assert.equal(names.filter((n) => n === 'supervisor').length, 1)
    const superRow = withSuper.body.rooms.find((r) => r.name === 'supervisor')
    assert.equal(superRow.super, true)
    assert.equal(superRow.title, '总 Bot')
    assert.equal(superRow.bots.length, 1)
    // Stats keep counting user rooms only.
    assert.equal(withSuper.body.stats.rooms, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('all=true fans one composer message out to every member and they all answer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-global-send-'))
  const { routes, turns } = host(dir, ({ name }) => 'reply from ' + name)
  try {
    await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({
        name: 'squad',
        bots: [
          { name: 'chief', persona: 'Coordinate.' },
          { name: 'scout', persona: 'Search and cite evidence.' },
          { name: 'analyst', persona: 'Analyse the evidence.' },
        ],
      }),
    })
    const sent = await call(routes.get('/api/teamkit/send'), {
      room: 'squad', all: true, message: 'status check everyone',
    })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    assert.deepEqual(sent.body.bots.slice().sort(), ['analyst', 'chief', 'scout'])
    assert.equal(turns.length, 3)
    assert.deepEqual(turns.map((t) => t.name).sort(), ['analyst', 'chief', 'scout'])
    // Every member got the operator text itself, not a relay copy.
    for (const t of turns) assert.match(t.prompt, /status check everyone/)
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
    const replies = events.filter((e) => e.kind === 'reply')
    assert.equal(replies.length, 3)
    // One user bubble, the rest are dispatch rows.
    const sends = events.filter((e) => e.kind === 'send')
    const dispatches = events.filter((e) => e.kind === 'dispatch')
    assert.equal(sends.length, 1)
    assert.equal(dispatches.length, 2)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a mention still wins over the global target', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-global-mention-'))
  const { routes, turns } = host(dir, ({ name }) => 'reply from ' + name)
  try {
    await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({
        name: 'squad',
        bots: [
          { name: 'chief', persona: 'Coordinate.' },
          { name: 'scout', persona: 'Search.', label: '取证员' },
        ],
      }),
    })
    const sent = await call(routes.get('/api/teamkit/send'), {
      room: 'squad', all: true, message: '@取证员 only you',
    })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    assert.deepEqual(sent.body.bots, ['scout'])
    assert.equal(turns.length, 1)
    assert.equal(turns[0].name, 'scout')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the supervisor room still refuses group settings writes after becoming a room row', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-guard-'))
  const { routes } = host(dir)
  try {
    const room = await call(routes.get('/api/teamkit/room'), { room: 'supervisor', responder: 'everyone' })
    assert.equal(room.status, 400)
    assert.match(room.body.error, /只支持对话与只读查询/)
    const member = await call(routes.get('/api/teamkit/member'), { room: 'supervisor', bot: 'atlas', op: 'duplicate' })
    assert.equal(member.status, 400)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('supervisor brief is live-child authorized and returns real task evidence', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-brief-'))
  const tasks = [
    { id: 't1', subject: 'blocked dependency', status: 'pending', ready: false, blockedBy: ['t0'] },
    { id: 't2', subject: 'verified result', status: 'completed', ownerName: 'chief' },
  ]
  const { tools, routes, turns } = host(dir, () => 'SUPER-BRIEF-OK', tasks)
  try {
    await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] }),
    })
    const sent = await call(routes.get('/api/teamkit/send'), { room: 'supervisor', bot: 'atlas', message: 'prepare a brief' })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    const atlasTurn = turns.find((turn) => turn.name === 'atlas')
    assert.ok(atlasTurn)
    assert.match(atlasTurn.prompt, /COMPLETION GATE/)
    assert.match(atlasTurn.prompt, /supervisor brief/)
    const tool = tools.get('supervisor')
    const denied = await tool.execute({ action: 'brief' }, { agent: { session: { id: 'not-atlas' } } })
    assert.equal(denied.ok, false)
    assert.match(denied.error, /只有全局唯一的总 Bot/)
    const brief = await tool.execute({ action: 'brief' }, { agent: { session: { id: 'child-atlas' } } })
    assert.equal(brief.ok, true)
    assert.equal(brief.readOnly, true)
    assert.equal(brief.totals.rooms, 1)
    assert.equal(brief.totals.blockedTasks, 1)
    assert.equal(brief.rooms[0].name, 'research')
    assert.equal(brief.rooms[0].tasks.counts.completed, 1)
    assert.equal(brief.rooms[0].tasks.open[0].id, 't1')
    assert.match(brief.completionPolicy.dispatched, /never evidence of completion/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('an existing supervisor adopts the canonical prompt and retires only its old child', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-upgrade-'))
  try {
    const seeded = new RoomStore({ dataDir: dir })
    seeded.upsert({
      name: 'supervisor', super: true, lead: 'atlas',
      bots: [{ ...SUPER_BOT, persona: 'obsolete supervisor prompt', childId: 'old-child', seq: 9, contextUsed: 1234 }],
    })
    host(dir)
    const migrated = new RoomStore({ dataDir: dir }).superRoom().bots[0]
    assert.equal(migrated.persona, SUPER_BOT.persona)
    assert.equal(migrated.childId, undefined)
    assert.equal(migrated.pendingTurn, undefined)
    assert.equal(migrated.seq, 0)
    assert.equal(migrated.contextUsed, 1234)
    // Loading the same version again is idempotent and does not keep rewriting
    // the reserved room or resetting a newly created child.
    const bound = new RoomStore({ dataDir: dir })
    bound.bindChild(bound.superRoom().id, 'atlas', 'new-child')
    host(dir)
    assert.equal(new RoomStore({ dataDir: dir }).superRoom().bots[0].childId, 'new-child')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('supervisor work orders flow through the real queue, append, verify and deliver once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-work-e2e-'))
  const { tools, routes } = host(dir, ({ name }) => name === 'chief' ? 'CHIEF-REPORT-WITH-EVIDENCE' : 'ATLAS-CALLBACK-OK')
  try {
    await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] }),
    })
    const activated = await call(routes.get('/api/teamkit/send'), { room: 'supervisor', bot: 'atlas', message: 'prepare work' })
    assert.equal(activated.body.ok, true, JSON.stringify(activated.body))
    const exec = { agent: { session: { id: 'child-atlas' } } }
    const tool = tools.get('supervisor')
    const created = await tool.execute({
      action: 'message', room: 'research', message: '整理延迟基线', objective: '交付延迟基线报告',
      artifact: '报告与测量命令', evidence: '输入、样本量和命令输出',
    }, exec)
    assert.equal(created.ok, true, JSON.stringify(created))
    const id = created.work.id
    assert.match(id, /^work-/)
    assert.equal(created.work.status, 'queued')
    const appended = await tool.execute({ action: 'append', id, message: '补充 p95 与失败样本' }, exec)
    assert.equal(appended.ok, true, JSON.stringify(appended))
    assert.equal(appended.work.id, id)
    assert.equal(appended.work.revision, 1)
    assert.equal(appended.sameWorkOrder, true)
    // Let the chief turn, appended turn and supervisor callbacks drain through
    // the actual per-room queues. Wait on the business condition (two real
    // reports), not an arbitrary fixed delay; the loop is bounded.
    let current = null
    for (let i = 0; i < 500; i++) {
      current = await tool.execute({ action: 'work', id }, exec)
      if (current.work && current.work.events.filter((event) => event.kind === 'reported').length >= 2) break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(current.ok, true)
    assert.equal(current.work.id, id)
    assert.equal(current.work.status, 'reported')
    assert.equal(current.work.additions.length, 1)
    assert.ok(current.work.events.filter((event) => event.kind === 'reported').length >= 2, JSON.stringify(current.work))
    const verified = await tool.execute({ action: 'verify', id, evidence: '已读两版报告、测量输入、p95 与失败样本输出' }, exec)
    assert.equal(verified.ok, true, JSON.stringify(verified))
    assert.equal(verified.work.status, 'verified')
    const delivered = await tool.execute({ action: 'deliver', id, message: '两版延迟基线与追加样本已交付' }, exec)
    assert.equal(delivered.ok, true, JSON.stringify(delivered))
    assert.equal(delivered.work.status, 'delivered')
    const duplicate = await tool.execute({ action: 'deliver', id, message: '不要重复交付' }, exec)
    assert.equal(duplicate.duplicate, true)
    const after = await tool.execute({ action: 'append', id, message: '交付后追加' }, exec)
    assert.equal(after.ok, false)
    const brief = await tool.execute({ action: 'brief' }, exec)
    assert.equal(brief.workOrders.openCount, 0)
    assert.equal(brief.workOrders.counts.delivered, 1)
    const panel = await get(routes.get('/api/teamkit/superbot'))
    assert.equal(panel.body.workOrders.counts.delivered, 1)
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
    assert.equal(events.filter((event) => event.kind === 'supervisor-delivery').length, 1)
    assert.ok(events.filter((event) => event.kind === 'supervisor-callback').length >= 2)
    assert.equal(events.filter((event) => event.kind === 'work-append').length, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
