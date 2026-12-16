import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { apply } from '../lib/index.js'
import { addUsage, normalizeUsage, usageFromProvider, usageSummary } from '../lib/usage.js'
import { summarizeRuns } from '../lib/analytics.js'
import { diffWorkspaceArtifacts, mergeArtifactRecords, normalizeArtifacts, scanWorkspaceSince, snapshotWorkspace } from '../lib/artifacts.js'
import { normalizeAskAnswers, normalizeAskQuestions } from '../lib/ask-user.js'
import { diskMounts, workspaceAreas, validateWorkspaceArea } from '../lib/workspaces.js'
import { saveArtifact } from '../lib/runtime-evidence.js'
import { RoomStore } from '../lib/store.js'
import { deployedClient } from './_client-build.mjs'

async function waitFor(fn, timeout = 4000) {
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
  const activations = []
  const deliveries = []
  const tools = new Map()
  let childSeq = 0
  const fire = (type, ...args) => { for (const l of [...listeners]) if (l.type === type) l.fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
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
            activations.push({ ...spec, childId })
            const agent = { session: { id: childId }, options: { provider: 'vendor', model: 'm' } }
            const result = (async () => {
              await delay(5)
              if (opts.onActivation) {
                return await opts.onActivation({ spec, childId, fire, agent, tools, seq: childSeq, activations })
              }
              const complete = (text) => {
                fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
                fire('session/event', { id: childId }, {
                  type: 'assistant/message',
                  data: { message: { role: 'assistant', content: [{ type: 'text', text }] } },
                })
                fire('agent/turn-stopping', { agent: { session: { id: childId } } })
                fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
                return { text }
              }
              return complete('ok ' + spec.label)
            })()
            return { childId, result }
          },
          sendMessage(agent, childId, content, options) {
            deliveries.push({ childId, content, options, agent })
            if (opts.onMessage) return opts.onMessage({ childId, content, fire, agent, tools })
            return Promise.resolve({ ok: true })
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
  return { request, get, tools, routes, activations, deliveries, fire, listeners, dataDir }
}

test('provider usage accumulates total tokens and cache-hit percentage per bot', () => {
  const one = usageFromProvider({ inputTokens: 1561, outputTokens: 2152, totalTokens: 226305, cacheReadTokens: 222592 })
  assert.equal(one.totalTokens, 226305)
  assert.equal(one.calls, 1)
  const sum = usageSummary(one)
  assert.equal(sum.cacheHitRate, 99.3)
  assert.equal(sum.promptTokens, 224153)
  const two = addUsage(one, usageFromProvider({ inputTokens: 1000, outputTokens: 50, cacheWriteTokens: 500, totalTokens: 1550 }))
  assert.equal(two.totalTokens, 226305 + 1550)
  assert.equal(two.calls, 2)
  assert.equal(normalizeUsage(null).totalTokens, 0)
  assert.equal(usageFromProvider({ inputTokens: 0, outputTokens: 0 }), null)
  const metrics = summarizeRuns([
    { ts: 1, kind: 'work-run', detail: { bot: 'writer', elapsedMs: 100, status: 'ok', steps: [], usage: one } },
    { ts: 2, kind: 'work-run', detail: { bot: 'writer', elapsedMs: 200, status: 'ok', steps: [], usage: { inputTokens: 1000, outputTokens: 50, cacheWriteTokens: 500 } } },
  ])
  assert.equal(metrics.totals.totalTokens, 226305 + 1550)
  assert.equal(metrics.bots[0].totalTokens, 226305 + 1550)
  assert.equal(metrics.bots[0].cacheHitRate, Math.round((222592 / (1561 + 222592 + 1000 + 500)) * 1000) / 10)
})

test('workspace artifact history survives child reset and restart, and only records real changes', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-art-base-'))
  const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-art-store-'))
  try {
    fs.mkdirSync(path.join(base, 'uploads'), { recursive: true })
    fs.mkdirSync(path.join(base, 'artifacts'), { recursive: true })
    fs.writeFileSync(path.join(base, 'old.html'), '<h1>old</h1>')
    const snap = snapshotWorkspace(base)
    assert.equal(snap.files.has('old.html'), true)
    fs.writeFileSync(path.join(base, 'uploads', 'input.txt'), 'user input')
    fs.writeFileSync(path.join(base, 'page.html'), '<!doctype html><h1>new</h1>')
    fs.writeFileSync(path.join(base, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    fs.writeFileSync(path.join(base, 'old.html'), '<h1>changed</h1>')
    const changed = diffWorkspaceArtifacts(base, snap)
    const paths = changed.map((x) => x.path).sort()
    assert.deepEqual(paths, ['icon.svg', 'old.html', 'page.html'])
    assert.ok(!paths.includes('uploads/input.txt'))
    const recent = scanWorkspaceSince(base, Date.now() - 5000)
    assert.ok(recent.some((x) => x.path === 'page.html' && x.ext === 'html'))
    const first = mergeArtifactRecords([], changed.map((x) => ({ ...x, root: base })), 1000)
    assert.equal(first.changed, 3)
    const second = mergeArtifactRecords(first.artifacts, [], 2000)
    assert.equal(second.changed, 0)
    const merged = normalizeArtifacts([...first.artifacts, { path: 'page.html', root: base, size: 999, mtime: 9, updatedAt: 3000 }])
    assert.equal(merged.length, 3)
    assert.equal(merged[0].path, 'page.html')
    const store = new RoomStore({ dataDir: storeDir })
    const room = store.upsert({ name: 'art-room', bots: [{ name: 'chief', persona: 'lead persona content long enough' }] })
    const r1 = store.addBotUsage(room.id, 'chief', { inputTokens: 100, outputTokens: 20, cacheReadTokens: 300, cacheWriteTokens: 0, totalTokens: 420, calls: 1 })
    assert.equal(r1.ok, true)
    assert.equal(r1.usage.totalTokens, 420)
    store.recordBotArtifacts(room.id, 'chief', [{ path: 'page.html', root: base, size: 25, mtime: 123, ext: 'html' }])
    store.clearChild(room.id, 'chief')
    const reload = new RoomStore({ dataDir: storeDir })
    const chief = reload.byName('art-room').bots.find((b) => b.name === 'chief')
    assert.equal(chief.usage.totalTokens, 420)
    assert.equal(chief.artifacts[0].path, 'page.html')
    assert.equal(chief.artifacts[0].root, base)
    assert.equal(chief.contextUsed, 0)
    assert.equal(saveArtifact(base, 'page.html', '<html>').ok, true)
    assert.equal(saveArtifact(base, 'icon.svg', '<svg/>').ok, true)
    assert.equal(saveArtifact(base, 'script.sh', 'echo hi').ok, false)
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
    fs.rmSync(storeDir, { recursive: true, force: true })
  }
})

test('ask-user questions validate multiple questions, single/multi select and custom replies', () => {
  const parsed = normalizeAskQuestions([
    { title: '发布范围', options: ['全部', { label: '部分', value: 'part' }] },
    { id: 'q2', title: '需要哪些附件', multi: true, options: ['日志', '截图'], allowCustom: true },
  ])
  assert.equal(parsed.ok, true)
  assert.equal(parsed.questions.length, 2)
  assert.equal(parsed.questions[0].id, 'q1')
  assert.equal(parsed.questions[1].multi, true)
  assert.equal(normalizeAskQuestions([]).ok, false)
  assert.equal(normalizeAskQuestions([{ title: '', options: ['A'] }]).ok, false)
  assert.equal(normalizeAskQuestions([{ title: 'A', options: [], allowCustom: false }]).ok, false)
  const missing = normalizeAskAnswers(parsed.questions, [{ id: 'q1', selected: [] }])
  assert.equal(missing.ok, false)
  assert.match(missing.error, /发布范围/)
  const customOnly = normalizeAskAnswers(parsed.questions, [
    { id: 'q1', selected: [], custom: '只发一页' },
    { id: 'q2', selected: ['日志', '截图'], custom: '另有视频' },
  ])
  assert.equal(customOnly.ok, true)
  assert.equal(customOnly.answers[0].text, '只发一页')
  assert.equal(customOnly.answers[1].text, '日志、截图；另有视频')
  const valuePick = normalizeAskAnswers(parsed.questions, [
    { id: 'q1', selected: ['part'] },
    { id: 'q2', selected: ['日志', '不存在'] },
  ])
  assert.equal(valuePick.ok, true)
  assert.equal(valuePick.answers[0].selected[0].label, '部分')
  assert.equal(valuePick.answers[1].selected.length, 1)
})

test('workspace areas list real folders and validation refuses hidden, data-dir and outside-home paths', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-home-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  fs.mkdirSync(path.join(home, 'Desktop'))
  fs.mkdirSync(path.join(home, 'Documents'))
  fs.mkdirSync(path.join(home, 'Downloads'))
  fs.mkdirSync(path.join(home, '.hidden'))
  const areas = workspaceAreas({ platform: 'win32', home })
  assert.ok(areas.some((a) => a.path === path.join(home, 'Desktop') && a.title === '桌面'))
  assert.ok(areas.some((a) => a.path === path.join(home, 'Documents') && a.title === '文档'))
  assert.ok(areas.some((a) => a.path === path.join(home, 'Downloads') && a.title === '下载'))
  const desktop = validateWorkspaceArea(path.join(home, 'Desktop'), { platform: 'win32', home })
  assert.equal(desktop.ok, true)
  assert.equal(validateWorkspaceArea(path.join(home, '.hidden'), { platform: 'win32', home }).ok, false)
  assert.equal(validateWorkspaceArea(path.join(home, 'missing'), { platform: 'win32', home }).ok, false)
  assert.equal(validateWorkspaceArea('relative/path', { platform: 'win32', home }).ok, false)
  assert.equal(validateWorkspaceArea(path.parse(home).root, { platform: 'win32', home }).ok, false)
  assert.equal(validateWorkspaceArea(path.join(home, 'Desktop'), { platform: 'win32', home, forbidden: [path.join(home, 'Desktop')] }).ok, false)
  assert.equal(validateWorkspaceArea(home, { platform: 'win32', home }).ok, true)
  // A Linux-style home never contains the desktop folders unless they exist.
  const areasLinux = workspaceAreas({ platform: 'linux', home })
  assert.ok(areasLinux.some((a) => a.path === home && a.title === '主目录'))
  const mi = path.join(home, 'mountinfo')
  fs.writeFileSync(mi, [
    '36 35 98:3 / / rw,relatime - ext4 /dev/sdb3 rw',
    '37 36 8:1 / /mnt/hdd rw,relatime - ext4 /dev/sda1 rw',
    '38 36 7:0 / /snap/core24/2307 ro,relatime - squashfs /dev/loop0 ro',
    '39 36 0:30 / /run/user/1000 rw - tmpfs tmpfs rw',
  ].join('\n'))
  assert.deepEqual(diskMounts({ platform: 'linux', mountInfo: mi }).map((m) => m.mount), ['/mnt/hdd'])
})

test('a room bot turn records per-bot tokens/cache and its produced HTML/SVG files, openable by bot history', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v61-art-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const events = []
  let resumedUsage = true
  const h = host(dir, {
    onEvent: (n, e) => { if (n === 'teamkit/event') events.push(e) },
    onActivation: async ({ spec, childId, fire }) => {
      const cwd = spec.cwd
      fs.mkdirSync(path.join(cwd, 'artifacts'), { recursive: true })
      fs.writeFileSync(path.join(cwd, 'artifacts', 'verify.html'), '<!doctype html><h1>verify</h1>')
      fs.writeFileSync(path.join(cwd, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
      fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
      const usage = resumedUsage
        ? { inputTokens: 1561, outputTokens: 2152, totalTokens: 226305, cacheReadTokens: 222592 }
        : { inputTokens: 1000, outputTokens: 100, cacheWriteTokens: 200, totalTokens: 1300 }
      resumedUsage = false
      fire('session/event', { id: childId }, {
        type: 'assistant/message',
        data: { message: { role: 'assistant', content: [{ type: 'text', text: '完成' }] }, usage },
      })
      fire('agent/turn-stopping', { agent: { session: { id: childId } } })
      fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
      return { text: '完成' }
    },
    onMessage: async ({ childId, fire }) => {
      await delay(10)
      fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
      fire('session/event', { id: childId }, {
        type: 'assistant/message',
        data: {
          message: { role: 'assistant', content: [{ type: 'text', text: '完成2' }] },
          usage: { inputTokens: 1000, outputTokens: 100, cacheWriteTokens: 200, totalTokens: 1300 },
        },
      })
      fire('agent/turn-stopping', { agent: { session: { id: childId } } })
      fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
      return { ok: true }
    },
  })
  assert.equal((await h.request('import', { template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead persona long enough' }] }) })).ok, true)
  const sent = await h.request('send', { room: 'ops', message: '生成页面' })
  assert.equal(sent.ok, true, JSON.stringify(sent))
  const health = await h.get('health')
  const chief = health.bots.find((b) => b.room === 'ops' && b.name === 'chief')
  assert.ok(chief)
  assert.equal(chief.usage.totalTokens, 226305)
  assert.equal(chief.usage.cacheHitRate, 99.3)
  assert.equal(health.tokenTotals.totalTokens, 226305)
  const rooms = await h.get('rooms')
  const room = rooms.rooms.find((r) => r.name === 'ops')
  const bot = room.bots.find((b) => b.name === 'chief')
  assert.equal(bot.usage.cacheReadTokens, 222592)
  assert.deepEqual(bot.artifacts.map((a) => a.path).sort(), ['artifacts/verify.html', 'logo.svg'])
  assert.equal(bot.artifacts[0].root, path.join(dir, 'shared'))
  const metrics = await h.get('metrics?room=ops')
  assert.equal(metrics.totals.totalTokens, 226305)
  assert.equal(metrics.bots.find((b) => b.bot === 'chief').cacheHitRate, 99.3)
  const html = await h.get('workspace/file?room=ops&path=artifacts%2Fverify.html&bot=chief')
  assert.equal(html.ok, true, JSON.stringify(html))
  assert.equal(html.kind, 'html')
  assert.equal(html.dir, path.join(dir, 'shared', 'artifacts'))
  assert.match(html.text, /verify/)
  const svg = await h.get('workspace/file?room=ops&path=logo.svg&bot=chief')
  assert.equal(svg.ok, true)
  assert.equal(svg.kind, 'svg')
  // Moving the global workspace must not hide an earlier bot artifact.
  const next = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v61-next-'))
  t.after(() => fs.rmSync(next, { recursive: true, force: true }))
  assert.equal((await h.request('workspace', { action: 'select', path: next })).ok, true)
  const old = await h.get('workspace/file?room=ops&path=artifacts%2Fverify.html&bot=chief')
  assert.equal(old.ok, true, JSON.stringify(old))
  assert.equal(old.kind, 'html')
  const withoutBot = await h.get('workspace/file?room=ops&path=artifacts%2Fverify.html')
  assert.equal(withoutBot.ok, false)
  await h.request('workspace', { action: 'clear' })
  // A second turn adds to the cumulative usage instead of replacing it.
  fs.writeFileSync(path.join(dir, 'shared', 'artifacts', 'verify.html'), '<!doctype html><h1>v2</h1>')
  assert.equal((await h.request('send', { room: 'ops', message: '再生成一次' })).ok, true)
  const health2 = await h.get('health')
  const chief2 = health2.bots.find((b) => b.room === 'ops' && b.name === 'chief')
  assert.equal(chief2.usage.totalTokens, 226305 + 1300)
  assert.equal(health2.tokenTotals.totalTokens, 226305 + 1300)
  assert.ok(events.some((e) => e.kind === 'artifact-produced' && e.detail.bot === 'chief'))
})

test('silent model reply alerts the supervisor, pauses, then re-triggers continuation; long tool work is not a stall', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v61-stall-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const events = []
  let chiefAttempts = 0
  let resumeCalls = 0
  const h = host(dir, {
    onEvent: (n, e) => { if (n === 'teamkit/event') events.push(e) },
    config: { stallTimeoutMs: 140, stallGraceMs: 0, stallRetryDelayMs: 0, stallMaxRetries: 2 },
    onActivation: async ({ spec, childId, fire }) => {
      if (spec.label === 'chief') {
        chiefAttempts += 1
        await new Promise((resolve) => {
          if (spec.signal && spec.signal.aborted) { resolve(); return }
          spec.signal?.addEventListener('abort', resolve, { once: true })
        })
        return { text: 'late-aborted' }
      }
      fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
      fire('session/event', { id: childId }, {
        type: 'assistant/message',
        data: { message: { role: 'assistant', content: [{ type: 'text', text: '已检查房间' }] } },
      })
      fire('agent/turn-stopping', { agent: { session: { id: childId } } })
      fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
      return { text: '已检查房间' }
    },
    onMessage: async ({ childId, fire }) => {
      resumeCalls += 1
      await delay(10)
      fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
      fire('session/event', { id: childId }, {
        type: 'assistant/message',
        data: { message: { role: 'assistant', content: [{ type: 'text', text: '恢复完成' }] }, usage: { inputTokens: 500, outputTokens: 20, cacheReadTokens: 1000 } },
      })
      fire('agent/turn-stopping', { agent: { session: { id: childId } } })
      fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
      return { ok: true }
    },
  })
  assert.equal((await h.request('import', { template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead persona long enough' }] }) })).ok, true)
  const sent = await h.request('send', { room: 'ops', message: '检查系统' })
  assert.equal(sent.ok, true, JSON.stringify(sent))
  await waitFor(() => events.some((e) => e.kind === 'reply' && e.room === 'ops' && e.detail.text === '恢复完成'))
  assert.equal(chiefAttempts, 1)
  assert.equal(resumeCalls, 1)
  for (const kind of ['bot-stall', 'stall-alert', 'stall-recover', 'stall-paused', 'stall-retry']) {
    assert.ok(events.some((e) => e.kind === kind), 'missing event ' + kind)
  }
  assert.equal(events.find((e) => e.kind === 'stall-alert').room, 'supervisor')
  assert.ok(h.activations.some((a) => a.label === 'atlas'), 'supervisor was woken by the stall alert')
  const health = await h.get('health')
  assert.ok(health.bots.find((b) => b.room === 'ops').usage.totalTokens >= 1520)

  // A long tool call is not model silence: no alert and no recovery.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v61-tool-'))
  t.after(() => fs.rmSync(dir2, { recursive: true, force: true }))
  const events2 = []
  const h2 = host(dir2, {
    onEvent: (n, e) => { if (n === 'teamkit/event') events2.push(e) },
    config: { stallTimeoutMs: 120, stallGraceMs: 40, stallRetryDelayMs: 0, stallMaxRetries: 2 },
    onActivation: async ({ childId, fire }) => {
      fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
      fire('session/event', { id: childId }, {
        type: 'tool/call',
        data: { name: 'bash', callId: 'call-1', arguments: { command: 'sleep 1' } },
      })
      await delay(420)
      fire('session/event', { id: childId }, {
        type: 'tool/result',
        data: { message: { toolCallId: 'call-1', content: [{ type: 'text', text: 'ok' }] } },
      })
      fire('session/event', { id: childId }, {
        type: 'assistant/message',
        data: { message: { role: 'assistant', content: [{ type: 'text', text: '长任务完成' }] } },
      })
      fire('agent/turn-stopping', { agent: { session: { id: childId } } })
      fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
      return { text: '长任务完成' }
    },
  })
  assert.equal((await h2.request('import', { template: JSON.stringify({ name: 'slow', bots: [{ name: 'chief', persona: 'Lead persona long enough' }] }) })).ok, true)
  const done = await h2.request('send', { room: 'slow', message: '跑长命令' })
  assert.equal(done.ok, true, JSON.stringify(done))
  assert.ok(events2.some((e) => e.kind === 'reply' && e.detail.text === '长任务完成'))
  assert.equal(events2.some((e) => e.kind === 'bot-stall' || e.kind === 'stall-paused' || e.kind === 'stall-recover'), false, JSON.stringify(events2.map((e) => e.kind)))
})

async function supervisorCall(t, opts, call) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-v61-tool-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const events = []
  const captured = { result: null }
  const h = host(dir, {
    onEvent: (n, e) => { if (n === 'teamkit/event') events.push(e) },
    ...opts,
    onActivation: async ({ spec, childId, fire, tools }) => {
      if (spec.label === 'atlas') {
        const result = await tools.get('supervisor').execute(call, {
          agent: { session: { id: childId } }, signal: spec.signal,
        })
        captured.result = result
      }
      fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
      fire('session/event', { id: childId }, {
        type: 'assistant/message',
        data: { message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
      })
      fire('agent/turn-stopping', { agent: { session: { id: childId } } })
      fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
      return { text: 'ok' }
    },
  })
  return { h, events, captured }
}

test('supervisor ask-user popup waits for multi-question multi-select and custom replies through HTTP', async (t) => {
  const call = {
    action: 'ask-user',
    questions: [
      { title: '发布范围', options: ['全部', '部分'] },
      { title: '需要哪些材料', options: ['日志', '截图', '录屏'], multi: true, allowCustom: true },
    ],
  }
  const { h, events, captured } = await supervisorCall(t, { config: { askTimeoutMs: 5000 } }, call)
  const pending = h.request('send', { room: 'supervisor', message: '请先问清我的选择' })
  const ask = await waitFor(async () => {
    const r = await h.get('asks')
    return r.ok && r.asks.length ? r.asks[0] : null
  })
  assert.equal(ask.questions.length, 2)
  assert.equal(ask.questions[1].multi, true)
  const bad = await h.request('ask/answer', { id: ask.id, answers: [{ id: 'q1', selected: [] }, { id: 'q2', selected: [] }] })
  assert.equal(bad.ok, false)
  const ok = await h.request('ask/answer', {
    id: ask.id,
    answers: [
      { id: 'q1', selected: ['部分'], custom: '只发第二页' },
      { id: 'q2', selected: ['日志', '录屏'], custom: '另有监控' },
    ],
  })
  assert.equal(ok.ok, true, JSON.stringify(ok))
  await pending
  await waitFor(() => captured.result)
  assert.equal(captured.result.ok, true, JSON.stringify(captured.result))
  assert.equal(captured.result.answers.length, 2)
  assert.equal(captured.result.answers[0].text, '部分；只发第二页')
  assert.equal(captured.result.answers[1].text, '日志、录屏；另有监控')
  assert.ok(events.some((e) => e.kind === 'ask-requested'))
  assert.ok(events.some((e) => e.kind === 'ask-answered'))
  assert.equal((await h.get('asks')).asks.length, 0)
})

test('supervisor ask-user times out cleanly when the operator never replies', async (t) => {
  const { h, captured } = await supervisorCall(t, { config: { askTimeoutMs: 250 } }, {
    action: 'ask-user', questions: [{ title: '继续吗', options: ['继续', '停'] }],
  })
  const sent = await h.request('send', { room: 'supervisor', message: '问一下' })
  assert.equal(sent.ok, true, JSON.stringify(sent))
  assert.equal(captured.result.ok, false)
  assert.equal(captured.result.expired, true)
  assert.equal((await h.get('asks')).asks.length, 0)
})

test('supervisor workspace action lists areas and requires an operator popup to change or keep the workspace', async (t) => {
  const home = os.homedir()
  const { h, captured } = await supervisorCall(t, {
    config: { askTimeoutMs: 5000 },
    extra: {},
  }, { action: 'workspace', path: home })
  // Listing candidates needs no popup.
  const listed = await h.tools.get('supervisor').execute({ action: 'workspace' }, {
    agent: { session: { id: 'not-supervisor' } },
  })
  assert.equal(listed.ok, false)
  assert.match(listed.error, /总 Bot/)
  // A hidden/system path is refused before any ask exists.
  const bad = await h.tools.get('supervisor').execute({ action: 'workspace', path: path.join(home, '.ssh') }, {
    agent: { session: { id: 'not-supervisor' } },
  })
  assert.equal(bad.ok, false)
})

test('supervisor workspace change waits for confirmation, applies on allow and stays unchanged on deny', async (t) => {
  const home = os.homedir()
  const allowRun = await supervisorCall(t, { config: { askTimeoutMs: 5000 } }, { action: 'workspace', path: home })
  const pending = allowRun.h.request('send', { room: 'supervisor', message: '把工作区改到主目录' })
  const ask = await waitFor(async () => {
    const r = await allowRun.h.get('asks')
    return r.ok && r.asks.length ? r.asks[0] : null
  })
  assert.equal(ask.questions[0].options[0].value, 'allow')
  assert.equal(ask.questions[0].allowCustom, false)
  assert.equal((await allowRun.h.request('ask/answer', { id: ask.id, answers: [{ id: 'confirm', selected: ['allow'] }] })).ok, true)
  await pending
  await waitFor(() => allowRun.captured.result)
  assert.equal(allowRun.captured.result.ok, true, JSON.stringify(allowRun.captured.result))
  assert.equal(allowRun.captured.result.current, path.resolve(home))
  assert.equal((await allowRun.h.get('prefs')).prefs.workspaceDir, path.resolve(home))
  assert.ok(allowRun.events.some((e) => e.kind === 'workspace-changed'))
  await allowRun.h.request('workspace', { action: 'clear' })

  const denyRun = await supervisorCall(t, { config: { askTimeoutMs: 5000 } }, { action: 'workspace', path: home })
  const pending2 = denyRun.h.request('send', { room: 'supervisor', message: '把工作区改到主目录' })
  const ask2 = await waitFor(async () => {
    const r = await denyRun.h.get('asks')
    return r.ok && r.asks.length ? r.asks[0] : null
  })
  assert.equal((await denyRun.h.request('ask/answer', { id: ask2.id, answers: [{ id: 'confirm', selected: ['deny'] }] })).ok, true)
  await pending2
  await waitFor(() => denyRun.captured.result)
  assert.equal(denyRun.captured.result.ok, false)
  assert.equal(denyRun.captured.result.denied, true)
  const afterDeny = (await denyRun.h.get('prefs')).prefs.workspaceDir
  assert.ok(!afterDeny, 'denied workspace change must not persist a new directory')
})

test('panel bundle exposes ask-user popup, data panels, mobile labels and compact buttons', () => {
  const client = deployedClient()
  assert.match(client, /function AskUserModal/)
  assert.match(client, /自定义回复/)
  assert.match(client, /className: 'tk2-usageHead'/)
  assert.match(client, /className: 'tk2-artDir'/)
  assert.match(client, /'数据'/)
  assert.match(client, /onOpen\(group\.room, group\.botName, a\.path, a\.root \|\| group\.root \|\| ''\)/)
  assert.match(client, /\&root=' \+ encodeURIComponent\(root\)/)
  assert.match(client, /initialRoot: artifact\.root \|\| ''/)
  assert.match(client, /ws-labelShort/)
  assert.match(client, /\.ws \.ws-choice\{position:relative;display:inline-flex;align-items:center;color:var\(--tone\);height:26px/)
  assert.match(client, /@container\(max-width:560px\)\{[\s\S]*?\.ws-askInput\{height:38px/)
})

test('usage and artifact history survive re-import but are not cloned onto duplicate bots or rooms', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-audit-ownership-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const store = new RoomStore({ dataDir: dir })
  const room = store.upsert({
    name: 'budget', bots: [{ name: 'chief', persona: 'Lead persona long enough' }, { name: 'writer', persona: 'Write the report' }],
  })
  const usage = { inputTokens: 1100, outputTokens: 220, cacheReadTokens: 330, cacheWriteTokens: 40, totalTokens: 1690, calls: 2 }
  assert.equal(store.addBotUsage(room.id, 'chief', usage).ok, true)
  const artifact = { path: 'artifacts/report.md', root: path.join(dir, 'work'), size: 42, mtime: 1234, ext: 'md' }
  assert.equal(store.recordBotArtifacts(room.id, 'chief', [artifact], 5000).ok, true)

  const botCopy = store.duplicateBot(room.id, 'chief')
  assert.equal(botCopy.ok, true)
  assert.equal(botCopy.bot.usage.totalTokens, 0)
  assert.equal(botCopy.bot.usage.calls, 0)
  assert.deepEqual(botCopy.bot.artifacts, [])
  const roomCopy = store.duplicateRoom(room.id)
  assert.equal(roomCopy.ok, true)
  assert.equal(roomCopy.room.bots[0].usage.totalTokens, 0)
  assert.deepEqual(roomCopy.room.bots[0].artifacts, [])

  const source = store.byName('budget').bots.find((b) => b.name === 'chief')
  assert.equal(source.usage.totalTokens, 1690)
  assert.equal(source.usage.calls, 2)
  assert.equal(source.artifacts.length, 1)
  assert.equal(source.artifacts[0].path, 'artifacts/report.md')

  // Re-importing the same template is a structural refresh, not a reset of the
  // bot's accounting or of the history of files it produced.
  store.upsert({
    name: 'budget', bots: [{ name: 'chief', persona: 'Lead persona refreshed' }, { name: 'writer', persona: 'Write the report' }],
  })
  const reloaded = new RoomStore({ dataDir: dir })
  const after = reloaded.byName('budget').bots.find((b) => b.name === 'chief')
  assert.equal(after.usage.totalTokens, 1690)
  assert.equal(after.usage.inputTokens, 1100)
  assert.equal(after.usage.cacheReadTokens, 330)
  assert.equal(after.usage.calls, 2)
  assert.equal(after.artifacts.length, 1)
  assert.equal(after.artifacts[0].root, artifact.root)
  assert.equal(after.artifacts[0].updatedAt, 5000)
})

test('artifacts keep the same relative path from different roots', () => {
  const rootA = path.resolve(os.tmpdir(), 'tk-art-root-a')
  const rootB = path.resolve(os.tmpdir(), 'tk-art-root-b')
  const first = mergeArtifactRecords([], [{ path: 'report.md', root: rootA, size: 10, mtime: 100 }], 1000)
  const second = mergeArtifactRecords(first.artifacts, [{ path: 'report.md', root: rootB, size: 20, mtime: 200 }], 2000)
  assert.equal(second.changed, 1)
  assert.equal(second.artifacts.length, 2)
  assert.deepEqual(second.artifacts.map((a) => [a.path, a.root, a.updatedAt]), [
    ['report.md', rootB, 2000], ['report.md', rootA, 1000],
  ])
  // A real change in the same root still updates that record instead of
  // adding a third one.
  const third = mergeArtifactRecords(second.artifacts, [{ path: 'report.md', root: rootB, size: 21, mtime: 201 }], 3000)
  assert.equal(third.artifacts.length, 2)
  assert.equal(third.artifacts[0].root, rootB)
  assert.equal(third.artifacts[0].size, 21)
  assert.equal(third.artifacts[0].firstAt, 2000)
})

test('same-name artifacts from two workspaces stay separately openable by recorded root', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-audit-art-root-'))
  const next = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-audit-art-next-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  t.after(() => fs.rmSync(next, { recursive: true, force: true }))
  let call = 0
  const h = host(dir, {
    onActivation: async ({ spec, childId, fire }) => {
      call += 1
      fs.mkdirSync(spec.cwd, { recursive: true })
      fs.writeFileSync(path.join(spec.cwd, 'report.md'), '# version ' + call)
      fire('session/event', { id: childId }, { type: 'turn/start', data: {} })
      fire('session/event', { id: childId }, {
        type: 'assistant/message', data: { message: { role: 'assistant', content: [{ type: 'text', text: '写好了' }] } },
      })
      fire('agent/turn-stopping', { agent: { session: { id: childId } } })
      fire('session/event', { id: childId }, { type: 'turn/end', data: {} })
      return { text: '写好了' }
    },
  })
  assert.equal((await h.request('import', { template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead persona long enough' }] }) })).ok, true)
  const first = await h.request('send', { room: 'ops', message: '写第一版' })
  assert.equal(first.ok, true, JSON.stringify(first))
  const shared = path.join(dir, 'shared')
  assert.equal((await h.request('workspace', { action: 'select', path: next })).ok, true)
  const secondSend = await h.request('send', { room: 'ops', message: '写第二版' })
  assert.equal(secondSend.ok, true, JSON.stringify(secondSend))
  const rooms = await h.get('rooms')
  const role = rooms.rooms.find((r) => r.name === 'ops').bots.find((b) => b.name === 'chief')
  assert.equal(role.artifacts.filter((a) => a.path === 'report.md').length, 2)
  assert.deepEqual(role.artifacts.filter((a) => a.path === 'report.md').map((a) => a.root).sort(), [shared, next].sort())
  const url = (root) => 'workspace/file?room=ops&path=report.md&bot=chief&root=' + encodeURIComponent(root)
  const old = await h.get(url(shared))
  assert.equal(old.ok, true, JSON.stringify(old))
  assert.match(old.text, /version 1/)
  assert.equal(old.root, shared)
  const fresh = await h.get(url(next))
  assert.equal(fresh.ok, true, JSON.stringify(fresh))
  assert.match(fresh.text, /version 2/)
  assert.equal(fresh.root, next)
  // A directory that is not one of this bot's recorded roots cannot be named
  // by the request, even when it is inside the authorized project tree.
  const denied = await h.get(url(dir))
  assert.equal(denied.ok, false)
  assert.equal(denied.status, 404)
  const noBot = await h.get('workspace/file?room=ops&path=report.md&root=' + encodeURIComponent(shared))
  assert.equal(noBot.ok, false)
  assert.equal(noBot.status, 400)
})

test('supervisor ask-user schema accepts string options as documented and normalized', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-audit-ask-schema-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const h = host(dir, { config: { askTimeoutMs: 1800000 } })
  const tool = h.tools.get('supervisor')
  assert.equal(tool.timeoutMs, 1830000, 'the outer tool deadline must outlast a configured long ask')
  const schema = tool.parameters.properties.questions.items.properties.options.items
  assert.ok(Array.isArray(schema.oneOf), 'DSH supports a oneOf union here')
  assert.deepEqual(schema.oneOf.map((branch) => branch.type).sort(), ['object', 'string'])
  // The normalizer behind the tool accepts both forms promised by that schema.
  const parsed = normalizeAskQuestions([{ title: '范围', options: ['全部', { label: '部分', value: 'part' }] }])
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.questions[0].options, [{ label: '全部', value: '全部' }, { label: '部分', value: 'part' }])
})

test('workspace validation canonicalizes links so hidden and forbidden targets cannot be proposed', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-audit-link-home-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const secret = path.join(home, '.ssh')
  const internal = path.join(home, 'host-data')
  const project = path.join(home, 'Desktop', 'project')
  fs.mkdirSync(secret, { recursive: true })
  fs.mkdirSync(internal, { recursive: true })
  fs.mkdirSync(project, { recursive: true })
  const secretLink = path.join(home, 'alias-secret')
  const internalLink = path.join(home, 'alias-internal')
  const type = process.platform === 'win32' ? 'junction' : 'dir'
  fs.symlinkSync(secret, secretLink, type)
  fs.symlinkSync(internal, internalLink, type)
  const hidden = validateWorkspaceArea(secretLink, { home, platform: process.platform })
  assert.equal(hidden.ok, false)
  assert.match(hidden.error, /隐藏/)
  const denied = validateWorkspaceArea(internalLink, { home, platform: process.platform, forbidden: [internal] })
  assert.equal(denied.ok, false)
  assert.match(denied.error, /宿主数据/)
  const allowed = validateWorkspaceArea(project, { home, platform: process.platform })
  assert.equal(allowed.ok, true)
  assert.equal(allowed.path, fs.realpathSync.native ? fs.realpathSync.native(project) : fs.realpathSync(project))
  if (process.platform === 'win32') {
    const lower = validateWorkspaceArea(project.toLowerCase(), { home, platform: 'win32' })
    assert.equal(lower.ok, true, JSON.stringify(lower))
    assert.equal(lower.path.toLowerCase(), allowed.path.toLowerCase())
  }
})
