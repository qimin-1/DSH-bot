import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * A resumed delivery must either get through or be replaced, and it must
 * never pin the room.
 *
 * The live failure had two shapes, both costing the room its whole turn
 * budget (an hour):
 *
 *   - the host acknowledged a delivery only after its turn was over, so the
 *     plugin waited on a promise that never settled;
 *   - a delivery went in while the previous turn on that child was still
 *     closing, and the host acknowledged it late or never.
 *
 * A delivery that is given up on can still be acknowledged late. The message
 * then opens a turn in a child no room runs any more; that turn is refused
 * before it reaches a provider.
 */

function host(dataDir, { deliveryStartMs = 400, sendTimeoutMs = 3000, onDeliver, endFirstTurn = 'auto', endDelayMs = 0 } = {}) {
  const routes = new Map()
  // [ { type, fn } ]: every listener the plugin registers on this host.
  const listeners = []
  const activations = []
  const deliveries = []
  const timeline = []
  let childN = 0
  let firstEnd = null
  const fire = (type, ...args) => { for (const l of listeners) if (l.type === type) l.fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  const ctx = {
    effect(fn) { const d = fn(); return () => { if (typeof d === 'function') d() } },
    on(type, fn) { listeners.push({ type, fn }); return () => {} },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'subagents') {
        return {
          startActivation({ name }) {
            childN += 1
            const childId = 'child-' + childN
            activations.push({ name, childId })
            const result = (async () => {
              await new Promise((r) => setTimeout(r, 10))
              // The turn opens after the plugin registered this child.
              fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
              fire('session/event', { id: childId }, {
                type: 'assistant/message',
                data: { message: { role: 'assistant', content: [{ type: 'text', text: 'done from ' + childId }] } },
              })
              fire('agent/turn-stopping', { agent: { session: { id: childId } } })
              // The host publishes `turn/end` after `agent/turn-stopping`.
              if (endFirstTurn === 'auto') fire('session/event', { id: childId }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
              else if (endFirstTurn === 'held') firstEnd = () => fire('session/event', { id: childId }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
              else if (endFirstTurn === 'late') setTimeout(() => fire('session/event', { id: childId }, { type: 'turn/end', data: {} }), endDelayMs)
              return { text: 'done from ' + childId }
            })()
            return { childId, result }
          },
          // `onDeliver(childId, content)` decides what the host does with a
          // resumed delivery: resolve at once, never, or late.
          sendMessage(agent, childId, content) {
            deliveries.push(childId)
            timeline.push({ at: Date.now(), what: 'deliver', childId })
            return onDeliver ? onDeliver(childId, content, fire) : Promise.resolve({ ok: true })
          },
        }
      }
      return undefined
    },
    tools: { register() {} },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, {
    dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled: false, hookSecret: '',
    sendTimeoutMs, deliveryStartMs,
  })
  const streamHooks = listeners.filter((l) => l.type === 'llm/stream').map((l) => l.fn)
  return {
    routes, activations, deliveries, timeline, streamHooks,
    endTurn: () => { timeline.push({ at: Date.now(), what: 'turn-end' }); if (firstEnd) firstEnd() },
  }
}

const post = (routes, p, body) => routes.get(String(p).split('?')[0]).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))
const get = (routes, p) => routes.get(String(p).split('?')[0])
  .fetch(new Request('http://local' + p)).then(async (r) => ({ status: r.status, body: await r.json() }))
const kinds = async (routes, room = 'ops') => (await get(routes, '/api/teamkit/events?room=' + room + '&limit=100')).body.events.map((e) => e.kind)
const ROOM = JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] })

test('a delivery the host never acknowledges is replaced within the delivery window, not the turn budget', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stall-ack-'))
  try {
    // The host accepts the call and never settles it: the shape of a delivery
    // that arrives while the child's activation is closing.
    const { routes, activations } = host(dir, { onDeliver: () => new Promise(() => {}) })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    const first = await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'first' })
    assert.equal(first.body.ok, true, JSON.stringify(first.body))
    const started = Date.now()
    const second = await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'second' })
    const took = Date.now() - started
    assert.equal(second.body.ok, true, JSON.stringify(second.body))
    assert.ok(took < 2500, 'the stalled delivery cost ' + took + 'ms; the turn budget is 3000ms')
    assert.equal(activations.length, 2, 'a fresh activation replaced the child: ' + JSON.stringify(activations))
    const lost = (await get(routes, '/api/teamkit/events?room=ops&limit=100')).body.events
      .find((e) => e.kind === 'resume-not-started')
    assert.ok(lost, 'the lost delivery is on record')
    assert.equal(lost.detail.accepted, false, 'it never got its acknowledgement')
    assert.equal((await get(routes, '/api/teamkit/work?room=ops')).body.meta.running, false)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a resumed delivery waits for the previous turn on that child to be over', async () => {
  for (const mode of ['held', 'late']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stall-settle-'))
    try {
      // The first turn stops (the plugin has its reply) but `turn/end` comes
      // later: at once in a real host, here when the test says so or after a
      // delay.
      let resumeReply = null
      const { routes, deliveries, timeline, endTurn } = host(dir, {
        endFirstTurn: mode, endDelayMs: 350,
        onDeliver: (childId, content, fire) => {
          setTimeout(() => {
            fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
            fire('session/event', { id: childId }, {
              type: 'assistant/message',
              data: { message: { role: 'assistant', content: [{ type: 'text', text: 'resumed ' + childId }] } },
            })
            fire('agent/turn-stopping', { agent: { session: { id: childId } } })
            fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
            if (resumeReply) resumeReply()
          }, 10)
          return Promise.resolve({ ok: true })
        },
      })
      await post(routes, '/api/teamkit/import', { template: ROOM })
      await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'first' })
      const second = post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'second' })
      const replied = new Promise((resolve) => { resumeReply = resolve })
      await new Promise((resolve) => setTimeout(resolve, 150))
      // 'held': the previous turn is still open, so nothing has gone out yet.
      // 'late': `turn/end` arrives at 350ms, after this 150ms checkpoint.
      assert.equal(deliveries.length, 0, mode + ': no delivery while the previous turn is open')
      if (mode === 'held') {
        endTurn()
      } else {
        // The late `turn/end` is fired by the fake itself.
      }
      await replied
      const result = await second
      assert.equal(result.body.ok, true, JSON.stringify(result.body))
      const endAt = timeline.find((t) => t.what === 'turn-end')
      const deliverAt = timeline.find((t) => t.what === 'deliver')
      if (mode === 'held') {
        assert.ok(endAt.at <= deliverAt.at, 'the delivery went out before the previous turn ended')
        assert.ok(deliverAt.at - endAt.at < 200, 'and without a further pause')
      } else {
        assert.equal(endAt, undefined, 'the fake ends the turn on its own timer in this mode')
        assert.ok(deliverAt, 'the delivery went out once the turn ended')
      }
      const eventKinds = await kinds(routes)
      assert.ok(!eventKinds.includes('resume-not-started'), 'a healthy delivery is not reported lost: ' + eventKinds.join(','))
      assert.equal((await get(routes, '/api/teamkit/events?room=ops&limit=100')).body.events.filter((e) => e.kind === 'send').length, 2)
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
})

test('a healthy resume whose turn opens in time is not replaced', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stall-live-'))
  try {
    const { routes, activations } = host(dir, {
      onDeliver: (childId, content, fire) => {
        setTimeout(() => {
          fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
          fire('session/event', { id: childId }, {
            type: 'assistant/message',
            data: { message: { role: 'assistant', content: [{ type: 'text', text: 'resumed ' + childId }] } },
          })
          fire('agent/turn-stopping', { agent: { session: { id: childId } } })
          fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
        }, 10)
        return Promise.resolve({ ok: true })
      },
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'first' })
    const second = await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'second' })
    assert.equal(second.body.ok, true, JSON.stringify(second.body))
    assert.equal(activations.length, 1, JSON.stringify(activations))
    assert.ok(!(await kinds(routes)).includes('resume-not-started'))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a delivery given up for lost leaves no turn behind that costs a model call', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stall-ghost-'))
  try {
    let acknowledge = null
    const { routes, activations, streamHooks } = host(dir, {
      // The host sits on the delivery until the test lets it through.
      onDeliver: () => new Promise((resolve) => { acknowledge = () => resolve({ ok: true }) }),
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'first' })
    const oldChild = 'child-1'
    const second = await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'second' })
    assert.equal(second.body.ok, true, JSON.stringify(second.body))
    assert.equal(activations.length, 2, 'the replacement child is in place')
    assert.ok(acknowledge, 'the old child still holds the delivery')
    assert.ok(streamHooks.length >= 1, 'the plugin watches model streams')
    const hook = streamHooks[0]
    // The host acknowledges at last and the old child opens a turn.
    acknowledge()
    let asked = 0
    const next = () => { asked += 1; return (async function* provider() { yield { type: 'text-delta', text: 'ghost' } })() }
    const refused = hook({ sessionId: oldChild, messages: [{ role: 'user', content: 'second' }] }, next)
    await assert.rejects(async () => { for await (const chunk of refused) void chunk }, /replaced after a lost delivery/)
    assert.equal(asked, 0, 'the provider was never asked')
    // The replacement child is awaited like any other turn.
    const replacement = activations[1].childId
    let passed = 0
    const allowed = hook({ sessionId: replacement, messages: [{ role: 'user', content: 'third' }] }, () => { passed += 1; return (async function* provider() { yield { type: 'text-delta', text: 'ok' } })() })
    for await (const chunk of allowed) void chunk
    assert.equal(passed, 1, 'a bound child is not refused')
    // Auxiliary calls are never refused.
    let auxiliary = 0
    const aux = hook({ sessionId: oldChild, purpose: 'title', messages: [] }, () => { auxiliary += 1; return (async function* provider() { yield { type: 'text-delta', text: 'title' } })() })
    for await (const chunk of aux) void chunk
    assert.equal(auxiliary, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a child that answers without publishing a turn start is not replaced', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stall-nostart-'))
  try {
    /* Live case, room `supervisor` on 2026-12-13: the resumed child replied
       at 15.8 s, but no `turn/start` had been published for that turn, so at
       20 s the watchdog declared the delivery lost, replaced the child and
       asked the identical question a second time. Any sign of work counts. */
    const answered = []
    const { routes, activations } = host(dir, {
      deliveryStartMs: 900,
      onDeliver: (childId, content, fire) => {
        // An answer with no `turn/start` at all.
        setTimeout(() => {
          fire('session/event', { id: childId }, {
            type: 'assistant/message',
            data: { message: { role: 'assistant', content: [{ type: 'text', text: 'answered without a turn start' }] } },
          })
          fire('agent/turn-stopping', { agent: { session: { id: childId } } })
          fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
          answered.push(childId)
        }, 20)
        return Promise.resolve({ ok: true })
      },
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'first' })
    const second = await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'second' })
    assert.equal(second.body.ok, true, JSON.stringify(second.body))
    // Wait past the delivery window: a wrong verdict would fire here.
    await new Promise((resolve) => setTimeout(resolve, 1400))
    const kinds = (await get(routes, '/api/teamkit/events?room=ops&limit=100')).body.events.map((e) => e.kind)
    assert.ok(!kinds.includes('resume-not-started'), 'the answered delivery is not reported lost: ' + kinds.join(','))
    assert.equal(activations.length, 1, 'no replacement child: ' + JSON.stringify(activations))
    assert.equal(answered.length, 1, 'the one delivery was answered')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a delivery whose child reports a turn start is never declared lost', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stall-alias-'))
  try {
    /* The watchdog decides from the entry it closed over; the session
       listener sets `started` on the entry stored in the map. A spread copy
       inside watchTurn made those two different objects, so a delivery that
       had clearly started was still declared lost when its window closed and
       the same question went to a fresh child (room `supervisor`,
       2026-12-13, four times). */
    const { routes, activations } = host(dir, {
      deliveryStartMs: 500,
      onDeliver: (childId, content, fire) => {
        // A turn opens at once; the answer never arrives, so only the
        // watchdog could ever call this delivery lost.
        setTimeout(() => fire('session/event', { id: childId }, { type: 'turn/start', data: { turn: 2 } }), 20)
        return new Promise(() => {})
      },
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'first' })
    // Fire the second send without awaiting it: its delivery never settles.
    void post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'second', detached: true })
    // Past the 500 ms window: a wrong verdict would land here.
    await new Promise((resolve) => setTimeout(resolve, 800))
    const kinds = (await get(routes, '/api/teamkit/events?room=ops&limit=100')).body.events.map((e) => e.kind)
    assert.ok(!kinds.includes('resume-not-started'), 'a child that opened a turn is not declared lost: ' + kinds.join(','))
    assert.equal(activations.length, 1, 'no replacement child: ' + JSON.stringify(activations))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
