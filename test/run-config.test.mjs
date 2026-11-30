import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_OUTPUT_TOKENS, DEFAULT_REASONING_EFFORT,
  normalizeContextWindow, normalizeMaxOutputTokens, normalizeReasoningEffort,
  normalizeRunConfig, estimateTokens, shouldResetContext, nearestReasoningEffort,
  effectiveRunOptions, REASONING_EFFORTS,
} from '../lib/run-config.js'
import { RoomStore } from '../lib/store.js'
import { parseTemplate } from '../lib/template.js'
import { scanAgents, discoverAgents } from '../lib/discover.js'
import { BOT_CATALOG, MAIN_BOT } from '../lib/catalog.js'
import { buildRoutePrompt } from '../lib/router.js'
import { botPrompt } from '../lib/index.js'

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-run-'))
}

test('run defaults are one million context, 110k output and medium reasoning', () => {
  assert.equal(DEFAULT_CONTEXT_WINDOW, 1_000_000)
  assert.equal(DEFAULT_MAX_OUTPUT_TOKENS, 110_000)
  assert.equal(DEFAULT_REASONING_EFFORT, 'medium')
  assert.deepEqual(normalizeRunConfig({}), {
    contextWindow: 1_000_000,
    maxOutputTokens: 110_000,
    reasoningEffort: 'medium',
  })
  assert.equal(normalizeContextWindow('2000000'), 2_000_000)
  assert.equal(normalizeContextWindow(1), 1_000) // clamps to the minimum
  assert.equal(normalizeMaxOutputTokens(10), 256)
  assert.equal(normalizeReasoningEffort('HIGH'), 'high')
  assert.equal(normalizeReasoningEffort('nonsense'), 'medium')
})

test('effort resolution never invents an unsupported level', () => {
  const levels = ['off', 'low', 'high', 'max']
  assert.equal(nearestReasoningEffort('medium', levels), 'high')
  assert.equal(nearestReasoningEffort('off', levels), 'off')
  assert.equal(nearestReasoningEffort('medium', ['off', 'low', 'medium', 'high']), 'medium')
  assert.equal(nearestReasoningEffort('medium', []), '')
  const eff = effectiveRunOptions(
    { contextWindow: 1_000_000, maxOutputTokens: 110_000, reasoningEffort: 'medium' },
    { ok: true, maxOutputTokens: 64_000, contextWindow: 450_000, reasoningEfforts: [{ id: 'low' }, { id: 'high' }] },
  )
  assert.equal(eff.maxTokens, 64_000)
  assert.equal(eff.clampedOutput, true)
  assert.equal(eff.effectiveReasoningEffort, 'high')
  assert.equal(eff.effortFallback, true)
  const unknown = effectiveRunOptions({ reasoningEffort: 'medium' }, { ok: false })
  assert.equal(unknown.effortUnverified, true)
  assert.equal(unknown.effectiveReasoningEffort, '')
})

test('context budget estimates and compacts at 80 percent', () => {
  assert.ok(estimateTokens('hello world') >= 8)
  assert.ok(estimateTokens('中文') > 0)
  assert.equal(shouldResetContext(899_999, 1_000_000), false)
  assert.equal(shouldResetContext(900_000, 1_000_000), true)
  assert.equal(shouldResetContext(10, 1_000_000), false)
})

test('store persists run settings, validates edits and resets only on effective changes', () => {
  const dir = tmp()
  try {
    const store = new RoomStore({ dataDir: dir })
    const room = store.upsert({
      name: 'ops', title: 'ops', lead: 'chief',
      bots: [
        { name: 'chief', persona: '协调', model: 'deepseek-v4-flash' },
        { name: 'sre', persona: '运维' },
      ],
    })
    assert.equal(room.bots[0].contextWindow, 1_000_000)
    assert.equal(room.bots[0].maxOutputTokens, 110_000)
    assert.equal(room.bots[0].reasoningEffort, 'medium')
    assert.equal(room.bots[0].brief, '协调')

    store.bindChild(room.id, 'sre', 'child-1', 1)
    const bad = store.updateBot(room.id, 'sre', { contextWindow: 5 })
    assert.equal(bad.ok, false)
    const badEffort = store.updateBot(room.id, 'sre', { reasoningEffort: 'turbo' })
    assert.equal(badEffort.ok, false)
    const contextOnly = store.updateBot(room.id, 'sre', { contextWindow: 500_000 })
    assert.equal(contextOnly.ok, true)
    assert.equal(contextOnly.reset, false)
    assert.equal(store.byName('ops').bots[1].childId, 'child-1')

    const output = store.updateBot(room.id, 'sre', { maxOutputTokens: 64_000 })
    assert.equal(output.ok, true)
    assert.equal(output.reset, true)
    assert.equal(store.byName('ops').bots[1].childId, undefined)

    store.bindChild(room.id, 'sre', 'child-2', 2)
    const usage = store.addContextUsage(room.id, 'sre', 1234)
    assert.equal(usage.ok, true)
    assert.equal(store.byName('ops').bots[1].contextUsed, 1234)
    store.resetContext(room.id, 'sre')
    assert.equal(store.byName('ops').bots[1].contextUsed, 0)
    assert.equal(store.byName('ops').bots[1].childId, undefined)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('legacy one-line catalog personas upgrade to the structured role card', () => {
  const dir = tmp()
  try {
    const store = new RoomStore({ dataDir: dir })
    const sre = BOT_CATALOG.find((b) => b.name === 'sre')
    const room = store.upsert({
      name: 'legacy', lead: 'sre',
      bots: [{ name: 'sre', persona: sre.brief }],
    })
    assert.match(room.bots[0].persona, /【职责】/)
    assert.equal(room.bots[0].brief, sre.brief)
    // A custom persona that no longer matches the old one-line duty is kept.
    const custom = store.upsert({
      name: 'legacy', lead: 'sre',
      bots: [{ name: 'sre', persona: '我的自定义值班规则' }],
    })
    assert.equal(custom.bots[0].persona, '我的自定义值班规则')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('templates may carry run settings but reject out-of-range values', () => {
  const good = `---
name: ops
lead: chief
bots:
  - name: chief
    persona: 协调
    contextWindow: 2000000
    maxOutputTokens: 64000
    reasoningEffort: high
---
`
  const parsed = parseTemplate(good)
  assert.equal(parsed.ok, true, parsed.error)
  assert.equal(parsed.room.bots[0].contextWindow, 2_000_000)
  assert.equal(parsed.room.bots[0].maxOutputTokens, 64_000)
  assert.equal(parsed.room.bots[0].reasoningEffort, 'high')
  const bad = good.replace('contextWindow: 2000000', 'contextWindow: 1')
  assert.equal(parseTemplate(bad).ok, false)
  const badEffort = good.replace('reasoningEffort: high', 'reasoningEffort: turbo')
  assert.equal(parseTemplate(badEffort).ok, false)
})

test('catalog roles are structured and the lead prompt names member-config', () => {
  assert.ok(BOT_CATALOG.length >= 130)
  const sre = BOT_CATALOG.find((b) => b.name === 'sre')
  assert.match(sre.persona, /【职责】/)
  assert.match(sre.persona, /【输入】/)
  assert.match(sre.persona, /【产出】/)
  assert.match(sre.persona, /【红线】/)
  assert.ok(sre.brief && !sre.brief.includes('【职责】'))
  assert.match(MAIN_BOT.persona, /member-config/)
  assert.match(MAIN_BOT.persona, /绿灯/)
  const prompt = botPrompt({ name: 'ops', lead: 'chief', instructions: '', bots: [] }, MAIN_BOT.persona, 'go', null, { bot: 'chief' })
  assert.match(prompt, /【团队协作规则/)
  assert.match(prompt, /member-config/)
  assert.match(prompt, /HANDOFF/)
})

test('router sees the responsibility brief, not the role framing', () => {
  const room = {
    lead: 'chief',
    bots: [
      { name: 'chief', persona: '你是主 Bot。', brief: '协调与验收。' },
      { name: 'sre', persona: '你是「可用性工程师」。\n【职责】负责可用性。', brief: '负责可用性与容量。' },
    ],
  }
  const prompt = buildRoutePrompt(room, '磁盘满了')
  assert.match(prompt, /sre: 负责可用性与容量。/)
  assert.ok(!prompt.includes('你是「可用性工程师」'))
})

test('agent discovery lists real executables and never probes generic names', async () => {
  const dir = tmp()
  try {
    const hermes = path.join(dir, 'hermes')
    const generic = path.join(dir, 'custom-acp')
    fs.writeFileSync(hermes, '#!/bin/sh\nexit 0\n')
    fs.writeFileSync(generic, '#!/bin/sh\nexit 0\n')
    try { fs.chmodSync(hermes, 0o755); fs.chmodSync(generic, 0o755) } catch { /* Windows */ }
    const scan = scanAgents({ path: dir, extraDirs: [] })
    const h = scan.agents.find((a) => a.id === 'hermes')
    assert.ok(h, 'hermes should be discovered')
    assert.equal(h.acpLikely, true)
    assert.deepEqual(h.args, ['acp'])
    const g = scan.agents.find((a) => a.generic)
    assert.ok(g, 'generic acp executable should be listed')
    assert.equal(g.probeable, false)
    const rediscovered = scanAgents({ path: dir + path.delimiter + dir, extraDirs: [] })
    assert.equal(rediscovered.agents.filter((a) => a.id === 'hermes').length, 1)
    const noProbe = await discoverAgents({ path: dir, extraDirs: [], probe: false })
    assert.equal(noProbe.ok, true)
    assert.ok(noProbe.agents.length >= 2)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})