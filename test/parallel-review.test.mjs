import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { apply } from '../lib/index.js'
import { RoomStore } from '../lib/store.js'
import { parseRoute } from '../lib/router.js'
import { planReview, ReviewRound } from '../lib/parallel-review.js'

async function until(probe) {
  for (let i = 0; i < 200; i++) {
    const result = await probe()
    if (result) return result
    await delay(10)
  }
  throw new Error('timed out waiting for test host')
}

/** Real plugin routes, delivery, queue, event storage and per-turn controls. */
async function setup(t, { script, names = ['chief', 'dev', 'qa'], maxConcurrency = 4, llm } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-review-'))
  const routes = new Map(), tools = new Map(), listeners = new Map()
  const calls = [], log = []
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const agent = { session: { id: 'root' }, options: { provider: 'vendor', model: 'm' } }
  const run = async (bot, id, parts, signal) => {
    const call = { bot, prompt: parts[0].text, signal, turn: calls.filter((c) => c.bot === bot).length + 1 }
    calls.push(call)
    await delay(0)
    const handoff = (target, message) => tools.get('teamkit').execute(
      { action: 'send', bot: target, message }, { agent: { session: { id } } })
    const result = await script?.({ ...call, handoff })
    return { text: result ?? (bot + ' finished') }
  }
  const subagents = {
    startActivation({ label, prompt, signal }) {
      const childId = 'child-' + label
      return { childId, result: run(label, childId, prompt, signal) }
    },
    async sendMessage(parent, id, parts, { signal }) {
      const result = await run(id.slice(6), id, parts, signal)
      fire('session/event', { id }, { type: 'assistant/message', data: { message: result } })
      fire('agent/turn-stopping', { agent: { session: { id } } })
      return { ok: true }
    },
  }
  const services = {
    sessionController: { resolveAgent: async () => ({ agent }) },
    workspaceRegistry: { create: async () => ({ id: 'ws' }) }, subagents, llm,
  }
  apply({
    effect(fn) { fn() },
    emit(name, value) { if (name === 'teamkit/event') log.push(value)
      if(value.kind==='approval-requested'&&value.detail.kind==='project-once')
        queueMicrotask(()=>request('approval',{id:value.detail.id,decision:'approve'})) },
    get(name) { return services[name] },
    on(name, fn) { listeners.set(name, [...(listeners.get(name) || []), fn]); return () => {} },
    tools: { register(tool) { tools.set(tool.name, tool) } },
    connection: { fetch: { register(route) { routes.set(route.path.split('/').pop(), route); return () => {} } } },
  }, {
    dataDir: dir, contextBankDir: path.join(dir, 'bank'), routinesEnabled: false,
    maxConcurrency, routeProvider: 'vendor', routeModel: 'm', routeTimeoutMs: 5000,
  })
  const request = async (route, body, headers = {}) => {
    const url = 'http://local/api/teamkit/' + route + (body ? '' : '?room=squad')
    const result = await routes.get(route).fetch(new Request(url, body
      ? { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ room: 'squad', ...body }) }
      : {}))
    return { ...await result.json(), code: result.status }
  }
  const template = JSON.stringify({
    name: 'squad', bots: names.map((name) => ({ name, label: name === 'dev' ? '研发' : name, persona: 'Work as ' + name })),
  })
  assert.equal((await request('import', { template })).ok, true)
  t.after(async () => {
    await until(async () => !(await request('work')).meta.running)
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const review = (extra, headers) => request('send', {
    all: true, synthesize: true, message: '比较两份方案', ...extra,
  }, headers)
  const events = (kind) => log.filter((e) => e.kind === kind).map((e) => e.detail)
  const supervisor = (args) => tools.get('supervisor').execute(args, { agent: { session: { id: 'child-atlas' } } })
  return { calls, request, review, events, dir, supervisor }
}

test('independent reviewers share all evidence, then the lead receives a single ordered report', async (t) => {
  const release = Promise.withResolvers()
  let rejected
  const { calls, review, events, request } = await setup(t, { script: async ({ bot, handoff }) => {
    if (bot === 'dev') {
      rejected = await handoff('qa', 'wrong task')
      await release.promise
      return '@qa implementation verified'
    }
    if (bot === 'qa') return 'test complete'
    return 'rollout plan @dev'
  } })
  const sendId = { 'x-teamkit-send-id': 'review-id-1234567' }
  const body = { threadId: 'round-1', detached: true,
    attachments: [{ name: 'plan.txt', mediaType: 'text/plain', data: 'YWJj' }] }
  const [a, b] = await Promise.all([review(body, sendId), review(body, sendId)])
  assert.deepEqual(a, b)
  assert.equal(a.synthesize, true)
  assert.equal(a.lead, 'chief')
  assert.deepEqual(a.bots, ['dev', 'qa'])
  await until(() => events('review-progress').length)
  const snapshot = (await request('work')).meta.reviews[0]
  assert.equal(snapshot.phase, 'members')
  assert.equal(snapshot.completed, 1)
  assert.equal(snapshot.threadId, 'round-1')
  assert.deepEqual(snapshot.outcomes, [{ bot: 'qa', status: 'completed' }])
  assert.equal((await review({ threadId: 'round-1' })).code, 409)
  assert.equal(rejected.ok, false)
  assert.deepEqual(calls.map((c) => c.bot).sort(), ['dev', 'qa'])
  release.resolve()
  await until(() => events('review-end').length)
  assert.equal(events('review-start').length, 1)
  assert.equal(events('review-progress').length, 2)
  assert.equal(events('review-summary').length, 1)
  assert.equal(events('review-end')[0].status, 'completed')
  assert.equal(events('relay-queued').length, 0)
  assert.equal(events('callback').length, 0)
  assert.equal(events('send').length, 1)
  assert.equal(events('archive').length, 1, 'only the final summary is shared in the room Q&A archive')
  assert.equal(calls.length, 3)
  assert.equal(calls[2].bot, 'chief')
  assert.match(calls[2].prompt, /主 Bot 汇总[\s\S]*implementation verified[\s\S]*test complete/)
  for (const c of calls) assert.ok(c.prompt.includes(a.uploads[0]))
  assert.equal(events('reply').filter((e) => e.threadId === a.threadId).length, 3)
  assert.deepEqual((await request('work')).meta.reviews, [])
})

test('failed reviewer is included once and the summary reports partial coverage', async (t) => {
  const { calls, review, events } = await setup(t, { script: ({ bot }) => {
    if (bot === 'qa') throw new Error('provider unavailable')
    return 'usable'
  } })
  const result = await review()
  assert.equal(result.ok, false)
  assert.equal(result.review.status, 'partial')
  assert.equal(result.review.completed, 1)
  assert.equal(result.review.failed, 1)
  assert.match(calls.at(-1).prompt, /qa · 未完成[\s\S]*provider unavailable/)
  assert.equal(events('review-end').length, 1)
})

test('all reviewers missing or passing does not trigger an invented summary', async (t) => {
  const { calls, review, events } = await setup(t, { script: ({ bot }) => bot === 'dev' ? 'pass' : '' })
  const result = await review()
  assert.equal(result.review.status, 'failed')
  assert.equal(result.review.failed, 2)
  assert.equal(events('review-summary').length, 0)
  assert.equal(calls.length, 2)
})

test('a queued reviewer can be stopped without losing remaining results', async (t) => {
  const release = Promise.withResolvers()
  const { calls, request, review, events } = await setup(t, { maxConcurrency: 1,
    script: async ({ bot }) => { if (bot === 'dev') await release.promise } })
  const sent = review()
  await until(() => calls.length)
  const stopped = await request('stop', { bot: 'qa' })
  assert.equal(stopped.dropped, 1)
  release.resolve()
  const result = await sent
  assert.deepEqual(calls.map((c) => c.bot), ['dev', 'chief'])
  assert.equal(result.review.stopped, 1)
  assert.equal(result.review.status, 'partial')
  assert.deepEqual(events('review-progress').map((e) => e.status), ['stopped', 'completed'])
})

test('room cancellation ends a detached review once and clears running checkpoints', async (t) => {
  const { request, calls, review, events, dir } = await setup(t, { script: async ({ signal }) => {
    if (!signal.aborted) await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
    return 'ignored late text'
  } })
  const r = await review({ detached: true })
  await until(() => calls.length === 2)
  await request('stop', {})
  await until(async () => !(await request('work')).meta.running)
  assert.equal(events('review-end').length, 1)
  assert.equal(events('review-end')[0].threadId, r.threadId)
  assert.equal(events('review-end')[0].stopped, 2)
  assert.equal(events('review-end')[0].status, 'stopped')
  assert.equal(events('review-summary').length, 0)
  assert.equal(events('reply').length, 0)
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'rooms.json'), 'utf8'), /"pendingTurn"/)
})

test('review is opt-in, bounded, rejects mixed recipients, and never leaks into a plain broadcast', async (t) => {
  const { calls, review, request, events } = await setup(t)
  for (const extra of [{ all: false }, { bot: 'qa' }, { replyTo: { bot: 'qa' } },
    { message: '@dev 核实' }, { message: '@unknown 检查' }, { message: '＠研发 确认' }, { redirect: {} }]) {
    assert.equal((await review(extra)).code, 400)
  }
  assert.equal(calls.length, 0)
  const room = { lead: 'chief', bots: [{ name: 'chief' }] }
  const opts = { synthesize: true, all: true }
  assert.ok(planReview(room, opts).error)
  room.bots.push(...Array.from({ length: 9 }, (_, i) => ({ name: 'a' + i })))
  assert.match(planReview(room, opts).error, /最多 8/)
  await request('send', { all: true, message: '普通广播' })
  assert.equal(calls.length, 3)
  assert.equal(events('review-start').length, 0)
})

test('the same caller cannot double-dispatch by label, repeated tool call and @mention', async (t) => {
  let first, duplicate
  const { calls, request, events } = await setup(t, { script: async ({ bot, turn, handoff }) => {
    if (bot === 'chief' && turn === 1) {
      first = await handoff('研发,dev', '检查接口')
      duplicate = await handoff('dev', '检查接口')
      await delay(50)
      await handoff('qa', '测试')
      return '交给 @dev 检查接口'
    }
    return 'finished'
  } })
  await request('send', { bot: 'chief', message: '协调' })
  assert.deepEqual(first.bots, ['dev'])
  assert.equal(duplicate.duplicate, true)
  assert.deepEqual(calls.map((c) => c.bot), ['chief', 'dev', 'qa', 'chief'])
  assert.equal(events('relay-queued').length, 0)
  assert.equal(events('callback').length, 1)
  assert.equal(events('callback')[0].merged, 2)
})

test('dispatch budget reserves room for the lead and refuses oversubscription atomically', async (t) => {
  let denied
  const names = ['chief', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7']
  const { calls, request, events } = await setup(t, { names, script: async ({ handoff }) => {
    denied = await handoff(names.slice(1).join(','), 'review')
    return 'ok'
  } })
  await request('send', { bot: 'chief', message: 'go' })
  assert.equal(denied.ok, false)
  assert.equal(denied.queued, false)
  assert.equal(events('handoff-limited').length, 1)
  assert.equal(calls.length, 1)
})

test('stopping a router that ignores cancellation cannot fall through into a detached turn', async (t) => {
  const started = Promise.withResolvers()
  const { request, calls } = await setup(t, { llm: {
    listProviders() { return [{ id: 'vendor' }] }, listModels() { return [{ id: 'm' }] },
    async *stream() { started.resolve(); await new Promise(() => {}) },
  } })
  const sent = request('send', { message: 'choose for me', detached: true })
  await until(async () => (await request('work')).meta.active)
  await Promise.race([started.promise, delay(3000, null, { ref: false }).then(() => { throw new Error('routing did not start') })])
  await request('stop', {})
  assert.equal((await sent).aborted, true)
  assert.equal(calls.length, 0)
  assert.equal((await request('work')).meta.active, 0)
})

test('a malformed confidence or failed route must never authorize a whole-room call', async (t) => {
  const room = { lead: 'chief', bots: [{ name: 'chief' }] }
  for (const confidence of ['0.8', true, [1], -1, 1.01, null]) {
    assert.equal(parseRoute(JSON.stringify({ name: '__all__', confidence }), room).name, 'chief')
  }
  const { request, calls } = await setup(t, { llm: {
    listProviders() { return [{ id: 'vendor' }] }, listModels() { return [{ id: 'm' }] },
    async *stream() {
      yield { type: 'text-delta', text: '{"name":"__all__","confidence":1}' }
      yield { type: 'finish', reason: { kind: 'error', failure: { message: 'network lost' } } }
    },
  } })
  const sent = await request('send', { message: 'choose for me' })
  assert.equal(sent.route.fallback, true)
  assert.deepEqual(calls.map((c) => c.bot), ['chief'])
})

test('round outcomes are idempotent and summary excerpts are bounded for all eight reviewers', () => {
  const bots = Array.from({ length: 8 }, (_, i) => 'bot' + i)
  const seen = []
  const review = new ReviewRound({ bots, lead: 'chief' }, 'round', 'question', [], null, (name) => seen.push(name))
  for (const bot of bots) {
    review.record(bot, 'completed', bot + ' head' + '.'.repeat(20000) + bot + ' tail')
    assert.equal(review.record(bot, 'failed', 'ignored duplicate'), false)
  }
  assert.equal(review.summarize(), true)
  assert.equal(review.summarize(), false)
  const prompt = review.prompt(true)
  assert.ok(prompt.length < 15500)
  for (const bot of bots) assert.ok(prompt.includes(bot + ' head') && prompt.includes(bot + ' tail'))
  review.end('completed')
  review.end('stopped')
  assert.equal(seen.filter((event) => event === 'review-end').length, 1)
})

test('restart closes an interrupted review once, preserving completed votes without replay', async (t) => {
  const { dir } = await setup(t)
  const store = new RoomStore({ dataDir: dir })
  const team = store.byName('squad')
  store.setPendingTurn(team.id, 'dev', {
    id: 'abandoned', threadId: 'review-thread', review: true, status: 'running', message: 'review',
  })
  const log = path.join(dir, 'events.jsonl')
  fs.appendFileSync(log, JSON.stringify({
    room: team.name, kind: 'review-progress', detail: {
      threadId: 'review-thread', lead: team.lead, total: 2, completed: 1, failed: 0,
      bots: ['dev', 'qa'], outcomes: [{ bot: 'qa', status: 'completed' }],
    },
  }) + '\n')
  const emitted = []
  const host = {
    effect(fn) { fn() }, on() { return () => {} }, get() {}, tools: { register() {} },
    emit(_, e) { emitted.push(e) }, connection: { fetch: { register() { return () => {} } } },
  }
  for (let i = 0; i < 2; i++) apply(host, { dataDir: dir, contextBankDir: path.join(dir, 'bank'), routinesEnabled: false })
  const ends = emitted.filter((e) => e.kind === 'review-end')
  assert.equal(ends.length, 1)
  assert.equal(ends[0].detail.status, 'stopped')
  assert.deepEqual(ends[0].detail.outcomes, [{ bot: 'dev', status: 'stopped' }, { bot: 'qa', status: 'completed' }])
  assert.ok(!emitted.some((e) => e.kind === 'send' || e.kind === 'dispatch'))
})

for (const mode of ['tool', 'mention']) {
  test('supervisor waits for the final coordinator report after a ' + mode + ' handoff', async (t) => {
    const release = Promise.withResolvers()
    const { request, supervisor, calls, events } = await setup(t, { script: async ({ bot, turn, handoff }) => {
      if (bot === 'chief' && turn === 1) {
        if (mode === 'tool') await handoff('dev', '检查接口')
        return mode === 'tool' ? '已经安排' : '请 @dev 检查接口'
      }
      if (bot === 'dev') { await release.promise; return '接口已检查' }
      if (bot === 'chief') return '最终汇总：检查通过'
    } })
    await request('send', { room: 'supervisor', bot: 'atlas', message: '启动' })
    const created = await supervisor({ action: 'message', room: 'squad', message: '协调检查' })
    const id = created.work.id
    await until(() => calls.some((c) => c.bot === 'dev'))
    await delay(25)
    assert.equal((await supervisor({ action: 'work', id })).work.status, 'running')
    assert.equal(events('supervisor-callback').length, 0)
    release.resolve()
    await until(() => calls.some((c) => c.bot === 'atlas' && c.turn === 2))
    const order = (await supervisor({ action: 'work', id })).work
    assert.equal(order.status, 'reported')
    assert.deepEqual(order.events.filter((e) => e.kind === 'reported').map((e) => e.text), ['最终汇总：检查通过'])
    assert.deepEqual(events('supervisor-callback').map((e) => e.workId), [id])
    assert.match(calls.at(-1).prompt, /协调检查[\s\S]*最终汇总：检查通过/)
  })
}

test('cancelling one work order reaches its delegated worker without stopping other room work', async (t) => {
  const { request, supervisor, calls, events } = await setup(t, { script: async ({ bot, handoff, signal }) => {
    if (bot === 'chief') { await handoff('dev', '检查接口'); return '派发' }
    if (bot === 'dev' && !signal.aborted) await new Promise((r) => signal.addEventListener('abort', r, { once: true }))
    return 'late'
  } })
  await request('send', { room: 'supervisor', bot: 'atlas', message: '启动' })
  const created = await supervisor({ action: 'message', room: 'squad', message: '协调检查' })
  const id = created.work.id
  const active = await until(() => calls.find((c) => c.bot === 'dev'))
  const other = request('send', { bot: 'qa', message: '独立检查' })
  const cancelled = await supervisor({ action: 'cancel', id, message: '取消此次评估' })
  assert.equal(cancelled.work.status, 'cancelled')
  assert.equal(active.signal.aborted, true)
  assert.equal((await other).ok, true)
  await until(async () => !(await request('work')).meta.running)
  assert.equal(events('supervisor-callback').length, 0)
  assert.equal(events('callback').length, 0)
  assert.equal(events('reply').filter((e) => e.bot === 'dev').length, 0)
})
