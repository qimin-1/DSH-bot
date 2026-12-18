import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { apply } from '../lib/index.js'
import { buildTimeline, WEEK_MS } from '../lib/timeline.js'
import { searchEvents } from '../lib/analytics.js'
import { createLocalTask, updateLocalTask } from '../lib/local-tasks.js'
import { productClient } from './_client-build.mjs'

async function waitFor(fn, timeout = 5000) {
  const until = Date.now() + timeout
  while (Date.now() < until) {
    const hit = await fn()
    if (hit) return hit
    await delay(15)
  }
  throw new Error('timed out waiting for condition')
}

function host(dataDir, opts = {}) {
  const routes = new Map()
  const listeners = []
  const tools = new Map()
  let childSeq = 0
  const fire = (type, ...args) => { for (const l of [...listeners]) if (l.type === type) l.fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  const complete = (childId, text, fireFn) => {
    fireFn('session/event', { id: childId }, { type: 'turn/start', data: {} })
    if (text) {
      fireFn('session/event', { id: childId }, {
        type: 'assistant/message',
        data: { message: { role: 'assistant', content: [{ type: 'text', text }] } },
      })
    }
    fireFn('agent/turn-stopping', { agent: { session: { id: childId } } })
    fireFn('session/event', { id: childId }, { type: 'turn/end', data: {} })
    return { text }
  }
  const ctx = {
    effect(fn) { const d = fn(); return () => { if (typeof d === 'function') d() } },
    on(type, fn) { listeners.push({ type, fn }); return () => {} },
    emit(n, e) { if (opts.onEvent) opts.onEvent(n, e) },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'subagents') {
        return {
          startActivation(spec) {
            childSeq += 1
            const childId = 'child-' + childSeq
            const agent = { session: { id: childId }, options: { provider: 'vendor', model: 'm' } }
            const result = (async () => {
              await delay(5)
              if (opts.onActivation) return opts.onActivation({ spec, childId, fire, agent, tools, complete })
              return complete(childId, 'ok ' + spec.label, fire)
            })()
            return { childId, result }
          },
          async sendMessage(agent, childId, content) {
            if (opts.onMessage) return opts.onMessage({ childId, content, fire, agent, tools, complete })
            return { ok: true }
          },
        }
      }
      if (opts.extra && name in opts.extra) return opts.extra[name]
      return undefined
    },
    tools: { register(t) { tools.set(t.name, t) }, guard() { return () => {} } },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, {
    dataDir, contextBankDir: path.join(dataDir, 'bank'), workspace: path.join(dataDir, 'shared'),
    routinesEnabled: false, hookSecret: '', sendTimeoutMs: 60000, deliveryStartMs: 60000,
    ...(opts.config || {}),
  })
  const request = async (p, body, method) => {
    const url = '/api/teamkit/' + p
    const init = { method: method || (body === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json' } }
    if (body !== undefined) init.body = JSON.stringify(body)
    const res = await routes.get(url.split('?')[0]).fetch(new Request('http://local' + url, init))
    return { status: res.status, ...(await res.json()) }
  }
  const get = (p) => request(p, undefined, 'GET')
  return { request, get, tools, routes, fire, listeners, dataDir }
}

async function dispatchRoom(t, { fail = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v64-dispatch-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const events = []
  let chiefCalls = 0
  const nativeCalls = []
  const h = host(dir, {
    onEvent: (n, e) => { if (n === 'teamkit/event') events.push(e) },
    extra: {
      agentTeams: {
        isEnabled: () => true,
        listTasks() { return [] },
        createTask() { nativeCalls.push('create'); throw new Error('manual native task creation not expected') },
        updateTask() { nativeCalls.push('update'); throw new Error('manual native task update not expected') },
      },
    },
    onActivation: async ({ spec, childId, fire, tools, complete }) => {
      if (spec.label === 'chief') {
        chiefCalls += 1
        if (chiefCalls === 1) {
          await tools.get('teamkit').execute({ action: 'send', bot: 'worker', message: '核验并写报告' }, {
            agent: { session: { id: childId } },
          })
        }
        return complete(childId, chiefCalls === 1 ? '已派给助手' : '已收到回执', fire)
      }
      return complete(childId, fail ? '' : '核验报告', fire)
    },
  })
  const imported = await h.request('import', {
    template: JSON.stringify({
      name: 'dispatchlab', lead: 'chief',
      bots: [{ name: 'chief', persona: 'Coordinate.' }, { name: 'worker', label: '助手', persona: 'Verify.' }],
    }),
  })
  assert.equal(imported.ok, true, JSON.stringify(imported))
  fs.mkdirSync(path.join(dir, 'shared'), { recursive: true })
  const sent = await h.request('send', { room: 'dispatchlab', bot: 'chief', message: '请派给助手核验', detached: true })
  assert.equal(sent.ok, true, JSON.stringify(sent))
  await waitFor(() => events.some((e) => e.kind === 'callback'))
  await waitFor(async () => {
    const tasks = await h.get('tasks?room=dispatchlab')
    return tasks.ok && tasks.tasks.length === 1 && (fail ? tasks.tasks[0].lastError : tasks.tasks[0].status === 'completed')
  })
  return { h, events, nativeCalls }
}

test('bot dispatch auto-creates and completes a board task with a structured callback pack', async (t) => {
  const { h, events, nativeCalls } = await dispatchRoom(t)
  const listed = await h.get('tasks?room=dispatchlab')
  assert.equal(listed.ok, true)
  assert.equal(listed.tasks.length, 1)
  const task = listed.tasks[0]
  assert.match(task.id, /^dispatch-/)
  assert.equal(task.status, 'completed')
  assert.equal(task.ownerName, 'worker')
  assert.ok(task.dispatchKey)
  assert.equal(task.lastError, undefined)
  assert.deepEqual(nativeCalls, [], 'automatic tasks never call the native Team board')
  const callbacks = await h.get('callbacks?room=dispatchlab')
  assert.equal(callbacks.ok, true)
  assert.equal(callbacks.callbacks.length, 1)
  const pack = callbacks.callbacks[0].pack
  assert.equal(pack.ok, true)
  assert.equal(pack.summary.members, 1)
  assert.equal(pack.members[0].bot, 'worker')
  assert.equal(pack.members[0].task.id, task.id)
  assert.equal(pack.members[0].task.status, 'completed')
  assert.ok(pack.evidence.tasks.includes('/api/teamkit/tasks'))
  const timeline = await h.get('timeline?room=dispatchlab')
  assert.equal(timeline.ok, true)
  assert.ok(timeline.summary.tasksCreated >= 1)
  assert.ok(timeline.summary.tasksCompleted >= 1)
  assert.ok(timeline.summary.callbacks >= 1)
  assert.ok(timeline.days.length >= 1)
  const search = await h.get('search?room=dispatchlab&q=' + encodeURIComponent('任务 完成'))
  assert.ok(search.hits.some((hit) => hit.kind === 'task-update'), JSON.stringify(search.hits))
  const byText = await h.get('search?room=dispatchlab&q=' + encodeURIComponent('核验报告'))
  assert.ok(byText.hits.some((hit) => hit.kind === 'reply'))
  const byLabel = await h.get('search?room=dispatchlab&q=' + encodeURIComponent('助手'))
  assert.ok(byLabel.hits.length > 0)
})

test('a failed dispatch returns to pending with the reason and a failed callback pack', async (t) => {
  const { h } = await dispatchRoom(t, { fail: true })
  const listed = await h.get('tasks?room=dispatchlab')
  assert.equal(listed.tasks.length, 1)
  assert.equal(listed.tasks[0].status, 'pending')
  assert.ok(listed.tasks[0].lastError, JSON.stringify(listed.tasks[0]))
  const callbacks = await h.get('callbacks?room=dispatchlab')
  assert.equal(callbacks.callbacks.length, 1)
  const pack = callbacks.callbacks[0].pack
  assert.equal(pack.ok, false)
  assert.equal(pack.status, 'failed')
  assert.equal(pack.members[0].ok, false)
  assert.ok(pack.members[0].error)
})

test('dispatch identity is deduplicated and failed tasks can be retried', () => {
  const first = createLocalTask([], {
    idPrefix: 'dispatch', dispatchKey: 'chain-1:worker', subject: '核验', workId: 'work-1', threadId: 'thread-1',
  })
  assert.equal(first.ok, true)
  assert.equal(first.duplicate, undefined)
  const duplicate = createLocalTask(first.tasks, {
    idPrefix: 'dispatch', dispatchKey: 'chain-1:worker', subject: '不应重复',
  })
  assert.equal(duplicate.duplicate, true)
  assert.equal(duplicate.task.id, first.task.id)
  assert.equal(duplicate.task.workId, 'work-1')
  const claimed = updateLocalTask(first.tasks, {
    taskId: first.task.id, expectedRevision: first.task.revision, action: 'claim', actor: 'worker',
  })
  assert.equal(claimed.ok, true)
  const failed = updateLocalTask(claimed.tasks, {
    taskId: first.task.id, expectedRevision: claimed.task.revision, action: 'fail', error: '模型超时',
  })
  assert.equal(failed.ok, true)
  assert.equal(failed.task.status, 'pending')
  assert.equal(failed.task.lastError, '模型超时')
  const retried = updateLocalTask(failed.tasks, {
    taskId: first.task.id, expectedRevision: failed.task.revision, action: 'claim', actor: 'worker',
  })
  assert.equal(retried.ok, true)
  assert.equal(retried.task.lastError, undefined)
  const done = updateLocalTask(retried.tasks, {
    taskId: first.task.id, expectedRevision: retried.task.revision, action: 'complete',
  })
  assert.equal(done.task.status, 'completed')
})

test('weekly timeline groups real event types by day and navigates week boundaries', () => {
  const now = new Date('2026-12-17T12:00:00').getTime()
  const events = [
    { ts: now - 1000, kind: 'task-create', detail: { subject: '核验' } },
    { ts: now - 900, kind: 'dispatch', detail: { bot: 'worker' } },
    { ts: now - 800, kind: 'reply', detail: { text: '完成' } },
    { ts: now - 700, kind: 'callback', detail: {} },
    { ts: now - 600, kind: 'task-update', detail: { status: 'completed' } },
    { ts: now - 500, kind: 'send-failed', detail: { error: '失败' } },
    { ts: now - WEEK_MS - 1000, kind: 'reply', detail: { text: '上周' } },
  ]
  const result = buildTimeline(events, { now, limit: 50 })
  assert.equal(result.weekEnd - result.weekStart, WEEK_MS)
  assert.equal(result.previousWeek, result.weekStart - WEEK_MS)
  assert.equal(result.nextWeek, result.weekStart + WEEK_MS)
  assert.equal(result.days.length, 1)
  assert.equal(result.summary.tasksCreated, 1)
  assert.equal(result.summary.tasksCompleted, 1)
  assert.equal(result.summary.dispatches, 1)
  assert.equal(result.summary.callbacks, 1)
  assert.equal(result.summary.failed, 1)
  const many = Array.from({ length: 60 }, (_, i) => ({ ts: now - i * 1000, kind: 'reply', detail: { text: String(i) } }))
  const capped = buildTimeline(many, { now, limit: 50 })
  assert.equal(capped.omitted, 10)
  assert.equal(capped.summary.events, 50)
})

test('Chinese search covers event labels, member labels and ANDed terms', () => {
  const events = [
    { ts: 1, kind: 'task-create', detail: { subject: '整理验收报告', bot: 'worker' } },
    { ts: 2, kind: 'task-update', detail: { id: 'dispatch-1', status: 'completed' } },
    { ts: 3, kind: 'reply', detail: { bot: 'worker', text: '已写好验收报告' } },
    { ts: 4, kind: 'callback', detail: { bot: 'worker', workId: 'work-9' } },
  ]
  const labels = { worker: '核验助手' }
  assert.equal(searchEvents(events, '任务 完成', 50, { labels }).hits[0].kind, 'task-update')
  assert.ok(searchEvents(events, '核验助手', 50, { labels }).hits.length >= 2)
  assert.ok(searchEvents(events, '回调 work-9', 50, { labels }).hits.some((hit) => hit.kind === 'callback'))
  assert.ok(searchEvents(events, '验收 报告', 50, { labels }).hits.length >= 2)
  assert.equal(searchEvents(events, '验收 不存在', 50, { labels }).total, 0)
})

test('client exposes the weekly timeline, richer search, task errors and callback packs', () => {
  const client = productClient()
  assert.match(client, /className:\s*'bt-weekbar'/)
  assert.match(client, /API\+'\/timeline\?room='/)
  assert.match(client, /className:\s*'bt-weeksummary'/)
  assert.match(client, /setWeek\(new Date\(at\)\.toISOString\(\)\.slice\(0,10\)\)/)
  assert.doesNotMatch(client, /shiftWeek=direction=>setWeekData/)
  assert.match(client, /hit.kindLabel/)
  assert.match(client, /hit.botLabel \|\| hit.bot/)
  assert.match(client, /className: 'tk-taskError'/)
  assert.doesNotMatch(client, /当前已加载的最近 100 条协作事件/)
})
