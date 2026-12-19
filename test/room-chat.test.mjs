import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseMentions, staticTargets, relayTargets,
  normalizeResponder, normalizeRelayDepth,
  DEFAULT_RELAY_DEPTH, MAX_RELAY_DEPTH,
} from '../lib/room-chat.js'

const bots = [
  { name: 'sre', label: '运维' },
  { name: 'qa', label: 'QA' },
  { name: 'writer', label: 'All Hands' },
]

test('mentions match labels and slugs with word boundaries', () => {
  const all = parseMentions('请 @运维 看一下 @QA，多谢', bots)
  assert.deepEqual(all.names, ['sre', 'qa'])
  assert.equal(all.everyone, false)
  assert.deepEqual(parseMentions('@sre', bots).names, ['sre'])
  // Email/local parts and glue on both sides are not mentions. A slash
  // before the @ is a boundary, not a word character: /@QA is a real mention
  // under the word-character rule (Chinese prose touches like 中文@QA are not).
  assert.deepEqual(parseMentions('me@运维 @QA中文', bots).names, [])
  assert.deepEqual(parseMentions('/@QA', bots).names, ['qa'])
  // A member owns the exact @All Hands token; it is not @all.
  const hands = parseMentions('@All Hands status', bots)
  assert.deepEqual(hands.names, ['writer'])
  assert.equal(hands.everyone, false)
})

test('everyone and all expand only when no member owns the token', () => {
  assert.equal(parseMentions('@everyone standup', bots).everyone, true)
  assert.equal(parseMentions('**@all** standup', bots).everyone, true)
  assert.deepEqual(parseMentions('@everyone調査', bots).names, [])
  assert.equal(parseMentions('@everyone調査', bots).everyone, false)
})

test('a mention inside code or a link target is an example, never a handoff', () => {
  // A bot that quotes `@QA` in a snippet must not start a relay turn, and a
  // Markdown link must not resolve to a member whose name is in its URL.
  assert.deepEqual(parseMentions('用 `@QA` 这个写法', bots).names, [])
  assert.deepEqual(parseMentions('示例：\n```\n@QA 会接手\n```\n', bots).names, [])
  assert.deepEqual(parseMentions('见 [文档](https://x/@QA)', bots).names, [])
  assert.equal(parseMentions('`@everyone` 只是示例', bots).everyone, false)
  // Prose outside the code still routes.
  assert.deepEqual(parseMentions('示例 `@sre` 但请 @QA 接手', bots).names, ['qa'])
  // An unterminated fence still swallows the rest, so a truncated reply cannot
  // hand off to everyone by accident.
  assert.deepEqual(parseMentions('```\n@QA', bots).names, [])
})

test('reply policy mirrors the reference room modes', () => {
  const room = { lead: 'sre', bots, responder: 'auto' }
  assert.equal(staticTargets(room, '磁盘满了'), null)
  room.responder = 'lead'
  assert.deepEqual(staticTargets(room, '磁盘满了'), ['sre'])
  room.responder = 'mentions'
  assert.deepEqual(staticTargets(room, '磁盘满了'), [])
  room.responder = 'everyone'
  assert.deepEqual(staticTargets(room, '磁盘满了'), ['sre', 'qa', 'writer'])
  // An explicit mention always wins over the room policy.
  room.responder = 'lead'
  assert.deepEqual(staticTargets(room, '@QA 看一下'), ['qa'])
  assert.deepEqual(staticTargets(room, '@everyone 看一下'), ['sre', 'qa', 'writer'])
})

test('relay is depth bounded, no self-loop and no @everyone stampede', () => {
  assert.deepEqual(relayTargets('@QA please verify', bots, 'sre', new Set(), 1, 4), ['qa'])
  // A bot that already spoke may be mentioned again: a QA defect has to be
  // handable back to the engineer, and a member has to be able to report to
  // the chief. Only self-mention and a repeat inside one reply are dropped;
  // hop/maxTurns/stagnation bound the loop.
  assert.deepEqual(relayTargets('@QA please verify', bots, 'sre', new Set(['qa']), 1, 4), ['qa'])
  assert.deepEqual(relayTargets('@QA @QA again', bots, 'sre', new Set(), 1, 4), ['qa'])
  assert.deepEqual(relayTargets('@sre please verify', bots, 'sre', new Set(), 1, 4), [])
  assert.deepEqual(relayTargets('@everyone please verify', bots, 'sre', new Set(), 1, 4), [])
  assert.deepEqual(relayTargets('@QA please verify', bots, 'sre', new Set(), 4, 4), [])
  assert.deepEqual(relayTargets('@QA @writer', bots, 'sre', new Set(), 1, 4), ['qa', 'writer'])
})

test('responder and relay defaults are stable and bounded', () => {
  assert.equal(normalizeResponder(undefined, [bots[0]]), 'lead')
  assert.equal(normalizeResponder(undefined, bots), 'auto')
  assert.equal(normalizeResponder('mentions', bots), 'mentions')
  assert.equal(normalizeResponder('bogus', [bots[0]]), 'lead')
  assert.equal(normalizeRelayDepth(undefined), DEFAULT_RELAY_DEPTH)
  assert.equal(normalizeRelayDepth(99), MAX_RELAY_DEPTH)
  assert.equal(normalizeRelayDepth(-1), 0)
})