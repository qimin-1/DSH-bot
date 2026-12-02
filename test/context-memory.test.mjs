import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  ContextMemory, summarizeExchanges, memoryPromptBlock,
  DEFAULT_KEEP_EXCHANGES, DEFAULT_SUMMARY_CHARS,
} from '../lib/context-memory.js'
import { LibraryStore } from '../lib/library.js'
import { contextBankAction } from '../lib/index.js'
import { recordTurn } from '../lib/turn-record.js'
import { estimateTokens } from '../lib/run-config.js'

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-memory-'))
}

test('compaction keeps the last exchanges and folds older ones into a bounded summary', () => {
  const dir = tmp()
  try {
    const memory = new ContextMemory({ dataDir: dir, keepExchanges: DEFAULT_KEEP_EXCHANGES, summaryChars: 1200 })
    for (let i = 1; i <= 6; i++) memory.remember('ops', 'chief', 'question ' + i, 'answer ' + i)
    const before = memory.get('ops', 'chief')
    assert.equal(before.recent.length, 6)
    const fold = memory.compact('ops', 'chief')
    assert.equal(fold.ok, true)
    assert.equal(fold.folded, 4)
    assert.equal(fold.kept, 2)
    const after = memory.get('ops', 'chief')
    assert.equal(after.recent.length, 2)
    assert.equal(after.recent[0].question, 'question 5')
    assert.match(after.summary, /question 1/)
    assert.match(after.summary, /question 4/)
    assert.ok(!after.summary.includes('question 5'))
    const block = memory.promptBlock('ops', 'chief')
    assert.match(block, /LONG-TERM MEMORY — EARLIER SUMMARY/)
    assert.match(block, /LONG-TERM MEMORY — RECENT TURNS RETAINED/)
    assert.match(block, /question 5/)
    assert.ok(block.length < 5000)
    // Reload from disk: the summary and the two kept exchanges survive.
    const again = new ContextMemory({ dataDir: dir, keepExchanges: 2, summaryChars: 1200 }).get('ops', 'chief')
    assert.equal(again.recent.length, 2)
    assert.match(again.summary, /question 4/)
    assert.equal(again.compactions, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('memory is scoped per room and bot, and summary input is bounded', () => {
  const dir = tmp()
  try {
    const memory = new ContextMemory({ dataDir: dir })
    memory.remember('ops', 'chief', 'ops-q', 'ops-a')
    memory.remember('research', 'analyst', 'research-q', 'research-a')
    assert.equal(memory.get('ops', 'chief').recent[0].question, 'ops-q')
    assert.equal(memory.get('research', 'analyst').recent[0].question, 'research-q')
    assert.equal(memory.get('ops', 'analyst').recent.length, 0)
    const long = summarizeExchanges(
      Array.from({ length: 30 }, (_, i) => ({ question: 'q' + i + 'x'.repeat(800), answer: 'a' + i + 'y'.repeat(800) })),
      { maxChars: 1200 },
    )
    assert.ok(long.length <= 1220)
    assert.match(long, /middle content truncated/)
    assert.equal(memoryPromptBlock({ summary: '', recent: [] }), '')
    assert.equal(DEFAULT_SUMMARY_CHARS, 6000)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('shared context bank actions cover facts, archive, fetch and delete confirmation', () => {
  const dir = tmp()
  try {
    const lib = new LibraryStore({ dataDir: dir })
    assert.equal(contextBankAction(lib, { action: 'stats' }).ok, true)
    const add = contextBankAction(lib, { action: 'fact-add', title: '业务', content: '实物 + 虚拟商品', category: '业务' })
    assert.equal(add.ok, true)
    const facts = contextBankAction(lib, { action: 'facts', q: '虚拟' })
    assert.equal(facts.total, 1)
    assert.match(facts.items[0].content, /虚拟/)
    const bad = contextBankAction(lib, { action: 'fact-add', content: 'password = hunter2' })
    assert.equal(bad.ok, false)
    assert.match(bad.error, /凭据/)
    const archived = contextBankAction(lib, { action: 'archive', room: 'dsh', question: '这个项目叫什么？', answer: 'lin渊' })
    assert.equal(archived.ok, true)
    const search = contextBankAction(lib, { action: 'search', q: '项目' })
    assert.equal(search.total, 1)
    const fetched = contextBankAction(lib, { action: 'fetch', id: archived.item.id })
    assert.equal(fetched.ok, true)
    assert.equal(fetched.item.answer, 'lin渊')
    const noConfirm = contextBankAction(lib, { action: 'fact-delete', id: add.item.id })
    assert.equal(noConfirm.ok, false)
    assert.match(noConfirm.error, /只能由操作者删除/)
    const deleted = contextBankAction(lib, { action: 'fact-delete', id: add.item.id, confirm: true }, { allowDelete: true })
    assert.equal(deleted.ok, true)
    assert.equal(contextBankAction(lib, { action: 'stats' }).basicInfo, 0)
    assert.equal(contextBankAction(lib, { action: 'archive', question: 'q' }).ok, false)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a resumed turn records the full prompt and the exchange', () => {
  const calls = { usage: [], memory: [], archive: [] }
  const store = { addContextUsage: (id, bot, tokens) => calls.usage.push({ id, bot, tokens }) }
  const memory = { remember: (room, bot, q, a) => calls.memory.push({ room, bot, q, a }) }
  const room = { id: 7, name: 'verify' }
  const bot = { name: 'memo' }
  const question = '第 7 轮'
  const reply = '收到 7。'
  const promptText = '【团队协作规则 · 每轮生效】' + 'x'.repeat(1000) + '\n' + question
  const r = recordTurn({
    store, memory, room, bot, question, reply, promptText,
    archive: (rm, q, a, b) => calls.archive.push({ room: rm.name, q, a, bot: b.name }),
  })
  assert.equal(r.ok, true)
  assert.equal(calls.usage.length, 1)
  assert.equal(calls.usage[0].id, 7)
  assert.equal(calls.usage[0].tokens, estimateTokens(promptText + '\n' + reply))
  assert.ok(calls.usage[0].tokens > estimateTokens(question + '\n' + reply) + 200)
  assert.deepEqual(calls.memory, [{ room: 'verify', bot: 'memo', q: question, a: reply }])
  assert.deepEqual(calls.archive, [{ room: 'verify', q: question, a: reply, bot: 'memo' }])
  // An empty reply is not a turn: no usage, memory or archive write.
  assert.equal(recordTurn({ store, memory, room, bot, question, reply: '', promptText }).ok, false)
  assert.equal(calls.usage.length, 1)
  assert.equal(calls.memory.length, 1)
  // ACP turns keep memory/archive but do not own a native context budget.
  recordTurn({ store, memory, room, bot, question, reply, promptText, usage: false })
  assert.equal(calls.usage.length, 1)
  assert.equal(calls.memory.length, 2)
})

test('the CLI reads and writes the same bank for shell-only agents', () => {
  const dir = tmp()
  try {
    const cli = fileURLToPath(new URL('../bin/context-bank.mjs', import.meta.url))
    const env = { ...process.env, DSH_CONTEXT_BANK_DIR: dir }
    const run = (...args) => {
      const r = spawnSync(process.execPath, [cli, ...args], { env, encoding: 'utf8' })
      return { code: r.status, json: r.stdout ? JSON.parse(r.stdout) : null, err: r.stderr }
    }
    const stats = run('--action', 'stats')
    assert.equal(stats.code, 0)
    assert.equal(stats.json.basicInfo, 0)
    const add = run('--action', 'fact-add', '--title', 'CLI 事实', '--content', '来自 shell 的共享库写入', '--category', '测试')
    assert.equal(add.code, 0, add.err)
    assert.equal(add.json.item.title, 'CLI 事实')
    const facts = run('--action', 'facts', '--q', 'shell')
    assert.equal(facts.code, 0)
    assert.equal(facts.json.total, 1)
    const archived = run('--action', 'archive', '--question', 'CLI 问题', '--answer', 'CLI 回答')
    assert.equal(archived.code, 0, archived.err)
    assert.equal(archived.json.item.question, 'CLI 问题')
    const noConfirm = run('--action', 'fact-delete', '--id', String(add.json.item.id))
    assert.equal(noConfirm.code, 1)
    assert.match(noConfirm.json.error, /只能由操作者删除/)
    const deleted = run('--action', 'fact-delete', '--id', String(add.json.item.id), '--confirm')
    assert.equal(deleted.code, 1, deleted.err)
    assert.match(deleted.json.error, /只能由操作者删除/)
    assert.equal(run('--action', 'stats').json.basicInfo, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the shared bank migrates a legacy teamkit library without deleting it', () => {
  const dir = tmp()
  try {
    const legacyDir = path.join(dir, 'teamkit')
    fs.mkdirSync(legacyDir, { recursive: true })
    const legacyFile = path.join(legacyDir, 'library.json')
    fs.writeFileSync(legacyFile, JSON.stringify({ version: 1, nextBasicId: 2, nextQaId: 1, basicInfo: [{ id: 1, title: '旧事实', content: '来自 0.23', category: '' }], qa: [] }))
    const target = path.join(dir, 'context-bank')
    const lib = new LibraryStore({ dataDir: target, migrateFrom: legacyFile })
    assert.equal(lib.listBasic().length, 1)
    assert.match(lib.listBasic()[0].content, /0.23/)
    assert.equal(fs.existsSync(legacyFile), true)
    assert.equal(fs.existsSync(path.join(target, 'library.json')), true)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})