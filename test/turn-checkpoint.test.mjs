import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient } from './_client-build.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  DEFAULT_TURN_TIMEOUT_MS, MIN_TURN_TIMEOUT_MS, MAX_TURN_TIMEOUT_MS,
  normalizeTurnTimeout, makeTurnCheckpoint, pauseTurnCheckpoint, continuationPrompt,
} from '../lib/turn-checkpoint.js'
import { RoomStore } from '../lib/store.js'
import { apply } from '../lib/index.js'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

test('the bundle and code default to one hour with bounded overrides', () => {
  assert.equal(DEFAULT_TURN_TIMEOUT_MS, 3_600_000)
  assert.match(read('cordis.patch.yml'), /sendTimeoutMs: 3600000/)
  assert.match(read('lib/acp.js'), /ACP_DEFAULT_TIMEOUT_MS = 3600000/)
  assert.equal(normalizeTurnTimeout(undefined), DEFAULT_TURN_TIMEOUT_MS)
  assert.equal(normalizeTurnTimeout(-1), DEFAULT_TURN_TIMEOUT_MS)
  assert.equal(normalizeTurnTimeout(1), MIN_TURN_TIMEOUT_MS)
  assert.equal(normalizeTurnTimeout(Number.MAX_SAFE_INTEGER), MAX_TURN_TIMEOUT_MS)
})

test('a paused checkpoint keeps the original task and resume handle', () => {
  const running = makeTurnCheckpoint({
    id: 'turn-1', message: 'search the news', childId: 'child-1', dispatch: true,
    relay: { from: 'chief', hop: 1, depth: 4 }, startedAt: 100,
  })
  const paused = pauseTurnCheckpoint(running, 'budget expired', 'child-1')
  assert.equal(paused.status, 'paused')
  assert.equal(paused.childId, 'child-1')
  assert.equal(paused.message, 'search the news')
  assert.equal(paused.startedAt, 100)
  assert.ok(paused.pausedAt > 0)
  const prompt = continuationPrompt(paused)
  assert.match(prompt, /不要重复已完成步骤/)
  assert.match(prompt, /search the news/)
  assert.match(prompt, /budget expired/)
})

test('RoomStore persists a paused turn and clears it only after resume succeeds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-checkpoint-'))
  try {
    const store = new RoomStore({ dataDir: dir })
    const room = store.upsert({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] })
    const bot = room.bots.find((b) => b.name === 'chief')
    store.bindChild(room.id, 'chief', 'child-keep', 2)
    const paused = pauseTurnCheckpoint(makeTurnCheckpoint({
      id: 'turn-persist', message: 'continue the search', childId: 'child-keep',
    }), 'timeout')
    assert.equal(store.setPendingTurn(room.id, 'chief', paused).ok, true)
    const reloaded = new RoomStore({ dataDir: dir })
    const saved = reloaded.byName('research').bots.find((b) => b.name === 'chief')
    assert.equal(saved.childId, 'child-keep')
    assert.equal(saved.pendingTurn.id, 'turn-persist')
    assert.equal(saved.pendingTurn.status, 'paused')
    assert.equal(reloaded.clearPendingTurn(room.id, 'chief', 'wrong-turn').changed, false)
    assert.equal(reloaded.clearPendingTurn(room.id, 'chief', 'turn-persist').changed, true)
    assert.equal(reloaded.byName('research').bots.find((b) => b.name === 'chief').pendingTurn, undefined)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('native timeout paths pause instead of forgetting the child', () => {
  const index = read('lib/index.js')
  const freshFailure = index.slice(index.indexOf('if (failure) {', index.indexOf('let result')), index.indexOf('if (reply) {', index.indexOf('let result')))
  assert.match(freshFailure, /return pauseTurn\(failure, act\.childId\)/)
  // A timeout still pauses. Only a provider effort rejection learns the allowed
  // set and retries with a fresh child; that branch is gated by the raw error.
  assert.match(freshFailure, /const rawEffortError = recentEffortError\(act\.childId\)/)
  assert.match(freshFailure, /const learned = rawEffortError \? effortCaps\.learn/)
  assert.match(freshFailure, /nearestReasoningEffort\(run\.reasoningEffort, learned\.efforts\)/)
  assert.match(freshFailure, /effortRetry: true/)
  assert.match(index, /emit\('send-paused'/)
  assert.match(index, /path: '\/api\/teamkit\/resume'/)
  assert.match(index, /continuationPrompt\(pending\)/)
  assert.match(index, /sendTimeoutMs: DEFAULT_TURN_TIMEOUT_MS/)
})

test('the panel exposes resume and no live-work surface of its own', () => {
  const client = productClient()
  assert.match(client, /API \+ '\/resume'/)
  assert.match(client, /bot\.pendingTurn/)
  // 0.41.2 removed the full-screen overlay; 0.41.3 removed the in-transcript
  // work card too. A running turn is reported by the header badges and the
  // member rows only, so neither the overlay nor the card may come back.
  assert.doesNotMatch(client, /function WorkTheater\(/)
  assert.doesNotMatch(client, /tk-workTheater|createPortal|setTheater/)
  assert.doesNotMatch(client, /function WorkCard\(/)
  assert.doesNotMatch(client, /tk4-live\b|tk4-phases|tk4-timeline|tk4-expand/)
  assert.match(client, /activeBots\.size \? activeBots\.size \+ ' 位在跑'/)
  assert.match(client, /turnTimeoutMs = Number\(status && status\.runDefaults && status\.runDefaults\.sendTimeoutMs\)/)
})

test('a failed native turn can be explicitly resumed on the same child through the real routes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-resume-route-'))
  const routes = new Map()
  const listeners = new Map()
  const sent = []
  const rootAgent = { session: { id: 'root' }, options: { provider: 'test', model: 'mock' } }
  const ctx = {
    effect(fn) { fn() },
    on(name, fn) { listeners.set(name, fn); return () => {} },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'agentTeams') return { setEnabled: async () => {} }
      if (name === 'subagents') return {
        startActivation() {
          return { childId: 'child-native', result: Promise.resolve({ stopReason: 'error', diagnostic: 'controlled stop' }) }
        },
        async sendMessage(_agent, childId, content) {
          sent.push({ childId, content })
          if (typeof listeners.get('session/event') !== 'function' || typeof listeners.get('agent/turn-stopping') !== 'function') {
            throw new Error('missing listeners: ' + [...listeners.keys()].join(','))
          }
          listeners.get('session/event')({ id: childId }, {
            type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'resumed ok' }] } },
          })
          listeners.get('agent/turn-stopping')({ agent: { session: { id: childId } } })
          return { ok: true }
        },
      }
      return undefined
    },
    tools: { register() {} },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  const call = async (route, body) => {
    const response = await routes.get(route).fetch(new Request('http://local' + route, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }))
    return { status: response.status, body: await response.json() }
  }
  try {
    apply(ctx, { dataDir: dir, contextBankDir: path.join(dir, 'bank'), routinesEnabled: false })
    const imported = await call('/api/teamkit/import', {
      template: JSON.stringify({ name: 'research', bots: [{ name: 'chief', persona: 'Coordinate.' }] }),
    })
    assert.equal(imported.body.ok, true)
    const first = await call('/api/teamkit/send', { room: 'research', bot: 'chief', message: 'search and keep evidence' })
    assert.equal(first.body.ok, false)
    assert.equal(first.body.failures.length, 1)
    const pausedRoom = JSON.parse(fs.readFileSync(path.join(dir, 'rooms.json'), 'utf8')).rooms.find((r) => r.name === 'research')
    const paused = pausedRoom.bots.find((b) => b.name === 'chief')
    assert.equal(paused.childId, 'child-native')
    assert.equal(paused.pendingTurn.status, 'paused')
    assert.equal(paused.pendingTurn.message, 'search and keep evidence')
    const resumed = await call('/api/teamkit/resume', { room: 'research', bot: 'chief' })
    assert.equal(sent.length, 1, fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8'))
    assert.equal(resumed.body.ok, true, JSON.stringify(resumed.body) + '\n' + fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8'))
    assert.equal(sent[0].childId, 'child-native')
    assert.match(sent[0].content[0].text, /不要重复已完成步骤/)
    const doneRoom = JSON.parse(fs.readFileSync(path.join(dir, 'rooms.json'), 'utf8')).rooms.find((r) => r.name === 'research')
    assert.equal(doneRoom.bots.find((b) => b.name === 'chief').pendingTurn, undefined)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
