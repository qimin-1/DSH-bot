import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * A provider whose real window is smaller than its metadata says rejects the
 * first turn with a context error. Without classification the operator sees an
 * opaque "子 agent 未完成：error"; with it the host compacts memory, narrows the
 * bot's window to the stated limit and repeats the same message once.
 */
function host(dataDir) {
  const tools = new Map()
  const routes = new Map()
  const listeners = new Map()
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'deepseek-v4.1-flash' } }
  const turns = []
  let activations = 0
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
          startActivation({ name, agentOptions }) {
            activations += 1
            const childId = 'child-' + name + '-' + activations
            turns.push({ name: String(name), contextWindow: agentOptions && agentOptions.contextWindow })
            return {
              childId,
              result: (async () => {
                if (activations === 1) {
                  const message = "This model's maximum context length is 128000 tokens. However, your messages resulted in 210000 tokens."
                  fire('session/event', { id: childId }, {
                    type: 'assistant/attempt',
                    data: { stream: [{ type: 'chunk', chunk: { type: 'finish', reason: { kind: 'error', failure: { message } } } }] },
                  })
                  fire('session/event', { id: childId }, { type: 'turn/end', data: { reason: { kind: 'error', error: { message } } } })
                  return { stopReason: 'error', diagnostic: '' }
                }
                return { text: 'ok' }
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
  return { routes, turns }
}

test('a context overflow is classified, the window narrows and the turn is retried once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-overflow-'))
  try {
    const { routes, turns } = host(dir)
    const post = (p, body) => routes.get(p).fetch(new Request('http://local' + p, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })).then((r) => r.json())
    const imported = await post('/api/teamkit/import', {
      template: JSON.stringify({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] }),
    })
    assert.equal(imported.ok, true, JSON.stringify(imported))
    const sent = await post('/api/teamkit/send', { room: 'research', bot: 'chief', message: 'hello' })
    assert.equal(sent.ok, true, JSON.stringify(sent))
    assert.equal(turns.length, 2, 'the same message is repeated once after compacting')
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .trim().split('\n').map((line) => JSON.parse(line))
    const overflow = events.find((event) => event.kind === 'context-overflow')
    assert.ok(overflow, 'the classification is visible in the audit feed')
    assert.equal(overflow.detail.to, 128000, 'the stated limit becomes the bot window')
    assert.equal(overflow.detail.source, 'learned-limit')
    const reset = events.find((event) => event.kind === 'context-reset' && event.detail.reason === 'context-overflow')
    assert.ok(reset, 'the dead child is folded into memory and replaced')
    // The retry answered, so no failure is reported to the caller.
    assert.ok(events.some((event) => event.kind === 'reply' && event.detail.bot === 'chief'))
    assert.ok(!events.some((event) => event.kind === 'send-paused'))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
