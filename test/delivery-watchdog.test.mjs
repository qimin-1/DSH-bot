import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * A resume delivery into a child that no longer runs must not stall the room.
 *
 * The live failure: a child session accepted `sendMessage`, never opened a
 * turn, and the room's per-member lock waited out the whole turn budget (an
 * hour), so every later message queued behind it. The host now waits a bounded
 * `deliveryStartMs` for `turn/start` and, when it never comes, forgets the
 * child and starts a fresh activation in the same turn.
 */

function host(dataDir, opts = {}) {
  const routes = new Map()
  const activations = []
  let childN = 0
  const listeners = []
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
            // Answer the turn almost immediately so the test is short.
            const result = (async () => {
              await new Promise((r) => setTimeout(r, 20))
              if (!opts.silentChildren) {
                for (const l of listeners) {
                  if (l.type === 'session/event') {
                    l.fn({ id: childId }, { type: 'turn/start', data: {} })
                    l.fn({ id: childId }, {
                      type: 'assistant/message',
                      data: { message: { role: 'assistant', content: [{ type: 'text', text: 'done from ' + childId }] } },
                    })
                  }
                  // The terminal channel is `agent/turn-stopping` with an Agent
                  // handle, not a session/event: the host resolves the reply
                  // there, so a fixture that only emits turn/end leaves the
                  // waiter pending and the test measures its own bug.
                  if (l.type === 'agent/turn-stopping') l.fn({ agent: { session: { id: childId } } })
                }
              }
              return { text: 'done from ' + childId }
            })()
            return { childId, result }
          },
          // A dead child by default: the delivery is accepted and nothing
          // happens. With `liveResume` the child behaves like a real resumed
          // session — it opens a turn and settles it.
          async sendMessage(agent, childId) {
            if (!opts.liveResume) return { ok: true }
            const fire = (fn) => setTimeout(fn, 30)
            fire(() => {
              for (const l of listeners) {
                if (l.type === 'session/event') {
                  l.fn({ id: childId }, { type: 'turn/start', data: {} })
                  l.fn({ id: childId }, {
                    type: 'assistant/message',
                    data: { message: { role: 'assistant', content: [{ type: 'text', text: 'resumed ' + childId }] } },
                  })
                }
                if (l.type === 'agent/turn-stopping') l.fn({ agent: { session: { id: childId } } })
              }
            })
            return { ok: true }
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
    sendTimeoutMs: opts.sendTimeoutMs || 5000, deliveryStartMs: opts.deliveryStartMs || 600,
  })
  return { routes, activations }
}

const post = (routes, p, body) => routes.get(String(p).split('?')[0]).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))

const get = (routes, p) => routes.get(String(p).split('?')[0])
  .fetch(new Request('http://local' + p)).then(async (r) => ({ status: r.status, body: await r.json() }))

test('a resume into a dead child falls through to a fresh activation', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-dead-'))
  try {
    const { routes, activations } = host(dir, { deliveryStartMs: 600 })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    // First turn creates the child and answers normally.
    const first = await post(routes, '/api/teamkit/send', { room: 'ops', message: 'first', bot: 'chief' })
    assert.equal(first.body.ok, true, JSON.stringify(first.body))
    assert.equal(activations.length, 1)
    // The child is now "dead": the room still holds its childId, and the next
    // resume is accepted but opens no turn.
    const started = Date.now()
    const second = await post(routes, '/api/teamkit/send', { room: 'ops', message: 'second', bot: 'chief' })
    const took = Date.now() - started
    assert.equal(second.body.ok, true, JSON.stringify(second.body))
    // A fresh activation happened instead of waiting out the turn budget.
    assert.equal(activations.length, 2, JSON.stringify(activations))
    assert.ok(took < 4000, 'queued turn took ' + took + 'ms — the dead child stalled the room')
    const events = await get(routes, '/api/teamkit/events?room=ops&limit=60')
    const kinds = events.body.events.map((e) => e.kind)
    assert.ok(kinds.includes('resume-not-started'), JSON.stringify(kinds))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a healthy resumed turn still reports queued and is not replaced', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-live-'))
  try {
    const { routes, activations } = host(dir, { deliveryStartMs: 600, liveResume: true })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    await post(routes, '/api/teamkit/send', { room: 'ops', message: 'first', bot: 'chief' })
    assert.equal(activations.length, 1)
    const second = await post(routes, '/api/teamkit/send', { room: 'ops', message: 'second', bot: 'chief' })
    assert.equal(second.body.ok, true, JSON.stringify(second.body))
    // The host did not invent a second activation for a child that answered,
    // and it did not report the resume as lost.
    assert.equal(activations.length, 1, JSON.stringify(activations))
    const events = await get(routes, '/api/teamkit/events?room=ops&limit=60')
    const kinds = events.body.events.map((e) => e.kind)
    assert.ok(!kinds.includes('resume-not-started'), JSON.stringify(kinds))
    assert.ok(kinds.includes('reply'), JSON.stringify(kinds))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
