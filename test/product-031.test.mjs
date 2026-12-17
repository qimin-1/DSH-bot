import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient } from './_client-build.mjs'
import fs from 'node:fs'
import { TEAM_PROTOCOL } from '../lib/protocol.js'
import { raceAbort } from '../lib/turn-guard.js'
import { describeTool } from '../lib/index.js'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

test('0.31 keeps the ACP scan results visible and scrollable', () => {
  const client = productClient()
  assert.match(client, /\.tk-agentFound\{[^}]*flex:none/)
  assert.match(client, /max-height:min\(42vh,360px\)/)
  assert.doesNotMatch(client, /discoveredRows\.slice\(0, 12\)/)
  assert.match(client, /overscroll-behavior:contain/)
  assert.match(client, /tk-sheetFootSplit/)
  assert.match(client, /tk-sheetFootCommit/)
})

test('0.31 turns a bot-to-bot send into a deferred handoff', () => {
  const index = read('lib/index.js')
  assert.match(index, /const callerTurn = activeCallerTurn\(workBySession, exec && exec\.agent\)/)
  assert.match(index, /void queueFanout\(room, names, a\.message, null, \{ dispatch: true, parentChain: callerTurn\.chain \|\| null \}\)/)
  assert.match(index, /deferred: true, queued: true/)
  // A deferred tool value is normalised at the boundary: string targets only,
  // and the awaited result is round-tripped so `text: undefined` cannot make
  // DSH reject the tool output as non-lossless JSON.
  assert.match(index, /targets\.map\(\(n\) => String\(n \|\| ''\)\)\.filter\(Boolean\)/)
  assert.match(index, /JSON\.parse\(JSON\.stringify\(out\)\)/)
  assert.match(index, /raceAbort\(/)
  assert.match(index, /子 agent 回合超时/)
  assert.match(TEAM_PROTOCOL, /deferred handoff/)
  assert.match(TEAM_PROTOCOL, /Do not wait for its reply in the same turn/)
})

test('0.31 live progress moved to the header badges after 0.41.3', () => {
  const client = productClient()
  // 0.41.3 removed the in-transcript work card entirely: a running turn is now
  // reported by the header status cluster and the member rows, so the card's
  // data-flow rail, ticker, expand toggle and stall text must be gone.
  assert.doesNotMatch(client, /tk4-flowRail|tk4-ticker|tk-liveDots|tk4-expand|function WorkCard\(/)
  assert.doesNotMatch(client, /无新事件 · 仍在等待模型/)
  // What still reports live work, from the same real rows:
  assert.match(client, /activeBots\.size \? activeBots\.size \+ ' 在跑'/)
  assert.match(client, /liveWork \? h\('div', \{ className:'ws-liveStrip' \},\s*h\('div', \{ className: 'tk4-liveRail'/)
  assert.match(client, /WORK_STAGE\[w\.stage\]/)
})

test('0.31 queue results and quote routing are per-call and abort-aware', () => {
  const index = read('lib/index.js')
  // Each fan-out owns its results and failures; a second caller no longer
  // receives the first chain's result.
  assert.match(index, /target\.failures\.length === 0/)
  assert.match(index, /results: target\.results\.slice\(\)/)
  assert.match(index, /finishWork\(room\.name, task\.bot, true\)/)
  // Explicit mentions come from the user message; quote text is router context.
  assert.match(index, /const routeText = quote \? quote\.text/)
  assert.match(index, /resolveRoomTargets\(room, body\.message, signal, routeText\)/)
  // Abort during routing is not converted into a lead fallback.
  assert.match(index, /request aborted/)
  assert.match(index, /e\.name === 'AbortError'/)
  // A hung router has its own ceiling instead of pinning /send.
  assert.match(index, /routeTimeoutMs: 45000/)
  assert.match(index, /路由模型解析超时/)
  // Client state after a room switch is guarded against stale responses.
  const client = productClient()
  assert.match(client, /selRef\.current !== origin/)
  assert.match(client, /slow response for the previous room/)
})

test('0.36 keeps the room rail and moves search/version into settings', () => {
  const client = productClient()
  // The selected room no longer repeats its title/status/responder block.
  assert.doesNotMatch(client, /tk2-roomHeadMain/)
  assert.doesNotMatch(client, /tk2-roomHead/)
  // The context rail still comes first and still owns its own chat search.
  assert.match(client, /\.tk-feed\{[^}]*grid-template-columns:320px minmax\(0,1fr\)/)
  assert.match(client, /\.tk-context\{[^}]*order:1/)
  assert.match(client, /\.tk-contextTools\{[^}]*flex:none/)
  assert.match(client, /renderSearchTools\(ctxSearchRef, 'is-context'\)/)
  // 0.36: the rail foot no longer carries the shortcut hint or the version
  // string; both moved into 房间设置 so the phone shell has no dead footer.
  assert.match(client, /className: 'tk-contextFoot'/)
  assert.match(client, /className: 'tk-foot'/)
  assert.match(client, /'快捷键与版本'/)
  assert.match(client, /'查看全部快捷键'/)
  assert.doesNotMatch(client, /status\.version \? 'v' \+ status\.version/)
  // Rail typography is denser and bolder than the old 10px hint text.
  assert.match(client, /\.tk-context \.tk-kv\{font-size:13px;line-height:20px;font-weight:600\}/)
  assert.match(client, /\.tk-context \.tk-kvKey\{font-weight:700/)
  // Member chips after the room strip shrink to a 34px strip.
  assert.match(client, /\.tk-member\{height:34px;min-height:34px;/)
  // Live activity wraps into a second, horizontally scrollable column.
  assert.match(client, /\.tk2-tickerList\{[^}]*grid-auto-flow:column/)
  assert.match(client, /grid-template-rows:repeat\(4,minmax\(0,auto\)\)/)
  assert.match(client, /\.tk2-tickerList\{[^}]*overflow:auto/)
  // Reaction popovers escape the message stacking context and flip for own messages.
  assert.match(client, /\.tk-msg\{overflow:visible\}/)
  assert.match(client, /\.tk2-reactPop\{z-index:1200/)
  assert.match(client, /\.tk-msgUser \.tk2-reactPop\{left:auto;right:0\}/)
  // The rail can be collapsed; the feed then restores its search row and footer.
  assert.match(client, /\.tk-feed\.is-contextHidden\{grid-template-columns:minmax\(0,1fr\)\}/)
  assert.match(client, /\.tk-feed\.is-contextHidden \.tk-convoBar\{display:flex\}/)
  assert.match(client, /\.tk-root\.is-contextHidden \.tk-foot\{display:flex\}/)
})

test('0.31.1 hard timeout races a promise that never settles', async () => {
  const never = new Promise(() => {})
  await assert.rejects(raceAbort(never, AbortSignal.timeout(15), 'timeout'), /timeout/)
})

test('teamkit tool calls carry a specific live-step label', () => {
  const step = describeTool('teamkit', JSON.stringify({ action: 'send', bot: 'collector' }))
  assert.equal(step.activity, 'team')
  assert.match(step.label, /团队协作 · 派发：collector/)
  const list = describeTool('teamkit', JSON.stringify({ action: 'tasks' }))
  assert.match(list.label, /团队协作 · 查看任务/)
  const brief = describeTool('supervisor', JSON.stringify({ action: 'brief' }))
  assert.equal(brief.activity, 'team')
  assert.match(brief.label, /总 Bot · 全局简报/)
  const tasks = describeTool('supervisor', JSON.stringify({ action: 'tasks', room: 'research' }))
  assert.match(tasks.label, /总 Bot · 房间任务：research/)
})

test('package version is at least 0.32.0', () => {
  const pkg = JSON.parse(read('package.json'))
  const [maj, min, patch] = String(pkg.version).split('.').map(Number)
  assert.ok(maj > 0 || min > 32 || (min === 32 && patch >= 0), 'version must be >= 0.32.0')
})