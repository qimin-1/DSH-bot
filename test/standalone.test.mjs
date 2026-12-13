import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient } from './_client-build.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply, botPrompt } from '../lib/index.js'
import { RoomStore } from '../lib/store.js'
import { parseTemplate } from '../lib/template.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tk-solo-'))
const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8')

function standaloneTemplate(overrides = {}) {
  return JSON.stringify({
    name: 'solo-writer',
    title: '写手',
    lead: 'solo-writer',
    responder: 'lead',
    relayDepth: 0,
    bots: [{ name: 'solo-writer', label: '写手', persona: 'You write concise copy.' }],
    standalone: true,
    ...overrides,
  })
}

function host(dataDir, onTurn) {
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
      if (name === 'agentTeams') return { setEnabled: async () => {}, listTasks: () => [], createTask: async () => ({ id: 't1' }) }
      if (name === 'subagents') {
        return {
          startActivation({ name, prompt }) {
            const childId = 'child-' + name
            turns.push({ name: String(name), prompt: String(prompt && prompt[0] && prompt[0].text || '') })
            return {
              childId,
              result: (async () => {
                await new Promise((resolve) => setImmediate(resolve))
                return { text: onTurn ? await onTurn({ name, childId }) : 'ok' }
              })(),
            }
          },
          async sendMessage(_sender, childId) {
            const value = onTurn ? await onTurn({ name: String(childId).replace(/^child-/, ''), childId }) : 'ok'
            setImmediate(() => {
              fire('session/event', { id: childId }, {
                type: 'assistant/message', data: { message: { content: [{ type: 'text', text: value }] } },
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
  return { tools, routes, turns }
}

async function call(route, body, method = 'POST') {
  const request = new Request('http://local' + route.path, method === 'GET'
    ? { method: 'GET' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

async function get(route, query = '') {
  const response = await route.fetch(new Request('http://local' + route.path + query, { method: 'GET' }))
  return { status: response.status, body: await response.json() }
}

test('a standalone bot is one bot with no injected chief and no room semantics', () => {
  const dir = tmp()
  try {
    const parsed = parseTemplate(standaloneTemplate())
    assert.equal(parsed.ok, true, parsed.error)
    assert.equal(parsed.room.standalone, true)
    const store = new RoomStore({ dataDir: dir })
    const room = store.upsert(parsed.room)
    assert.equal(room.standalone, true)
    assert.equal(room.lead, 'solo-writer')
    assert.deepEqual(room.bots.map((b) => b.name), ['solo-writer'])
    assert.equal(room.title, '写手')
    assert.equal(store.list().length, 0)
    assert.equal(store.listWithSuper().filter((r) => r.standalone).length, 0)
    assert.equal(store.listStandalone().length, 1)
    assert.equal(store.stats().rooms, 0)
    assert.equal(store.stats().bots, 1)
    assert.equal(store.stats().standaloneBots, 1)
    assert.equal(store.addBots(room.id, [{ name: 'other', persona: 'Other.' }]).ok, false)
    assert.equal(store.removeBot(room.id, 'solo-writer').ok, false)
    assert.equal(store.setLead(room.id, 'solo-writer').ok, false)
    assert.equal(store.updateRoom(room.id, { title: 'x' }).ok, false)
    // Reload keeps exactly one bot; no chief is injected on the way back.
    const again = new RoomStore({ dataDir: dir })
    const saved = again.listStandalone()[0]
    assert.deepEqual(saved.bots.map((b) => b.name), ['solo-writer'])
    assert.equal(saved.lead, 'solo-writer')
    // A same-name room import cannot convert it into a room.
    const attempted = again.upsert({ name: 'solo-writer', bots: [{ name: 'chief', persona: 'x' }] })
    assert.equal(attempted.standalone, true)
    assert.deepEqual(attempted.bots.map((b) => b.name), ['solo-writer'])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('standalone template rejects zero or multiple bots', () => {
  assert.equal(parseTemplate(standaloneTemplate({ bots: [] })).ok, false)
  assert.equal(parseTemplate(standaloneTemplate({
    bots: [
      { name: 'a-bot', persona: 'A.' },
      { name: 'b-bot', persona: 'B.' },
    ],
  })).ok, false)
})

test('standalone prompt has no team protocol while a room turn keeps it', () => {
  const solo = botPrompt(
    { name: 'solo-writer', standalone: true, lead: 'solo-writer', bots: [{ name: 'solo-writer' }] },
    'You write concise copy.', 'hello', null, { bot: 'solo-writer', memory: 'LONG-TERM MEMORY' },
  )
  assert.match(solo, /You write concise copy/)
  assert.match(solo, /hello/)
  assert.match(solo, /LONG-TERM MEMORY/)
  assert.doesNotMatch(solo, /TEAM PROTOCOL/)
  const room = botPrompt(
    { name: 'research', lead: 'chief', bots: [{ name: 'chief' }, { name: 'scout' }] },
    'Coordinate.', 'hello', null, { bot: 'chief' },
  )
  assert.match(room, /TEAM PROTOCOL/)
})

test('standalone HTTP route creates, lists, chats and removes only its own bot', async () => {
  const dir = tmp()
  const { routes, turns } = host(dir, () => 'SOLO-REPLY-OK')
  try {
    const empty = await get(routes.get('/api/teamkit/standalone'))
    assert.equal(empty.body.ok, true)
    assert.deepEqual(empty.body.bots, [])
    const created = await call(routes.get('/api/teamkit/standalone'), {
      name: 'solo-writer', label: '写手', persona: 'You write concise copy.',
    })
    assert.equal(created.status, 200, JSON.stringify(created.body))
    assert.equal(created.body.room.standalone, true)
    assert.equal(created.body.room.lead, 'solo-writer')
    assert.deepEqual(created.body.room.bots.map((b) => b.name), ['solo-writer'])
    const listed = await get(routes.get('/api/teamkit/standalone'))
    assert.equal(listed.body.bots.length, 1)
    const rooms = await get(routes.get('/api/teamkit/rooms'), '?includeSuper=1')
    assert.equal(rooms.body.rooms.some((r) => r.standalone === true), false)
    const sent = await call(routes.get('/api/teamkit/send'), { room: 'solo-writer', message: 'hello solo' })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    assert.deepEqual(sent.body.bots, ['solo-writer'])
    const turn = turns.find((x) => x.name === 'solo-writer')
    assert.ok(turn)
    assert.match(turn.prompt, /You write concise copy/)
    assert.match(turn.prompt, /hello solo/)
    assert.doesNotMatch(turn.prompt, /TEAM PROTOCOL/)
    const member = await call(routes.get('/api/teamkit/member'), { room: 'solo-writer', bot: 'solo-writer', op: 'duplicate' })
    assert.equal(member.status, 400)
    const roomWrite = await call(routes.get('/api/teamkit/room'), { room: 'solo-writer', title: 'x' })
    assert.equal(roomWrite.status, 400)
    const removed = await call(routes.get('/api/teamkit/remove'), { room: 'solo-writer', confirm: true })
    assert.equal(removed.body.ok, true)
    assert.deepEqual((await get(routes.get('/api/teamkit/standalone'))).body.bots, [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a standalone turn is denied the teamkit tool', async () => {
  const dir = tmp()
  let tools = null
  let guardResult = null
  const h = host(dir, async ({ name }) => {
    if (name === 'solo-writer' && tools) {
      guardResult = await tools.get('teamkit').execute(
        { action: 'list' },
        { agent: { session: { id: 'child-solo-writer' } } },
      )
    }
    return 'ok'
  })
  const { routes } = h
  tools = h.tools
  try {
    const created = await call(routes.get('/api/teamkit/standalone'), {
      name: 'solo-writer', label: '写手', persona: 'You write concise copy.',
    })
    assert.equal(created.status, 200, JSON.stringify(created.body))
    const sent = await call(routes.get('/api/teamkit/send'), { room: 'solo-writer', message: 'hello' })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    assert.ok(guardResult, 'teamkit was not called')
    assert.equal(guardResult.ok, false)
    assert.match(guardResult.error, /独立 Bot/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('standalone client and host contracts stay wired', () => {
  const client = productClient()
  const index = read('lib/index.js')
  assert.match(client, /API \+ '\/standalone'/)
  assert.match(client, /h\('span', null, '独立 Bot'\)/)
  assert.match(client, /新建独立 Bot/)
  assert.match(client, /const createSolo = async/)
  assert.match(client, /room\.standalone === true/)
  assert.match(client, /tk-targetStatic/)
  assert.match(index, /path: '\/api\/teamkit\/standalone'/)
  assert.match(index, /独立 Bot 只有一对一对话，不使用团队协作工具/)
  assert.match(index, /const standaloneWriteDenied/)
})