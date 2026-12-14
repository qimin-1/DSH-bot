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
  const sends = []
  const listeners = new Map()
  const fire = (name, ...args) => {
    for (const fn of listeners.get(name) || []) fn(...args)
  }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'test', model: 'mock' } }
  const ctx = {
    // Exercise the real one-shot approval route for intentional legacy
    // assignments. Dedicated isolation tests cover refusal and expiry.
    emit(name,event){
      if(event.kind==='approval-requested'&&event.detail.kind==='project-once')
        queueMicrotask(()=>call(routes.get('/api/teamkit/approval'),{id:event.detail.id,decision:'approve'}))
    },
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
          startActivation({ name, prompt, agentOptions }) {
            const childId = 'child-' + name
            turns.push({
              name: String(name), prompt: String(prompt && prompt[0] && prompt[0].text || ''),
              agentOptions: agentOptions || null,
            })
            return {
              childId,
              result: (async () => {
                await new Promise((resolve) => setImmediate(resolve))
                const value = onTurn ? await onTurn({ name, childId }) : 'ok'
                return { text: typeof value === 'string' ? value : JSON.stringify(value) }
              })(),
            }
          },
          async sendMessage(_sender, childId, content) {
            sends.push({
              name: String(childId).replace(/^child-/, ''),
              childId,
              prompt: String(content && content[0] && content[0].text || ''),
            })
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
    sendTimeoutMs: 5000, deliveryStartMs: 60000,
  })
  return { tools, routes, turns, sends, fire }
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

test('supervisor creates a validated room and audits it; reserved or duplicate names are refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-create-'))
  const { tools, routes } = host(dir, () => 'ok')
  try {
    await call(routes.get('/api/teamkit/send'), { room: 'supervisor', bot: 'atlas', message: 'activate' })
    const exec = { agent: { session: { id: 'child-atlas' } } }
    const tool = tools.get('supervisor')
    const created = await tool.execute({
      action: 'room-create', room: 'ops', title: 'Ops', goal: 'Keep the service healthy',
      instructions: 'Report evidence first.', bots: [
        { bot: 'scout', label: '取证员', persona: 'You collect and cite evidence.' },
        { bot: 'analyst', persona: 'You analyse evidence.' },
      ],
    }, exec)
    assert.equal(created.ok, true, JSON.stringify(created))
    assert.equal(created.room, 'ops')
    assert.deepEqual(created.bots.map((b) => b.name), ['chief', 'scout', 'analyst'])
    const stored = new RoomStore({ dataDir: dir }).byName('ops')
    assert.equal(stored.lead, 'chief')
    assert.equal(stored.title, 'Ops')
    assert.equal(stored.goal, 'Keep the service healthy')
    assert.equal(stored.instructions, 'Report evidence first.')
    assert.deepEqual(stored.bots.map((b) => b.name), ['chief', 'scout', 'analyst'])
    assert.equal(stored.bots.find((b) => b.name === 'chief').label, '主 Bot')
    assert.equal(stored.bots.find((b) => b.name === 'scout').label, '取证员')
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
    const audit = events.filter((event) => event.kind === 'supervisor-room-create')
    assert.equal(audit.length, 1)
    assert.equal(audit[0].room, 'supervisor')
    assert.equal(audit[0].detail.room, 'ops')
    assert.deepEqual(audit[0].detail.bots, ['chief', 'scout', 'analyst'])

    const duplicate = await tool.execute({ action: 'room-create', room: 'ops' }, exec)
    assert.equal(duplicate.ok, false)
    assert.match(duplicate.error, /已存在/)
    const reserved = await tool.execute({ action: 'room-create', room: 'supervisor' }, exec)
    assert.equal(reserved.ok, false)
    assert.match(reserved.error, /不能创建保留房/)
    const noPersona = await tool.execute({ action: 'room-create', room: 'bad-role', bots: [{ bot: 'ghost' }] }, exec)
    assert.equal(noPersona.ok, false)
    assert.match(noPersona.error, /needs a persona/)
    const tooMany = await tool.execute({
      action: 'room-create', room: 'too-many',
      bots: Array.from({ length: 11 }, (_, i) => ({ bot: 'worker' + i, persona: 'Work.' })),
    }, exec)
    assert.equal(tooMany.ok, false)
    assert.match(tooMany.error, /最多/)
    assert.equal(new RoomStore({ dataDir: dir }).byName('too-many'), null)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('supervisor creates a standalone bot with no room and audits it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-bot-create-'))
  const { tools, routes } = host(dir, () => 'ok')
  try {
    await call(routes.get('/api/teamkit/send'), { room: 'supervisor', bot: 'atlas', message: 'activate' })
    const exec = { agent: { session: { id: 'child-atlas' } } }
    const tool = tools.get('supervisor')
    const created = await tool.execute({
      action: 'bot-create', bot: 'writer-solo', label: '写手', persona: 'You write concise copy.',
    }, exec)
    assert.equal(created.ok, true, JSON.stringify(created))
    assert.equal(created.bot, 'writer-solo')
    assert.equal(created.label, '写手')
    const store = new RoomStore({ dataDir: dir })
    const solo = store.listStandalone()[0]
    assert.equal(solo.name, 'writer-solo')
    assert.equal(solo.standalone, true)
    assert.equal(solo.lead, 'writer-solo')
    assert.deepEqual(solo.bots.map((b) => b.name), ['writer-solo'])
    assert.equal(store.list().length, 0)
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
    const audit = events.filter((event) => event.kind === 'supervisor-bot-create')
    assert.equal(audit.length, 1)
    assert.equal(audit[0].room, 'supervisor')
    assert.equal(audit[0].detail.bot, 'writer-solo')
    assert.equal(audit[0].detail.standalone, true)
    const rooms = await tool.execute({ action: 'rooms' }, exec)
    assert.equal(rooms.ok, true)
    assert.deepEqual(rooms.standaloneBots.map((b) => b.name), ['writer-solo'])
    const chief = await tool.execute({ action: 'bot-create', bot: 'chief', label: 'X', persona: 'X.' }, exec)
    assert.equal(chief.ok, false)
    assert.match(chief.error, /主 Bot 的内部名/)
    const duplicate = await tool.execute({
      action: 'bot-create', bot: 'writer-solo', label: '写手 2', persona: 'You write.',
    }, exec)
    assert.equal(duplicate.ok, false)
    assert.match(duplicate.error, /已存在/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('supervisor adds members only to a normal room and audits the mutation', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-member-add-'))
  const { tools, routes } = host(dir, () => 'ok')
  try {
    await call(routes.get('/api/teamkit/send'), { room: 'supervisor', bot: 'atlas', message: 'activate' })
    const exec = { agent: { session: { id: 'child-atlas' } } }
    const tool = tools.get('supervisor')
    await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] }),
    })
    const added = await tool.execute({
      action: 'member-add', room: 'research',
      bots: [{ bot: 'scout', label: '取证员', persona: 'You collect evidence.' }],
    }, exec)
    assert.equal(added.ok, true, JSON.stringify(added))
    assert.deepEqual(added.added.map((b) => b.name), ['scout'])
    const stored = new RoomStore({ dataDir: dir }).byName('research')
    assert.deepEqual(stored.bots.map((b) => b.name), ['chief', 'scout'])
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
    const audit = events.filter((event) => event.kind === 'supervisor-member-add')
    assert.equal(audit.length, 1)
    assert.equal(audit[0].room, 'supervisor')
    assert.equal(audit[0].detail.room, 'research')
    assert.deepEqual(audit[0].detail.bots, ['scout'])

    const reserved = await tool.execute({
      action: 'member-add', room: 'supervisor', bot: 'scout', persona: 'You collect evidence.',
    }, exec)
    assert.equal(reserved.ok, false)
    assert.match(reserved.error, /保留房/)
    const missing = await tool.execute({ action: 'member-add', room: 'nope', bot: 'scout', persona: 'x' }, exec)
    assert.equal(missing.ok, false)
    assert.match(missing.error, /no such room/)
    const duplicate = await tool.execute({ action: 'member-add', room: 'research', bot: 'scout', persona: 'x' }, exec)
    assert.equal(duplicate.ok, false)
    assert.match(duplicate.error, /duplicate bot name/)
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

test('global model applies to blank bots and explicit per-bot routes survive reload', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-model-default-'))
  const { routes, turns } = host(dir, ({ name }) => 'reply from ' + name)
  try {
    const bad = await call(routes.get('/api/teamkit/prefs'), { defaultProvider: 'x' })
    assert.equal(bad.status, 400)
    const saved = await call(routes.get('/api/teamkit/prefs'), {
      defaultProvider: 'x', defaultModel: 'global/model-1',
    })
    assert.equal(saved.body.ok, true, JSON.stringify(saved.body))
    assert.equal(saved.body.prefs.defaultProvider, 'x')
    assert.equal(saved.body.prefs.defaultModel, 'global/model-1')
    // A fresh host instance reads the same durable file.
    const rehost = host(dir, ({ name }) => 'reply from ' + name)
    const prefs = await get(rehost.routes.get('/api/teamkit/prefs'))
    assert.equal(prefs.body.prefs.defaultModel, 'global/model-1')

    await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({ name: 'models', bots: [{ name: 'scout', persona: 'Search.' }] }),
    })
    const first = await call(routes.get('/api/teamkit/send'), { room: 'models', bot: 'scout', message: 'one' })
    assert.equal(first.body.ok, true, JSON.stringify(first.body))
    let turn = turns.filter((row) => row.name === 'scout').at(-1)
    assert.deepEqual(turn.agentOptions, { provider: 'x', model: 'global/model-1', maxTokens: 110000 })
    // Changing the global route resets only inherited children, so the next
    // turn cannot silently keep answering with the old child/model.
    const changed = await call(routes.get('/api/teamkit/prefs'), {
      defaultProvider: 'x', defaultModel: 'global/model-1b',
    })
    assert.equal(changed.body.ok, true)
    assert.ok(changed.body.resetBots >= 1)
    const cleared = (await get(routes.get('/api/teamkit/rooms'))).body.rooms
      .find((row) => row.name === 'models').bots.find((row) => row.name === 'scout')
    assert.equal(cleared.childId, undefined)
    const switched = await call(routes.get('/api/teamkit/send'), { room: 'models', bot: 'scout', message: 'one-b' })
    assert.equal(switched.body.ok, true, JSON.stringify(switched.body))
    turn = turns.filter((row) => row.name === 'scout').at(-1)
    assert.deepEqual(turn.agentOptions, { provider: 'x', model: 'global/model-1b', maxTokens: 110000 })
    // Pin a different model for this one bot; later global changes must not
    // touch it, and the explicit route wins on the next turn.
    const patched = await call(routes.get('/api/teamkit/bot'), {
      room: 'models', bot: 'scout', provider: 'x', model: 'explicit/model-2',
    })
    assert.equal(patched.body.ok, true, JSON.stringify(patched.body))
    assert.equal(patched.body.reset, true)
    const second = await call(routes.get('/api/teamkit/send'), { room: 'models', bot: 'scout', message: 'two' })
    assert.equal(second.body.ok, true, JSON.stringify(second.body))
    turn = turns.filter((row) => row.name === 'scout').at(-1)
    assert.deepEqual(turn.agentOptions, { provider: 'x', model: 'explicit/model-2', maxTokens: 110000 })
    const room = await get(routes.get('/api/teamkit/rooms'))
    const stored = room.body.rooms.find((row) => row.name === 'models').bots.find((row) => row.name === 'scout')
    assert.equal(stored.provider, 'x')
    assert.equal(stored.model, 'explicit/model-2')
    const pinnedChild = stored.childId
    assert.ok(pinnedChild)
    await call(routes.get('/api/teamkit/prefs'), { defaultProvider: 'x', defaultModel: 'global/model-1c' })
    const stillPinned = (await get(routes.get('/api/teamkit/rooms'))).body.rooms
      .find((row) => row.name === 'models').bots.find((row) => row.name === 'scout')
    assert.equal(stillPinned.childId, pinnedChild, 'global changes never reset an explicitly pinned bot')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the supervisor model is operator-tunable while its persona and agent mode stay locked', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-model-'))
  const { routes, turns } = host(dir, ({ name }) => 'reply from ' + name)
  try {
    const denied = await call(routes.get('/api/teamkit/bot'), {
      room: 'supervisor', bot: 'atlas', persona: 'replace the host-owned supervisor role',
    })
    assert.equal(denied.status, 400)
    assert.match(denied.body.error, /只允许修改模型与运行参数/)
    const saved = await call(routes.get('/api/teamkit/bot'), {
      room: 'supervisor', bot: 'atlas', provider: 'x', model: 'atlas/model-3',
      contextWindow: 200000, maxOutputTokens: 32000, reasoningEffort: 'high',
    })
    assert.equal(saved.body.ok, true, JSON.stringify(saved.body))
    assert.equal(saved.body.bot.model, 'atlas/model-3')
    assert.equal(saved.body.bot.persona, SUPER_BOT.persona)
    const sent = await call(routes.get('/api/teamkit/send'), { room: 'supervisor', bot: 'atlas', message: 'hello' })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    const turn = turns.filter((row) => row.name === 'atlas').at(-1)
    assert.equal(turn.agentOptions.provider, 'x')
    assert.equal(turn.agentOptions.model, 'atlas/model-3')
    assert.equal(turn.agentOptions.maxTokens, 32000)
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

test('a chief can pause a work order with a question; an answer resumes it and cancel ignores the late reply', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-ask-'))
  let hostRef
  const asks = []
  let chiefTurns = 0
  hostRef = host(dir, async ({ name }) => {
    if (name === 'chief') {
      chiefTurns += 1
      if (chiefTurns === 1) {
        const answer = await hostRef.tools.get('teamkit').execute(
          { action: 'ask', message: '验收阈值是多少？' },
          { agent: { session: { id: 'child-chief' } } },
        )
        asks.push(answer)
        return '等你回答后再继续'
      }
      return '按 250ms 完成，p99 也测了'
    }
    return 'ok'
  })
  const { tools, routes, turns, sends } = hostRef
  try {
    await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] }),
    })
    await call(routes.get('/api/teamkit/send'), { room: 'supervisor', bot: 'atlas', message: 'activate' })
    const tool = tools.get('supervisor')
    const exec = { agent: { session: { id: 'child-atlas' } } }
    const created = await tool.execute({ action: 'message', room: 'research', message: '测检索延迟' }, exec)
    assert.equal(created.ok, true, JSON.stringify(created))
    const id = created.work.id
    const until = async (fn, ms = 4000) => {
      const start = Date.now()
      while (Date.now() - start < ms) {
        const value = await fn()
        if (value) return value
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      throw new Error('timeout')
    }
    await until(() => asks.length === 1)
    assert.equal(asks[0].ok, true, JSON.stringify(asks[0]))
    assert.equal(asks[0].waiting, true)
    const paused = await tool.execute({ action: 'work', id }, exec)
    assert.equal(paused.work.status, 'waiting_input')
    assert.equal(paused.work.question.text, '验收阈值是多少？')
    assert.ok(sends.some((send) => send.name === 'atlas' && /工作单提问/.test(send.prompt)), 'the supervisor is woken with the question')
    const again = await hostRef.tools.get('teamkit').execute(
      { action: 'ask', message: '再问一次' },
      { agent: { session: { id: 'child-chief' } } },
    )
    assert.equal(again.ok, false)
    const answered = await tool.execute({ action: 'answer', id, message: '阈值 250ms，p99 也要' }, exec)
    assert.equal(answered.ok, true, JSON.stringify(answered))
    assert.equal(answered.work.status, 'running')
    await until(async () => {
      const current = await tool.execute({ action: 'work', id }, exec)
      return current.work && current.work.status === 'reported'
    })
    assert.ok(sends.some((send) => send.name === 'chief' && /总 Bot 的回答/.test(send.prompt) && /250ms/.test(send.prompt)), JSON.stringify(sends.filter((send) => send.name === 'chief')))
    const verified = await tool.execute({ action: 'verify', id, evidence: '看过 250ms 与 p99 的测量输出' }, exec)
    assert.equal(verified.ok, true, JSON.stringify(verified))
    const delivered = await tool.execute({ action: 'deliver', id, message: '延迟基线已按 250ms 验收' }, exec)
    assert.equal(delivered.ok, true, JSON.stringify(delivered))
    const second = await tool.execute({ action: 'message', room: 'research', message: '再测一次并发' }, exec)
    const cancelled = await tool.execute({ action: 'cancel', id: second.work.id, message: '操作者取消' }, exec)
    assert.equal(cancelled.ok, true, JSON.stringify(cancelled))
    assert.equal(cancelled.work.status, 'cancelled')
    const late = await tool.execute({ action: 'work', id: second.work.id }, exec)
    assert.equal(late.work.status, 'cancelled')
    const lateAppend = await tool.execute({ action: 'append', id: second.work.id, message: '追加' }, exec)
    assert.equal(lateAppend.ok, false)
    await new Promise((resolve) => setTimeout(resolve, 80))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a supervisor note rides the next prompt once and never wakes the bot by itself', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-note-'))
  const { tools, routes, turns, sends } = host(dir, () => 'noted')
  try {
    await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] }),
    })
    await call(routes.get('/api/teamkit/send'), { room: 'supervisor', bot: 'atlas', message: 'activate' })
    const tool = tools.get('supervisor')
    const exec = { agent: { session: { id: 'child-atlas' } } }
    const before = turns.length + sends.length
    const noted = await tool.execute({ action: 'note', room: 'research', bot: 'chief', message: '下次先看缓存命中率' }, exec)
    assert.equal(noted.ok, true, JSON.stringify(noted))
    assert.equal(noted.silent, true)
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(turns.length + sends.length, before, 'a note must not start a turn')
    await call(routes.get('/api/teamkit/send'), { room: 'research', bot: 'chief', message: '继续' })
    const start = Date.now()
    let firstPrompt = ''
    while (Date.now() - start < 4000) {
      firstPrompt = [...turns, ...sends].filter((row) => row.name === 'chief').at(-1)?.prompt || ''
      if (/SILENT NOTES/.test(firstPrompt)) break
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.match(firstPrompt, /SILENT NOTES/)
    assert.match(firstPrompt, /下次先看缓存命中率/)
    await call(routes.get('/api/teamkit/send'), { room: 'research', bot: 'chief', message: '再来一次' })
    const secondStart = Date.now()
    let secondPrompt = ''
    let seen = 0
    while (Date.now() - secondStart < 4000) {
      const rows = [...turns, ...sends].filter((row) => row.name === 'chief')
      if (rows.length > seen) {
        seen = rows.length
        secondPrompt = rows.at(-1).prompt
        if (secondPrompt && !/SILENT NOTES/.test(secondPrompt)) break
      }
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.ok(secondPrompt, 'the second turn ran')
    assert.doesNotMatch(secondPrompt, /SILENT NOTES/, 'a consumed note is not injected twice')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('live reasoning/text deltas reach the work row and tool timing is exposed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-live-chunk-'))
  let hostRef
  hostRef = host(dir, async ({ name, childId }) => {
    if (name === 'chief') {
      hostRef.fire('session/event', { id: childId }, {
        type: 'assistant/live-chunk',
        data: { chunk: { type: 'reasoning-delta', text: '我先读取配置文件。\n然后检查结果。' + ('细节'.repeat(150) + '\n').repeat(10) + '结束标记' } },
      })
      hostRef.fire('session/event', { id: childId }, {
        type: 'tool/call',
        data: { name: 'read', arguments: { path: '/tmp/x' }, callId: 'c1' },
      })
      await new Promise((resolve) => setTimeout(resolve, 30))
      hostRef.fire('session/event', { id: childId }, {
        type: 'tool/result',
        data: { message: { toolCallId: 'c1', content: [{ type: 'text', text: 'ok' }] } },
      })
      hostRef.fire('session/event', { id: childId }, {
        type: 'assistant/live-chunk',
        data: { chunk: { type: 'text-delta', text: '正在输出结果' } },
      })
      await new Promise((resolve) => setTimeout(resolve, 180))
    }
    return '完成'
  })
  const { routes, fire } = hostRef
  try {
    await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] }),
    })
    const sending = call(routes.get('/api/teamkit/send'), { room: 'research', bot: 'chief', message: '读取配置' })
    let mid = null
    for (let i = 0; i < 50; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      const snapshot = await get(routes.get('/api/teamkit/work'), '?room=research')
      mid = (snapshot.body.work || []).find((row) => row.bot === 'chief') || null
      if (mid && /正在输出结果/.test(mid.preview || '')) break
    }
    const sent = await sending
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    assert.ok(mid, 'the live row is visible while the turn runs')
    assert.match(mid.thought, /结束标记/)
    assert.ok(mid.thought.includes('\n'), 'reasoning keeps its line breaks')
    assert.ok(mid.thought.length > 180, 'the live thought window is longer than one line')
    assert.ok(mid.thoughtChars > mid.thought.length, 'the wire carries only a bounded body')
    assert.ok(mid.rev > 0, 'every live update carries a revision')
    assert.match(mid.preview, /正在输出结果/)
    assert.equal(mid.stage, 'reply')
    assert.ok(mid.lastToolAt > 0)
    assert.ok(mid.lastToolDoneAt > 0)
    assert.equal(mid.steps.length, 1)
    assert.equal(mid.thoughtRaw, undefined, 'stream buffers never cross the wire')
    assert.equal(mid.textRaw, undefined)
    const finalRow = await get(routes.get('/api/teamkit/work'), '?room=research')
    const done = (finalRow.body.work || []).find((row) => row.bot === 'chief')
    assert.ok(done, 'the finished row is kept for the panel')
    assert.equal(typeof done.preview, 'string')
    assert.equal(fire instanceof Function, true)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
