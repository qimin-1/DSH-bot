import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BOT_CATALOG, MAIN_BOT } from '../lib/catalog.js'
import { disciplineBlock, DISCIPLINE_GROUPS, hasRoleExtra } from '../lib/discipline.js'
import { botPrompt } from '../lib/index.js'

test('every catalog role gets a bounded English discipline block tailored to its group', () => {
  const seen = new Set()
  for (const bot of BOT_CATALOG) {
    assert.ok(DISCIPLINE_GROUPS.includes(bot.category), bot.name + ' has a known category')
    const block = disciplineBlock(bot.category, bot.name)
    assert.match(block, /WORK DISCIPLINE — role-scoped, applies every turn/, bot.name)
    assert.match(block, /Answer the question before acting/, bot.name)
    assert.doesNotMatch(block, /[\u3400-\u9fff]/, bot.name + ' discipline must be English')
    assert.ok(block.length > 400 && block.length < 3200, bot.name + ' block length ' + block.length)
    seen.add(bot.category)
  }
  assert.equal(seen.size, new Set(BOT_CATALOG.map((b) => b.category)).size)
  assert.ok(DISCIPLINE_GROUPS.includes('lead'))
})

test('discipline is split by role, not pasted whole into every bot', () => {
  const eng = disciplineBlock('eng', 'backend')
  const content = disciplineBlock('content', 'copywriter')
  const qa = disciplineBlock('eng', 'qa')
  const review = disciplineBlock('eng', 'review')
  const lead = disciplineBlock('lead', MAIN_BOT.name)
  assert.match(eng, /regression test/)
  assert.match(eng, /root cause/)
  assert.doesNotMatch(content, /regression test/)
  assert.doesNotMatch(content, /root cause/)
  assert.match(content, /Publishing, sending, advertising/)
  assert.match(qa, /Reproduce before judging/)
  assert.match(review, /three failed rounds/)
  assert.match(lead, /two to five predictions/)
  assert.match(lead, /engineering-state line/)
  assert.equal(hasRoleExtra('qa'), true)
  assert.equal(hasRoleExtra('copywriter'), false)
})

test('unknown custom bots get the neutral general discipline', () => {
  const block = disciplineBlock('general', 'my-custom-bot')
  assert.match(block, /Establish the goal, scope, and acceptance standard/)
  assert.match(block, /Do not make an irreversible decision/)
  // A custom bot must not inherit a random catalog role's special block.
  assert.doesNotMatch(block, /Reproduce before judging/)
  assert.doesNotMatch(block, /regression test/)
})

test('botPrompt carries the selected role discipline and the lead block', () => {
  const room = { name: 'ops', lead: 'chief', instructions: '', bots: [] }
  const qa = botPrompt(room, 'You are QA.', 'run it', null, { bot: 'qa' })
  assert.match(qa, /WORK DISCIPLINE — role-scoped, applies every turn/)
  assert.match(qa, /Reproduce before judging/)
  const chief = botPrompt(room, 'You are the lead.', 'plan it', null, { bot: 'chief' })
  assert.match(chief, /two to five predictions/)
  assert.match(chief, /Every stage has exactly one owner/)
  const plain = botPrompt(room, 'You are QA.', 'run it', null, {})
  assert.doesNotMatch(plain, /WORK DISCIPLINE — role-scoped, applies every turn/)
})

test('a resumed child gets only the changing tail, so the cached prefix stays stable', () => {
  const room = { name: 'ops', lead: 'chief', instructions: '删除必须人工确认', bots: [] }
  const full = botPrompt(room, 'You are QA.', 'first turn', null, { bot: 'qa' })
  const resumed = botPrompt(room, '', 'second turn', null, { bot: 'qa', resume: true })
  assert.match(full, /TEAM PROTOCOL/)
  assert.match(full, /WORK DISCIPLINE — role-scoped, applies every turn/)
  assert.doesNotMatch(resumed, /TEAM PROTOCOL/)
  assert.doesNotMatch(resumed, /WORK DISCIPLINE — role-scoped, applies every turn/)
  // Room instructions are live every turn and stay in front of the message.
  assert.match(resumed, /删除必须人工确认/)
  assert.ok(resumed.includes('second turn'))
  // The compact room-reply footer follows the message on every turn.
  assert.match(resumed, /\[ROOM REPLY\] Answer in one message/)
  assert.ok(resumed.indexOf('second turn') < resumed.indexOf('[ROOM REPLY]'))
  // Prefix stability: the full prompt's opening does not depend on the turn.
  assert.ok(botPrompt(room, 'You are QA.', 'third turn', null, { bot: 'qa' }).startsWith(full.slice(0, full.indexOf('first turn'))))
})