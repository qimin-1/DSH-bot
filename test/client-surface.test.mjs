import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const client = fs.readFileSync(path.join(root, 'lib', 'client.js'), 'utf8')

test('touch/tablet density is wired to capability, not only viewport width', () => {
  assert.match(client, /any-pointer: coarse/)
  assert.match(client, /tk-touch/)
  assert.match(client, /navigator\.maxTouchPoints > 0 && window\.innerWidth <= 1600/)
  // The compact sizes that make the mode real, not a nominal class.
  assert.match(client, /\.tk-member\{box-sizing:border-box;height:40px/)
  assert.match(client, /\.tk-composerInput\{box-sizing:border-box;min-height:32px/)
  assert.match(client, /\.tk-context \.tk-card\{padding:9px 10px/)
})

test('visible product name is DSH-Bot, not a bare Bot or the old team-room label', () => {
  assert.doesNotMatch(client, /团队房间/)
  assert.doesNotMatch(client, /TEAM ROOMS/)
  assert.doesNotMatch(client, /机器人/)
  assert.match(client, /const BOT_LABEL = 'DSH-Bot'/)
  assert.match(client, /className: 'tk-railTitle' \}, BOT_LABEL\)/)
  assert.match(client, /label: \(\) => BOT_LABEL/)
  // The panel opens from the main sidebar list, not from the More menu.
  assert.match(client, /inject\('sidebar\.panellist'/)
  assert.doesNotMatch(client, /sidebar\.panellist\.actions/)
  assert.doesNotMatch(client, /function MoreRow/)
})

test('0.28 resilience: render boundary, connection state, boot retry and forced colors', () => {
  assert.match(client, /class PanelBoundary extends React\.Component/)
  assert.match(client, /static getDerivedStateFromError/)
  assert.match(client, /tk-connBanner/)
  assert.match(client, /tk-bootErrorCard/)
  assert.match(client, /@media \(forced-colors: active\)/)
  assert.match(client, /focus-visible/)
})

test('0.28 collaboration: member/room actions, prompt/memory inspection, links and sparkline', () => {
  assert.match(client, /onMemberOp/)
  assert.match(client, /onInspect/)
  assert.match(client, /function InspectSheet/)
  assert.match(client, /kind === 'memory'/)
  assert.match(client, /tk2-sparkBar/)
  assert.match(client, /复制这条消息的链接/)
  assert.match(client, /#tk=/)
  assert.match(client, /Alt', '1…9'/)
})

test('the conversation surface receives live work rows for thought and tool feedback', () => {
  // Regression: LivePresence accepted a `work` prop but Conversation never
  // passed it, so the thought cloud and tool bench could never show live data.
  assert.match(client, /pending: pending \|\| null,\s*work,/)
  assert.match(client, /row\.thought \|\| row\.preview/)
  assert.match(client, /function LiveBotPresence/)
})

test('live text streams continuously and the transcript lands when the turn ends', () => {
  // The host sends a bounded tail; the panel must reconstruct and reveal it,
  // not replace the bubble once per poll.
  assert.match(client, /function LiveText/)
  assert.match(client, /queueRef\.current/)
  assert.match(client, /tk-streamCaret/)
  // Stream first, a bounded fallback for active, queued and idle rooms, plus a final pull.
  assert.match(client, /liveWork \? 950 : pending \? 1800 : 7000/)
  assert.match(client, /if \(streamOkRef\.current\) return/)
  assert.match(client, /\(pending \|\| liveWork\) \? 1500 : POLL_MS/)
  assert.match(client, /prevLiveRef/)
})