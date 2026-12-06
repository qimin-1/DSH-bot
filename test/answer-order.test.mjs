import { test } from 'node:test'
import assert from 'node:assert/strict'
import { botPrompt } from '../lib/index.js'

const room = {
  name: 'ops', lead: 'chief', instructions: '',
  bots: [{ name: 'chief' }, { name: 'scout' }, { name: 'qa' }],
}
const order = ['chief', 'scout', 'qa']

test('a serial broadcast tells each member its real position', () => {
  // The room queue answers one member at a time. Without this block every
  // member wrote as if it spoke first, so the second and third repeated what
  // the first had already said.
  const first = botPrompt(room, 'persona', '请大家看这个问题', null, { bot: 'chief', order })
  assert.match(first, /\[ANSWER ORDER\] Members answer this message one at a time: chief → scout → qa\./)
  assert.match(first, /You are number 1 of 3\. Nobody spoke before you; 2 after you will see your message\./)
  const middle = botPrompt(room, 'persona', '请大家看这个问题', null, { bot: 'scout', order })
  assert.match(middle, /You are number 2 of 3\. 1 went before you and their replies are already in this room; 1 after you will see your message\./)
  const last = botPrompt(room, 'persona', '请大家看这个问题', null, { bot: 'qa', order })
  assert.match(last, /You are number 3 of 3\. 2 went before you and their replies are already in this room, and you are the last\./)
  // The message itself follows the order block; only the compact reply footer comes after it.
  assert.ok(middle.includes('请大家看这个问题'))
  assert.ok(middle.indexOf('请大家看这个问题') > middle.indexOf('[ANSWER ORDER]'))
  assert.ok(middle.indexOf('请大家看这个问题') < middle.indexOf('[ROOM REPLY]'))
})

test('a single turn or a relay carries no order block', () => {
  assert.ok(!botPrompt(room, 'persona', '单独任务', null, { bot: 'chief' }).includes('[ANSWER ORDER]'))
  assert.ok(!botPrompt(room, 'persona', 'x', null, { bot: 'chief', order: ['chief'] }).includes('[ANSWER ORDER]'))
  const relayed = botPrompt(room, 'persona', 'x', null, { bot: 'chief', order, relay: { from: 'scout', hop: 1, depth: 2 } })
  assert.ok(!relayed.includes('[ANSWER ORDER]'), 'a relay is its own turn, not a broadcast slot')
})
