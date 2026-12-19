import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply } from '../lib/index.js'
import { AcpClient } from '../lib/acp.js'

/**
 * The turn lifecycle against a host that follows the real agent loop's order:
 * `turn/start`, the assistant messages, then `agent/turn-stopping` and only
 * after it `turn/end`. A turn the provider fails publishes no stopping event at
 * all: it ends with `turn/end` carrying the error.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ACP_FIXTURE = path.join(HERE, 'fixtures', 'fake-acp-agent.mjs')
const ROOM = JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] })

function host(dataDir, script, config = {}) {
  const routes = new Map()
  const listeners = new Map()
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  const children = []
  const deliveries = []
  const events = (id) => ({
    start: (turn) => fire('session/event', { id }, { type: 'turn/start', data: { turn }, time: Date.now() }),
    text: (text, tool) => fire('session/event', { id }, {
      type: 'assistant/message', time: Date.now(),
      data: { message: { role: 'assistant', content: [{ type: 'text', text }, ...(tool ? [{ type: 'tool-call', id: 'c1', name: 'bash', arguments: { command: 'ls' } }] : [])] } },
    }),
    toolCall: (callId) => fire('session/event', { id }, { type: 'tool/call', time: Date.now(), data: { name: 'bash', arguments: { command: 'ls' }, callId } }),
    toolResult: (callId) => fire('session/event', { id }, {
      type: 'tool/result', time: Date.now(),
      data: { callId, message: { toolCallId: callId, content: [{ type: 'text', text: 'ok' }] } },
    }),
    attemptFail: (message) => fire('session/event', { id }, {
      type: 'assistant/attempt',
      data: { stream: [{ type: 'chunk', chunk: { type: 'finish', reason: { kind: 'error', failure: { message } } } }] },
    }),
    stopping: (turn) => fire('agent/turn-stopping', { agent: { session: { id } }, turn, signal: new AbortController().signal }),
    end: (turn, reason) => fire('session/event', { id }, { type: 'turn/end', time: Date.now(), data: { turn, reason: reason || { kind: 'completed' } } }),
  })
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
            const childId = 'child-' + (children.length + 1)
            children.push(childId)
            const result = new Promise((resolve, reject) => {
              script.fresh(children.length, events(childId), resolve, reject)
            })
            return { childId, result }
          },
          async sendMessage(agent, childId) {
            deliveries.push(childId)
            await script.resume(deliveries.length, childId, events(childId))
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
    sendTimeoutMs: 5000, deliveryStartMs: 60000, ...config,
  })
  return { routes, fire, children, deliveries }
}

const post = (routes, p, body) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then((r) => r.json())
const get = (routes, p) => routes.get(String(p).split('?')[0]).fetch(new Request('http://local' + p)).then((r) => r.json())
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (dir) => fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n')
  .filter(Boolean).map((line) => JSON.parse(line))
const withDeadline = (promise, ms, what) => Promise.race([
  promise,
  sleep(ms).then(() => { throw new Error(what + ' did not settle within ' + ms + 'ms') }),
])
/** A first turn that activates the child and answers normally. */
const healthyFresh = (n, ev, resolve) => {
  ev.start(n)
  ev.text('first answer')
  ev.stopping(n)
  ev.end(n)
  resolve({ text: 'first answer' })
}
const OVERFLOW = "This model's maximum context length is 128000 tokens. However, your messages resulted in 210000 tokens."

test('a resumed turn the provider fails is paused at once with the real error, not left pending', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v66-fail-'))
  try {
    const { routes } = host(dir, {
      fresh: healthyFresh,
      resume: (n, id, ev) => {
        // The bot writes a working note, then the provider gives out. The real
        // host publishes no `agent/turn-stopping` for this turn.
        ev.start(2)
        ev.text('Let me check the files first.', true)
        ev.end(2, { kind: 'error', error: { message: 'rate limit exceeded: try later' } })
      },
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    assert.equal((await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'one' })).ok, true)
    const started = Date.now()
    const second = await withDeadline(
      post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'two' }), 3500, 'the failed resumed turn')
    assert.ok(Date.now() - started < 3000, 'the turn waited ' + (Date.now() - started) + 'ms')
    assert.equal(second.ok, false, JSON.stringify(second))
    assert.match(String(second.failures[0].error), /rate limit exceeded/, JSON.stringify(second))
    const events = log(dir)
    const paused = events.filter((e) => e.kind === 'send-paused')
    assert.equal(paused.length, 1, 'one pause: ' + JSON.stringify(paused))
    assert.match(String(paused[0].detail.error), /rate limit exceeded/)
    // The working note is not passed off as the final answer.
    const finals = events.filter((e) => e.kind === 'reply' && !e.detail.interim)
    assert.deepEqual(finals.map((e) => e.detail.text), ['first answer'])
    const runs = events.filter((e) => e.kind === 'work-run')
    assert.equal(runs.at(-1).detail.status, 'error', 'the failed turn is not recorded as done: ' + JSON.stringify(runs.at(-1).detail))
    // The drain releases the room right after the chain resolves.
    let work
    for (let i = 0; i < 40; i++) {
      work = await get(routes, '/api/teamkit/work?room=ops')
      if (work.meta.running === false && work.meta.active === 0) break
      await sleep(25)
    }
    assert.equal(work.meta.running, false, 'the room is free again: ' + JSON.stringify(work.meta))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a resumed turn that stops normally right after a working note still answers with it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v66-note-'))
  try {
    const { routes } = host(dir, {
      fresh: healthyFresh,
      resume: (n, id, ev) => {
        ev.start(2)
        ev.text('Done, the file is written.', true)
        ev.stopping(2)
        ev.end(2)
      },
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'one' })
    const second = await withDeadline(
      post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'two' }), 3500, 'the resumed turn')
    assert.equal(second.ok, true, JSON.stringify(second))
    assert.equal(second.results[0].text, 'Done, the file is written.')
    const events = log(dir)
    assert.equal(events.filter((e) => e.kind === 'send-paused').length, 0)
    // The note went out once, as the step's live line; it is not repeated as a second bubble.
    const notes = events.filter((e) => e.kind === 'reply' && e.detail.text === 'Done, the file is written.')
    assert.equal(notes.length, 1, JSON.stringify(events.filter((e) => e.kind === 'reply').map((e) => e.detail)))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a turn aborted by the host is paused promptly as well', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v66-abort-'))
  try {
    const { routes } = host(dir, {
      fresh: healthyFresh,
      resume: (n, id, ev) => {
        ev.start(2)
        ev.end(2, { kind: 'aborted', reason: 'session-closed' })
      },
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'one' })
    const second = await withDeadline(
      post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'two' }), 3500, 'the aborted turn')
    assert.equal(second.ok, false, JSON.stringify(second))
    assert.match(String(second.failures[0].error), /中止/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a fresh activation that fails without an answer is paused once and its row is an error', async () => {
  for (const withStopping of [false, true]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v66-fresh-'))
    try {
      const { routes } = host(dir, {
        fresh: async (n, ev, resolve) => {
          // The real host starts the turn once the activation handle is back.
          await sleep(30)
          ev.start(n)
          // Some hosts publish the stopping event before the result rejects.
          if (withStopping) ev.stopping(n)
          ev.end(n, { kind: 'error', error: { message: 'upstream returned 503' } })
          resolve({ stopReason: 'error', diagnostic: '' })
        },
        resume: () => {},
      })
      await post(routes, '/api/teamkit/import', { template: ROOM })
      const sent = await withDeadline(
        post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'one' }), 3500, 'the failed activation')
      assert.equal(sent.ok, false, JSON.stringify(sent))
      const events = log(dir)
      assert.equal(events.filter((e) => e.kind === 'send-paused').length, 1, 'stopping=' + withStopping + ' ' + JSON.stringify(events.map((e) => e.kind)))
      const run = events.find((e) => e.kind === 'work-run')
      assert.equal(run.detail.status, 'error', 'stopping=' + withStopping + ' ' + JSON.stringify(run.detail))
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
})

test("a stopped turn's late events do not settle the next delivery to the same child", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v66-late-'))
  try {
    const { routes } = host(dir, {
      fresh: healthyFresh,
      resume: (n, id, ev) => {
        if (n === 1) {
          // The turn the operator is about to stop: it opens and keeps running.
          ev.start(2)
          return
        }
        // The old turn finishes late, right after the new message went in,
        // and only then does the new turn run.
        ev.text('LATE OLD TURN ANSWER')
        ev.stopping(2)
        ev.end(2)
        ev.start(3)
        ev.text('NEW ANSWER')
        ev.stopping(3)
        ev.end(3)
      },
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'one' })
    void post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'two', detached: true })
    await sleep(400)
    assert.equal((await post(routes, '/api/teamkit/stop', { room: 'ops' })).ok, true)
    const third = await withDeadline(
      post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'three' }), 6000, 'the third turn')
    assert.equal(third.ok, true, JSON.stringify(third))
    assert.equal(third.results[0].text, 'NEW ANSWER', 'the old turn must not answer for the new one')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a context overflow on a resumed turn narrows the window and repeats the message once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v66-overflow-'))
  try {
    const { routes, children } = host(dir, {
      fresh: (n, ev, resolve) => {
        if (n === 1) { healthyFresh(n, ev, resolve); return }
        ev.start(3)
        ev.text('ok')
        ev.stopping(3)
        ev.end(3)
        resolve({ text: 'ok' })
      },
      resume: (n, id, ev) => {
        ev.start(2)
        ev.attemptFail(OVERFLOW)
        ev.end(2, { kind: 'error', error: { message: OVERFLOW } })
      },
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'one' })
    const second = await withDeadline(
      post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'two' }), 6000, 'the overflow retry')
    assert.equal(second.ok, true, JSON.stringify(second))
    assert.equal(second.results[0].text, 'ok')
    assert.equal(children.length, 2, 'the overflowed child is replaced once')
    const events = log(dir)
    const overflow = events.find((e) => e.kind === 'context-overflow')
    assert.ok(overflow, 'the classification is on record')
    assert.equal(overflow.detail.to, 128000)
    assert.equal(events.filter((e) => e.kind === 'send-paused').length, 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('an external agent that keeps streaming is not declared stalled', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v66-stream-'))
  try {
    // A CLI bot that prints a chunk every 150 ms for about 1.6 s: far longer
    // than the stall timeout below, yet never idle for a moment.
    const script = path.join(dir, 'slow-stream.cjs')
    fs.writeFileSync(script, 'let n=0;const t=setInterval(()=>{process.stdout.write("chunk\\n");if(++n>=10){clearInterval(t);process.stdout.write("CLI-STREAM-DONE\\n");}},150);')
    const { routes } = host(dir, {}, { stallTimeoutMs: 700, stallGraceMs: 0, stallMaxRetries: 0 })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    const bound = await post(routes, '/api/teamkit/bot', {
      room: 'ops', bot: 'chief', label: 'Conductor', persona: 'Lead.', agent: 'cli',
      cli: { preset: 'cli-test', command: process.execPath, args: [script], cwd: '', env: [] },
    })
    assert.equal(bound.ok, true, JSON.stringify(bound))
    const sent = await withDeadline(
      post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'stream please' }), 8000, 'the streaming turn')
    assert.equal(sent.ok, true, JSON.stringify(sent))
    assert.match(sent.results[0].text, /CLI-STREAM-DONE/)
    const kinds = log(dir).map((e) => e.kind)
    assert.ok(!kinds.includes('bot-stall'), 'a streaming reply is not a stall: ' + kinds.join(','))
    assert.ok(!kinds.includes('stall-recover'), kinds.join(','))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a tool step reaches the stream as it starts and as it ends', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v66-sse-'))
  try {
    const { routes } = host(dir, {
      fresh: async (n, ev, resolve) => {
        await sleep(30)
        ev.start(n)
        ev.toolCall('c1')
        await sleep(150)
        ev.toolResult('c1')
        await sleep(150)
        ev.text('done')
        ev.stopping(n)
        ev.end(n)
        resolve({ text: 'done' })
      },
      resume: () => {},
    })
    await post(routes, '/api/teamkit/import', { template: ROOM })
    const res = await routes.get('/api/teamkit/stream').fetch(new Request('http://local/api/teamkit/stream?room=ops'))
    const sending = post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'go', detached: true })
    const frames = await readFrames(res, (list) => list.some((f) => f.type === 'work'
      && rowsOf(f).some((row) => (row.steps || []).some((s) => s.id === 'c1' && s.state === 'done'))))
    const stepFrames = frames.filter((f) => f.type === 'work')
      .map((f) => rowsOf(f).find((row) => row.bot === 'chief'))
      .filter(Boolean).map((row) => (row.steps || []).find((s) => s.id === 'c1')).filter(Boolean)
    assert.ok(stepFrames.some((s) => s.state === 'now'), 'the step was pushed while running: ' + JSON.stringify(stepFrames))
    assert.ok(stepFrames.some((s) => s.state === 'done'))
    await sending
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

const rowsOf = (frame) => Array.isArray(frame.rows) ? frame.rows : []
async function readFrames(response, stop, limit = 200) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const frames = []
  for (let i = 0; i < limit; i += 1) {
    const timeout = Symbol('idle')
    const next = await Promise.race([reader.read(), sleep(2500).then(() => timeout)])
    if (next === timeout) break
    const { value, done } = next
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let cut
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const line = buffer.slice(0, cut).split('\n').find((l) => l.startsWith('data: '))
      buffer = buffer.slice(cut + 2)
      if (!line) continue
      frames.push(JSON.parse(line.slice(6)))
      if (stop(frames)) { await reader.cancel(); return frames }
    }
  }
  await reader.cancel()
  return frames
}

test('an ACP permission request reports its decision to the live listener', async () => {
  const c = new AcpClient({
    preset: 'custom', command: process.execPath, args: [ACP_FIXTURE], cwd: '', env: [], permission: 'ask',
  }, { timeoutMs: 5000, cancelGraceMs: 300 })
  try {
    await c.start()
    const seen = []
    const turn = c.prompt('PERMISSION', { onPermission: (e) => seen.push(e) })
    const waited = await Promise.race([
      (async () => { while (!seen.some((e) => e.decision === 'pending')) await sleep(10); return true })(),
      sleep(3000).then(() => false),
    ])
    assert.equal(waited, true, 'the agent asked for a permission')
    const pending = seen.find((e) => e.decision === 'pending')
    assert.ok(c.resolvePermission(pending.requestId, 'approve').ok)
    const result = await turn
    assert.match(result.text, /PERMISSION-ALLOWED/)
    const decided = seen.filter((e) => e.decision !== 'pending')
    assert.equal(decided.length, 1, 'the decision is reported once: ' + JSON.stringify(seen))
    assert.equal(decided[0].decision, 'allowed')
    assert.equal(decided[0].requestId, pending.requestId)
  } finally { await c.close() }
})

test('an unknown agent request that arrives while the process is closing does not throw', async () => {
  const c = new AcpClient({
    preset: 'custom', command: process.execPath, args: [ACP_FIXTURE], cwd: '', env: [], permission: 'reject',
  }, { timeoutMs: 5000, cancelGraceMs: 300 })
  try {
    await c.start()
    const stdout = c.child && c.child.stdout
    assert.ok(stdout, 'the client exposes the agent output stream')
    const closing = c.close()
    // stdin is ended at once; a request the agent still sends must be swallowed.
    assert.doesNotThrow(() => stdout.emit('data', Buffer.from(JSON.stringify({
      jsonrpc: '2.0', id: 99, method: 'terminal/create', params: {},
    }) + '\n')))
    await closing
  } finally { await c.close().catch(() => {}) }
})
