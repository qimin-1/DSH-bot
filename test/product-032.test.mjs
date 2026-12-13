import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient, productClientPath } from './_client-build.mjs'
import fs from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

test('0.32 phone room drawer still exists, reached from the top actions', () => {
  const client = productClient()
  // The drawer starts closed.
  assert.match(client, /const \[roomDrawer, setRoomDrawer\] = useState\(false\)/)
  // 0.36: the top room strip is gone at phone width, and the old drawer button
  // that duplicated the current-room label was removed. The drawer is now opened
  // from the collapsible room-list action beside settings.
  assert.match(client, /@container \(max-width:600px\)\{\s*\.tk2-roomWrap\{display:none\}/)
  assert.match(client, /'aria-label': roomsCollapsed \? '展开房间列表' : '收起房间列表'/)
  assert.match(client, /setRoomsCollapsed\(\(v\) => !v\)/)
  assert.match(client, /const renderRoomTab = \(r\) => h\('button'/)
  // Overlay, drawer list, filtering and Escape all close the drawer.
  assert.match(client, /className: 'tk-roomBackdrop' \+ \(roomDrawer \? ' is-open' : ''\)/)
  assert.match(client, /id: 'tkRoomDrawer'/)
  assert.match(client, /tk-roomDrawerList/)
  assert.match(client, /if \(e\.key === 'Escape'\) setRoomDrawer\(false\)/)
  // The fixed drawer must escape the sticky/backdrop-filtered top bar.
  assert.match(client, /\.tk-roomDrawer\{display:flex;position:fixed;left:0;top:0;bottom:0/)
  assert.match(client, /\.tk-roomDrawer\.is-open\{transform:none;visibility:visible\}/)
})

test('package version is at least the 0.32 drawer baseline', () => {
  const pkg = JSON.parse(read('package.json'))
  const [maj, min] = String(pkg.version).split('.').map(Number)
  assert.ok(maj > 0 || min >= 32, 'version must be >= 0.32.0')
})