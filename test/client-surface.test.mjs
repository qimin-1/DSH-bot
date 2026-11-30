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

test('visible product name is Bot, not the old team-room label', () => {
  assert.doesNotMatch(client, /团队房间/)
  assert.doesNotMatch(client, /TEAM ROOMS/)
  assert.match(client, /'BOTS'/)
  assert.match(client, /'Bot'/)
  assert.match(client, /'团队协作'/)
})