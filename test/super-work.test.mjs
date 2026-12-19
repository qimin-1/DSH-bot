import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SuperWorkStore } from '../lib/super-work.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tk-work-'))
const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true })
const make = (dir) => new SuperWorkStore(path.join(dir, 'superbot', 'work-orders.json'))

function create(store, extra = {}) {
  const result = store.create({
    room: 'research', chief: 'chief', message: '整理检索延迟基线',
    objective: '给出可复查的延迟基线', artifact: '一份带测量数据的报告',
    evidence: ['测量输入与时间', '可重跑的命令'], ...extra,
  })
  assert.equal(result.ok, true, JSON.stringify(result))
  return result.work
}

test('a work order persists objective, acceptance evidence and a real lifecycle', () => {
  const dir = tmp()
  try {
    const store = make(dir)
    const work = create(store)
    assert.equal(work.status, 'queued')
    assert.equal(work.artifact, '一份带测量数据的报告')
    assert.deepEqual(work.evidenceRequired, ['测量输入与时间', '可重跑的命令'])
    assert.equal(new SuperWorkStore(store.file).get(work.id).objective, work.objective)
    assert.equal(store.markRunning(work.id).work.status, 'running')
    assert.equal(store.verify(work.id, '看过报告').ok, false, 'no verification before a chief report')
    assert.equal(store.markReported(work.id, '主 Bot 回复：基线已完成').work.status, 'reported')
    assert.equal(store.verify(work.id, '看过报告、测量输入和命令输出').work.status, 'verified')
    assert.equal(store.deliver(work.id, '基线报告已交给操作者').work.status, 'delivered')
    const delivered = store.get(work.id)
    assert.ok(delivered.deliveredAt > 0)
    assert.equal(delivered.delivery.text, '基线报告已交给操作者')
    assert.equal(store.deliver(work.id, '不要重复交付').duplicate, true)
    assert.equal(store.get(work.id).delivery.text, '基线报告已交给操作者')
  } finally { cleanup(dir) }
})

test('append keeps one work id, serializes revisions and forbids post-delivery writes', () => {
  const dir = tmp()
  try {
    const store = make(dir)
    const work = create(store)
    const appended = store.append(work.id, '补充 p95 与样本量').work
    assert.equal(appended.id, work.id)
    assert.equal(appended.status, 'queued')
    assert.equal(appended.revision, 1)
    assert.equal(appended.additions.length, 1)
    store.markRunning(work.id)
    store.markReported(work.id, '第一版报告')
    assert.equal(store.append(work.id, '再补失败样本').work.status, 'running')
    assert.equal(store.verify(work.id, '新证据').ok, false, 'the revised order needs a fresh report')
    store.markReported(work.id, '第二版报告')
    assert.equal(store.verify(work.id, '已读第二版与失败样本').ok, true)
    store.deliver(work.id, '第二版已交付')
    assert.match(store.append(work.id, '交付后再改').error, /已交付/)
    assert.equal(store.get(work.id).revision, 2)
  } finally { cleanup(dir) }
})

test('failed and interrupted work can be delivered honestly, never as verified success', () => {
  const dir = tmp()
  try {
    const store = make(dir)
    const failed = create(store)
    store.markFailed(failed.id, 'provider stopped')
    assert.equal(store.verify(failed.id, '没有证据').ok, false)
    assert.equal(store.deliver(failed.id, '任务失败：provider stopped').work.status, 'delivered')
    const interrupted = create(store)
    store.markRunning(interrupted.id)
    const recovered = store.recover()
    assert.equal(recovered.length, 1)
    assert.equal(recovered[0].status, 'interrupted')
    assert.equal(store.markRunning(interrupted.id).work.status, 'interrupted', 'recovery never auto-replays')
    assert.equal(store.markReported(interrupted.id, '迟到的真实回执').work.status, 'reported', 'a real late receipt may resolve unknown state')
    assert.equal(store.recover().length, 0)
  } finally { cleanup(dir) }
})

test('work summaries expose open, verification and interrupted states without losing history', () => {
  const dir = tmp()
  try {
    const store = make(dir)
    // Three different orders. An identical one created while the first is
    // still queued is the same request (see v66-features: idempotent create).
    const open = create(store)
    const failed = create(store, { message: '整理写入放大基线' })
    store.markFailed(failed.id, 'failed')
    const interrupted = create(store, { message: '整理合并延迟基线' })
    store.markRunning(interrupted.id)
    store.recover()
    const summary = store.summary()
    assert.equal(summary.total, 3)
    assert.equal(summary.counts.queued, 0, 'queued work is also unknown after a process restart')
    assert.equal(summary.counts.failed, 1)
    assert.equal(summary.interrupted, 2)
    assert.equal(summary.openCount, 3)
    assert.equal(summary.open.length, 3)
    assert.deepEqual(new Set(summary.open.map((row) => row.id)), new Set([open.id, failed.id, interrupted.id]))
    assert.equal(store.list().length, 3)
  } finally { cleanup(dir) }
})

test('work content is redacted and corrupt storage is quarantined', () => {
  const dir = tmp()
  try {
    const store = make(dir)
    const work = create(store, { message: '检查 api_key=abcdef1234567890 的配置' })
    assert.ok(!JSON.stringify(store.get(work.id)).includes('abcdef1234567890'))
    fs.writeFileSync(store.file, '{broken')
    assert.deepEqual(store.list(), [])
    assert.ok(fs.readdirSync(path.dirname(store.file)).some((name) => name.startsWith('work-orders.json.corrupt-')))
    assert.equal(create(store).status, 'queued')
  } finally { cleanup(dir) }
})

test('a blocked question pauses the same work order and an answer resumes it', () => {
  const dir = tmp()
  try {
    const store = make(dir)
    const work = create(store)
    assert.equal(store.ask(work.id, '阈值是多少？').ok, false, 'ask only while running')
    store.markRunning(work.id)
    const asked = store.ask(work.id, '验收阈值是多少？').work
    assert.equal(asked.status, 'waiting_input')
    assert.equal(asked.question.text, '验收阈值是多少？')
    assert.equal(store.append(work.id, '顺带补 p99').work.status, 'waiting_input')
    assert.equal(store.markReported(work.id, '我先按 200ms 做了').waiting, true)
    assert.equal(store.get(work.id).status, 'waiting_input', 'a reply never closes an open question')
    assert.equal(store.verify(work.id, '看了报告').ok, false)
    assert.equal(store.deliver(work.id, '当作完成').ok, false)
    const answered = store.answer(work.id, '阈值 250ms，p99 也要').work
    assert.equal(answered.status, 'running')
    assert.equal(answered.question.answer, '阈值 250ms，p99 也要')
    assert.equal(store.summary().awaitingAnswer, 0)
    assert.equal(store.markReported(work.id, '按 250ms 完成').work.status, 'reported')
    assert.equal(store.verify(work.id, '看过测量数据').ok, true)
  } finally { cleanup(dir) }
})

test('cancel closes an open order and refuses a late completion', () => {
  const dir = tmp()
  try {
    const store = make(dir)
    const work = create(store)
    store.markRunning(work.id)
    store.ask(work.id, '要继续吗？')
    assert.equal(store.summary().awaitingAnswer, 1)
    const cancelled = store.cancel(work.id, '操作者改主意了').work
    assert.equal(cancelled.status, 'cancelled')
    assert.equal(cancelled.cancelReason, '操作者改主意了')
    assert.equal(store.summary().awaitingAnswer, 0)
    assert.equal(store.summary().openCount, 0)
    assert.equal(store.markReported(work.id, '迟到的结果').ok, false)
    assert.equal(store.get(work.id).status, 'cancelled')
    assert.equal(store.append(work.id, '再加一点').ok, false)
    assert.equal(store.verify(work.id, '看过').ok, false)
    assert.equal(store.deliver(work.id, '交付').ok, false)
    assert.equal(store.cancel(work.id, '重复取消').duplicate, true)
  } finally { cleanup(dir) }
})

test('invalid transitions and missing records return explicit errors', () => {
  const dir = tmp()
  try {
    const store = make(dir)
    assert.equal(store.create({}).ok, false)
    assert.equal(store.append('missing', 'x').ok, false)
    assert.equal(store.verify('missing', 'x').ok, false)
    assert.equal(store.deliver('missing', 'x').ok, false)
    const work = create(store)
    assert.equal(store.deliver(work.id, '过早交付').ok, false)
    assert.equal(store.get(work.id).status, 'queued')
  } finally { cleanup(dir) }
})
