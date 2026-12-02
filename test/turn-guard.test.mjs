import { test } from 'node:test'
import assert from 'node:assert/strict'
import { callerSessionId, activeCallerTurn, raceAbort } from '../lib/turn-guard.js'
import fs from 'node:fs'

test('callerSessionId reads the session id, then the agent id', () => {
  assert.equal(callerSessionId({ session: { id: 's-1' }, id: 'a-1' }), 's-1')
  assert.equal(callerSessionId({ id: 'a-2' }), 'a-2')
  assert.equal(callerSessionId(null), '')
  assert.equal(callerSessionId({}), '')
})

test('activeCallerTurn only sees a live turn registration', () => {
  const live = new Map([['s-1', { room: 'research-lab', bot: 'collector' }]])
  assert.deepEqual(activeCallerTurn(live, { session: { id: 's-1' } }), { room: 'research-lab', bot: 'collector' })
  assert.equal(activeCallerTurn(live, { session: { id: 's-2' } }), null)
  assert.equal(activeCallerTurn(null, { session: { id: 's-1' } }), null)
})

test('a live bot caller is recognised so the host can defer its send', () => {
  const live = new Map([['s-1', { room: 'research-lab', bot: 'collector' }]])
  assert.deepEqual(activeCallerTurn(live, { session: { id: 's-1' } }), { room: 'research-lab', bot: 'collector' })
  // A call from outside a bot turn (operator, hook, routine) is not deferred.
  assert.equal(activeCallerTurn(live, { session: { id: 's-2' } }), null)
  const index = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.match(index, /const callerTurn = activeCallerTurn\(workBySession, exec && exec\.agent\)/)
  // 0.37.8: the handoff continues the caller's chain so the relay budget and
  // spoken set carry over instead of resetting into an infinite ping-pong.
  assert.match(index, /void queueFanout\(room, names, a\.message, null, \{ dispatch: true, parentChain: callerTurn\.chain \|\| null \}\)/)
  assert.match(index, /deferred: true, queued: true/)
})

test('raceAbort rejects a promise that outlives its turn budget', async () => {
  const never = new Promise(() => {})
  const signal = AbortSignal.timeout(15)
  await assert.rejects(raceAbort(never, signal, 'turn timed out'), /turn timed out/)
})

test('raceAbort passes through a settled promise and a pre-aborted signal', async () => {
  assert.equal(await raceAbort(Promise.resolve('ok'), AbortSignal.timeout(1000), 'nope'), 'ok')
  const aborted = new AbortController()
  aborted.abort()
  await assert.rejects(raceAbort(Promise.resolve('late'), aborted.signal, 'already aborted'), /already aborted/)
})

test('raceAbort absorbs a late rejection after a pre-aborted signal', async () => {
  const aborted = new AbortController()
  aborted.abort()
  let fail
  const later = new Promise((resolve, reject) => { fail = reject })
  await assert.rejects(raceAbort(later, aborted.signal, 'already aborted'), /already aborted/)
  fail(new Error('provider failed after cancellation'))
  await new Promise((resolve) => setImmediate(resolve))
})