import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient } from './_client-build.mjs'
import fs from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')
const client = productClient()
const frame = client.slice(client.indexOf('/* ═══════════════════ 0.37 workbench'))

test('0.37 is a three column workbench: rail, chat, diagnostics', () => {
  assert.match(client, /h\('aside', \{ className: 'tk-rail'/)
  assert.match(client, /h\('div', \{ className: 'tk-main' \}/)
  assert.match(client, /h\('aside', \{ className: 'tk-context'/)
  assert.match(frame, /\.tk-root\{flex-direction:row/)
  assert.match(frame, /\.tk-feed\{grid-template-columns:minmax\(0,1fr\) var\(--tk7-side-w\)/)
})

test('0.37 header renders the status cluster exactly once', () => {
  // 0.36 and earlier printed the same three badges twice in one header.
  const hits = client.match(/className: 'tk2-statusCluster'/g) || []
  assert.equal(hits.length, 1, 'one status cluster in the header')
})

test('0.37 hero deck is gone from the tree and from the source', () => {
  assert.doesNotMatch(client, /h\(DeckHero/)
  assert.doesNotMatch(client, /function DeckHero\(/)
  assert.doesNotMatch(client, /BOT STUDIO/)
  // The 0.35 user bubble was a hardcoded purple gradient that ignored tokens.
  assert.doesNotMatch(client, /#7563e8/i)
  assert.doesNotMatch(client, /#5b4fc4/i)
})

test('0.37 rail owns room search, creation and the global actions', () => {
  const rail = client.slice(client.indexOf("className: 'tk-rail'"), client.indexOf("className: 'tk-main'"))
  assert.match(rail, /placeholder: '筛选房间'/)
  assert.match(rail, /'aria-label': '创建房间'/)
  assert.match(rail, /onClick: \(\) => setSearchAllOpen\(true\)/)
  assert.match(rail, /onClick: \(\) => setPalette\(true\)/)
  assert.match(rail, /setRoomsCollapsed\(\(v\) => !v\)/)
  assert.match(client, /'aria-label': roomsCollapsed \? '展开房间列表' : '收起房间列表'/)
})

test('0.37 phones fall back to the drawer, not to a shrunken rail', () => {
  assert.match(client, /className: 'tk-iconBtn tk-railOpen'/)
  assert.match(client, /onClick: \(\) => setRoomDrawer\(true\)/)
  assert.match(frame, /@media \(max-width:730px\)\{\s*\.tk-rail\{display:none\}/)
  assert.match(client, /id: 'tkRoomDrawer'/)
})

test('0.37 the view switch moved into the header, once per view', () => {
  const top = client.slice(client.indexOf("className: 'tk-top' }"), client.indexOf("className: 'tk4-liveRail'"))
  assert.match(top, /role: 'tablist', 'aria-label': '房间视图'/)
  assert.match(top, /setTab\('feed'\)/)
  assert.match(top, /setTab\('tasks'\)/)
  assert.match(top, /setTab\('overview'\)/)
  // Focus, diagnostics and settings each keep a single header control.
  assert.match(top, /'aria-label': zenMode \? '退出专注模式' : '专注模式'/)
  assert.match(top, /'aria-label': contextOpen \? '收起房间概览' : '展开房间概览'/)
  assert.match(top, /'aria-label': '房间设置'/)
})

test('0.37 keeps the transcript on semantic tokens in both themes', () => {
  const bubble = frame.slice(frame.indexOf('0.37.1 transcript'))
  assert.match(bubble, /\.tk-bubbleUser\{[^}]*var\(--dsw-alias-state-business-primary\)/)
  assert.match(bubble, /\.tk-bubbleUser\{[^}]*color:var\(--dsw-alias-label-primary\)/)
  assert.match(bubble, /\.tk-bubbleBot\{[^}]*background:transparent/)
  assert.match(bubble, /\.tk-bubbleUser\{[^}]*box-shadow:none/)
})

test('0.37.2 colour layer is aliased to DSH semantics, never a local palette', () => {
  // The 0.35 palette was a second theme with its own dark branch; both themes
  // now resolve through the same DSH semantic tokens.
  for (const hex of ['#6d5ce7', '#f3f4f1', '#0d1118', '#18b7a5', '#edae62', '#e06472']) {
    assert.ok(!client.toLowerCase().includes(hex), 'hardcoded palette colour remains: ' + hex)
  }
  assert.match(client, /--tk5-violet:var\(--dsw-alias-state-business-primary\)/)
  assert.match(client, /--tk5-ink:var\(--dsw-alias-label-primary\)/)
  assert.match(client, /--tk5-muted:var\(--dsw-alias-label-secondary\)/)
  assert.match(client, /--tk5-bg:var\(--dsw-alias-bg-base\)/)
  assert.doesNotMatch(client, /body\[data-ds-dark-theme\] \.tk-root\{/)
})

test('0.37.2 component measurements live in one token block', () => {
  assert.match(client, /--tk7-rail-w:228px/)
  assert.match(client, /--tk7-side-w:264px/)
  assert.match(client, /--tk7-top-h:52px/)
  assert.match(frame, /\.tk-rail\{flex:none;width:var\(--tk7-rail-w\)/)
  assert.match(frame, /\.tk-rail\.is-collapsed\{width:var\(--tk7-rail-collapsed\)\}/)
  assert.match(frame, /\.tk-context\{order:2;width:var\(--tk7-side-w\)/)
})

test('0.37.3 diagnostics keep their data columns on touch devices', () => {
  // 0.27 hid the last column of every ring group under .tk-touch, deleting
  // p50/p95/steps from 运行分析 and the native/ACP/budget badges from 房间.
  assert.match(frame, /\.tk-context \.tk2-rings>div:last-child\{display:flex!important\}/)
  assert.match(client, /fmtElapsed\(mTotals\.p50Ms\)/)
  assert.match(client, /fmtElapsed\(mTotals\.p95Ms\)/)
})

test('0.37.3 activity ticker is one full-width row per event', () => {
  // The two-column horizontal scroller clipped every row's text to 127px.
  assert.match(frame, /\.tk-context \.tk2-tickerList\{display:flex;flex-direction:column/)
  assert.match(frame, /\.tk-context \.tk2-tickerRow>span\{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis/)
})

test('0.37.3 settings is not duplicated in the footer', () => {
  assert.doesNotMatch(client, /className: 'tk-footBtn', onClick: openRoomSettings/)
})

test('0.37.4 edgeless diagnostics cards drop the accent bar overlay', () => {
  // The 0.23 ::before accent bar was painted over the card titles once the
  // cards lost their padding in the workbench frame.
  assert.match(frame, /\.tk-context \.tk-card::before\{display:none\}/)
})

test('0.37.5 phone composer: one scrollable row, search beside the tabs', () => {
  // The operator asked for one sideways-scrolling row instead of two wrapped
  // rows, no transcript search bar on the phone, and 全库搜索 next to 团队.
  const layer = frame.slice(frame.indexOf('0.37.5 phone pass'))
  assert.match(layer, /\.tk2-composerTop\{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none\}/)
  assert.match(layer, /\.tk-convoBar\{display:none\}/)
  assert.match(client, /className: 'tk2-toolBtn tk-searchAllTop', title: '全库搜索', 'aria-label': '全库搜索'/)
  const teamIdx = client.indexOf("icon('users'), '团队')")
  const btnIdx = client.indexOf("className: 'tk2-toolBtn tk-searchAllTop'")
  const actionsIdx = client.indexOf("h('div', { className: 'tk-topActions' }")
  assert.ok(teamIdx > 0 && btnIdx > teamIdx && btnIdx < actionsIdx,
    '全库搜索 sits inside the view switcher, right after 团队')
})

test('0.37.6 quick actions sit above the input card', () => {
  const topIdx = client.indexOf("className: 'tk2-composerTop'")
  const cardIdx = client.indexOf("className: 'tk-composerCard'")
  const composerIdx = client.indexOf("h('div', { className: 'tk-composer' }")
  assert.ok(composerIdx > 0 && topIdx > composerIdx && topIdx < cardIdx,
    'the quick-action toolbar is a sibling before the card, not a child of it')
})

test('0.37.6 phone drops the sticky date divider and shrinks the chips', () => {
  const layer = frame.slice(frame.indexOf('0.37.6 phone ergonomics'))
  assert.match(layer, /\.tk-dateSep\{display:none\}/)
  assert.match(layer, /\.tk2-quickChip\{height:22px;min-height:22px/)
  assert.match(layer, /\.tk-earlierRow button\{height:24px/)
})

test('0.37.6 room drawer opener moved next to settings', () => {
  const actionsIdx = client.indexOf("h('div', { className: 'tk-topActions' }")
  const railOpenIdx = client.indexOf("className: 'tk-iconBtn tk-railOpen'")
  const settingsIdx = client.indexOf("title: '房间设置', 'aria-label': '房间设置'")
  assert.ok(railOpenIdx > actionsIdx && settingsIdx > railOpenIdx,
    'drawer opener is inside the header actions, immediately before settings')
})

test('0.37.6 room title underline follows the text width', () => {
  assert.match(frame, /\.tk-topBrand\{display:flex;flex-direction:column;align-items:flex-start\}/)
  assert.match(frame, /\.tk-topTitle\{display:inline-block;[^}]*border-bottom:2px solid/)
})

test('0.37.7 derived sheets return to 房间设置 with a single back control', () => {
  assert.match(client, /const \[sheetBack, setSheetBack\] = useState\(false\)/)
  assert.match(client, /const openFromSettings = \(fn\) => \{ setSheetBack\(true\); setRoomSettings\(false\); fn\(\) \}/)
  const closeIdx = client.indexOf('const closeSheet = (fn) =>')
  const closeBody = client.slice(closeIdx, closeIdx + 460)
  assert.ok(closeBody.indexOf('fn()') >= 0 && closeBody.indexOf('fn()') < closeBody.indexOf('if (sheetBack)'),
    'the current sheet closes before the parent layer is restored')
  // Every entry point under 房间设置 goes through the layered opener.
  assert.doesNotMatch(client, /setRoomSettings\(false\); openMemberSheet\(\)/)
  assert.doesNotMatch(client, /setRoomSettings\(false\); setLibOpen\(true\)/)
  // One back control per sheet, top-left; no second close button at the foot.
  assert.doesNotMatch(client, /aria-label': '关闭任务详情'/)
  assert.doesNotMatch(client, /aria-label': '关闭房间设置'/)
  assert.match(client, /className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层'/)
  assert.doesNotMatch(client, /className: 'tk-btn primary', onClick: onClose \}, '关闭'/)
})

test('0.37.7 global search appears only where the rail cannot offer it', () => {
  const layer = frame.slice(frame.indexOf('0.37.7 device refinements'))
  assert.match(layer, /@media \(min-width:731px\)\{\.tk-topViews \.tk-searchAllTop\{display:none\}\}/)
  assert.match(layer, /@container \(min-width:601px\)\{\.tk-topViews \.tk-searchAllTop\{display:none\}\}/)
  // Phone: centred room name and a chrome-less icon button.
  assert.match(layer, /\.tk-topBrand\{position:absolute;left:50%;top:2px;transform:translateX\(-50%\)/)
  assert.match(layer, /\.tk-topViews \.tk-searchAllTop\{border:0;background:transparent/)
})

test('0.37.7 phone kanban is a stack of full-width sections', () => {
  const layer = frame.slice(frame.indexOf('0.37.7 device refinements'))
  assert.match(layer, /\.tk-cols\{display:flex;flex-direction:column;gap:12px;overflow-y:auto;min-width:0\}/)
  assert.match(layer, /\.tk-col\{width:100%;min-width:0;flex:none;box-sizing:border-box\}/)
})

test('0.37.7 phone settings breathes in one column', () => {
  const layer = frame.slice(frame.indexOf('0.37.7 device refinements'))
  assert.match(layer, /\.tk-settingsGrid\{grid-template-columns:minmax\(0,1fr\);gap:8px\}/)
  assert.match(layer, /\.tk-settingsAction\{min-height:40px/)
  // Activity timestamps keep a gap and a floor width on every device.
  assert.match(layer, /\.tk2-tickerRow time\{flex:none;min-width:32px;text-align:right/)
})

test('0.37.8 savePrefs is declared before any hook that depends on it', () => {
  // A useCallback listed in an earlier hook's dependency array throws a
  // temporal-dead-zone ReferenceError and the whole panel white-screens.
  const decl = client.indexOf('const savePrefs = useCallback')
  const fav = client.indexOf('const toggleFav = useCallback')
  const reduce = client.indexOf('const toggleReduce = useCallback')
  const notify = client.indexOf('const toggleNotify = useCallback')
  assert.ok(decl > 0 && decl < fav && decl < reduce && decl < notify,
    'savePrefs must precede toggleFav/toggleReduce/toggleNotify')
  assert.match(client, /savePrefs\(\{ notifyOn: true \}\)/)
  assert.match(client, /savePrefs\(\{ reduceMotion: next \}\)/)
})

test('0.37.9 timestamps survive a real (space-occupying) scrollbar', () => {
  // On device the last digit of 21:23 was cut off at the card edge. Overlay
  // scrollbars in a headless check hid this; the gutter is now reserved.
  assert.match(frame, /\.tk-contextScroll\{scrollbar-gutter:stable\}/)
  assert.match(frame, /\.tk-context \.tk2-tickerList\{padding-right:14px\}/)
  assert.match(frame, /\.tk-context \.tk2-cardHead\{flex-wrap:wrap/)
  assert.match(frame, /\.tk-botPersona\{min-height:0\}/)
})

test('0.37.9 phone room name sits higher in the header', () => {
  assert.match(frame, /\.tk-topBrand\{position:absolute;left:50%;top:2px;transform:translateX\(-50%\)/)
})

test('package version is at least 0.37.0', () => {
  const [major, minor] = JSON.parse(read('package.json')).version.split('.').map(Number)
  assert.ok(major > 0 || minor >= 37, 'version must be >= 0.37.0')
})
