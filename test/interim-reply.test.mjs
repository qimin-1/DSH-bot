import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * A room must see a working bot's opening line long before its whole agent
 * turn ends, and one turn must settle exactly once. A fresh activation used to
 * be observed by both its result promise and `agent/turn-stopping`, so the
 * reply, archive row and context estimate were produced twice.
 */
function host(dataDir, script) {
  const tools = new Map()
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
          startActivation({ name }) {
            const childId = 'child-' + name
            return {
              childId,
              result: (async () => {
                await new Promise((resolve) => setImmediate(resolve))
                await script.fire({ childId, fire })
                if (script.hold) await script.hold
                return { text: script.result }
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
    sendTimeoutMs: 5000, deliveryStartMs: 60000,
  })
  return { routes, listeners }
}

function events(dir) {
  return fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
    .split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

const post = (routes, p, body) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then((r) => r.json())

async function send(dir, script) {
  const { routes } = host(dir, script)
  await post(routes, '/api/teamkit/import', {
    template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
  })
  return post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'check it' })
}

test('the first assistant line reaches the room while the turn is still running', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-interim-'))
  try {
    const result = await send(dir, {
      result: 'The final report.',
      fire: async ({ childId, fire }) => {
        fire('session/event', { id: childId }, {
          type: 'assistant/message',
          data: {
            message: {
              content: [
                { type: 'text', text: 'I will check the config first.' },
                { type: 'tool-call', name: 'bash', arguments: '{"command":"echo hi"}' },
              ],
            },
          },
        })
        await new Promise((resolve) => setImmediate(resolve))
        fire('session/event', { id: childId }, {
          type: 'assistant/message',
          data: { message: { content: [{ type: 'text', text: 'The final report.' }] } },
        })
        fire('agent/turn-stopping', { agent: { session: { id: childId } } })
      },
    })
    assert.equal(result.ok, true, JSON.stringify(result))
    const replies = events(dir).filter((event) => event.kind === 'reply')
    assert.equal(replies.length, 2, 'opening line + final answer')
    assert.equal(replies[0].detail.interim, true)
    assert.match(replies[0].detail.text, /check the config/)
    assert.equal(replies[0].detail.text, 'I will check the config first.')
    assert.equal(replies[1].detail.interim, undefined)
    assert.equal(replies[1].detail.text, 'The final report.')
    const archived = events(dir).filter((event) => event.kind === 'archive')
    assert.equal(archived.length, 1, 'the exchange is archived once')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the live work row carries the streaming text for a chat bubble', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-live-text-'))
  let release
  const hold = new Promise((resolve) => { release = resolve })
  try {
    const { routes } = host(dir, {
      result: 'Hello',
      hold,
      fire: async ({ childId, fire }) => {
        fire('session/event', { id: childId }, { type: 'step/start', data: { turn: 1, step: 1 } })
        fire('session/event', { id: childId }, {
          type: 'assistant/live-chunk', data: { chunk: { type: 'text-delta', text: 'Hel' } },
        })
        fire('session/event', { id: childId }, {
          type: 'assistant/live-chunk', data: { chunk: { type: 'text-delta', text: 'lo' } },
        })
      },
    })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'hello', detached: true })
    // The turn starts on its own schedule; wait for the bubble text instead
    // of pausing for a fixed time.
    let row = null
    for (let i = 0; i < 150 && !(row && row.liveText); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      const res = await routes.get('/api/teamkit/work').fetch(new Request('http://local/api/teamkit/work?room=ops'))
      const body = await res.json()
      row = (body.work || []).find((w) => w.bot === 'chief')
    }
    assert.ok(row && row.liveText, 'the bubble text never arrived')
    assert.equal(row.stage, 'reply')
    assert.equal(row.liveText, 'Hello', 'the bubble shows the current step from its start')
    assert.equal('textRaw' in row, false, 'the raw accumulation stays host-only')
    release()
    await new Promise((resolve) => setTimeout(resolve, 80))
  } finally {
    release()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the llm stream hook feeds the live bubble from token deltas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-hook-text-'))
  let release
  const hold = new Promise((resolve) => { release = resolve })
  try {
    const { routes, listeners } = host(dir, { result: 'Hello', hold, fire: async () => {} })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'hello', detached: true })
    await new Promise((resolve) => setTimeout(resolve, 80))
    const hook = (listeners.get('llm/stream') || [])[0]
    assert.ok(hook, 'the plugin subscribes to model streams')
    const stream = hook({ sessionId: 'child-chief', messages: [] }, async function* () {
      yield { type: 'text-delta', text: 'Hi' }
      yield { type: 'text-delta', text: ' there' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    })
    for await (const _chunk of stream) { /* tee must forward every chunk */ }
    const res = await routes.get('/api/teamkit/work').fetch(new Request('http://local/api/teamkit/work?room=ops'))
    const body = await res.json()
    const row = (body.work || []).find((w) => w.bot === 'chief')
    assert.equal(row.stage, 'reply')
    assert.equal(row.liveText, 'Hi there')
    release()
    await new Promise((resolve) => setTimeout(resolve, 60))
  } finally {
    release()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('one fresh turn settles once even when the result and turn-stopping both report it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-settle-'))
  try {
    const result = await send(dir, {
      result: 'Only answer.',
      fire: async ({ childId, fire }) => {
        fire('session/event', { id: childId }, {
          type: 'assistant/message',
          data: { message: { content: [{ type: 'text', text: 'Only answer.' }] } },
        })
        fire('agent/turn-stopping', { agent: { session: { id: childId } } })
      },
    })
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(result.results[0].text, 'Only answer.')
    const replies = events(dir).filter((event) => event.kind === 'reply')
    assert.equal(replies.length, 1, 'no duplicate bubble for the same fresh turn')
    assert.equal(replies[0].detail.text, 'Only answer.')
    const archived = events(dir).filter((event) => event.kind === 'archive')
    assert.equal(archived.length, 1, 'no duplicate archive, memory write or usage count')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})