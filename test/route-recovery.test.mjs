import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * A room root session can outlive the model alias it was created with. The
 * router used to send that retired id to the provider on every message, fail,
 * and silently hand the turn to the lead — the room looked healthy while never
 * routing. This host keeps a stale room route, publishes a valid global default
 * and rejects the initial `off` effort, so the test covers both recoveries in
 * one real send.
 */
function host(dataDir, calls, catalog, options = {}) {
  const tools = new Map()
  const routes = new Map()
  const listeners = new Map()
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'legacy', model: 'deepseek-v4.1-flash-1017' } }
  let activations = 0
  let streams = 0
  const llm = {
    listProviders: () => [{ id: 'legacy', name: 'Legacy' }, { id: 'vendor', name: 'Vendor' }],
    listModels: async (provider) => {
      catalog.reads.push(String(provider))
      if (provider === 'legacy') return [{ id: 'legacy-chat' }]
      if (provider === 'vendor') return [{ id: 'deepseek-v4.1-flash' }]
      return []
    },
    async *stream(request) {
      streams += 1
      calls.push({ provider: request.provider, model: request.model, effort: request.reasoningEffort })
      if (options.hangAfterFirst) {
        // A provider that answers the effort rejection and then hangs forever.
        // The route budget must end it; the send must fall back to the lead
        // instead of failing.
        if (streams === 1) {
          yield { type: 'finish', reason: { kind: 'error', failure: { message: 'reasoning_effort must be low, high, xhigh, max' } } }
          return
        }
        for (let i = 0; i < 4000; i += 1) {
          if (request.signal && request.signal.aborted) {
            const err = new Error('The operation was aborted')
            err.name = 'AbortError'
            throw err
          }
          await new Promise((resolve) => setTimeout(resolve, 25))
        }
        return
      }
      if (request.reasoningEffort === 'off') {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'reasoning_effort must be low, high, xhigh, max' } } }
        return
      }
      yield { type: 'text-delta', text: '{"name":"scout","confidence":0.92}' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const ctx = {
    effect(fn) { fn() },
    on(name, fn) {
      const list = listeners.get(name) || []
      list.push(fn)
      listeners.set(name, list)
      return () => listeners.set(name, (listeners.get(name) || []).filter((item) => item !== fn))
    },
    get(name) {
      if (name === 'llm') return llm
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'agentTeams') return { setEnabled: async () => {}, listTasks: () => [], createTask: async () => ({ id: 't1' }) }
      if (name === 'subagents') {
        return {
          startActivation({ name }) {
            activations += 1
            return { childId: 'child-' + name + '-' + activations, result: (async () => ({ text: 'research done' }))() }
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
    ...(options.routeTimeoutMs ? { routeTimeoutMs: options.routeTimeoutMs } : {}),
  })
  return { routes }
}

test('a retired room model falls back to the global default and the router recovers its effort tier', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-route-recovery-'))
  try {
    fs.writeFileSync(path.join(dir, 'prefs.json'), JSON.stringify({
      defaultProvider: 'vendor',
      defaultModel: 'deepseek-v4.1-flash',
    }))
    const calls = []
    const catalog = { reads: [] }
    const { routes } = host(dir, calls, catalog)
    const imported = await (async () => {
      const request = new Request('http://local/api/teamkit/import', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          template: JSON.stringify({
            name: 'research',
            bots: [
              { name: 'chief', persona: 'Coordinate the room.' },
              { name: 'scout', persona: 'Research primary sources.' },
            ],
          }),
        }),
      })
      return (await routes.get('/api/teamkit/import').fetch(request)).json()
    })()
    assert.equal(imported.ok, true, JSON.stringify(imported))
    // No @mention and no explicit bot: this statement must be routed by model.
    const request = new Request('http://local/api/teamkit/send', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room: 'research', message: 'please research the primary sources' }),
    })
    const sent = await (await routes.get('/api/teamkit/send').fetch(request)).json()
    assert.equal(sent.ok, true, JSON.stringify(sent))
    assert.deepEqual(sent.bots, ['scout'], JSON.stringify(sent))
    assert.equal(sent.route && sent.route.name, 'scout')
    // The retired alias was never sent to the provider; the global default was.
    assert.ok(calls.length >= 2, JSON.stringify(calls))
    assert.ok(calls.every((call) => call.provider === 'vendor' && call.model === 'deepseek-v4.1-flash'), JSON.stringify(calls))
    assert.deepEqual(calls.map((call) => call.effort), ['off', 'low'])
    // Each provider catalogue is read once, not once per candidate route.
    assert.deepEqual([...new Set(catalog.reads)].sort(), ['legacy', 'vendor'], JSON.stringify(catalog.reads))
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .trim().split('\n').map((line) => JSON.parse(line))
    const stale = events.find((event) => event.kind === 'route-debug' && event.detail && event.detail.reason === 'stale-agent-route')
    assert.ok(stale, 'the stale room route is visible in the audit feed')
    assert.equal(stale.detail.route.model, 'deepseek-v4.1-flash-1017')
    const routed = events.find((event) => event.kind === 'route')
    assert.equal(routed.detail.name, 'scout')
    assert.equal(routed.detail.fallback, false)
    // The learned set is persisted for the next route call.
    const caps = JSON.parse(fs.readFileSync(path.join(dir, 'effort-caps.json'), 'utf8'))
    assert.deepEqual(caps.entries['vendor/deepseek-v4.1-flash'].efforts, ['low', 'high', 'xhigh', 'max'])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a router that hangs past its budget falls back to the lead instead of failing the send', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-route-budget-'))
  try {
    fs.writeFileSync(path.join(dir, 'prefs.json'), JSON.stringify({
      defaultProvider: 'vendor',
      defaultModel: 'deepseek-v4.1-flash',
    }))
    const calls = []
    const catalog = { reads: [] }
    const { routes } = host(dir, calls, catalog, { hangAfterFirst: true, routeTimeoutMs: 5000 })
    const importRequest = new Request('http://local/api/teamkit/import', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        template: JSON.stringify({
          name: 'research',
          bots: [
            { name: 'chief', persona: 'Coordinate the room.' },
            { name: 'scout', persona: 'Research primary sources.' },
          ],
        }),
      }),
    })
    await routes.get('/api/teamkit/import').fetch(importRequest)
    const startedAt = Date.now()
    const request = new Request('http://local/api/teamkit/send', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room: 'research', message: 'please research the primary sources' }),
    })
    const sent = await (await routes.get('/api/teamkit/send').fetch(request)).json()
    assert.equal(sent.ok, true, JSON.stringify(sent))
    assert.deepEqual(sent.bots, ['chief'], JSON.stringify(sent))
    assert.equal(sent.route.reason, 'route-timeout')
    assert.equal(sent.route.fallback, true)
    assert.ok(Date.now() - startedAt < 20000, 'the route budget bounds the send')
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .trim().split('\n').map((line) => JSON.parse(line))
    assert.ok(events.some((event) => event.kind === 'route-debug' && event.detail && event.detail.reason === 'route-timeout'))
    assert.ok(events.some((event) => event.kind === 'reply' && event.detail && event.detail.bot === 'chief'))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})