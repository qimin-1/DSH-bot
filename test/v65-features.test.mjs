import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addUsage, normalizeUsage, usageFromProvider, usageSummary } from '../lib/usage.js'
import { summarizeRuns } from '../lib/analytics.js'
import { productClient } from './_client-build.mjs'

test('missing provider cache fields remain unknown instead of becoming zero percent', () => {
  const unknown = usageFromProvider({ inputTokens: 1000, outputTokens: 50, totalTokens: 1050 })
  assert.equal(unknown.cacheReported, false)
  assert.equal(unknown.cachePromptTokens, 0)
  const unknownSummary = usageSummary(unknown)
  assert.equal(unknownSummary.cacheHitRate, null)
  const twoUnknown = addUsage(unknown, usageFromProvider({ inputTokens: 2000, outputTokens: 80 }))
  assert.equal(twoUnknown.cacheReported, false)
  assert.equal(usageSummary(twoUnknown).cacheHitRate, null)

  const explicitZero = usageFromProvider({ inputTokens: 2000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 80 })
  assert.equal(explicitZero.cacheReported, true)
  assert.equal(usageSummary(explicitZero).cacheHitRate, 0)
})

test('cache hit rate uses only calls that reported cache accounting', () => {
  const unknown = usageFromProvider({ inputTokens: 100, outputTokens: 10 })
  const reported = usageFromProvider({ inputTokens: 500, cacheReadTokens: 500, outputTokens: 20 })
  const zeroRead = usageFromProvider({ inputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 })
  const sum = addUsage(addUsage(unknown, reported), zeroRead)
  assert.equal(sum.cacheReported, true)
  assert.equal(sum.cachePromptTokens, 1500)
  const summary = usageSummary(sum)
  assert.equal(summary.promptTokens, 1600)
  assert.equal(summary.cacheHitRate, 33.3)

  const legacy = normalizeUsage({ inputTokens: 100, cacheReadTokens: 300, outputTokens: 20, calls: 2 })
  assert.equal(legacy.cacheReported, true)
  assert.equal(usageSummary(legacy).cacheHitRate, 75)
  const legacyZero = normalizeUsage({ inputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 20, calls: 2 })
  assert.equal(legacyZero.cacheReported, false)
  assert.equal(usageSummary(legacyZero).cacheHitRate, null)
})

test('run analytics keep unknown cache rates null and aggregate reported calls correctly', () => {
  const events = [
    { ts: 1, kind: 'work-run', detail: { bot: 'a', elapsedMs: 100, status: 'ok', steps: [], usage: { inputTokens: 1000, outputTokens: 20, calls: 1 } } },
    { ts: 2, kind: 'work-run', detail: { bot: 'a', elapsedMs: 100, status: 'ok', steps: [], usage: { inputTokens: 1000, outputTokens: 20, calls: 1 } } },
  ]
  const missing = summarizeRuns(events)
  assert.equal(missing.totals.cacheHitRate, null)
  assert.equal(missing.totals.cacheReported, false)
  assert.equal(missing.bots[0].cacheHitRate, null)

  events[1].detail.usage = usageFromProvider({ inputTokens: 1000, cacheReadTokens: 1000, outputTokens: 20 })
  const half = summarizeRuns(events)
  assert.equal(half.totals.cacheReported, true)
  assert.equal(half.totals.cachePromptTokens, 2000)
  assert.equal(half.totals.cacheHitRate, 50)
  assert.equal(half.bots[0].cacheHitRate, 50)
})

test('client shows unknown cache values and has no star quick-action popup', () => {
  const client = productClient()
  assert.match(client, /function fmtCacheHit\(value\)/)
  assert.match(client, /缓存命中率 未报告/)
  assert.match(client, /fmtCacheHit\(globalTotals\.cacheHitRate\)/)
  assert.match(client, /fmtCacheHit\(mTotals\.cacheHitRate\)/)
  assert.match(client, /fmtCacheHit\(roomCacheHit\)/)
  assert.doesNotMatch(client, /air-quickBtn/)
  assert.doesNotMatch(client, /setQuickOpen|quickOpen/)
  assert.doesNotMatch(client, /type:'button',title:'快捷操作'/)
  assert.doesNotMatch(client, /label: '总结进展'/)
  assert.doesNotMatch(client, /label: '建议分工'/)
  assert.doesNotMatch(client, /label: '建任务'/)
  assert.doesNotMatch(client, /const QUICK = \[/)
  assert.match(client, /flex-wrap:nowrap!important;gap:2px!important;min-width:0/)
  assert.doesNotMatch(client, /\.tk-root\.bt\.air\.ws \.tk-main \.tk-composer \.tk-composerBar\{flex-wrap:wrap/)
})
