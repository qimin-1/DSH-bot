import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

test('0.32 moves phone room tabs into a collapsed left drawer', () => {
  const client = read('lib/client.js')
  // The drawer starts closed and the top strip is removed at phone width.
  assert.match(client, /const \[roomDrawer, setRoomDrawer\] = useState\(false\)/)
  assert.match(client, /\.tk-roomDrawer,\.tk-roomBackdrop,\.tk-roomDrawerBtn\{display:none\}/)
  assert.match(client, /@container \(max-width:600px\)\{\s*\.tk2-roomWrap\{display:none\}/)
  // The toggle carries the current room, count and an accessible relationship.
  assert.match(client, /className: 'tk-roomDrawerBtn'/)
  assert.match(client, /'aria-controls': 'tkRoomDrawer'/)
  assert.match(client, /icon\('layers'\)/)
  // One room-tab implementation serves the desktop strip and the drawer.
  assert.match(client, /const renderRoomTab = \(r\) => h\('button'/)
  assert.match(client, /setRoomDrawer\(false\)/)
  // Overlay, drawer list, filtering and Escape all close the drawer.
  assert.match(client, /className: 'tk-roomBackdrop' \+ \(roomDrawer \? ' is-open' : ''\)/)
  assert.match(client, /id: 'tkRoomDrawer'/)
  assert.match(client, /tk-roomDrawerList/)
  assert.match(client, /if \(e\.key === 'Escape'\) setRoomDrawer\(false\)/)
  // The fixed drawer must escape the sticky/backdrop-filtered top bar.
  assert.match(client, /\.tk-roomDrawer\{display:flex;position:fixed;left:0;top:0;bottom:0/)
  assert.match(client, /\.tk-roomDrawer\.is-open\{transform:none;visibility:visible\}/)
})

test('package version is 0.32.0', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.version, '0.32.0')
})