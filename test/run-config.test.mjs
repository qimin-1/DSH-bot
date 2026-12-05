import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_OUTPUT_TOKENS, DEFAULT_REASONING_EFFORT,
  normalizeContextWindow, normalizeMaxOutputTokens, normalizeReasoningEffort,
  normalizeRunConfig, estimateTokens, shouldResetContext, nearestReasoningEffort,
  effectiveRunOptions, REASONING_EFFORTS, EFFORT_ORDER,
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

test('effort resolution moves to the nearest supported tier in either direction', () => {
  const levels = ['off', 'low', 'high', 'max']
  // A tie (medium between low and high) resolves down to keep latency/cost down.
  assert.equal(nearestReasoningEffort('medium', levels), 'low')
  assert.equal(nearestReasoningEffort('medium', ['low', 'high']), 'low')
  assert.equal(nearestReasoningEffort('off', levels), 'off')
  assert.equal(nearestReasoningEffort('medium', ['off', 'low', 'medium', 'high']), 'medium')
  assert.equal(nearestReasoningEffort('medium', []), '')
  // Upward when the lower tier is farther away.
  assert.equal(nearestReasoningEffort('medium', ['high', 'max']), 'high')
  // xhigh is a real upstream tier even though the panel does not list it.
  assert.ok(EFFORT_ORDER.includes('xhigh'))
  assert.equal(nearestReasoningEffort('high', ['xhigh', 'max']), 'xhigh')
  const eff = effectiveRunOptions(
    { contextWindow: 1_000_000, maxOutputTokens: 110_000, reasoningEffort: 'medium' },
    { ok: true, maxOutputTokens: 64_000, contextWindow: 450_000, reasoningEfforts: [{ id: 'low' }, { id: 'high' }] },
  )
  assert.equal(eff.maxTokens, 64_000)
  assert.equal(eff.clampedOutput, true)
  assert.equal(eff.effectiveReasoningEffort, 'low')
  assert.equal(eff.effortFallback, true)
  const unknown = effectiveRunOptions({ reasoningEffort: 'medium' }, { ok: false })
  assert.equal(unknown.effortUnverified, true)
  assert.equal(unknown.effectiveReasoningEffort, '')
})

test('a learned provider set overrides metadata and selects dynamically', () => {
  const learned = { efforts: ['low', 'high', 'xhigh', 'max'], source: 'error' }
  const base = { reasoningEffort: 'medium' }
  const opts = effectiveRunOptions(base, { ok: false, provider: 'x', model: 'any' }, learned)
  assert.equal(opts.effectiveReasoningEffort, 'low')
  assert.equal(opts.effortSource, 'error')
  assert.equal(opts.effortUnverified, false)
  assert.equal(effectiveRunOptions({ reasoningEffort: 'high' }, { ok: false }, learned).effectiveReasoningEffort, 'high')
  assert.equal(effectiveRunOptions({ reasoningEffort: 'max' }, { ok: false }, learned).effectiveReasoningEffort, 'max')
  // Metadata claiming medium is irrelevant once the provider rejected it.
  const generic = effectiveRunOptions(
    base,
    { ok: true, reasoningEfforts: [{ id: 'off' }, { id: 'minimal' }, { id: 'low' }, { id: 'medium' }, { id: 'high' }, { id: 'max' }] },
    learned,
  )
  assert.equal(generic.effectiveReasoningEffort, 'low')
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
    assert.equal(room.bots[0].brief, MAIN_BOT.brief)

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
    assert.match(room.bots.find((b) => b.name === 'sre').persona, /MISSION/)
    assert.equal(room.bots.find((b) => b.name === 'sre').brief, sre.brief)
    // The 0.28 Chinese role card is deterministic and upgrades in place.
    const oldCard = '你是「可用性工程师」，团队里的运维基础设施角色。\n\n【职责】你负责可用性与容量。\n【输入】真实指标。\n【产出】变更方案。\n【验收】有依据。\n【协作】交接六字段。\n【红线】不编造。'
    const upgraded = store.upsert({
      name: 'legacy', lead: 'sre',
      bots: [{ name: 'sre', persona: oldCard, brief: '你负责可用性与容量。' }],
    })
    assert.match(upgraded.bots.find((b) => b.name === 'sre').persona, /MISSION/)
    assert.equal(upgraded.bots.find((b) => b.name === 'sre').brief, sre.brief)
    // An older catalog wording that no current hash covers still upgrades by shape.
    const oldDuty = '你负责服务端接口、数据一致性与性能；给可运行的改动和回滚点，不绕过测试。'
    const oneLine = store.upsert({
      name: 'legacy', lead: 'backend',
      bots: [{ name: 'backend', persona: oldDuty, brief: oldDuty }],
    })
    assert.match(oneLine.bots.find((b) => b.name === 'backend').persona, /MISSION/)
    assert.match(oneLine.bots.find((b) => b.name === 'backend').brief, /server-side behavior/)
    // A custom persona that no longer matches the old one-line duty is kept.
    const custom = store.upsert({
      name: 'legacy', lead: 'sre',
      bots: [{ name: 'sre', persona: '我的自定义值班规则' }],
    })
    assert.equal(custom.bots.find((b) => b.name === 'sre').persona, '我的自定义值班规则')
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

test('catalog roles are structured English briefs and the lead prompt names member-config', () => {
  assert.ok(BOT_CATALOG.length >= 130)
  const sre = BOT_CATALOG.find((b) => b.name === 'sre')
  assert.match(sre.persona, /MISSION/)
  assert.match(sre.persona, /HOW YOU WORK/)
  assert.match(sre.persona, /INPUTS YOU NEED/)
  assert.match(sre.persona, /DELIVERABLE/)
  assert.match(sre.persona, /QUALITY GATE/)
  assert.match(sre.persona, /BOUNDARIES/)
  assert.doesNotMatch(sre.persona, /[\u3400-\u9fff]/)
  assert.ok(sre.brief && !sre.brief.includes('MISSION'))
  assert.match(MAIN_BOT.persona, /member-config/)
  assert.match(MAIN_BOT.persona, /CALLBACK DISCIPLINE/)
  const prompt = botPrompt({ name: 'ops', lead: 'chief', instructions: '', bots: [] }, MAIN_BOT.persona, 'go', null, { bot: 'chief' })
  assert.match(prompt, /TEAM PROTOCOL/)
  assert.match(prompt, /member-config/)
  assert.match(prompt, /HANDOFF|Objective, Artifact, Evidence/)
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

test('agent discovery lists known candidates and excludes generic ACP-named files', async () => {
  const dir = tmp()
  try {
    const hermes = path.join(dir, 'hermes')
    const claude = path.join(dir, 'claude')
    const generic = path.join(dir, 'custom-acp')
    fs.writeFileSync(hermes, '#!/bin/sh\nexit 0\n')
    fs.writeFileSync(claude, '#!/bin/sh\nexit 0\n')
    fs.writeFileSync(generic, '#!/bin/sh\nexit 0\n')
    try {
      fs.chmodSync(hermes, 0o755)
      fs.chmodSync(claude, 0o755)
      fs.chmodSync(generic, 0o755)
    } catch { /* Windows */ }
    const scan = scanAgents({ path: dir, extraDirs: [] })
    const h = scan.agents.find((a) => a.id === 'hermes')
    assert.ok(h, 'hermes should be discovered')
    assert.equal(h.protocol, 'acp')
    assert.equal(h.acpLikely, true)
    assert.equal(h.verification.state, 'unverified')
    assert.equal(h.launchable, true)
    assert.ok(h.key.endsWith(hermes))
    assert.deepEqual(h.args, ['acp'])
    const c = scan.agents.find((a) => a.id === 'cli-claude')
    assert.ok(c, 'claude CLI should be discovered')
    assert.equal(c.protocol, 'cli')
    assert.equal(c.acpLikely, false)
    assert.deepEqual(c.args, ['-p'])
    assert.equal(scan.agents.some((a) => a.generic || /custom-acp/.test(a.path)), false)
    assert.equal(scan.scope, 'dsh-service-user')
    const rediscovered = scanAgents({ path: dir + path.delimiter + dir, extraDirs: [] })
    assert.equal(rediscovered.agents.filter((a) => a.id === 'hermes').length, 1)
    assert.equal(rediscovered.agents.filter((a) => a.id === 'cli-claude').length, 1)
    const noProbe = await discoverAgents({ path: dir, extraDirs: [], probe: false })
    assert.equal(noProbe.ok, true)
    assert.equal(noProbe.agents.length, 2)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})