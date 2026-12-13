import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'
import { bindDeliveryToCaller } from '../lib/turn-guard.js'

/**
 * A room's root session holds the room's members and holds no conversation of
 * its own. Nothing in teamkit asks it for a turn.
 *
 * The host did. A member woken from disk is materialised without a delivery
 * route and takes the default one: when it settles, the host sends its parent
 * a "Background subagent … finished" message, and the parent runs a turn of
 * its own. Every turn a room root session ever ran was such a wake-up. They
 * were full agent turns, shell commands included, and nobody was watching.
 *
 * A resumed member is now bound to the room, so the host sends no wake-up.
 * Should one be sent anyway, the turn is refused before a model is asked.
 */

const ROOM = JSON.stringify({
  name: 'squad',
  bots: [
    { name: 'chief', persona: 'Coordinate.' },
    { name: 'a1', persona: 'One.' },
  ],
})
const ROOT = 'teamkit-squad'
const REFUSED = /room root session holds its members/

/**
 * Fake DSH host with the settlement rule of the real one, read from the
 * host's own subagent module: an activation materialised without a route is
 * `parent`; when it settles, a route other than `caller` notifies the parent.
 * The plugin's own child ids come from `startActivation`.
 *
 * `manager: false` gives a host that keeps its activations somewhere else
 * than where the plugin looks.
 */
function host(dataDir, { manager = true, resumeDelayMs = 10, onLive, streamHooks = null } = {}) {
  const routes = new Map()
  const tools = new Map()
  const listeners = []
  const resident = new Map()
  const activations = []
  // What the host would have sent to a parent session.
  const notices = []
  let turn = 0
  const fire = (type, ...args) => { for (const l of listeners) if (l.type === type) l.fn(...args) }
  const rootId = (room) => 'teamkit-' + room
  // The root agent of each room answers with that room's own root id.
  const rootAgent = (id) => ({ session: { id }, options: { provider: 'vendor', model: 'm' } })
  // One child turn on the session stream, closed the way the host closes it.
  const runTurn = (childId, text) => {
    fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
    fire('session/event', { id: childId }, {
      type: 'assistant/message',
      data: { message: { role: 'assistant', content: [{ type: 'text', text }] } },
    })
    fire('agent/turn-stopping', { agent: { session: { id: childId } } })
    fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
    // The host's `notifySettlement`: the route is read now, at settlement.
    const activation = resident.get(childId)
    if (activation && activation.accepted && activation.delivery !== 'caller') notices.push(childId)
  }
  const ctx = {
    effect(fn) { const d = fn(); return () => { if (typeof d === 'function') d() } },
    on(type, fn) { listeners.push({ type, fn }); return () => {} },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async (id) => ({ agent: rootAgent(String(id)) }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'subagents') {
        const subagents = {
          startActivation({ name, delivery }) {
            turn += 1
            const childId = 'child-' + name + '-' + turn
            activations.push({ name, childId, delivery })
            resident.set(childId, { childId, kind: 'local', delivery, accepted: true })
            return {
              childId,
              result: (async () => {
                // One macrotask later the member is the room's live work.
                await new Promise((resolve) => setTimeout(resolve, resumeDelayMs))
                if (onLive) await onLive({ childId })
                runTurn(childId, 'fresh ' + childId)
                return { text: 'fresh ' + childId }
              })(),
            }
          },
          // A resumed delivery: the host materialises the child from disk
          // with the default route, admits the message, then accepts it.
          async sendMessage(agent, childId, content, options) {
            assert.equal(options.delivery, 'queue', 'the inbox destination is not the settlement route')
            resident.set(childId, { childId, kind: 'local', delivery: 'parent', accepted: false })
            setTimeout(() => {
              resident.get(childId).accepted = true
              runTurn(childId, 'resumed ' + childId)
            }, resumeDelayMs)
            return { ok: true }
          },
          // The host's answer: a root is `lead`; only a child session has a creator.
          namesOf: (agent) => (/^child-/.test(String(agent.session.id)) ? { self: 'member', parent: 'lead' } : { self: 'lead' }),
        }
        if (manager) subagents.requireManager = () => ({ resident })
        return subagents
      }
      return undefined
    },
    tools: { register(tool) { tools.set(tool.name, tool) } },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, {
    dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled: false, hookSecret: '',
    sendTimeoutMs: 20000, deliveryStartMs: 60000,
  })
  const hooks = listeners.filter((l) => l.type === 'llm/stream').map((l) => l.fn)
  if (streamHooks) streamHooks.push(...hooks)
  return {
    routes, tools, activations, notices, resident,
    streamHooks: hooks,
  }
}

const post = (routes, p, body) => routes.get(String(p).split('?')[0]).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))
const get = (routes, p) => routes.get(String(p).split('?')[0]).fetch(new Request('http://local' + p))
  .then(async (r) => ({ status: r.status, body: await r.json() }))
const replyText = (body) => (body.results && body.results[0] ? body.results[0].text : body.text)
const events = async (routes, room = 'squad') => (await get(routes, '/api/teamkit/events?room=' + room + '&limit=100')).body.events

/** Run one model stream through the plugin's hook and say whether the provider was asked. */
async function stream(hook, options) {
  let asked = 0
  const out = hook(options, () => { asked += 1; return (async function* provider() { yield { type: 'text-delta', text: 'ok' } })() })
  let failure = null
  try { for await (const chunk of out) void chunk } catch (e) { failure = e }
  return { asked, failure }
}

test('bindDeliveryToCaller: a resumed child is bound, anything else is left alone', () => {
  const residentOf = (entries) => {
    const resident = new Map(Object.entries(entries))
    return { requireManager: () => ({ resident }) }
  }
  // What the host materialises for a child woken from disk.
  const parent = { childId: 'c-1', kind: 'local', delivery: 'parent', accepted: true }
  assert.equal(bindDeliveryToCaller(residentOf({ 'c-1': parent }), 'c-1'), true)
  assert.equal(parent.delivery, 'caller')
  // A fresh activation is already bound; binding it again changes nothing.
  const fresh = { childId: 'c-2', kind: 'local', delivery: 'caller' }
  assert.equal(bindDeliveryToCaller(residentOf({ 'c-2': fresh }), 'c-2'), true)
  assert.equal(fresh.delivery, 'caller')
  // Not a local child: left as the host has it, and reported as not bound.
  const external = { childId: 'c-3', kind: 'external', delivery: 'parent' }
  assert.equal(bindDeliveryToCaller(residentOf({ 'c-3': external }), 'c-3'), false)
  assert.equal(external.delivery, 'parent')
  // The host keeps its activations elsewhere, or has no manager at all.
  assert.equal(bindDeliveryToCaller({ requireManager: () => ({}) }, 'c-1'), false)
  assert.equal(bindDeliveryToCaller({ requireManager: () => { throw new Error('continuable subagents require the agents service') } }, 'c-1'), false)
  assert.equal(bindDeliveryToCaller({}, 'c-1'), false)
  assert.equal(bindDeliveryToCaller(null, 'c-1'), false)
  // No such child, and no child asked for.
  assert.equal(bindDeliveryToCaller(residentOf({ 'c-1': { delivery: 'parent' } }), 'c-9'), false)
  assert.equal(bindDeliveryToCaller(residentOf({ 'c-1': { delivery: 'parent' } }), ''), false)
})

test('a resumed member is bound to its room, so its settlement wakes nobody', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-root-bind-'))
  try {
    const { routes, activations, notices, resident } = host(dir)
    await post(routes, '/api/teamkit/import', { template: ROOM })
    const first = await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'chief', message: 'first' })
    assert.equal(first.body.ok, true, JSON.stringify(first.body))
    // The fresh activation was started on the caller route, as before.
    assert.equal(activations[0].delivery, 'caller')
    assert.equal(notices.length, 0)
    const second = await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'chief', message: 'second' })
    assert.equal(second.body.ok, true, JSON.stringify(second.body))
    assert.match(String(replyText(second.body)), /^resumed /, 'the answer came from the resumed child: ' + JSON.stringify(second.body))
    assert.equal(activations.length, 1, 'no replacement child: ' + JSON.stringify(activations))
    // The host materialised it on the parent route; it settles on the caller
    // route now.
    const activation = resident.get(activations[0].childId)
    assert.equal(activation.delivery, 'caller')
    assert.equal(notices.length, 0, 'no wake-up went to the root session')
    assert.equal((await get(routes, '/api/teamkit/status')).body.rootGuard.unbound, 0)
    assert.ok(!(await events(routes)).some((e) => e.kind === 'resume-unbound'))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a resumed member the plugin could not bind is reported, not passed over', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-root-unbound-'))
  try {
    // The turn still runs and answers; only its route is not the room's.
    const { routes, notices } = host(dir, { manager: false })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'chief', message: 'first' })
    const second = await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'chief', message: 'second' })
    assert.equal(second.body.ok, true, JSON.stringify(second.body))
    assert.equal(notices.length, 1, 'the host did notify the root session for this one')
    const unbound = (await events(routes)).filter((e) => e.kind === 'resume-unbound')
    assert.equal(unbound.length, 1, JSON.stringify(unbound))
    assert.equal(unbound[0].detail.bot, 'chief')
    assert.equal(unbound[0].detail.unbound, 1)
    assert.equal((await get(routes, '/api/teamkit/status')).body.rootGuard.unbound, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a model call for a room root session is refused before a provider is asked', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-root-refuse-'))
  try {
    const { routes, streamHooks } = host(dir)
    await post(routes, '/api/teamkit/import', { template: ROOM })
    assert.ok(streamHooks.length >= 1)
    const hook = streamHooks[0]
    // The wake-up arrives at the root session as an ordinary user message.
    const refused = await stream(hook, {
      sessionId: ROOT,
      messages: [
        { role: 'user', content: 'Background subagent chief finished and will do no further work unless you send it more.' },
      ],
    })
    assert.equal(refused.asked, 0, 'the provider was not asked')
    assert.match(String(refused.failure && refused.failure.message), REFUSED)
    // Every other session streams as before: a member, the operator's own
    // conversation, and a session no room knows.
    for (const sessionId of ['child-chief-1', 'operator-session', '']) {
      const passed = await stream(hook, { sessionId, messages: [{ role: 'user', content: 'hello' }] })
      assert.equal(passed.failure, null, JSON.stringify([sessionId, String(passed.failure)]))
      assert.equal(passed.asked, 1, JSON.stringify(sessionId))
    }
    // Auxiliary work on a root session is not a turn.
    const auxiliary = await stream(hook, { sessionId: ROOT, purpose: 'compaction', messages: [] })
    assert.equal(auxiliary.failure, null)
    assert.equal(auxiliary.asked, 1)
    // Once on record for one wake-up, and counted.
    const refusedEvents = (await events(routes)).filter((e) => e.kind === 'root-turn-refused')
    assert.equal(refusedEvents.length, 1, JSON.stringify(refusedEvents))
    assert.equal(refusedEvents[0].detail.session, ROOT)
    await stream(hook, { sessionId: ROOT, messages: [{ role: 'user', content: 'again' }] })
    assert.equal((await events(routes)).filter((e) => e.kind === 'root-turn-refused').length, 1, 'a repeated refusal is not logged again at once')
    assert.equal((await get(routes, '/api/teamkit/status')).body.rootGuard.refused, 2)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a room root session is not the operator at the tool', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-root-tool-'))
  try {
    const { routes, tools } = host(dir)
    await post(routes, '/api/teamkit/import', { template: ROOM })
    const tool = tools.get('teamkit')
    const root = { agent: { session: { id: ROOT } } }
    // The reads the woken root sessions ran.
    for (const args of [{ action: 'list' }, { action: 'tasks', room: 'squad' }]) {
      const read = await tool.execute(args, root)
      assert.equal(read.ok, false, JSON.stringify(read))
      assert.equal(read.unregistered, true)
      assert.match(read.error, /房间根会话/)
    }
    // What it must never reach: sending as the operator, planting and
    // removing rooms.
    const sent = await tool.execute({ action: 'send', room: 'squad', bot: 'a1', message: 'do this' }, root)
    assert.equal(sent.ok, false, JSON.stringify(sent))
    const planted = await tool.execute({ action: 'import', template: JSON.stringify({ name: 'planted', bots: [{ name: 'x', persona: 'p' }] }) }, root)
    assert.equal(planted.ok, false, JSON.stringify(planted))
    const removed = await tool.execute({ action: 'remove', room: 'squad', confirm: true }, root)
    assert.equal(removed.ok, false, JSON.stringify(removed))
    const listed = await get(routes, '/api/teamkit/rooms?includeSuper=1')
    assert.deepEqual(listed.body.rooms.filter((room) => !room.super).map((room) => room.name), ['squad'])
    assert.equal((await events(routes)).filter((e) => e.kind === 'send' || e.kind === 'chain-start').length, 0, 'nothing was sent')
    // The operator's own conversation keeps the tool, request and response.
    const operator = await tool.execute({ action: 'list' }, { agent: { session: { id: 'operator-session' } } })
    assert.equal(operator.ok, true, JSON.stringify(operator))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the refusal follows the session, not the room: a member in its turn still streams', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-root-live-'))
  try {
    let seen = null
    const streamHooks = []
    const { routes } = host(dir, {
      // Inside the member's own turn, while it is the room's live work.
      onLive: async ({ childId }) => {
        const hook = streamHooks[0]
        const member = await stream(hook, { sessionId: childId, messages: [{ role: 'user', content: 'work' }] })
        const root = await stream(hook, { sessionId: ROOT, messages: [{ role: 'user', content: 'Background subagent a1 finished.' }] })
        seen = { childId, member, root }
      },
      streamHooks,
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    const sent = await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'a1', message: 'go' })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    assert.ok(seen, 'the member ran its turn')
    assert.equal(seen.member.failure, null, 'the member streams: ' + String(seen.member.failure))
    assert.equal(seen.member.asked, 1)
    assert.equal(seen.root.asked, 0, 'the root session of the same room does not')
    assert.match(String(seen.root.failure && seen.root.failure.message), REFUSED)
    assert.equal(replyText(sent.body), 'fresh ' + seen.childId, 'the member answered its turn')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
