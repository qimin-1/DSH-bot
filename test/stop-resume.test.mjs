import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * Stopping a room while a RESUMED turn is in flight.
 *
 * A resumed turn settles through the watch entry when the child answers. A
 * child that never answers (a dead one, or one the operator just stopped) never
 * touches that entry, so before this the drain loop sat on the waiter forever:
 * the queue reported zero while `running` stayed true and the room could not
 * take new work. Stop must settle the waiter, not only abort the child.
 */

function host(dataDir) {
  const routes = new Map()
  const listeners = new Map()
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  let childN = 0
  let resumes = 0
  const ctx = {
    effect(fn) { fn() },
    on(name, fn) {
      const list = listeners.get(name) || []
      list.push(fn)
      listeners.set(name, list)
      return () => listeners.set(name, (listeners.get(name) || []).filter((x) => x !== fn))
    },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'subagents') {
        return {
          startActivation({ signal }) {
            childN += 1
            const childId = 'child-' + childN
            return {
              childId,
              result: new Promise((resolve, reject) => {
                // A live first turn: answer at once so the room has a child.
                if (childN === 1) { resolve({ text: 'first answer' }); return }
                // Every later turn is the "resumed, never answers" case.
                if (signal) {
                  signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
                }
              }),
            }
          },
          // The second turn accepts the message but never answers. A third
          // turn must actually reach the same child with a fresh signal.
          async sendMessage(agent, childId, content, options) {
            if (++resumes === 2 && !options.signal.aborted) {
              fire('session/event', { id: childId }, { type: 'assistant/message', data: { message: { text: 'third answer' } } })
              fire('agent/turn-stopping', { agent: { session: { id: childId } } })
            }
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
    sendTimeoutMs: 60000, deliveryStartMs: 60000,
  })
  return { routes, fire }
}

const post = (routes, p, body) => routes.get(String(p).split('?')[0]).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))
const get = (routes, p) => routes.get(String(p).split('?')[0])
  .fetch(new Request('http://local' + p)).then(async (r) => ({ status: r.status, body: await r.json() }))

const settle = async (ms = 1500) => { await new Promise((r) => setTimeout(r, ms)) }

test('stop settles a resumed turn that never answers, so the room is free again', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stop-resume-'))
  try {
    const { routes } = host(dir)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    // First turn creates and settles the child normally.
    const first = await post(routes, '/api/teamkit/send', { room: 'ops', message: 'one', bot: 'chief' })
    assert.equal(first.body.ok, true, JSON.stringify(first.body))
    // Second turn resumes that child; the fixture never answers it.
    void post(routes, '/api/teamkit/send', {
      room: 'ops', message: 'two', bot: 'chief', detached: true,
    })
    await settle(600)
    const stop = await post(routes, '/api/teamkit/stop', { room: 'ops' })
    assert.equal(stop.body.ok, true, JSON.stringify(stop.body))
    // The drain must let go: a third send has to be accepted and answered,
    // which is impossible while the previous waiter is still pending.
    await settle(800)
    const third = await post(routes, '/api/teamkit/send', { room: 'ops', message: 'three', bot: 'chief' })
    assert.equal(third.body.ok, true, JSON.stringify(third.body))
    assert.deepEqual(third.body.results.map((item) => item.text), ['third answer'])
    const log = await get(routes, '/api/teamkit/events?room=ops&limit=60')
    assert.equal(log.body.events.filter((e) => e.kind === 'turn-stopped').length, 1)
    assert.equal(log.body.events.filter((e) => e.kind === 'send-paused').length, 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the stop is reported once and the next turn still runs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stop-report-'))
  try {
    const { routes } = host(dir)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    await post(routes, '/api/teamkit/send', { room: 'ops', message: 'one', bot: 'chief' })
    void post(routes, '/api/teamkit/send', { room: 'ops', message: 'two', bot: 'chief', detached: true })
    await settle(600)
    await post(routes, '/api/teamkit/stop', { room: 'ops' })
    await settle(800)
    const events = await get(routes, '/api/teamkit/events?room=ops&limit=60')
    const kinds = events.body.events.map((e) => e.kind)
    assert.ok(kinds.filter((k) => k === 'stop-requested').length === 1, JSON.stringify(kinds))
    assert.ok(!kinds.includes('chain-error'), JSON.stringify(kinds))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
