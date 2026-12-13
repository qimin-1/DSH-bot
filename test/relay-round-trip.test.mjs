import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * Round-trip collaboration. Two defects made it impossible before:
 *
 *   1. `relayTargets` excluded every bot that had spoken in the chain, so a QA
 *      bot that found a defect could not hand it back to the engineer, and a
 *      member could not report to the chief.
 *   2. The chief's receipt was enqueued BEFORE the relay was computed, so a
 *      member that explicitly handed the work on also woke the chief — two
 *      competing starts, and the relay's own turn never reported back.
 */

function host(dataDir, script) {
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
            return { childId, result: (async () => ({ text: script(String(name)) }))() }
          },
          async sendMessage() { return { ok: true } },
        }
      }
      return undefined
    },
    tools: { register() {} },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, { dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled: false, hookSecret: '', sendTimeoutMs: 8000, deliveryStartMs: 60000 })
  return { routes }
}

const post = (routes, p, body) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))
const events = (dir) => fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
  .split('\n').filter(Boolean).map((line) => JSON.parse(line))

/** Wait until the event log has stopped growing, so the chain has settled. */
async function settle(dir, quietMs = 3) {
  let last = -1
  let stable = 0
  for (let i = 0; i < 400; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    let size = 0
    try { size = fs.statSync(path.join(dir, 'events.jsonl')).size } catch { size = 0 }
    if (size === last) {
      stable += 50
      if (stable >= quietMs * 1000) return
    } else {
      last = size
      stable = 0
    }
  }
}

const THREE = JSON.stringify({
  name: 'squad',
  bots: [
    { name: 'chief', persona: 'Coordinate the squad.' },
    { name: 'backend', persona: 'Build the service.' },
    { name: 'qa', persona: 'Verify the build.' },
  ],
})

test('a defect can be handed back to the engineer that spoke first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-relay-back-'))
  try {
    // backend builds, qa finds a defect and hands it back to backend, backend
    // fixes it, qa re-verifies. This is the loop the old `spoken` rule killed.
    const { routes } = host(dir, (name) => {
      if (name === 'chief') return '派发：@backend 请实现，完成后 @qa 验收'
      if (name === 'backend') return '实现完成，请 @qa 验收'
      if (name === 'qa') return '@backend 这个缺陷需要返工'
      return 'ok'
    })
    await post(routes, '/api/teamkit/import', { template: THREE })
    const sent = await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'chief', message: '实现并验收', detached: true })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    await settle(dir)
    const list = events(dir)
    const relays = list.filter((e) => e.kind === 'relay-queued')
    // backend → qa on the first hop, then qa → backend on the hand-back.
    assert.ok(relays.some((e) => e.detail.from === 'backend' && e.detail.to === 'qa'), 'forward hand-off happened')
    assert.ok(relays.some((e) => e.detail.from === 'qa' && e.detail.to === 'backend'),
      'the hand-back to an earlier speaker was NOT dropped: ' + JSON.stringify(relays.map((e) => e.detail)))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a member that hands the work on does not also wake the chief in that turn', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-relay-arb-'))
  try {
    const { routes } = host(dir, (name) => {
      if (name === 'chief') return '派发：@backend 实现'
      if (name === 'backend') return '实现完成，交给 @qa 验收'
      if (name === 'qa') return '验收通过，结果如上'
      return 'ok'
    })
    await post(routes, '/api/teamkit/import', { template: THREE })
    await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'chief', message: '实现并验收', detached: true })
    await settle(dir)
    const list = events(dir)
    // backend handed to qa: no receipt to the chief at that moment.
    const handoff = list.find((e) => e.kind === 'relay-handoff' && e.detail.from === 'backend')
    assert.ok(handoff, 'the hand-off is disclosed')
    const callbacks = list.filter((e) => e.kind === 'callback')
    assert.equal(callbacks.length, 1,
      'the chief is woken once, by the last hand of the chain: ' + JSON.stringify(callbacks.map((e) => e.detail)))
    assert.equal(callbacks[0].detail.from, 'qa', 'the last member reports')
    // The relay that ends the chain carries the dispatch contract.
    const relayTurns = list.filter((e) => e.kind === 'relay')
    assert.ok(relayTurns.some((e) => e.detail.bot === 'qa'), JSON.stringify(relayTurns.map((e) => e.detail)))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('relay depth still bounds the loop', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-relay-depth-'))
  try {
    // Every member hands to the other one forever.
    const { routes } = host(dir, (name) => {
      if (name === 'chief') return '@backend 开始'
      if (name === 'backend') return '@qa 继续'
      return '@backend 继续'
    })
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({
        name: 'squad',
        relayDepth: 2,
        bots: [
          { name: 'chief', persona: 'Coordinate.' },
          { name: 'backend', persona: 'Build.' },
          { name: 'qa', persona: 'Verify.' },
        ],
      }),
    })
    const sent = await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'chief', message: 'go', detached: true })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    await settle(dir)
    const relays = events(dir).filter((e) => e.kind === 'relay-queued')
    assert.ok(relays.length <= 2, 'depth 2 bounds the relay: ' + String(relays.length))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})