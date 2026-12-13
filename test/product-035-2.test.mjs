import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient } from './_client-build.mjs'
import fs from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')
const client = productClient()

test('0.37 header keeps the room on the left and the actions on the right', () => {
  const block = client.slice(client.indexOf('/* ═══════════════════ 0.37 workbench'))
  assert.match(block, /\.tk-top\{position:static;flex:none;display:flex;align-items:center/)
  assert.match(block, /\.tk-topBrand\{flex:0 1 auto;min-width:0;max-width:32%/)
  assert.match(block, /\.tk-topActions\{margin-left:auto/)
  assert.match(block, /\.tk-topViews\{flex:none\}/)
})

test('0.37 narrow headers wrap instead of overflowing', () => {
  const block = client.slice(client.indexOf('/* ═══════════════════ 0.37 workbench'))
  assert.match(block, /@container \(max-width:860px\)\{[\s\S]*?\.tk-topSub\{display:none\}/)
  assert.match(block, /@container \(max-width:600px\)\{[\s\S]*?\.tk-top\{height:auto;min-height:48px;flex-wrap:wrap/)
  // The room rail leaves the narrow screen entirely; the drawer takes over.
  assert.match(block, /@container \(max-width:600px\)\{\s*\.tk-rail\{display:none\}/)
})

test('package version is at least the 0.36 top-bar baseline', () => {
  const pkg = JSON.parse(read('package.json'))
  const [maj, min] = String(pkg.version).split('.').map(Number)
  assert.ok(maj > 0 || min >= 36, 'version must be >= 0.36.0')
})
