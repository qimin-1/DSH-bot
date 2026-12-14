import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { apply } from '../lib/index.js'
import { RoomStore } from '../lib/store.js'

function fixture(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-tick-'))
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }))
  const store = new RoomStore({ dataDir })
  const room = store.upsert({
    name: 'ops', bots: [{ name: 'chief', persona: 'Manage the team.' }],
    routines: ['alpha', 'beta'].map((id) => ({
      id, cron: '* * * * *', enabled: true, bot: 'chief', prompt: '核对 ' + id,
    })),
  })
  return { store, room, dataDir }
}

function host(dataDir, activate, scheduled = false) {
  const routes = new Map()
  const cleanups = []
  const root = { session: { id: 'session' }, options: { provider: 'model', model: 'mock' } }
  apply({
    effect(fn) { cleanups.push(fn()) }, on() { return () => {} },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: root }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'subagents') return { startActivation: activate }
    },
    tools: { register() {} },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }, { dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled: scheduled, tickMs: 5000 })
  return {
    stop() { for (const cleanup of cleanups) if (typeof cleanup === 'function') cleanup() },
    async op(body) {
      const route = routes.get('/api/teamkit/routines')
      const req = new Request('http://host/api/teamkit/routines', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ room: 'ops', ...body }),
      })
      return (await route.fetch(req)).json()
    },
  }
}

async function waitUntil(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return
    await setImmediate()
  }
  assert.fail('routine did not reach the expected state')
}

test('a persisted schedule slot survives restart and a stale array index cannot claim another routine', (t) => {
  const { store, room, dataDir } = fixture(t)
  const minute = 100
  const alpha = room.routines[0]
  assert.equal(store.claimRoutineMinute(room.id, 0, alpha, minute), true)
  assert.equal(store.claimRoutineMinute(room.id, 0, alpha, minute), false)
  const again = new RoomStore({ dataDir })
  const copy = again.byName('ops')
  assert.equal(again.claimRoutineMinute(room.id, 0, copy.routines[0], minute), false)
  assert.equal(again.claimRoutineMinute(room.id, 0, copy.routines[0], minute + 1), true)
  again.updateRoom(room.id, { routines: [copy.routines[1]] })
  assert.equal(store.claimRoutineMinute(room.id, 0, alpha, minute + 1), false)
  assert.equal(store.byName('ops').routines[0].lastScheduledMinute, undefined)
})

test('deleting a running routine cannot transfer its result to the next one', async (t) => {
  const { store, dataDir } = fixture(t)
  const deferred = Promise.withResolvers()
  let started = false
  const api = host(dataDir, () => {
    started = true
    return { childId: 'chief-a', result: deferred.promise }
  })
  t.after(() => api.stop())
  assert.equal((await api.op({ action: 'run-now', id: 'alpha' })).started, true)
  await waitUntil(() => started)
  assert.equal((await api.op({ action: 'delete', id: 'alpha' })).ok, true)
  deferred.resolve({ text: '完成' })
  const file = path.join(dataDir, 'events.jsonl')
  await waitUntil(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('"kind":"routine"'))
  const list = store.byName('ops').routines
  assert.equal(list.length, 1)
  assert.equal(list[0].id, 'beta')
  assert.equal(list[0].lastStatus, undefined)
  assert.equal(list[0].lastRunAt, undefined)
})

test('restarting the actual timer in the same cron minute does not trigger a second turn', async (t) => {
  const { store, room, dataDir } = fixture(t)
  store.updateRoom(room.id, { routines: [room.routines[0]] })
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.UTC(2026, 10, 1, 8, 1) })
  let starts = 0
  const run = () => {
    starts++
    return { childId: 'fake-' + starts, result: Promise.resolve({ text: '完成' }) }
  }
  const first = host(dataDir, run, true)
  t.mock.timers.tick(5000)
  await waitUntil(() => store.byName('ops').routines[0].lastStatus === 'ok')
  first.stop()
  assert.equal(starts, 1)
  const restarted = host(dataDir, run, true)
  t.after(() => restarted.stop())
  t.mock.timers.tick(5000)
  await setImmediate()
  assert.equal(starts, 1)
  assert.equal(store.byName('ops').routines[0].lastScheduledMinute, Math.floor(Date.now() / 60000))
})
