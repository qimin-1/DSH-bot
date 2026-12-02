import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { TEAM_PROTOCOL } from '../lib/protocol.js'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

test('0.33 ships twenty visible, state-driven effects', () => {
  const client = read('lib/client.js')
  const effects = [
    'tk4-aurora', 'tk4-boot', 'tk4-liveRail', 'tk4-phases', 'tk4-timeline',
    'tk4-miniRing', 'tk4-draft', 'tk4-radar', 'tk4-doneStamp', 'tk4-confetti',
    'tk4-eq', 'tk4-wave', 'tk4-wait', 'tk4-retry', 'tk4-spot', 'tk4-jumpBar',
    'tk4-toastIcon', 'tk4-successGlow', 'tk2-pulseLine::after', 'tk-feed.tk4-roomSwap',
  ]
  for (const name of effects) assert.ok(client.includes(name), 'missing effect: ' + name)
  // Every effect is a state hook, not a hover-only decoration.
  assert.match(client, /className: 'tk4-boot'/)
  assert.match(client, /liveWork \? h\('div', \{ className: 'tk4-liveRail'/)
  assert.match(client, /className: 'tk4-wait'/)
  assert.match(client, /className: 'tk4-doneStamp'/)
  assert.match(client, /className: 'tk4-wave'/)
})

test('0.33 motion degrades and does not animate layout boxes', () => {
  const client = read('lib/client.js')
  const reduceAt = client.lastIndexOf('@media (prefers-reduced-motion: reduce)')
  const reduce = client.slice(reduceAt)
  for (const name of ['tk4-aurora', 'tk4-bootOrb', 'tk4-wave', 'tk4-eq', 'tk4-waitOrb', 'tk4-confetti', 'tk4-jumpBar']) {
    assert.ok(reduce.includes(name), 'missing reduced-motion entry: ' + name)
  }
  // The data-flow rail pulses opacity/transform instead of animating `left`.
  assert.match(client, /@keyframes tk4-flowGlyph\{0%,100%\{opacity:\.14;transform:translateY\(0\)\}/)
  assert.doesNotMatch(client, /@keyframes tk4-flowGlyph\{[^}]*left:/)
  assert.match(client, /will-change:opacity,transform/)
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
  const client = read('lib/client.js')
  assert.match(client, /setInterval\(pull, liveWork \? 1200 : 2400\)/)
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
