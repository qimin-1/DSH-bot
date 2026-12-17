import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient, productClientPath } from './_client-build.mjs'
import fs from 'node:fs'
import { TEAM_PROTOCOL } from '../lib/protocol.js'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

test('0.33 effects that survived 0.41.3 plus the 0.41.4 live presence', () => {
  const client = productClient()
  // The in-transcript work card (phases/timeline/miniRing/draft/radar/stamp/
  // confetti) was removed in 0.41.3; these effects remain.
  const effects = [
    'tk4-aurora', 'tk4-boot', 'tk4-liveRail', 'tk4-eq',
    'tk4-wave', 'tk4-retry', 'tk4-spot', 'tk4-jumpBar',
    'tk4-toastIcon', 'tk4-successGlow', 'tk2-pulseLine::after', 'tk-feed.tk4-roomSwap',
    // 0.41.4: target presence, thought cloud, workbench and the real flight.
    'tk-liveBot', 'tk-thinkCloud', 'tk-toolScene', 'tk-flightPlane',
  ]
  for (const name of effects) assert.ok(client.includes(name), 'missing effect: ' + name)
  for (const gone of ['tk4-phases', 'tk4-timeline', 'tk4-miniRing', 'tk4-draft', 'tk4-radar', 'tk4-doneStamp', 'tk4-confetti', 'tk4-wait']) {
    assert.ok(!client.includes(gone), 'removed effect still present: ' + gone)
  }
  // Every effect is a state hook, not a hover-only decoration.
  assert.match(client, /className: 'tk4-boot'/)
  assert.match(client, /liveWork \? h\('div', \{ className:'ws-liveStrip' \},\s*h\('div', \{ className: 'tk4-liveRail'/)
  assert.match(client, /h\(ThoughtCloud,\{text,active:true\}\)/)
  assert.match(client, /h\(ToolScene,\{label:row\?\.currentLabel\|\|lastStepLabel\}\)/)
  assert.match(client, /className: 'tk4-wave'/)
})

test('0.33 motion degrades and does not animate layout boxes', () => {
  const client = productClient()
  const reduceAt = client.lastIndexOf('@media (prefers-reduced-motion: reduce)')
  const reduce = client.slice(reduceAt)
  for (const name of ['tk4-aurora', 'tk4-bootOrb', 'tk4-wave', 'tk4-eq', 'tk-toolSprite', 'tk-flightPath']) {
    assert.ok(reduce.includes(name), 'missing reduced-motion entry: ' + name)
  }
  // The live rail's equalizer pulses opacity/transform instead of animating `left`.
  assert.match(client, /@keyframes tk4-eq\{0%,100%\{transform:scaleY\(\.4\)\}50%\{transform:scaleY\(1\.3\)\}\}/)
  assert.doesNotMatch(client, /@keyframes tk4-eq\{[^}]*left:/)
})

test('0.33 live metadata exposes queue and step durations', () => {
  const index = read('lib/index.js')
  assert.match(index, /function workMeta\(roomName\)/)
  assert.match(index, /queue: queueBots\.length/)
  assert.match(index, /meta: workMeta\(room\)/)
  assert.match(index, /durationMs: s\.at \? Math\.max\(0, \(s\.doneAt \|\| now\) - s\.at\) : 0/)
  assert.match(index, /running: Boolean\(st && st\.running\)/)
})

test('0.33 client polls live work faster than idle work', () => {
  const client = productClient()
  assert.match(client, /setInterval\(pull, liveWork \? 950 : pending \? 1800 : 7000\)/)
  assert.match(client, /const activityWave = useMemo/)
  assert.match(client, /function fuzzyScore\(/)
  assert.match(client, /fuzzyScore\(c\.label \+ ' ' \+ c\.hint, needle\)/)
})

test('0.33 protocol asks bots to make each step observable', () => {
  assert.match(TEAM_PROTOCOL, /Make multi-step work observable/)
  assert.match(TEAM_PROTOCOL, /The room panel shows each tool step live/)
})

test('package version is at least 0.33.0', () => {
  const pkg = JSON.parse(read('package.json'))
  const [maj, min] = String(pkg.version).split('.').map(Number)
  assert.ok(maj > 0 || min >= 33, 'version must be >= 0.33.0')
})
