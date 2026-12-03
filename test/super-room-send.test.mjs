import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/** Fake DSH host: every turn records one reply per targeted bot. */
function host(dataDir, onTurn) {
  const tools = new Map()
  const routes = new Map()
  const turns = []
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'test', model: 'mock' } }
  const ctx = {
    effect(fn) { fn() },
    on() { return () => {} },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'agentTeams') {
        return { setEnabled: async () => {}, listTasks: () => [], createTask: async () => ({ id: 't1' }) }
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
          async sendMessage() { return { ok: true } },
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
