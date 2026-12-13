import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * Fake host: the first activation rejects the effort the way the real provider
 * did, the second one succeeds. This is the only path that can prove a learned
 * capability is used for an automatic retry, not merely stored.
 */
function host(dataDir) {
  const tools = new Map()
  const routes = new Map()
  const turns = []
  const listeners = new Map()
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'deepseek-v4.1-flash' } }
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
          startActivation({ name, prompt, agentOptions }) {
            activations += 1
            const childId = 'child-' + name + '-' + activations
            turns.push({ name: String(name), agentOptions: agentOptions || null })
            return {
              childId,
              result: (async () => {
                if (activations === 1) {
                  const message = '400: reasoning_effort must be low, high, xhigh, max, or an integer within [1, 100]'
                  // The host learns from the session stream, exactly as DSH
                  // publishes the provider failure.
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


test('a rejected effort is learned and the turn retries once with the nearest accepted tier', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-effort-retry-'))
  try {
    const { routes, turns } = host(dir)
    const imported = await (async () => {
      const request = new Request('http://local/api/teamkit/import', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ template: JSON.stringify({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] }) }),
      })
      return (await routes.get('/api/teamkit/import').fetch(request)).json()
    })()
    assert.equal(imported.ok, true, JSON.stringify(imported))
    const request = new Request('http://local/api/teamkit/send', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room: 'research', bot: 'chief', message: 'hello' }),
    })
    const sent = await (await routes.get('/api/teamkit/send').fetch(request)).json()
    assert.equal(sent.ok, true, JSON.stringify(sent))
    assert.equal(turns.length, 2, JSON.stringify(turns))
    // The first attempt had no learned set (metadata was unavailable); the
    // retry must carry the dynamically selected tier.
    assert.equal(turns[0].agentOptions && turns[0].agentOptions.reasoningEffort, undefined)
    assert.equal(turns[1].agentOptions && turns[1].agentOptions.reasoningEffort, 'low')
    // The learned set is persisted for the next turn.
    const caps = JSON.parse(fs.readFileSync(path.join(dir, 'effort-caps.json'), 'utf8'))
    assert.deepEqual(caps.entries['vendor/deepseek-v4.1-flash'].efforts, ['low', 'high', 'xhigh', 'max'])
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .trim().split('\n').map((line) => JSON.parse(line))
    const switched = events.find((event) => event.kind === 'effort-auto-switch')
    assert.ok(switched, 'the switch is visible in the audit feed')
    assert.equal(switched.detail.to, 'low')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})