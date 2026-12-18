import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'
import { RoomStore } from '../lib/store.js'

/**
 * Phase 0 regressions from the deployment audit. Each test fails on the audited
 * source and passes only after the fix, so none of them is a tautology.
 */

function host({ dataDir, onListModels = null } = {}) {
  const tools = new Map()
  const routes = new Map()
  const listeners = new Map()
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
      if (name === 'llm') {
        return {
          listProviders: () => [{ id: 'vendor' }],
          async listModels() { return [{ id: 'm' }] },
          // The router stream ends only when the route budget aborts it, and
          // it reports that as an AbortError — the exact audited shape.
          async *stream({ signal }) {
            await new Promise((resolve) => {
              if (!signal) { resolve(); return }
              if (signal.aborted) { resolve(); return }
              signal.addEventListener('abort', resolve, { once: true })
            })
            const err = new Error('The operation was aborted')
            err.name = 'AbortError'
            throw err
          },
        }
      }
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'agentTeams') return { setEnabled: async () => {}, listTasks: () => [], createTask: async () => ({ id: 't' }) }
      if (name === 'subagents') {
        return {
          startActivation({ name }) { return { childId: 'child-' + name, result: (async () => ({ text: 'ok' }))() } },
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
    hookSecret: 'probe-secret',
    sendTimeoutMs: 5000, deliveryStartMs: 60000,
    routeTimeoutMs: 120,
  })
  return { routes, tools }
}

const post = (routes, p, body, headers = {}) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
})).then((r) => r.json())

test('a routing budget expiry always falls back to the lead, never rethrows', async () => {
  // Behavioural half: a live caller whose router overruns the budget must still
  // get an answer. This path already worked before the fix (the caller-abort
  // line covers it), so it guards against regression rather than proving the fix.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-route-budget-'))
  try {
    // The router overruns its budget and reports an AbortError.
    const { routes } = host({ dataDir: dir })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({
        name: 'ops',
        bots: [{ name: 'chief', persona: 'Lead.' }, { name: 'scout', persona: 'Research.' }],
      }),
    })
    const sent = await post(routes, '/api/teamkit/send', { room: 'ops', message: 'hello there' })
    assert.equal(sent.ok, true, JSON.stringify(sent))
    assert.ok(Array.isArray(sent.bots) && sent.bots.length >= 1, 'a target was chosen')
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
    assert.ok(events.some((e) => e.kind === 'route-debug' && e.detail && e.detail.reason === 'route-timeout'),
      'the timeout is disclosed as a lead fallback')
    assert.ok(events.some((e) => e.kind === 'send' && e.detail && e.detail.bot === 'chief'),
      'the lead answered instead of the whole send dying')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the router never treats a budget-only abort as a caller disconnect', () => {
  // Structural half — the audited defect is an inversion, not a behaviour a
  // harness can reach: when a turn is started without any caller signal
  // (detached work, tool-initiated sends), `routeSignal` is *only* the budget
  // timer, so `routeSignal.aborted && !signal` is true exactly on budget
  // expiry; returning null there rethrows the AbortError and kills the send.
  // Caller disconnects are already handled by the earlier `signal.aborted`
  // line, so no branch may return null for a budget-only abort.
  const source = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  const start = source.indexOf('const llmFailure = (e) => {')
  assert.ok(start > 0, 'llmFailure exists')
  const body = source.slice(start, source.indexOf('let attempt', start))
  assert.doesNotMatch(body, /routeSignal\.aborted\s*&&\s*!signal/, 'the null-return inversion is gone')
  assert.match(body, /if \(signal && signal\.aborted\) return null/, 'caller aborts still bail out')
  assert.match(body, /reason: 'route-timeout'/, 'budget expiry still returns the lead fallback')
})
test('scheduling and monitoring cover standalone bots, not only rooms', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-listall-'))
  try {
    const store = new RoomStore({ dataDir: dir })
    store.upsert({
      name: 'ops', title: 'ops', lead: 'chief',
      bots: [{ name: 'chief', persona: 'Lead.' }],
    })
    store.upsert({
      name: 'solo', title: 'solo', standalone: true, lead: 'solo',
      bots: [{ name: 'solo', persona: 'Solo.', label: 'Solo' }],
    })
    assert.deepEqual(store.list().map((r) => r.name), ['ops'], 'list() keeps its room-only contract')
    assert.deepEqual(store.listStandalone().map((r) => r.name), ['solo'])
    assert.deepEqual(store.listAllRunnable().map((r) => r.name).sort(), ['ops', 'solo'],
      'runnable set covers standalone bots and still excludes the supervisor')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a dead child resumed into a fresh activation reopens its live work row', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-beginwork-'))
  try {
    const listeners = new Map()
    const routes = new Map()
    const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
    let activate = 0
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
            // First send: bind a child. Its resume then fails, forcing the
            // fallback to a brand-new activation.
            startActivation({ name }) {
              activate += 1
              return { childId: 'fresh-' + name + '-' + activate, result: (async () => ({ text: 'fresh ok' }))() }
            },
            async sendMessage() { throw new Error('child session is gone') },
          }
        }
        return undefined
      },
      tools: { register() {} },
      connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
    }
    const { apply } = await import('../lib/index.js')
    apply(ctx, { dataDir: dir, contextBankDir: path.join(dir, 'bank'), routinesEnabled: false, hookSecret: '', sendTimeoutMs: 5000, deliveryStartMs: 60000 })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    // First turn binds the child under test.
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'first' })
    // Second turn resumes it, fails, and must publish live work again for the
    // fresh activation instead of leaving the panel blind.
    const seen = []
    const off = (listeners.get('session/event') || []).length
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'second' })
    await new Promise((resolve) => setTimeout(resolve, 150))
    const work = await routes.get('/api/teamkit/work').fetch(new Request('http://local/api/teamkit/work?room=ops'))
      .then((r) => r.json())
    assert.equal(work.ok, true)
    assert.equal(activate, 2, 'the fallback really started a new child')
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
    assert.ok(events.some((e) => e.kind === 'resume-failed'), 'the dead child was reported')
    assert.ok(events.some((e) => e.kind === 'send' && e.detail && String(e.detail.childId || '').startsWith('fresh-')),
      'the fresh activation delivered the turn')
    assert.ok(Array.isArray(work.work) && work.work.some((w) => w.bot === 'chief'),
      'a live work row exists for the fresh child')
    void seen; void off
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a proxied webhook is accepted on the peer address, not the forwarded Host', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-hook-'))
  try {
    const { routes } = host({ dataDir: dir })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    const path = '/api/teamkit/hook/probe-secret'
    // Behind nginx/gate the Host is the public domain; the peer is loopback.
    const okReq = new Request('http://local' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'ds.example.invalid' },
      body: JSON.stringify({ room: 'ops', message: 'from the proxy' }),
    })
    Object.defineProperty(okReq, 'socket', { value: { remoteAddress: '127.0.0.1' } })
    const ok = await routes.get(path).fetch(okReq).then((r) => r.json())
    assert.equal(ok.ok, true, JSON.stringify(ok))
    // A non-loopback peer is still refused even with a loopback-looking Host.
    const badReq = new Request('http://local' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: '127.0.0.1:3081' },
      body: JSON.stringify({ room: 'ops', message: 'nope' }),
    })
    Object.defineProperty(badReq, 'socket', { value: { remoteAddress: '203.0.113.9' } })
    const bad = await routes.get(path).fetch(badReq).then(async (r) => ({ status: r.status, body: await r.json() }))
    assert.equal(bad.status, 403, 'the peer address still gates the endpoint')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('deleting a room removes its durable memory and its silent notes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-remove-'))
  try {
    const { routes } = host({ dataDir: dir })
    const made = await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'doomed', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    assert.equal(made.ok, true, JSON.stringify(made))
    // A real answered turn writes memory/<room>/<bot>.json.
    await post(routes, '/api/teamkit/send', { room: 'doomed', bot: 'chief', message: 'remember this' })
    const memoryDir = path.join(dir, 'memory', 'doomed')
    assert.ok(fs.existsSync(memoryDir), 'the turn persisted memory')
    // A silent note addressed to the room is part of the same cleanup.
    const notesFile = path.join(dir, 'superbot', 'bot-notes.json')
    fs.mkdirSync(path.dirname(notesFile), { recursive: true })
    fs.writeFileSync(notesFile, JSON.stringify({
      version: 1,
      notes: [
        { id: 'n1', room: 'doomed', bot: 'chief', text: 'stale note', from: 'op', createdAt: 1, read: false },
        { id: 'n2', room: 'keep', bot: 'chief', text: 'keep me', from: 'op', createdAt: 2, read: false },
      ],
    }))
    const removed = await post(routes, '/api/teamkit/remove', { room: 'doomed', confirm: true })
    assert.equal(removed.ok, true, JSON.stringify(removed))
    assert.equal(fs.existsSync(memoryDir), false, 'the room memory directory is gone')
    const notes = JSON.parse(fs.readFileSync(notesFile, 'utf8')).notes
    assert.deepEqual(notes.map((n) => n.id), ['n2'], 'only the deleted room notes were dropped')
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
    // The derived workspace directory is teamkit's own; it is removed too.
    const derivedDir = path.join(dir, 'workspaces', 'doomed')
    assert.equal(fs.existsSync(derivedDir), false, 'the derived workspace is removed')
    const audit = events.filter((e) => e.kind === 'room-removed')
    assert.equal(audit.length, 1)
    assert.equal(audit[0].detail.memoryRemoved, true)
    assert.equal(audit[0].detail.notesRemoved, 1)
    assert.equal(audit[0].detail.workspaceRemoved, true)
    // The response reports the same cleanup, so a caller (or an acceptance
    // gate) can verify it without reading the event log.
    assert.equal(removed.memoryRemoved, true)
    assert.equal(removed.notesRemoved, 1)
    assert.equal(removed.workspaceRemoved, true)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the real provider usage replaces the estimate, and never moves backwards', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-usage-'))
  try {
    const listeners = new Map()
    const routes = new Map()
    const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
    const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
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
                  // A real turn: one assistant message, then the settled result.
                  fire('session/event', { id: childId }, {
                    type: 'assistant/message',
                    data: { message: { content: [{ type: 'text', text: 'hi' }] }, usage: { inputTokens: 156645, outputTokens: 90, cacheReadTokens: 896 } },
                  })
                  return { text: 'hi' }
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
    const { apply } = await import('../lib/index.js')
    apply(ctx, { dataDir: dir, contextBankDir: path.join(dir, 'bank'), routinesEnabled: false, hookSecret: '', sendTimeoutMs: 5000, deliveryStartMs: 60000 })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'go' })
    await new Promise((resolve) => setTimeout(resolve, 100))
    let rooms = await routes.get('/api/teamkit/rooms').fetch(new Request('http://local/api/teamkit/rooms')).then((r) => r.json())
    let chief = rooms.rooms[0].bots.find((b) => b.name === 'chief')
    assert.equal(chief.contextUsed, 157541, 'input + cached input, not the old few-thousand estimate')
    // A stale/smaller reading must not reduce it.
    fire('session/event', { id: 'child-chief' }, {
      type: 'assistant/message',
      data: { message: { content: [{ type: 'text', text: 'hi' }] }, usage: { inputTokens: 10 } },
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    rooms = await routes.get('/api/teamkit/rooms').fetch(new Request('http://local/api/teamkit/rooms')).then((r) => r.json())
    chief = rooms.rooms[0].bots.find((b) => b.name === 'chief')
    assert.equal(chief.contextUsed, 157541, 'the reading is monotonic')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
