import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  contextPolicy, summaryCharsFor,
  RESERVE_RATIO, BUFFER_RATIO, COMPACT_RATIO_DEFAULT,
} from '../lib/context-policy.js'
import { ContextMemory } from '../lib/context-memory.js'

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-policy-'))
}

test('ZCode policy: 1M window with 110K output compacts at the 90% ceiling', () => {
  const p = contextPolicy({ contextWindow: 1_000_000, maxOutputTokens: 110_000 })
  assert.equal(RESERVE_RATIO, 0.08)
  assert.equal(BUFFER_RATIO, 0.013)
  assert.equal(p.reserve, 80_000)          // 8% of the window
  assert.equal(p.buffer, 13_000)           // fixed safety buffer
  assert.equal(p.zcodeThreshold, 907_000)  // window - reserve - buffer
  assert.equal(p.ratioThreshold, 900_000)  // compactAt 0.9
  assert.equal(p.threshold, 900_000)       // earlier of the two
  assert.equal(p.ratio, COMPACT_RATIO_DEFAULT)
})

test('ZCode policy: the documented 200K/32K example lands at 166K', () => {
  const p = contextPolicy({ contextWindow: 200_000, maxOutputTokens: 32_000 })
  assert.equal(p.reserve, 21_000)   // min(32K, max(21K, 16K))
  assert.equal(p.buffer, 13_000)
  assert.equal(p.zcodeThreshold, 166_000)
  assert.equal(p.ratioThreshold, 180_000)
  assert.equal(p.threshold, 166_000)
})

test('tiny bot windows scale the floors instead of inheriting 21K/13K', () => {
  const p = contextPolicy({ contextWindow: 1_600, maxOutputTokens: 256 })
  assert.equal(p.reserve, 256)
  assert.equal(p.buffer, 128)
  assert.equal(p.zcodeThreshold, 1_216)
  assert.equal(p.threshold, 1_216)
  assert.ok(p.threshold > 0 && p.threshold < 1_600)
})

test('the operator ratio stays a hard ceiling in both directions', () => {
  const early = contextPolicy({ contextWindow: 1_000_000, maxOutputTokens: 110_000, compactAt: 0.5 })
  assert.equal(early.threshold, 500_000)
  const late = contextPolicy({ contextWindow: 1_000_000, maxOutputTokens: 110_000, compactAt: 0.98 })
  assert.equal(late.threshold, 907_000)
  // Clamped to the supported range.
  assert.equal(contextPolicy({ contextWindow: 100_000, compactAt: 0.01 }).ratio, 0.5)
  assert.equal(contextPolicy({ contextWindow: 100_000, compactAt: 2 }).ratio, 0.98)
})

test('summary budget scales with the bot and keeps a 400-char floor', () => {
  assert.equal(summaryCharsFor({ contextWindow: 1_000_000, maxOutputTokens: 110_000 }), 6000)
  assert.equal(summaryCharsFor({ contextWindow: 1_600, maxOutputTokens: 256 }), 400)
  assert.equal(summaryCharsFor({ contextWindow: 100_000, maxOutputTokens: 20_000, cap: 3000 }), 3000)
})

test('the 40-exchange overflow fold also honors the per-bot summary budget', () => {
  const memory = new ContextMemory({ dataDir: tmp(), keepExchanges: 2, maxExchanges: 4, summaryChars: 6000 })
  const long = '长'.repeat(3000)
  for (let i = 0; i < 5; i += 1) {
    memory.remember('room', 'probe', '问 ' + i + ' ' + long, '答 ' + i + ' ' + long, { summaryChars: 260 })
  }
  const saved = memory.get('room', 'probe')
  assert.equal(saved.recent.length, 2)
  assert.ok(saved.summary.length <= 260)
  assert.ok(saved.folded >= 3)
})

test('ContextMemory.compact honors a per-bot summary budget', () => {
  const memory = new ContextMemory({ dataDir: tmp(), keepExchanges: 1, summaryChars: 6000 })
  const long = '第'.repeat(4000)
  for (let i = 0; i < 4; i += 1) memory.remember('room', 'qa', '问题 ' + i + ' ' + long, '回答 ' + i + ' ' + long)
  const result = memory.compact('room', 'qa', { summaryChars: 260 })
  assert.equal(result.folded, 3)
  assert.equal(result.kept, 1)
  assert.ok(result.memory.summary.length <= 260)
  // promptBlock passes the same budget through to the injected block.
  const block = memory.promptBlock('room', 'qa', { maxChars: 260 })
  assert.ok(block.split('\n\n')[0].length <= 260)
  assert.match(block, /\[LONG-TERM MEMORY — EARLIER SUMMARY\]/)
})