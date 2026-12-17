import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient, productClientPath } from './_client-build.mjs'
import fs from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')
const client = productClient()

test('0.36 top bar keeps only working controls', () => {
  // The room filter input is gone from the header. Search for the conversation
  // still exists in the rail; the whole-history search is now a header action.
  assert.doesNotMatch(client, /className: 'tk-topSearch'/)
  // The only 筛选房间 input left belongs to the phone room drawer, not the header.
  const drawerPart = client.slice(client.indexOf("className: 'tk-roomDrawerSearch'"))
  assert.match(drawerPart.slice(0, 900), /筛选房间/)
  // The borrowed product name was replaced by the current room.
  assert.doesNotMatch(client, />Bot Studio</)
  assert.match(client, /className:'tk-topTitle'\},h\('span',null,roomTitle\)/)
  // The supervisor room renders its own display title through the same element.
  assert.match(client, /const roomTitle = room \? \(room\.super === true \? '总 Bot' : \(room\.title \|\| room\.name\)\) : 'DSH-Bot'/)
  // Three icon actions: collapse list, 全库搜索, 创建房间 (plus the settings button).
  assert.match(client, /'aria-label': '全库搜索'/)
  assert.match(client, /'aria-label': '创建房间'/)
  assert.match(client, /'aria-label': roomsCollapsed \? '展开房间列表' : '收起房间列表'/)
  assert.match(client, /'aria-label': '房间设置'/)
  // The old duplicated drawer button is gone; creation is not duplicated in the
  // room strip's empty state with a second label.
  assert.doesNotMatch(client, /className: 'tk-roomDrawerBtn'/)
  assert.doesNotMatch(client, /导入模板 \/ 新房间/)
})

test('0.36 bottom bar drops shortcuts and the version string', () => {
  assert.doesNotMatch(client, /className: 'tk-footBtn', onClick: \(\) => setShortcuts\(true\) \}, '快捷键 \?'/)
  assert.doesNotMatch(client, /status\.version \? 'v' \+ status\.version/)
  // 0.37.3: settings lives only in the header; the footer keeps counters.
  assert.doesNotMatch(client, /className: 'tk-footBtn', onClick: openRoomSettings/)
  assert.match(client, /toolEntry\('房间设置','compose',openRoomSettings\)/)
  assert.match(client, /'快捷键与版本'/)
  assert.match(client, /BOT_LABEL \+ ' v' \+ status\.version/)
})

test('0.37.5 the phone panel is truly full screen (operator decision)', () => {
  // 0.36 kept a 52px top gap so the shell sidebar opener stayed clickable; the
  // operator has accepted the opener being covered, so the panel is inset:0.
  const rules = [...client.matchAll(/\.tk-root\{position:fixed;inset:([^}]*?)0;/g)]
  assert.equal(rules.length, 2, 'both phone .tk-root rules found')
  for (const r of rules) {
    assert.doesNotMatch(r[1], /var\(--tk-mobile-top-gap/, 'no shell-header gap')
  }
  assert.match(client, /\.tk-root\{position:fixed;inset:0;z-index:80;width:100vw;\s*\n\s*height:100dvh/)
  // Sheets align with the full-bleed panel: no negative offset either.
  assert.match(client, /\.tk-sheet\{top:0;max-height:none\}/)
  assert.match(client, /\.tk-sheetMask\{top:0\}/)
})

test('0.36 phone type floor lifts only the sub-11px tier', () => {
  const layer = client.match(/@media \(max-width:730px\)\{\s*\.tk-eyebrow[\s\S]*?\n\}/)
  assert.ok(layer)
  assert.match(layer[0], /font-size:11\.5px/)
  // Specific desktop rules need matching specificity, not !important.
  assert.match(client, /\.tk-sysRow \.tk-sysTime,\s*\n\s*\.tk-root \.tk-roomTabSub,/)
  assert.doesNotMatch(layer[0], /!important/)
})
