import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isTokenContextOverflow, parseContextWindowLimit, learnedWindow } from '../lib/context-overflow.js'

test('a real context-window rejection is classified and its limit read', () => {
  const openai = "This model's maximum context length is 128000 tokens. However, your messages resulted in 210000 tokens."
  assert.equal(isTokenContextOverflow(openai), true)
  assert.equal(parseContextWindowLimit(openai), 128000)
  const anthropic = 'prompt is too long: 250000 tokens > 200000 maximum'
  assert.equal(isTokenContextOverflow(anthropic), true)
  assert.equal(parseContextWindowLimit(anthropic), 200000)
  assert.equal(isTokenContextOverflow('context window exceeded'), true)
  assert.equal(isTokenContextOverflow('CONTEXT_WINDOW_EXCEEDED'), true)
  assert.equal(isTokenContextOverflow('上下文长度超过限制'), true)
  assert.equal(isTokenContextOverflow('超出上下文窗口上限'), true)
})

test('a rate limit, a quota, an output ceiling and a 413 are not context overflow', () => {
  // Compacting memory fixes none of these, so misclassifying them would hide
  // the real problem behind a pointless compaction.
  assert.equal(isTokenContextOverflow('rate limit reached for tokens per minute (TPM)'), false)
  assert.equal(isTokenContextOverflow('you exceeded your current quota'), false)
  assert.equal(isTokenContextOverflow('max_tokens is too large: 200000. This model supports at most 8192 output tokens'), false)
  assert.equal(isTokenContextOverflow('413 Request Entity Too Large'), false)
  assert.equal(isTokenContextOverflow('请求频率超限，请稍后重试'), false)
  assert.equal(isTokenContextOverflow('任务已完成'), false)
  assert.equal(isTokenContextOverflow(''), false)
  // A 413 that also states a token window is an overflow after all.
  assert.equal(isTokenContextOverflow('request_too_large: prompt is too long: 900000 tokens > 500000 maximum'), true)
})

test('a stated limit is authoritative; an unstated one is learned from the input size', () => {
  assert.deepEqual(
    learnedWindow('maximum context length is 128000 tokens', 210000),
    { window: 128000, source: 'learned-limit' },
  )
  // No number in the text: the real window is below what was just sent, so a
  // conservative fraction of it is remembered instead of retrying the same size.
  assert.deepEqual(
    learnedWindow('context window exceeded', 210000),
    { window: 189000, source: 'learned-overflow' },
  )
  // Nothing to learn from a non-overflow, or without a known input size.
  assert.equal(learnedWindow('rate limit reached', 210000), undefined)
  assert.equal(learnedWindow('context window exceeded', 0), undefined)
  // The floor keeps a bogus tiny number from disabling a bot.
  assert.equal(learnedWindow('context window exceeded', 500).window, 1024)
})
