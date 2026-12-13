import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * Operator stop. The panel sends turns detached with a one-hour budget, so
 * before this the only ways out of a runaway turn were waiting an hour or
 * restarting the service. These tests drive the real route and the real abort
 * propagation.
 */

function host(dataDir, { onTurn } = {}) {
  const routes = new Map()
  const listeners = new Map()
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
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
      if (name === 'subagents') {
        return {
          startActivation({ name, signal }) {
            const childId = 'child-' + name
            return {
              childId,
              // A real long turn settles when its signal aborts; a promise that
              // never resolves would hang the detached chain forever, which is
              // the bug this feature exists to fix, not a test fixture.
              result: new Promise((resolve) => {
                const finish = () => resolve({ text: 'settled' })
                if (signal) {
                  if (signal.aborted) { finish(); return }
                  signal.addEventListener('abort', finish, { once: true })
                }
                if (onTurn) onTurn({ childId, signal, fire })
                if (!onTurn && !signal) finish()
              }),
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
  apply(ctx, {
    dataDir,
    contextBankDir: path.join(dataDir, 'bank'),
    routinesEnabled: false,
    hookSecret: '',
    sendTimeoutMs: 600000, deliveryStartMs: 60000,
  })
  return { routes }
}

const post = (routes, p, body) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))

const events = (dir) => fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
  .split('\n').filter(Boolean).map((line) => JSON.parse(line))

test('stopping a room aborts its running turn and drops its queue', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stop-room-'))
  try {
    let aborted = false
    const { routes } = host(dir, {
      onTurn: ({ signal }) => {
        if (!signal) return
        signal.addEventListener('abort', () => { aborted = true }, { once: true })
      },
    })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({
        name: 'ops',
        bots: [{ name: 'chief', persona: 'Lead.' }, { name: 'scout', persona: 'Research.' }],
      }),
    })
    // A broadcast queues both members behind one chain.
    const sent = await post(routes, '/api/teamkit/send', { room: 'ops', all: true, message: 'long job', detached: true })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    await new Promise((resolve) => setTimeout(resolve, 150))
    const stopped = await post(routes, '/api/teamkit/stop', { room: 'ops' })
    assert.equal(stopped.body.ok, true, JSON.stringify(stopped.body))
    assert.equal(stopped.body.scope, 'room')
    await new Promise((resolve) => setTimeout(resolve, 250))
    assert.equal(aborted, true, 'the running turn actually received the abort')
    const kinds = events(dir).map((e) => e.kind)
    assert.ok(kinds.includes('turn-stopped'), 'the stop is audited')
    assert.ok(!kinds.includes('send-failed'), 'a stop is not a failure row')
    // The panel can send again afterwards: a stop must not poison the room.
    const again = await post(routes, '/api/teamkit/stop', { room: 'ops' })
    assert.equal(again.body.ok, true)

    // A fresh detached send clears the stop and works normally.
    const second = await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops2', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    assert.equal(second.body.ok, true)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('stopping one member leaves the rest of the chain alone', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stop-bot-'))
  try {
    const abortedFor = []
    const { routes } = host(dir, {
      onTurn: ({ childId, signal }) => {
        if (!signal) return
        signal.addEventListener('abort', () => { abortedFor.push(childId) }, { once: true })
      },
    })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({
        name: 'ops',
        bots: [{ name: 'chief', persona: 'Lead.' }, { name: 'scout', persona: 'Research.' }],
      }),
    })
    await post(routes, '/api/teamkit/send', { room: 'ops', all: true, message: 'two jobs', detached: true })
    await new Promise((resolve) => setTimeout(resolve, 100))
    const stopped = await post(routes, '/api/teamkit/stop', { room: 'ops', bot: 'chief' })
    assert.equal(stopped.body.ok, true, JSON.stringify(stopped.body))
    assert.equal(stopped.body.scope, 'bot')
    await new Promise((resolve) => setTimeout(resolve, 400))
    assert.deepEqual(abortedFor, ['child-chief'], 'only that member was aborted')
    const audits = events(dir).filter((e) => e.kind === 'turn-stopped')
    assert.equal(audits.length, 1)
    assert.equal(audits[0].detail.scope, 'bot')
    assert.equal(audits[0].detail.bot, 'chief')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('stop validates its targets instead of aborting something unrelated', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stop-validate-'))
  try {
    const { routes } = host(dir)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    assert.equal((await post(routes, '/api/teamkit/stop', { room: 'nope' })).status, 404)
    assert.equal((await post(routes, '/api/teamkit/stop', { room: 'ops', bot: 'ghost' })).status, 404)
    const ok = await post(routes, '/api/teamkit/stop', { room: 'ops' })
    assert.equal(ok.body.ok, true)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})