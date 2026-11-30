import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BOT_CATALOG, MAIN_BOT } from '../lib/catalog.js'
import { disciplineBlock, DISCIPLINE_GROUPS, hasRoleExtra } from '../lib/discipline.js'
import { botPrompt } from '../lib/index.js'

test('every catalog role gets a bounded discipline block tailored to its group', () => {
  const seen = new Set()
  for (const bot of BOT_CATALOG) {
    assert.ok(DISCIPLINE_GROUPS.includes(bot.category), bot.name + ' has a known category')
    const block = disciplineBlock(bot.category, bot.name)
    assert.match(block, /【工作纪律 · 按角色裁剪，每轮生效】/, bot.name)
    assert.match(block, /回答先于执行/, bot.name)
    assert.ok(block.length > 400 && block.length < 2600, bot.name + ' block length ' + block.length)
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
  assert.match(eng, /回归测试/)
  assert.match(eng, /根因/)
  assert.doesNotMatch(content, /回归测试/)
  assert.doesNotMatch(content, /根因/)
  assert.match(content, /对外发布/)
  assert.match(qa, /先复现再判定/)
  assert.match(review, /连续退回 3 次/)
  assert.match(lead, /2–5 条用户下一步预测/)
  assert.match(lead, /工程态行/)
  assert.equal(hasRoleExtra('qa'), true)
  assert.equal(hasRoleExtra('copywriter'), false)
})

test('unknown custom bots get the neutral general discipline', () => {
  const block = disciplineBlock('general', 'my-custom-bot')
  assert.match(block, /先明确目标、范围与验收标准/)
  assert.match(block, /不编造/)
  // A custom bot must not inherit a random catalog role's special block.
  assert.doesNotMatch(block, /先复现再判定/)
  assert.doesNotMatch(block, /回归测试/)
})

test('botPrompt carries the selected role discipline and the lead block', () => {
  const room = { name: 'ops', lead: 'chief', instructions: '', bots: [] }
  const qa = botPrompt(room, '你是测试。', '跑一下', null, { bot: 'qa' })
  assert.match(qa, /【工作纪律 · 按角色裁剪，每轮生效】/)
  assert.match(qa, /先复现再判定/)
  const chief = botPrompt(room, '你是主 Bot。', '安排一下', null, { bot: 'chief' })
  assert.match(chief, /2–5 条用户下一步预测/)
  assert.match(chief, /每阶段只有一个 owner/)
  const plain = botPrompt(room, '你是测试。', '跑一下', null, {})
  assert.doesNotMatch(plain, /【工作纪律 · 按角色裁剪，每轮生效】/)
})

test('a resumed child gets only the changing tail, so the cached prefix stays stable', () => {
  const room = { name: 'ops', lead: 'chief', instructions: '删除必须人工确认', bots: [] }
  const full = botPrompt(room, '你是测试。', '第一轮', null, { bot: 'qa' })
  const resumed = botPrompt(room, '', '第二轮', null, { bot: 'qa', resume: true })
  assert.match(full, /【团队协作规则/)
  assert.match(full, /【工作纪律 · 按角色裁剪，每轮生效】/)
  assert.doesNotMatch(resumed, /【团队协作规则/)
  assert.doesNotMatch(resumed, /【工作纪律 · 按角色裁剪，每轮生效】/)
  // Room instructions are live every turn and stay in front of the message.
  assert.match(resumed, /删除必须人工确认/)
  assert.ok(resumed.endsWith('第二轮'))
  // Prefix stability: the full prompt's opening does not depend on the turn.
  assert.ok(botPrompt(room, '你是测试。', '第三轮', null, { bot: 'qa' }).startsWith(full.slice(0, full.indexOf('第一轮'))))
})