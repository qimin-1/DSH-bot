import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * The push channel. The panel polls `/work` every 300 ms with no visibility
 * check today; a stream must deliver the same rows immediately, must survive a
 * slow reader, and must clean up when the client goes away.
 */

function host(dataDir) {
  const routes = new Map()
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  const ctx = {
    effect(fn) { fn() },
    on() { return () => {} },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'subagents') {
        return {
          startActivation({ name }) {
            const childId = 'child-' + name
            return {
              childId,
              result: (async () => {
                await new Promise((resolve) => setTimeout(resolve, 30))
                return { text: 'ok' }
              })(),
            }
          },
          async sendMessage() { return { ok: true } },
        }
      }
      return undefined
    },
    tools: { register() {} },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, { dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled: false, hookSecret: '', sendTimeoutMs: 5000, deliveryStartMs: 60000 })
  return { routes }
}

const post = (routes, p, body) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))

/** Read frames from a Response body until `stop` returns true. */
async function readFrames(response, stop, limit = 40) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const frames = []
  for (let i = 0; i < limit; i += 1) {
    // The stream stays open, so a read blocks until the next frame. Race it
    // against a short deadline: silence is a legitimate result to assert on.
    const timeout = Symbol('idle')
    const next = await Promise.race([
      reader.read(),
      new Promise((resolve) => setTimeout(() => resolve(timeout), 2000)),
    ])
    if (next === timeout) break
    const { value, done } = next
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let cut
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const raw = buffer.slice(0, cut)
      buffer = buffer.slice(cut + 2)
      const line = raw.split('\n').find((l) => l.startsWith('data: '))
      if (!line) continue
      frames.push(JSON.parse(line.slice(6)))
      if (stop(frames)) {
        await reader.cancel()
        return frames
      }
    }
  }
  await reader.cancel()
  return frames
}

test('the stream greets the room, then pushes work as a turn runs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-sse-'))
  try {
    const { routes } = host(dir)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    const req = new Request('http://local/api/teamkit/stream?room=ops')
    const res = await routes.get('/api/teamkit/stream').fetch(req)
    assert.equal(res.status, 200)
    assert.match(String(res.headers.get('content-type')), /text\/event-stream/)
    // Start the turn after the subscription exists.
    const sending = post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'go', detached: true })
    const frames = await readFrames(res, (list) => list.some((f) => f.type === 'work'))
    assert.equal(frames[0].type, 'hello')
    assert.equal(frames[0].room, 'ops')
    const work = frames.find((f) => f.type === 'work')
    assert.ok(Array.isArray(work.rows))
    assert.ok(work.rows.some((row) => row.bot === 'chief'), JSON.stringify(work.rows))
    await sending
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('events reach the stream without a poll', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-sse-ev-'))
  try {
    const { routes } = host(dir)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    const res = await routes.get('/api/teamkit/stream').fetch(new Request('http://local/api/teamkit/stream?room=ops'))
    const sending = post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'go' })
    const frames = await readFrames(res, (list) => list.some((f) => f.type === 'event' && f.event.kind === 'reply'))
    const event = frames.find((f) => f.type === 'event' && f.event.kind === 'reply')
    assert.ok(event, JSON.stringify(frames.map((f) => f.type)))
    assert.equal(event.event.room, 'ops')
    assert.ok(Number.isInteger(event.event.seq), 'a pushed event keeps its seq identity')
    await sending
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a stream for an unknown room or a missing room name is refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-sse-bad-'))
  try {
    const { routes } = host(dir)
    const none = await routes.get('/api/teamkit/stream').fetch(new Request('http://local/api/teamkit/stream'))
    assert.equal(none.status, 400)
    // A room that does not exist still streams (it is an empty view), which
    // keeps a reconnect during a rename from failing hard.
    const missing = await routes.get('/api/teamkit/stream').fetch(new Request('http://local/api/teamkit/stream?room=ghost'))
    assert.equal(missing.status, 200)
    const frames = await readFrames(missing, (list) => list.length >= 1, 3)
    assert.equal(frames[0].type, 'hello')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})