import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * Routines. Before this the API was read-only, the scheduled send was hardcoded
 * to one turn (a scheduled chief could never dispatch), the loop awaited each
 * room serially, and standalone bots were not covered at all.
 */

function host(dataDir, { routinesEnabled = false } = {}) {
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
          startActivation({ name }) { return { childId: 'child-' + name, result: (async () => ({ text: 'ok from ' + name }))() } },
          async sendMessage() { return { ok: true } },
        }
      }
      return undefined
    },
    tools: { register() {} },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, { dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled, hookSecret: '', sendTimeoutMs: 5000, deliveryStartMs: 60000, tickMs: 60000 })
  return { routes }
}

const post = (routes, p, body) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))
const get = (routes, p) => routes.get(p.split('?')[0]).fetch(new Request('http://local' + p)).then(async (r) => r.json())

async function importRoom(routes, name = 'ops') {
  const made = await post(routes, '/api/teamkit/import', {
    template: JSON.stringify({ name, bots: [{ name: 'chief', persona: 'Lead.' }, { name: 'scout', persona: 'Research.' }] }),
  })
  assert.equal(made.body.ok, true, JSON.stringify(made.body))
}

test('a routine can be added, listed, updated, toggled and deleted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-routines-'))
  try {
    const { routes } = host(dir)
    await importRoom(routes)
    const added = await post(routes, '/api/teamkit/routines', {
      room: 'ops', action: 'add', name: 'morning', cron: '0 9 * * *', prompt: 'morning report', bot: 'scout', maxTurns: 6,
    })
    assert.equal(added.body.ok, true, JSON.stringify(added.body))
    assert.equal(added.body.routines.length, 1)
    const routine = added.body.routines[0]
    assert.equal(routine.bot, 'scout')
    assert.equal(routine.maxTurns, 6)
    assert.equal(routine.enabled, true)
    assert.ok(routine.nextRun, 'a valid cron has a next run')
    // Update the prompt and the bot.
    const updated = await post(routes, '/api/teamkit/routines', {
      room: 'ops', action: 'update', id: routine.id, prompt: 'evening report', bot: 'chief',
    })
    assert.equal(updated.body.routines[0].prompt, 'evening report')
    assert.equal(updated.body.routines[0].bot, 'chief')
    // Toggle off.
    const off = await post(routes, '/api/teamkit/routines', { room: 'ops', action: 'toggle', index: 0, enabled: false })
    assert.equal(off.body.routines[0].enabled, false)
    // Delete.
    const gone = await post(routes, '/api/teamkit/routines', { room: 'ops', action: 'delete', index: 0 })
    assert.equal(gone.body.routines.length, 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('invalid input is refused instead of saved', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-routines-bad-'))
  try {
    const { routes } = host(dir)
    await importRoom(routes)
    assert.equal((await post(routes, '/api/teamkit/routines', {
      room: 'ops', action: 'add', cron: 'not a cron', prompt: 'x',
    })).status, 400)
    assert.equal((await post(routes, '/api/teamkit/routines', {
      room: 'ops', action: 'add', cron: '0 9 * * *', prompt: '',
    })).status, 400)
    assert.equal((await post(routes, '/api/teamkit/routines', {
      room: 'ops', action: 'add', cron: '0 9 * * *', prompt: 'x', bot: 'ghost',
    })).status, 400)
    assert.equal((await post(routes, '/api/teamkit/routines', {
      room: 'ghost', action: 'add', cron: '0 9 * * *', prompt: 'x',
    })).status, 404)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('run-now starts the routine immediately with its own turn budget', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-routines-now-'))
  try {
    const { routes } = host(dir)
    await importRoom(routes)
    await post(routes, '/api/teamkit/routines', {
      room: 'ops', action: 'add', cron: '0 9 * * *', prompt: 'check the queue', bot: 'scout', maxTurns: 5,
    })
    const ran = await post(routes, '/api/teamkit/routines', { room: 'ops', action: 'run-now', index: 0 })
    assert.equal(ran.body.ok, true, JSON.stringify(ran.body))
    // The route reports that the run STARTED; the final status is written by the
    // runner below, never speculated here — a speculative write is exactly what
    // undid a delete the operator made while the run was in flight.
    assert.equal(ran.body.started, true)
    await new Promise((resolve) => setTimeout(resolve, 300))
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
    const fired = events.filter((e) => e.kind === 'routine')
    // Two records by design: the route records the operator's intent, the
    // runner records the completed fire. Both name the same reason and bot.
    assert.ok(fired.length >= 1, JSON.stringify(events.map((e) => e.kind)))
    assert.ok(fired.every((e) => e.detail.reason === 'run-now'))
    assert.equal(fired[fired.length - 1].detail.bot, 'scout')

    // The turn really went to the routine's own bot, not only to the lead.
    assert.ok(events.some((e) => e.kind === 'send' && e.detail.bot === 'scout'))
    const after = await get(routes, '/api/teamkit/routines?room=ops')
    assert.equal(after.routines[0].lastStatus, 'ok')
    assert.ok(after.routines[0].lastRunAt > 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a routine on a standalone bot is schedulable too', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-routines-solo-'))
  try {
    const { routes } = host(dir)
    const solo = await post(routes, '/api/teamkit/standalone', {
      label: 'Solo', name: 'solo', persona: 'Work alone.',
    })
    assert.equal(solo.body.ok, true, JSON.stringify(solo.body))
    const added = await post(routes, '/api/teamkit/routines', {
      room: 'solo', action: 'add', cron: '0 9 * * *', prompt: 'daily check',
    })
    assert.equal(added.body.ok, true, JSON.stringify(added.body))
    assert.equal(added.body.routines.length, 1)
    // The runnable set the scheduler iterates includes it.
    const health = await get(routes, '/api/teamkit/health')
    assert.ok(health.bots.some((b) => b.room === 'solo'), 'health covers standalone bots')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
test('both `op` and `action` name the same operation', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-routine-op-'))
  try {
    const { routes } = host(dir)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    // `add` with `op`, then a name-only `update` with `op`, then a toggle, then
    // a delete — the sequence the panel's routine editor sends.
    const added = await post(routes, '/api/teamkit/routines', {
      room: 'ops', op: 'add', cron: '*/30 * * * *', prompt: 'self check', maxTurns: 4,
    })
    assert.equal(added.body.ok, true, JSON.stringify(added.body))
    assert.equal(added.body.routines.length, 1)
    const updated = await post(routes, '/api/teamkit/routines', {
      room: 'ops', op: 'update', index: 0, name: '定时自检', enabled: false,
    })
    assert.equal(updated.body.ok, true, JSON.stringify(updated.body))
    assert.equal(updated.body.routines[0].name, '定时自检')
    assert.equal(updated.body.routines[0].enabled, false)
    // A name-only update must not clear the cron it did not mention.
    assert.equal(updated.body.routines[0].cron, '*/30 * * * *')
    const deleted = await post(routes, '/api/teamkit/routines', { room: 'ops', op: 'delete', index: 0 })
    assert.equal(deleted.body.ok, true, JSON.stringify(deleted.body))
    assert.equal(deleted.body.routines.length, 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a delete during a run-now is not resurrected by the run finishing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-routine-race-'))
  try {
    const { routes } = host(dir)
    await importRoom(routes)
    await post(routes, '/api/teamkit/routines', {
      room: 'ops', action: 'add', cron: '0 9 * * *', prompt: 'race check', bot: 'scout', maxTurns: 2,
    })
    // Fire and delete in the same tick: the run's bookkeeping must find no
    // routine to patch instead of writing the deleted record back.
    await post(routes, '/api/teamkit/routines', { room: 'ops', action: 'run-now', index: 0 })
    await post(routes, '/api/teamkit/routines', { room: 'ops', action: 'delete', index: 0 })
    await new Promise((resolve) => setTimeout(resolve, 400))
    const after = await get(routes, '/api/teamkit/routines?room=ops')
    assert.equal(after.routines.length, 0, JSON.stringify(after.routines))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
