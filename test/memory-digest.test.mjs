import { test } from 'node:test'
import assert from 'node:assert/strict'
import { digestTranscript, fallbackDigest, parseDigest, SUMMARY_SECTIONS, llmDigest } from '../lib/memory-digest.js'

const exchange = (n) => ({ question: 'q' + n + ' about /srv/app/' + n, answer: 'a' + n + ' decided to keep config ' + n })

test('a digest keeps all four sections and rejects a partial answer', () => {
  const good = ['1. Goal: ship the migration', '2. Decisions: keep v4 route', '3. Artifacts: /srv/app/x.md', '4. Open Issues: none'].join('\n')
  assert.equal(parseDigest(good, 2000), good)
  assert.equal(parseDigest('1. Goal: only this', 2000), '')
  const three = ['1. Goal: g', '2. Decisions: d', '3. Artifacts: a'].join('\n')
  assert.equal(parseDigest(three, 2000), three)
  assert.equal(parseDigest('', 2000), '')
  assert.equal(SUMMARY_SECTIONS.length, 4)
})

test('the deterministic fallback keeps both ends within the cap', () => {
  const body = 'H'.repeat(900) + 'MIDDLE' + 'T'.repeat(900)
  const out = fallbackDigest(body, 500)
  assert.equal(out.length, 500)
  assert.ok(out.startsWith('H'))
  assert.ok(out.endsWith('T'))
  assert.ok(out.includes('…'))
  assert.equal(fallbackDigest('short', 500), 'short')
  assert.equal(fallbackDigest('', 500), '')
})

test('the transcript names both sides and is bounded per answer', () => {
  const text = digestTranscript([exchange(1), exchange(2)])
  assert.match(text, /User: q1 about \/srv\/app\/1/)
  assert.match(text, /Assistant: a2 decided/)
  const long = digestTranscript([{ question: 'q', answer: 'x'.repeat(5000) }], { perAnswer: 100 })
  assert.ok(long.length < 200)
})

test('a digest is asked for once and every failure mode yields no digest', async () => {
  const calls = []
  const llm = {
    async *stream(options) {
      calls.push(options)
      yield { type: 'text-delta', text: '1. Goal: ship\n2. Decisions: keep\n3. Artifacts: /a.md\n4. Open Issues: none' }
    },
  }
  const digest = await llmDigest({ llm, provider: 'p', model: 'm', exchanges: [exchange(1), exchange(2)], maxChars: 1200 })
  assert.match(digest, /^1\. Goal: ship/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].purpose, 'teamkit-memory-summary')
  assert.match(calls[0].messages[0].content[0].text, /Artifacts/)
  assert.equal(await llmDigest({ llm, provider: '', model: 'm', exchanges: [exchange(1)] }), '')
  assert.equal(await llmDigest({ llm: { async *stream() { throw new Error('down') } }, provider: 'p', model: 'm', exchanges: [exchange(1)] }), '')
  // A provider that never yields: the budget must end the call, not hang it.
  const hung = { async *stream() { await new Promise(() => {}) } }
  const started = Date.now()
  assert.equal(await llmDigest({ llm: hung, provider: 'p', model: 'm', exchanges: [exchange(1)], timeoutMs: 60 }), '')
  assert.ok(Date.now() - started < 3000, 'the timeout ended the digest')
})