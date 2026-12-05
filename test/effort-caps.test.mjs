import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EffortCaps, parseAllowedEfforts } from '../lib/effort-caps.js'

test('the provider rejection is parsed into an ordered tier set', () => {
  const live = '400: {"message":"DeepSeek V4.1 reasoning_effort must be low, high, xhigh, max, or an integer within [1, 100] in chat_template_kwargs","type":"invalid_request_error"}'
  assert.deepEqual(parseAllowedEfforts(live), ['low', 'high', 'xhigh', 'max'])
  assert.deepEqual(parseAllowedEfforts('reasoning_effort must be one of: low, medium, high'), ['low', 'medium', 'high'])
  // Unrelated provider errors never narrow a model's capabilities.
  assert.deepEqual(parseAllowedEfforts('model not found'), [])
  assert.deepEqual(parseAllowedEfforts('reasoning_effort failed for high load'), [])
})

test('learned capabilities persist per provider/model and reload', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-effort-'))
  const file = path.join(dir, 'effort-caps.json')
  try {
    const caps = new EffortCaps(file)
    assert.equal(caps.get('x', 'model-a'), null)
    const learned = caps.learn('x', 'model-a', 'reasoning_effort must be low, high, xhigh, max')
    assert.deepEqual(learned.efforts, ['low', 'high', 'xhigh', 'max'])
    assert.equal(learned.changed, true)
    const again = new EffortCaps(file)
    assert.deepEqual(again.get('x', 'model-a').efforts, ['low', 'high', 'xhigh', 'max'])
    // A second identical report is not a change; a different set is.
    assert.equal(again.learn('x', 'model-a', 'reasoning_effort must be low, high, xhigh, max').changed, false)
    assert.equal(again.learn('x', 'model-a', 'reasoning_effort must be low, high').changed, true)
    assert.deepEqual(again.get('x', 'model-a').efforts, ['low', 'high'])
    // Other routes are independent.
    assert.equal(again.get('x', 'model-b'), null)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a month-old learned set is re-probed instead of pinning the model forever', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-effort-old-'))
  const file = path.join(dir, 'effort-caps.json')
  try {
    fs.writeFileSync(file, JSON.stringify({ version: 1, entries: {
      'x/old': { efforts: ['low', 'high'], source: 'error', at: 1 },
    } }))
    assert.equal(new EffortCaps(file).get('x', 'old'), null)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a corrupt cache is quarantined instead of being treated as fact', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-effort-bad-'))
  const file = path.join(dir, 'effort-caps.json')
  try {
    fs.writeFileSync(file, '{not json')
    const caps = new EffortCaps(file)
    assert.equal(caps.get('x', 'model'), null)
    assert.ok(fs.readdirSync(dir).some((name) => name.startsWith('effort-caps.json.corrupt-')))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})