import { test } from 'node:test'
import assert from 'node:assert/strict'
import { progressSignature, recordProgress, DEFAULT_STAGNATION_LIMIT } from '../lib/stagnation.js'

test('a signature changes when the ask, the answer or the error changes', () => {
  const base = progressSignature({ message: 'check the log', text: 'no errors', error: '' })
  assert.notEqual(base, progressSignature({ message: 'check the disk', text: 'no errors', error: '' }))
  assert.notEqual(base, progressSignature({ message: 'check the log', text: 'one error', error: '' }))
  assert.notEqual(base, progressSignature({ message: 'check the log', text: 'no errors', error: 'timeout' }))
  // Reformatting is not progress.
  assert.equal(base, progressSignature({ message: 'check  the\nlog', text: ' no  errors ', error: '' }))
  // No prompt text is kept in chain state.
  assert.ok(!base.includes('check the log'))
  assert.ok(!base.includes('no errors'))
})

test('only an unchanged signature accumulates toward stagnation', () => {
  const state = new Map()
  const sig = progressSignature({ message: 'a', text: 'b' })
  const first = recordProgress(state, 'chief', sig)
  assert.deepEqual(first, { progressed: true, count: 1, stagnant: false })
  const second = recordProgress(state, 'chief', sig)
  assert.equal(second.progressed, false)
  assert.equal(second.count, 2)
  // A different result resets the counter: real progress is never called a loop.
  const changed = recordProgress(state, 'chief', progressSignature({ message: 'a', text: 'c' }))
  assert.equal(changed.progressed, true)
  assert.equal(changed.count, 1)
  assert.equal(changed.stagnant, false)
})

test('a chain that repeats itself is flagged at the limit, per bot', () => {
  const state = new Map()
  const sig = progressSignature({ message: 'same', text: 'same' })
  let flagged = null
  for (let i = 0; i < DEFAULT_STAGNATION_LIMIT; i += 1) {
    flagged = recordProgress(state, 'chief', sig)
  }
  assert.equal(flagged.stagnant, true)
  assert.equal(flagged.count, DEFAULT_STAGNATION_LIMIT)
  // Another bot in the same chain keeps its own counter.
  const other = recordProgress(state, 'scout', sig)
  assert.equal(other.count, 1)
  assert.equal(other.stagnant, false)
})

test('a limit below two is raised, and the state map stays bounded', () => {
  const state = new Map()
  const sig = progressSignature({ message: 'x', text: 'y' })
  // The floor is two: the first repeat is a duplicate, the second is a loop.
  recordProgress(state, 'a', sig)
  const second = recordProgress(state, 'a', sig, 1)
  assert.equal(second.stagnant, true, 'a limit of one is raised to two')
  for (let i = 0; i < 400; i += 1) recordProgress(state, 'bot-' + i, sig)
  assert.ok(state.size <= 256)
})
