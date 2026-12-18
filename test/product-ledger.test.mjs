import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient } from './_client-build.mjs'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const client = productClient()
const index = read('lib/index.js')
const store = read('lib/store.js')
const analytics = read('lib/analytics.js')
const trigger = read('lib/trigger.js')
const exporter = read('lib/export.js')

/**
 * A machine-checkable index for the 0.23 product ledger. It is deliberately a
 * presence contract, not a behavior test: each row names the source artifact
 * that makes the feature reachable. Behavior is covered by the other tests and
 * by the real-browser pass; this test prevents a later refactor from silently
 * deleting one of the 60 shipped surfaces.
 */
const rows = [
  ['P01', client, ['PATHS', 'gauge', 'handoff']],
  ['P02', client, ['.tk-btn', '.primary', '.danger']],
  ['P03', client, ['.tk2-field', '.tk2-fieldClear', 'aria-invalid']],
  ['P04', client, ['.tk2-cardHead', '.tk2-cardAction', '.tk-card:hover']],
  ['P05', client, ['.tk2-badge.ok', '.tk2-badge.live', '.tk-memberAcp']],
  ['P06', client, ['.tk-empty', '.tk-emptyOrb', 'tk-emptyTitle']],
  ['P07', client, ['.tk2-skel', 'tk-skelBar']],
  ['P08', client, ['.tk-toast::after', 'tk-toast']],
  ['P09', client, ['.tk-top{position:sticky', 'backdrop-filter']],
  ['P10', client, ['.tk2-roomDot', 'tk-roomTabAvatar']],
  ['P11', client, ['.tk2-roomPreview', 'roomPreview']],
  ['P12', client, ['.tk2-roomWrap::before', '.tk2-roomWrap::after']],
  ['P13', client, ['roomsCollapsed', 'tk2-tabIn']],
  ['P14', client, ['.tk2-quickMenu', 'quickMenu']],
  ['P15', client, ['teamkit:roomQHistory', 'topSearch']],
  ['P16', client, ['.tk2-statusCluster', 'apiLatency']],
  ['P17', client, ['.tk2-goalChip', '.tk2-livePill']],
  ['P18', client, ['.tk2-modelBadge', '.tk-memberGauge']],
  ['P19', client, ['.tk2-memberQuick', 'memberQuick']],
  ['P20', client, ['位成员', '收起成员']],
  ['P21', client, ['memberQ', '筛选成员']],
  ['P22', client, ['.tk2-crown', 'data-lead']],
  ['P23', client, ['.tk-memberAcp', 'presence']],
  ['P24', client, ['relTime', 'lastActive']],
  ['P25', client, ['.tk2-ring.split', 'nativePct']],
  ['P26', client, ['.tk2-targetRibbon', 'targetRibbon']],
  ['P27', client, ['MessageActions', 'onHandoff']],
  ['P28', client, ['teamkit:reactions', 'tk2-reaction']],
  ['P29', store, ['pinMessage', 'unpinMessage']],
  ['P30', client, ['.tk2-pinBar', 'pinBar']],
  ['P31', client, ['tk2-msgGrouped', 'grouped']],
  ['P32', client, ['tk2-longFade', '展开全文']],
  ['P33', client, ['function CodeBlock', 'tk2-codeLine']],
  ['P34', client, ['blockquote', "line.includes('|')"]],
  ['P35', client, ['tk-searchInput', 'searchInput']],
  ['P36', client, ['.tk2-newDivider', '条新消息']],
  ['P37', client, ['.tk-quote', 'quoteSnippet']],
  ['P38', client, ['.tk2-delivery', 'delivery']],
  ['P39', client, ['.tk-composerCard', ':focus-within']],
  ['P40', client, ['const SLASH', 'slashMenu']],
  ['P41', client, ['.tk2-quickChip', 'ws-starts']],
  ['P42', client, ['teamkit:draft:', 'draft']],
  ['P43', client, ['.tk2-charRing', 'tk2-shake']],
  ['P44', client, ['tk-sendRing', 'sendDone']],
  ['P45', client, ['function TargetPicker', 'TargetPicker']],
  ['P46', client, ['startComposerResize']],
  ['P47', client, ['.tk2-phase', 'tk2-phaseStep']],
  ['P48', client, ['fmtElapsed', 'elapsedMs']],
  ['P49', client, ['.tk2-liveMeta', 'liveMeta']],
  ['P50', client, ['.tk2-teamPulse', 'pulseNode']],
  ['P51', client, ['.tk2-contextRow', 'contextFill']],
  ['P52', client, ['metricsCardBody', 'p50']],
  ['P53', client, ['.tk2-ticker', 'tickerRow']],
  ['P54', client, ['.tk2-taskRing', 'burndown']],
  ['P55', index + analytics, ['/metrics', 'summarizeRuns']],
  ['P56', index + trigger, ['/routines', 'nextCronRun']],
  ['P57', index, ['/health', 'contextResets']],
  ['P58', index + analytics, ['/search', 'searchEvents']],
  ['P59', index + store, ['/pin', 'pinMessage']],
  ['P60', index + exporter, ['/export', 'transcriptHtml']],
]

test('0.28 backend actions for member, room, prompt and memory are registered', () => {
  for (const needle of [
    "path: '/api/teamkit/prompt'",
    "path: '/api/teamkit/memory'",
    "op === 'lead'",
    "op === 'remove'",
    "op === 'duplicate'",
    "body.op === 'duplicate'",
    'store.duplicateRoom',
    'store.duplicateBot',
    'store.setLead',
    'store.removeBot',
  ]) assert.ok(index.includes(needle), 'missing backend surface: ' + needle)
})

test('all 60 items in the 0.23 ledger still have a source surface', () => {
  const missing = []
  for (const [id, source, needles] of rows) {
    for (const needle of needles) {
      if (!source.includes(needle)) missing.push(id + ':' + needle)
    }
  }
  assert.deepEqual(missing, [], 'missing ledger evidence: ' + missing.join(', '))
  assert.equal(rows.length, 60)
})