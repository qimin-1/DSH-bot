import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'
import { receiptMessage } from '../lib/queue-policy.js'

/**
 * Who reports to the coordinator, and how often.
 *
 * The coordinator is woken for the work it dispatched, once, when all of that
 * work is in: three specialists finishing a minute apart used to be three
 * coordinator turns, each a status report on work still in flight. The
 * operator's own message owes no report at all: the operator asked those
 * members, and each answer is the operator's to read.
 *
 * A report also waits for the member it is for. A receipt for a coordinator
 * that was still in its own turn used to be started past the member lock and
 * delivered into the busy child.
 */

function host(dataDir, { script = () => 'ok', onLive, delay, turnMs = 10 } = {}) {
  const routes = new Map()
  const listeners = new Map()
  const tools = new Map()
  const prompts = []
  const timeline = []
  const live = new Map()
  const overlaps = []
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  const member = (raw) => String(raw).replace(/^child-/, '').replace(/-\d+$/, '')
  const ctx = {
    effect(fn) { fn() },
    on(name, fn) {
      const list = listeners.get(name) || []
      list.push(fn)
      listeners.set(name, list)
      return () => listeners.set(name, (listeners.get(name) || []).filter((item) => item !== fn))
    },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'subagents') {
        const answer = (bot, childId, resumed) => {
          // A resumed child answers through the session stream, like a real one.
          if (resumed) fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
          fire('session/event', { id: childId }, {
            type: 'assistant/message',
            data: { message: { role: 'assistant', content: [{ type: 'text', text: script(bot, prompts.length) }] } },
          })
          fire('agent/turn-stopping', { agent: { session: { id: childId } } })
        }
        return {
          startActivation({ name, prompt }) {
            const childId = 'child-' + name
            const bot = member(childId)
            if (live.get(bot)) overlaps.push(bot)
            live.set(bot, true)
            prompts.push({ bot, childId, resumed: false, text: String(prompt && prompt[0] && prompt[0].text || '') })
            timeline.push('start ' + bot + '#' + prompts.filter((p) => p.bot === bot).length)
            return {
              childId,
              result: (async () => {
                await new Promise((resolve) => setTimeout(resolve, turnMs))
                // A live bot calls its tools from inside the turn.
                if (onLive) await onLive({ bot, childId, tools, turn: prompts.filter((p) => p.bot === bot).length })
                if (delay) await delay(bot, prompts.filter((p) => p.bot === bot).length)
                live.delete(bot)
                timeline.push('end ' + bot + '#' + prompts.filter((p) => p.bot === bot).length)
                return { text: script(bot, prompts.filter((p) => p.bot === bot).length) }
              })(),
            }
          },
          async sendMessage(agent, childId, content) {
            const bot = member(childId)
            if (live.get(bot)) overlaps.push(bot)
            live.set(bot, true)
            prompts.push({ bot, childId, resumed: true, text: String(content && content[0] && content[0].text || '') })
            const turn = prompts.filter((p) => p.bot === bot).length
            timeline.push('start ' + bot + '#' + turn)
            setTimeout(async () => {
              if (delay) await delay(bot, turn)
              live.delete(bot)
              timeline.push('end ' + bot + '#' + turn)
              answer(bot, childId, true)
            }, turnMs)
            return { ok: true }
          },
        }
      }
      return undefined
    },
    tools: { register(tool) { tools.set(tool.name, tool) } },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, { dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled: false, hookSecret: '', sendTimeoutMs: 8000, deliveryStartMs: 60000, maxConcurrency: 4 })
  return { routes, prompts, timeline, overlaps }
}

const post = (routes, p, body) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then((r) => r.json())
const events = (dir) => fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
  .split('\n').filter(Boolean).map((line) => JSON.parse(line))

/** Wait until the room reports nothing queued and nothing running, then a quiet spell. */
async function settle(routes, room, quietMs = 300) {
  let quiet = 0
  for (let i = 0; i < 600; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    const w = await (await routes.get('/api/teamkit/work').fetch(new Request('http://local/api/teamkit/work?room=' + room))).json()
    if (!w.meta.running && !w.meta.queue && !w.meta.active) {
      quiet += 50
      if (quiet >= quietMs) return
    } else quiet = 0
  }
  throw new Error('the room never settled')
}

const ROOM = (names) => JSON.stringify({
  name: 'squad',
  bots: names.map((name) => ({ name, persona: name === 'chief' ? 'Coordinate.' : 'Work as ' + name + '.' })),
})

test('receiptMessage: one member keeps the plain receipt, several are merged within the budget', () => {
  const one = receiptMessage([{ bot: 'qa', task: 'verify', text: 'passed' }])
  assert.match(one, /^\[任务回执\] 成员 qa 已完成你派发的任务。/)
  assert.match(one, /成员返回：passed/)
  const failed = receiptMessage([{ bot: 'qa', task: 'verify', error: 'no evidence' }])
  assert.match(failed, /成员 qa 未能完成你派发的任务。/)
  assert.match(failed, /失败原因：no evidence/)
  const many = receiptMessage([
    { bot: 'frontend', task: 'build the page', text: 'F'.repeat(20000) },
    { bot: 'backend', task: 'build the api', error: 'E'.repeat(20000) },
    { bot: 'collector', task: 'gather sources', text: 'three sources' },
  ])
  assert.match(many, /^\[并行任务回执\] 你派出的 3 个子任务已全部返回（完成 2，未完成 1）。/)
  assert.match(many, /1\. 成员 frontend — 已完成/)
  assert.match(many, /2\. 成员 backend — 未完成/)
  assert.match(many, /3\. 成员 collector — 已完成\n原任务：gather sources\n成员返回：three sources/)
  assert.ok(many.length <= 16000, 'stays inside the budget: ' + many.length)
  // Every member keeps an equal share: the last one is not crowded out.
  assert.ok(many.includes('E'.repeat(1000)), 'the failed member keeps its detail')
  assert.equal(receiptMessage([]), '')
})

test('members the operator addresses do not wake the lead', async () => {
  for (const message of ['@everyone 各用一句话说明你负责什么', '@a1 @a2 请分别评估']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-receipt-op-'))
    try {
      const { routes, prompts } = host(dir, { script: (bot) => bot + '-DONE' })
      await post(routes, '/api/teamkit/import', { template: ROOM(['chief', 'a1', 'a2', 'a3']) })
      await post(routes, '/api/teamkit/send', { room: 'squad', message, detached: true })
      await settle(routes, 'squad')
      const list = events(dir)
      assert.equal(list.filter((e) => e.kind === 'callback').length, 0,
        'no report to the lead for an operator message: ' + message)
      assert.deepEqual(prompts.filter((p) => p.bot === 'chief' && p.resumed).map(() => 1), [],
        'the lead was not given a receipt turn')
      const answered = [...new Set(list.filter((e) => e.kind === 'reply').map((e) => e.detail.bot))].sort()
      const expected = message.startsWith('@everyone') ? ['a1', 'a2', 'a3', 'chief'] : ['a1', 'a2']
      assert.deepEqual(answered, expected)
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
})

test('members sorting work out among themselves after an operator request do not wake the lead', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-receipt-peer-'))
  try {
    const { routes } = host(dir, { script: (bot) => (bot === 'a1' ? '交给 @a2 继续' : bot + '-DONE') })
    await post(routes, '/api/teamkit/import', { template: ROOM(['chief', 'a1', 'a2', 'a3']) })
    await post(routes, '/api/teamkit/send', { room: 'squad', message: '@a1 开始', detached: true })
    await settle(routes, 'squad')
    const list = events(dir)
    assert.ok(list.some((e) => e.kind === 'relay-queued' && e.detail.from === 'a1' && e.detail.to === 'a2'), 'the peer relay ran')
    assert.equal(list.filter((e) => e.kind === 'callback').length, 0, 'the lead was not asked to weigh in')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the lead is woken once for a whole batch of dispatched work, however it was dispatched', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-receipt-merged-'))
  try {
    // The lead hands a1 and a2 their work with the tool and relays a3 in its
    // reply; a3 hands on to a4. Three lines of work end at different times.
    const { routes, prompts, overlaps } = host(dir, {
      script: (bot, turn) => {
        if (bot === 'chief') return turn === 1 ? '交给 @a3 跟进' : '汇总完成'
        // a3 hands its line of work on to a4.
        if (bot === 'a3') return '请 @a4 验收'
        return bot.toUpperCase() + '-DONE'
      },
      onLive: async ({ bot, childId, tools, turn }) => {
        if (bot !== 'chief' || turn !== 1) return
        for (const name of ['a1', 'a2']) {
          const r = await tools.get('teamkit').execute(
            { action: 'send', bot: name, message: '子任务 ' + name },
            { agent: { session: { id: childId } } })
          assert.equal(r.deferred, true, JSON.stringify(r))
        }
      },
    })
    await post(routes, '/api/teamkit/import', { template: ROOM(['chief', 'a1', 'a2', 'a3', 'a4']) })
    await post(routes, '/api/teamkit/send', { room: 'squad', message: '请主 Bot 组织完成', detached: true })
    await settle(routes, 'squad')
    const callbacks = events(dir).filter((e) => e.kind === 'callback')
    assert.equal(callbacks.length, 1, 'one report for three lines of work: ' + JSON.stringify(callbacks.map((e) => e.detail)))
    assert.equal(callbacks[0].detail.merged, 3)
    assert.deepEqual([...callbacks[0].detail.bots].sort(), ['a1', 'a2', 'a4'])
    assert.equal(callbacks[0].detail.ok, true)
    const chiefTurns = prompts.filter((p) => p.bot === 'chief')
    assert.equal(chiefTurns.length, 2, 'the lead ran its own turn and one receipt turn: ' + chiefTurns.length)
    assert.match(chiefTurns[1].text, /\[并行任务回执\] 你派出的 3 个子任务已全部返回/)
    for (const done of ['A1-DONE', 'A2-DONE', 'A4-DONE']) assert.ok(chiefTurns[1].text.includes(done), done + ' is in the receipt')
    assert.deepEqual(overlaps, [], 'no member ran two turns at once')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a failed member is part of the same receipt, not a separate wake-up', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-receipt-fail-'))
  try {
    const { routes, prompts } = host(dir, {
      script: (bot, turn) => {
        if (bot === 'chief') return turn === 1 ? '收到' : '汇总完成'
        return bot === 'a1' ? '' : 'A2-DONE'
      },
      onLive: async ({ bot, childId, tools, turn }) => {
        if (bot !== 'chief' || turn !== 1) return
        for (const name of ['a1', 'a2']) {
          await tools.get('teamkit').execute({ action: 'send', bot: name, message: '子任务 ' + name }, { agent: { session: { id: childId } } })
        }
      },
    })
    await post(routes, '/api/teamkit/import', { template: ROOM(['chief', 'a1', 'a2']) })
    await post(routes, '/api/teamkit/send', { room: 'squad', message: '开始', detached: true })
    await settle(routes, 'squad')
    const callbacks = events(dir).filter((e) => e.kind === 'callback')
    assert.equal(callbacks.length, 1, JSON.stringify(callbacks.map((e) => e.detail)))
    assert.equal(callbacks[0].detail.ok, false, 'a failed member makes the batch report not ok')
    const receipt = prompts.filter((p) => p.bot === 'chief')[1].text
    assert.match(receipt, /成员 a1 — 未完成\n原任务：子任务 a1\n失败原因：/)
    assert.match(receipt, /成员 a2 — 已完成\n原任务：子任务 a2\n成员返回：A2-DONE/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a receipt for a busy lead waits for the lead to finish its own turn', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-receipt-lock-'))
  try {
    // a1 runs long. While it works the operator gives the lead another task
    // (chief#2, also long). a1 then finishes inside chief#2.
    let releaseLead = null
    let releaseWorker = null
    const { routes, timeline, overlaps, prompts } = host(dir, {
      script: (bot, turn) => (bot === 'chief' ? (turn === 3 ? '汇总完成' : '收到') : 'A1-DONE'),
      onLive: async ({ bot, childId, tools, turn }) => {
        if (bot === 'chief' && turn === 1) {
          await tools.get('teamkit').execute({ action: 'send', bot: 'a1', message: '长任务' }, { agent: { session: { id: childId } } })
        }
      },
      delay: (bot, turn) => {
        if (bot === 'chief' && turn === 2) return new Promise((resolve) => { releaseLead = resolve })
        if (bot === 'a1' && turn === 1) return new Promise((resolve) => { releaseWorker = resolve })
        return Promise.resolve()
      },
      turnMs: 20,
    })
    await post(routes, '/api/teamkit/import', { template: ROOM(['chief', 'a1']) })
    await post(routes, '/api/teamkit/send', { room: 'squad', message: '派活', detached: true })
    // chief#1 is over and a1 is mid-turn.
    for (let i = 0; i < 200 && !releaseWorker; i += 1) await new Promise((resolve) => setTimeout(resolve, 10))
    assert.ok(releaseWorker, 'the worker started')
    await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'chief', message: '主 Bot 再做一件事', detached: true })
    for (let i = 0; i < 200 && !releaseLead; i += 1) await new Promise((resolve) => setTimeout(resolve, 10))
    assert.ok(releaseLead, 'the lead started its second turn')
    await new Promise((resolve) => setTimeout(resolve, 30))
    releaseWorker()
    await new Promise((resolve) => setTimeout(resolve, 80))
    // The receipt must not have been started inside the lead's running turn.
    assert.equal(prompts.filter((p) => p.bot === 'chief').length, 2, 'no receipt turn while the lead is busy')
    releaseLead()
    await settle(routes, 'squad')
    assert.deepEqual(overlaps, [], 'the lead never ran two turns at once')
    const leadTimeline = timeline.filter((line) => line.startsWith('start chief') || line.startsWith('end chief'))
    assert.deepEqual(leadTimeline, ['start chief#1', 'end chief#1', 'start chief#2', 'end chief#2', 'start chief#3', 'end chief#3'])
    assert.match(prompts.filter((p) => p.bot === 'chief')[2].text, /\[任务回执\] 成员 a1 已完成/)
    assert.equal(events(dir).filter((e) => e.kind === 'callback').length, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
