import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BOT_CATALOG, MAIN_BOT } from '../lib/catalog.js'

/**
 * Every built-in role carries its own Chinese one-liner: the duty it owns and
 * the deliverable it produces. A catalog role with no summary is what the panel
 * used to render as "自定义角色", so completeness here is the fix, and the
 * length bound keeps a summary a label rather than a second persona.
 */

test('all 135 built-in roles have a substantive Chinese summary', () => {
  assert.equal(BOT_CATALOG.length, 135)
  const bad = []
  for (const bot of BOT_CATALOG) {
    const s = String(bot.summaryZh || '').trim()
    // Not the old fallback (`label · category`) and not empty.
    if (!s) bad.push(bot.name + ': empty')
    else if (s.length < 12) bad.push(bot.name + ': too short ' + s)
    else if (s.length > 40) bad.push(bot.name + ': too long (' + s.length + ')')
    else if (s === bot.label + ' · ' + bot.categoryLabel) bad.push(bot.name + ': fallback label only')
    else if (!/[\u4e00-\u9fff]/.test(s)) bad.push(bot.name + ': not Chinese')
  }
  assert.deepEqual(bad, [])
})

test('each summary names a duty and a deliverable, and they are all distinct', () => {
  const seen = new Set()
  for (const bot of BOT_CATALOG) {
    const s = bot.summaryZh
    assert.ok(/产出|定|守|写|查|管|评|做|把|按|在|用|对|从|搭|找|设|给|拆|跟|规|汇|整|分|算|让|商|渲|审|核|推|跑|铺|维|处|收|读|陪|发|消|清|使/i.test(s),
      bot.name + ' summary names no action: ' + s)
    assert.ok(!seen.has(s), 'duplicate summary: ' + s)
    seen.add(s)
  }
  assert.equal(seen.size, BOT_CATALOG.length)
})

test('the main bot keeps its own coordinator summary', () => {
  assert.match(MAIN_BOT.summaryZh, /主 Bot/)
  assert.ok(MAIN_BOT.summaryZh.length > 10)
})
