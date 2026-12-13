import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * Concurrency. One room queue used to serialize every member, so a broadcast
 * of one question to four members was four sequential turns. Members have
 * separate child sessions, so they can overlap; the invariant that matters is
 * that one member never runs two turns at once, and that an ordered broadcast
 * or a relay still sees the previous turn.
 */

function host(dataDir, { turnMs = 200 } = {}) {
  const routes = new Map()
  const listeners = new Map()
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  const live = new Map()
  const overlaps = []
  // [start, end] of every member turn: concurrency is a fact about order.
  const spans = []
  const open = (bot) => {
    if (live.get(bot)) overlaps.push(bot)
    live.set(bot, true)
    const span = { bot, start: Date.now(), end: 0 }
    spans.push(span)
    return span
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
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'subagents') {
        return {
          startActivation({ name }) {
            const childId = 'child-' + name
            const bot = String(name).replace(/-\d+$/, '')
            const span = open(bot)
            return {
              childId,
              result: (async () => {
                await new Promise((resolve) => setTimeout(resolve, turnMs))
                span.end = Date.now()
                live.delete(bot)
                return { text: 'reply from ' + bot }
              })(),
            }
          },
          // A resumed child answers through the session stream, like a real one.
          async sendMessage(agent, childId) {
            const bot = String(childId).replace(/^child-/, '').replace(/-\d+$/, '')
            const span = open(bot)
            await new Promise((resolve) => setTimeout(resolve, turnMs))
            span.end = Date.now()
            live.delete(bot)
            fire('session/event', { id: childId }, {
              type: 'assistant/message',
              data: { message: { content: [{ type: 'text', text: 'reply from ' + bot }] } },
            })
            fire('agent/turn-stopping', { agent: { session: { id: childId } } })
            return { ok: true }
          },
        }
      }
      return undefined
    },
    tools: { register() {} },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, { dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled: false, hookSecret: '', sendTimeoutMs: 8000, deliveryStartMs: 60000, maxConcurrency: 4 })
  return { routes, overlaps, spans }
}

const post = (routes, p, body) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))

async function settle(dir, quietMs = 2) {
  let last = -1
  let stable = 0
  for (let i = 0; i < 300; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    let size = 0
    try { size = fs.statSync(path.join(dir, 'events.jsonl')).size } catch { size = 0 }
    if (size === last) {
      stable += 50
      if (stable >= quietMs * 1000) return
    } else { last = size; stable = 0 }
  }
}

const FIVE = JSON.stringify({
  name: 'squad',
  bots: [
    { name: 'chief', persona: 'Coordinate.' },
    { name: 'a1', persona: 'One.' },
    { name: 'a2', persona: 'Two.' },
    { name: 'a3', persona: 'Three.' },
  ],
})

test('an independent broadcast runs the members concurrently, not one after another', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-par-'))
  try {
    const { routes, spans } = host(dir, { turnMs: 300 })
    await post(routes, '/api/teamkit/import', { template: FIVE })
    await post(routes, '/api/teamkit/send', { room: 'squad', all: true, message: 'status please' })
    // A serial scheduler asks for the next member only once the previous turn
    // is over; a concurrent one asks for all of them first. The clock is not
    // asserted: a finished turn is written out in synchronous file calls that
    // hold the event loop, so when the disk is busy (the whole suite running
    // at once) every timer stretches and the total says nothing about order.
    const turns = spans.filter((span) => span.end > 0)
    assert.equal(turns.length, JSON.parse(FIVE).bots.length, 'one finished turn per member: ' + JSON.stringify(spans.map((span) => span.bot)))
    const firstEnd = Math.min(...turns.map((span) => span.end))
    const lastStart = Math.max(...turns.map((span) => span.start))
    assert.ok(lastStart < firstEnd, 'every member was started before the first one finished; starts +'
      + turns.map((span) => span.start - turns[0].start).join(',') + ' ends +' + turns.map((span) => span.end - turns[0].start).join(','))
    assert.deepEqual(turns.map((span) => span.bot).sort(), JSON.parse(FIVE).bots.map((bot) => bot.name).sort())
    const replies = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
      .filter((e) => e.kind === 'reply')
    assert.equal(replies.length, 4, 'every member answered')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('two messages for the SAME member stay serialized', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-par-same-'))
  try {
    const { routes, overlaps } = host(dir, { turnMs: 180 })
    await post(routes, '/api/teamkit/import', { template: FIVE })
    // Two detached sends to the same bot: the second must wait for the first.
    await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'a1', message: 'first', detached: true })
    await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'a1', message: 'second', detached: true })
    await settle(dir)
    assert.deepEqual(overlaps, [], 'the same member never overlapped itself')
    const replies = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
      .filter((e) => e.kind === 'reply' && e.detail.bot === 'a1')
    assert.equal(replies.length, 2)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the concurrency bound is enforced', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-par-bound-'))
  try {
    const routes = new Map()
    const rootAgent = { session: { id: 'r' }, options: { provider: 'vendor', model: 'm' } }
    let peak = 0
    let running = 0
    const ctx = {
      effect(fn) { fn() },
      on() { return () => {} },
      get(name) {
        if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
        if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
        if (name === 'subagents') {
          return {
            startActivation({ name }) {
              running += 1
              peak = Math.max(peak, running)
              return {
                childId: 'child-' + name,
                result: (async () => {
                  await new Promise((resolve) => setTimeout(resolve, 120))
                  running -= 1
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
    apply(ctx, {
      dataDir: dir, contextBankDir: path.join(dir, 'bank'),
      routinesEnabled: false, hookSecret: '', sendTimeoutMs: 8000, deliveryStartMs: 60000, maxConcurrency: 2,
    })
    await post(routes, '/api/teamkit/import', { template: FIVE })
    await post(routes, '/api/teamkit/send', { room: 'squad', all: true, message: 'go' })
    assert.ok(peak <= 2, 'never more than maxConcurrency turns at once: peak=' + String(peak))
    assert.ok(peak >= 2, 'and it really did overlap up to the bound: peak=' + String(peak))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})