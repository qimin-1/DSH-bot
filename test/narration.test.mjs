import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createNarration, isPassText } from '../lib/narration.js'

test('the first line is published immediately and the same line is never repeated', () => {
  const narration = createNarration({ now: () => 1000 })
  assert.equal(narration.offer('c1\u0000t1', '  I will check the config first.  '), 'I will check the config first.')
  assert.equal(narration.offer('c1\u0000t1', 'I will check the config first.'), '', 'a duplicate is dropped')
  assert.equal(narration.last('c1\u0000t1'), 'I will check the config first.')
})

test('later lines are throttled, capped per turn, and pass markers never post', () => {
  let at = 0
  const narration = createNarration({ minGapMs: 4000, maxLines: 3, now: () => at })
  assert.equal(narration.offer('c', 'first'), 'first')
  at += 1000
  assert.equal(narration.offer('c', 'too soon'), '', 'inside the gap')
  at += 3000
  assert.equal(narration.offer('c', 'second'), 'second')
  at += 5000
  assert.equal(narration.offer('c', 'third'), 'third')
  at += 9000
  assert.equal(narration.offer('c', 'fourth'), '', 'cap reached')
  assert.equal(narration.offer('other', 'pass'), '')
  assert.equal(narration.offer('other', ' (PASS) '), '')
  assert.equal(narration.offer('other', '（静默。）'), '（静默。）', 'only an explicit pass marker is silence')
})

test('a new turn on the same child gets a fresh budget', () => {
  let at = 0
  const narration = createNarration({ minGapMs: 0, maxLines: 1, now: () => at })
  assert.equal(narration.offer('c\u0000t1', 'one'), 'one')
  assert.equal(narration.offer('c\u0000t1', 'two'), '')
  at += 1
  assert.equal(narration.offer('c\u0000t2', 'one'), 'one', 'a new turn is a new key')
})

test('the tracker stays bounded', () => {
  const narration = createNarration()
  for (let i = 0; i < 400; i += 1) narration.offer('child-' + i, 'line ' + i)
  assert.ok(narration.last('child-399'))
  assert.equal(narration.last('child-0'), '', 'the oldest entry was swept')
})

test('a long interim line is clipped, so the full final answer is still posted', () => {
  const narration = createNarration({ maxChars: 300, now: () => 0 })
  const line = narration.offer('c', 'x'.repeat(900))
  assert.equal(line.length, 300)
  assert.ok(line.endsWith('…'))
  assert.notEqual(narration.last('c'), 'x'.repeat(900), 'the full answer differs from the clipped note')
})

test('pass detection only matches the marker, not prose about passing', () => {
  for (const value of ['', '  ', 'pass', '(pass)', 'Pass.', ' ( P A S S ) ']) {
    assert.equal(isPassText(value), value.trim().toUpperCase().includes('P A S S') ? false : true)
  }
  assert.equal(isPassText('passing the build now'), false)
  assert.equal(isPassText('I will pass this to the lead'), false)
})