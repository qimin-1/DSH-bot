import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient } from './_client-build.mjs'
import fs from 'node:fs'
import { botPrompt } from '../lib/index.js'
import { TEAM_PROTOCOL } from '../lib/protocol.js'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

test('0.30 ships one-bot and group creation with a settings entry', () => {
  const client = productClient()
  assert.match(client, /tk-createModes/)
  assert.match(client, /创建单 Bot 房间/)
  assert.match(client, /创建群聊/)
  assert.match(client, /createRoomNow/)
  assert.match(client, /createOnly: true/)
  assert.match(client, /tk-settingsSheet/)
  assert.match(client, /房间设置/)
  assert.doesNotMatch(client, /className: 'tk2-toolBar'/)
  // The old header actions are no longer rendered as a crowded row.
  assert.doesNotMatch(client, /data-tip': '编辑房间'/)
  assert.doesNotMatch(client, /data-tip': '复制房间'/)
  assert.doesNotMatch(client, /data-tip': '切换密度'/)
})

test('0.30 wires responder policy and bounded relay into the host', () => {
  const index = read('lib/index.js')
  assert.match(index, /staticTargets/)
  assert.match(index, /queueFanout/)
  assert.match(index, /relayTargets/)
  assert.match(index, /relay-queued/)
  assert.match(index, /createOnly === true/)
  assert.match(index, /relayDepth/)
  const protocol = TEAM_PROTOCOL
  assert.match(protocol, /mention a teammate as @Name only when you hand off/)
  const prompt = botPrompt(
    { name: 'ops', lead: 'chief', instructions: '', bots: [] },
    'You are the reviewer.',
    '@QA please run the check',
    null,
    { bot: 'reviewer', relay: { from: 'builder', hop: 2, depth: 4 } },
  )
  assert.match(prompt, /TEAMMATE MESSAGE FROM builder — relay 2\/4/)
  assert.match(prompt, /RELAY RULES/)
  assert.match(prompt, /A reply with no mention ends the relay/)
})

test('prompt provenance is documented as original work', () => {
  const doc = read('docs/PROMPT-PROVENANCE.md')
  assert.match(doc, /written for this project/)
  assert.match(doc, /not copied or scraped/)
  assert.match(doc, /native\s+English rewrite, not machine translation/)
  assert.match(doc, /OpenMausBot/)
  assert.match(doc, /MetaGPT/)
  assert.match(doc, /ChatDev/)
  assert.match(doc, /2,399–2,828 characters/)
})

test('package version is at least the 0.32 baseline', () => {
  const pkg = JSON.parse(read('package.json'))
  const [maj, min] = String(pkg.version).split('.').map(Number)
  assert.ok(maj > 0 || min >= 32, 'version must be >= 0.32.0')
})