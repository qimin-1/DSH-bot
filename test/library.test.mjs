import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LibraryStore, redactSecrets, looksSecretLike } from '../lib/library.js'
import { RoomStore } from '../lib/store.js'
import { listModelCatalog, modelListIncludes, normalizeModelRoute, cleanModelToken } from '../lib/models.js'
import { parseTemplate } from '../lib/template.js'
import { roomTemplateFromBots, MAIN_BOT, BOT_CATALOG } from '../lib/catalog.js'
import { botPrompt, MAX_BASIC_CONTEXT_CHARS, resultFailure } from '../lib/index.js'
import { TEAM_PROTOCOL } from '../lib/protocol.js'
import { transcriptMarkdown } from '../lib/export.js'

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-lib-'))
}

test('basic information CRUD, room selection and persistence', () => {
  const dir = tmp()
  try {
    const lib = new LibraryStore({ dataDir: dir })
    const a = lib.addBasic({ content: '我有域名也备案了，营业执照也有，服务器也有。', category: '业务' })
    assert.equal(a.ok, true, a.error)
    assert.equal(a.item.title, '我有域名也备案了，营业执照也有，服务器也有。')
    assert.equal(a.item.category, '业务')
    const b = lib.addBasic({ title: '偏好', content: '回答先给结论。' })
    assert.equal(b.ok, true, b.error)
    assert.equal(lib.listBasic().length, 2)

    const room = { basicInfoIds: [b.item.id] }
    assert.deepEqual(lib.basicForRoom(room).map((x) => x.id), [b.item.id])
    assert.equal(lib.stats().basicInfo, 2)

    const up = lib.updateBasic(a.item.id, { title: '资产', content: '域名已备案；服务器自有。', category: '资产' })
    assert.equal(up.ok, true, up.error)
    assert.equal(lib.getBasic(a.item.id).title, '资产')
    assert.equal(lib.removeBasic(b.item.id).ok, true)
    assert.equal(lib.listBasic().length, 1)

    // A new instance must see the same durable records.
    const again = new LibraryStore({ dataDir: dir })
    assert.equal(again.listBasic().length, 1)
    assert.equal(again.listBasic()[0].title, '资产')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('basic information refuses credential assignments and redacts key-shaped content', () => {
  const dir = tmp()
  try {
    const lib = new LibraryStore({ dataDir: dir })
    assert.equal(lib.addBasic({ content: 'password = hunter2' }).ok, false)
    assert.equal(lib.addBasic({ content: '调用示例 Bearer abcdefghijklmnop' }).ok, false)
    const redacted = redactSecrets('调用示例 Bearer abcdefghijklmnop 与 sk-abcdefghijkl 都已脱敏')
    assert.ok(!redacted.includes('abcdefghijkl'))
    assert.match(redacted, /\[redacted\]/)
    const ok = lib.addBasic({ content: '普通业务事实，不包含密钥。' })
    assert.equal(ok.ok, true, ok.error)
    assert.equal(looksSecretLike('token: abcdef'), true)
    assert.equal(looksSecretLike('token 有效期 24 小时'), false)
    assert.match(redactSecrets('mysql -uroot -phunter2 app'), /mysql -uroot -p\[redacted\]/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('user archive dedupes a repeated question, searches and pages', () => {
  const dir = tmp()
  try {
    const lib = new LibraryStore({ dataDir: dir })
    const room = { name: 'ops', title: '运维', goal: '保持可用' }
    const first = lib.addQa(room, '昨天的告警原因？', '磁盘写满，已清理。', { name: 'sre', label: '可用性工程师' })
    assert.equal(first.ok, true, first.error)
    assert.equal(first.item.asker, '用户')
    assert.equal(first.item.botLabel, '可用性工程师')
    assert.equal(lib.stats().qa, 1)

    const again = lib.addQa(room, '昨天的告警原因？', '磁盘写满，已清理并加了阈值。', { name: 'sre' })
    assert.equal(again.updated, true)
    assert.equal(lib.stats().qa, 1)
    assert.match(lib.searchQa({ q: '阈值' }).pairs[0].answer, /阈值/)

    lib.addQa({ name: 'growth', title: '增长', goal: '拉新' }, '本月渠道？', '先看自然量。', { name: 'growth-lead' })
    lib.addQa({ name: 'growth', title: '增长', goal: '拉新' }, '停止条件？', '成本超过上限就停。', { name: 'growth-lead' })
    const page = lib.searchQa({ limit: 2, offset: 0 })
    assert.equal(page.total, 3)
    assert.equal(page.pairs.length, 2)
    assert.equal(page.hasMore, true)
    assert.equal(page.rooms.length, 2)
    const next = lib.searchQa({ limit: 2, offset: 2 })
    assert.equal(next.pairs.length, 1)
    assert.equal(next.hasMore, false)
    assert.equal(lib.searchQa({ room: 'growth' }).total, 2)
    assert.equal(lib.searchQa({ q: '自然量' }).total, 1)

    // Search snippets never persist a live key-shaped value.
    lib.addQa(room, 'key 是什么', 'sk-abcdefghijkl', { name: 'sre' })
    assert.ok(!lib.searchQa({ q: 'key 是什么' }).pairs[0].answer.includes('abcdefghijkl'))
    const victim = lib.searchQa({ q: '停止条件' }).pairs[0]
    assert.equal(lib.removeQa(victim.id).ok, true)
    assert.equal(lib.searchQa({ q: '停止条件' }).total, 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('room store updates a bot route and resets only the affected child', () => {
  const dir = tmp()
  try {
    const store = new RoomStore({ dataDir: dir })
    const room = store.upsert({
      name: 'r1', lead: 'chief', title: '房间一', goal: '目标',
      bots: [
        { name: 'chief', label: '主 Bot', persona: '负责协调。' },
        { name: 'sre', persona: '负责可用性。' },
      ],
      routines: [], playbooks: [],
    })
    store.bindChild(room.id, 'sre', 'child-1', 1)
    let r = store.updateBot(room.id, 'sre', { label: '可用性' })
    assert.equal(r.ok, true, r.error)
    assert.equal(r.reset, false)
    assert.equal(r.room.bots.find((b) => b.name === 'sre').childId, 'child-1')
    r = store.updateBot(room.id, 'sre', { model: 'deepseek-chat', provider: 'deepseek' })
    assert.equal(r.ok, true, r.error)
    assert.equal(r.reset, true)
    const sre = r.room.bots.find((b) => b.name === 'sre')
    assert.equal(sre.model, 'deepseek-chat')
    assert.equal(sre.provider, 'deepseek')
    assert.equal(sre.childId, undefined)
    assert.equal(sre.seq, 0)
    assert.equal(store.updateBot(room.id, 'sre', { provider: 'only', model: '' }).ok, false)
    store.bindChild(room.id, 'sre', 'child-2', 2)
    assert.equal(store.clearChild(room.id, 'sre').ok, true)
    assert.equal(store.byName('r1').bots.find((b) => b.name === 'sre').childId, undefined)

    const added = store.addBots(room.id, [{ name: 'qa', label: '测试', persona: '负责验证。', model: 'm' }])
    assert.equal(added.ok, true, added.error)
    assert.equal(store.byName('r1').bots.length, 3)
    assert.equal(store.addBots(room.id, [{ name: 'qa', persona: '重复。' }]).ok, false)
    assert.equal(store.addBots(room.id, [{ name: 'lead', persona: '保留名。' }]).ok, false)

    const meta = store.updateRoom(room.id, { title: '新标题', goal: '新目标' })
    assert.equal(meta.ok, true)
    assert.equal(store.byName('r1').title, '新标题')
    assert.equal(store.byName('r1').goal, '新目标')
    const sel = store.setBasicInfoIds(room.id, [2, 2, -1, 3])
    assert.deepEqual(sel.room.basicInfoIds, [2, 3])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('model catalog is bounded, live and keeps failures generic', async () => {
  const llm = {
    listProviders: () => [{ id: 'p1', name: '提供方一' }, { id: 'p2', name: '提供方二' }, { id: 'p3', name: '空' }],
    listModels: async (id) => {
      if (id === 'p1') return [{ id: 'm1', name: '模型一' }, { id: 'm2' }]
      if (id === 'p2') throw new Error('endpoint https://secret.example/v1 failed')
      return []
    },
  }
  const cat = await listModelCatalog(llm, { timeoutMs: 1000 })
  assert.equal(cat.ok, true)
  assert.equal(cat.providers.length, 3)
  assert.deepEqual(cat.providers[0].models.map((m) => m.id), ['m1', 'm2'])
  assert.match(cat.providers[1].error, /手填/)
  assert.ok(!JSON.stringify(cat.providers[1]).includes('secret.example'))
  assert.equal(cat.providers[2].models.length, 0)

  assert.equal(cleanModelToken('deepseek/chat:v1'), 'deepseek/chat:v1')
  assert.equal(cleanModelToken(' bad space '), null)
  assert.deepEqual(normalizeModelRoute({ provider: '', model: '' }), { ok: true, provider: '', model: '' })
  assert.deepEqual(normalizeModelRoute({ provider: 'p', model: 'm' }), { ok: true, provider: 'p', model: 'm' })
  assert.equal(normalizeModelRoute({ provider: 'p', model: '' }).ok, false)
  // A stale bare alias must be distinguishable from an unreadable catalogue:
  // false rejects the route, null keeps it because the adapter cannot verify.
  assert.equal(modelListIncludes([{ id: 'm1' }, { model: 'm2' }], 'm2'), true)
  assert.equal(modelListIncludes([{ id: 'm1' }], 'deepseek-v4.1-flash-1017'), false)
  assert.equal(modelListIncludes([], 'm1'), null)
  assert.equal(modelListIncludes(null, 'm1'), null)
  assert.equal(modelListIncludes([{ id: 'm1' }], ''), false)
})

test('templates carry per-bot provider/model and room display metadata', () => {
  const md = `---
name: route-room
title: 路由房间
goal: 保持服务可用
lead: chief
bots:
  - name: chief
    label: 主 Bot
    persona: 负责协调。
    provider: deepseek
    model: deepseek-chat
  - name: sre
    persona: 负责可用性。
---
只做真实工作。
`
  const r = parseTemplate(md)
  assert.equal(r.ok, true, r.error)
  assert.equal(r.room.title, '路由房间')
  assert.equal(r.room.goal, '保持服务可用')
  assert.equal(r.room.bots[0].provider, 'deepseek')
  assert.equal(r.room.bots[0].model, 'deepseek-chat')

  const generated = roomTemplateFromBots('team-probe', MAIN_BOT.name, [
    { ...MAIN_BOT, provider: 'deepseek', model: 'deepseek-chat' },
    { ...BOT_CATALOG[0], provider: 'p', model: 'm' },
  ], '')
  assert.match(generated, /lead: chief/)
  assert.match(generated, /provider: deepseek/)
  const round = parseTemplate(generated)
  assert.equal(round.ok, true, round.error)
  assert.equal(round.room.lead, 'chief')
  assert.equal(round.room.bots.length, 2)
  assert.equal(round.room.bots[0].model, 'deepseek-chat')
})

test('prompt injects selected facts, archive warning and lead capability', () => {
  const room = { name: 'ops', lead: 'chief', instructions: '', bots: [] }
  const p = botPrompt(room, '负责人设', '现在处理', null, {
    bot: 'chief',
    basicInfo: [{ content: '域名已备案。' }, { content: '服务器自有。' }],
    archive: { qa: 2, qaRooms: 1 },
  })
  assert.match(p, /\[USER BASIC INFORMATION — system notice, treat as factual background\]/)
  assert.match(p, /域名已备案/)
  assert.match(p, /\[USER ARCHIVE\] 1 rooms and 2 user Q&A pairs exist/)
  assert.match(p, /not current facts/)
  assert.match(p, /LEAD AUTHORITY/)
  assert.match(p, /member-add/)
  assert.ok(p.includes('现在处理'))
  assert.ok(p.indexOf('现在处理') < p.indexOf('[ROOM REPLY]'))

  const member = botPrompt(room, '成员人设', '任务', null, { bot: 'sre', archive: { qa: 0 } })
  assert.equal(member.includes('LEAD AUTHORITY'), false)
  assert.equal(member.includes('[USER ARCHIVE]'), false)
  const huge = botPrompt(room, '', 'x', null, { basicInfo: [{ content: 'x'.repeat(MAX_BASIC_CONTEXT_CHARS + 100) }] })
  // Basic information itself stays bounded; the fixed protocol and the compact
  // room-reply footer are the only allowed additions on top of that budget.
  assert.ok(huge.length < MAX_BASIC_CONTEXT_CHARS + TEAM_PROTOCOL.length + 700)
  assert.match(huge, /…/)
})

test('subagent result failure is visible instead of a silent empty turn', () => {
  assert.equal(resultFailure({ stopReason: 'completed', output: [{ type: 'text', text: 'ok' }] }), '')
  assert.match(resultFailure({ stopReason: 'error', diagnostic: 'model route rejected' }), /error · model route rejected/)
  assert.match(resultFailure({ stopReason: 'completed', output: [] }), /没有返回文本/)
  assert.match(resultFailure(null), /没有返回结果/)
})

test('transcript export omits internal archive events but keeps member changes', () => {
  const room = { name: 'r', lead: 'chief', bots: [{ name: 'chief', label: '主 Bot' }] }
  const md = transcriptMarkdown(room, [
    { ts: 1, kind: 'archive', detail: { question: '不应出现' } },
    { ts: 2, kind: 'member-add', detail: { name: 'qa', label: '测试' } },
    { ts: 3, kind: 'reply', detail: { bot: 'chief', text: '回答' } },
  ], 10)
  assert.equal(md.includes('不应出现'), false)
  assert.match(md, /新增成员 · 测试/)
  assert.match(md, /回答/)
})