import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient, productClientPath } from './_client-build.mjs'
import fs from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

test('0.41.4 opens every room on the newest message without smooth-scroll races', () => {
  const client = productClient()
  // A room open is an instant jump, not a smooth scroll through old history.
  assert.match(client, /function snapConvoToLatest\(el\)/)
  assert.match(client, /el\.scrollTo\(\{ top: el\.scrollHeight, behavior: 'instant' \}\)/)
  assert.match(client, /catch \{ el\.scrollTop = el\.scrollHeight \}/)
  // The opening flag survives until the first event page is actually rendered.
  assert.match(client, /const openingRoomRef = useRef\(true\)/)
  assert.match(client, /openingRoomRef\.current = true/)
  assert.match(client, /if \(!openingRoomRef\.current \|\| !events\.length\) return undefined/)
  // Follow late font/layout changes, then hand scrolling back to the reader.
  assert.match(client, /requestAnimationFrame\(\(\) => \{ if \(stickRef\.current\) snapConvoToLatest\(el\) \}\)/)
  assert.match(client, /setTimeout\(\(\) => \{ if \(stickRef\.current\) snapConvoToLatest\(el\) \}, 80\)/)
  // The old bare smooth scroll assignment is no longer the room-open path.
  assert.doesNotMatch(client, /if \(el && stickRef\.current\) el\.scrollTop = el\.scrollHeight/)
  // Regression: with no query, `searchHit` is just the first (oldest) entry and
  // must never be turned into an automatic focus jump on room entry.
  assert.match(client, /if \(ql && searchHit && searchHit\.key\) setFocusKey\(searchHit\.key\)/)
  assert.match(client, /\}, \[ql, searchHit && searchHit\.key\]\)/)
})

test('0.41.4 shows target members immediately and only streams real work fields', () => {
  const client = productClient()
  // Global targets are known before the HTTP request; a route placeholder is
  // replaced by the response's real target list without resetting the send id.
  assert.match(client, /const initialTargets = global/)
  assert.ok(client.includes('(room.bots || []).filter(b=>!review||b.name!==room.lead).map((b) => String(b.name || \'\')).filter(Boolean)'))
  assert.match(client, /setPending\(\(cur\) => \(cur \? \{ \.\.\.cur, bot: r\.bot, targets: resolved,threadId:r\.threadId \} : cur\)\)/)
  // The placeholder row has the same avatar/name anatomy as a real reply.
  assert.match(client, /function LiveBotPresence\(\{ name, bot, row, stage, since \}\)/)
  assert.match(client, /className: 'tk-msg tk-msgBot tk-liveBot', 'data-live-bot': bot/)
  assert.match(client, /h\('span', \{ className: 'tk-msgWho' \}, name\)/)
  assert.match(client, /h\('span', \{ className: 'tk-msgAvatar', style: avatarStyle\(bot\)/)
  // Thought cloud and toolbench are driven by actual row fields, never a list
  // of fabricated status sentences.
  assert.match(client, /const text = row && row\.stage !== 'reply' \? \(row\.thought \|\| row\.preview \|\| ''\) : ''/)
  assert.match(client, /isTool\|\|toolHold\?h\(ToolScene,\{label:row\?\.currentLabel\|\|lastStepLabel\}\)/)
  assert.match(client, /h\(ThoughtCloud,\{text,active:true\}\)/)
  assert.match(client, /function LiveText/)
  assert.match(client, /if \(box\) box\.scrollTop = box\.scrollHeight/)
  assert.doesNotMatch(client, /正在挑选最合适的成员|正在准备上下文与历史|工具调用中，步骤会实时出现/)
})

test('0.41.4 flies a curved plane from the actual sender to each actual target', () => {
  const client = productClient()
  const index = read('lib/index.js')
  // One flight per pending target; active work adds relay targets even after
  // the original pending object has been replaced.
  assert.match(client, /const activeRows = \(work \|\| \[\]\)\.filter\(\(w\) => w && w\.bot && !w\.endedAt\)/)
  assert.match(client, /for \(const w of activeRows\)/)
  assert.match(client, /for \(const n of waiting\)/)
  // The endpoint is measured from the target avatar, not a guessed direction.
  assert.ok(client.includes('data-live-bot='))
  assert.ok(client.includes('selectorEscape(f.target)'))
  assert.match(client, /f\.from === 'me'/)
  assert.ok(client.includes('selectorEscape(f.anchorKey)'))
  assert.ok(client.includes('typeof CSS.escape === \'function\''))
  assert.match(client, /buildFlightGeometry\(start, end\)/)
  // The geometry contains a real approach and an orbit, and the plane follows
  // the path with its nose aligned to the tangent.
  assert.match(client, /function buildFlightGeometry\(start, end\)/)
  assert.match(client, /const orbit = 'M '/)
  assert.match(client, /const approach = 'M '/)
  assert.match(client, /Math\.atan2\(q\.y - p\.y, q\.x - p\.x\)/)
  // RAF's performance.now() must not be subtracted from server/pending epochs.
  assert.match(client, /const tick = \(\) => \{/)
  assert.match(client, /const now = Date\.now\(\)/)
  assert.match(client, /requestAnimationFrame\(tick\)/)
  // Arrival is gated on a real first thought/reply, not a timer or random delay.
  assert.match(client, /const arrived = Boolean\(w && \(w\.thought \|\| w\.preview \|\| w\.stage === 'reply'\)\)/)
  assert.match(client, /if \(!arriveAt\)/)
  // Relay rows carry the real sender before startActivation resolves.
  assert.match(index, /flightFrom: flight && flight\.from \? String\(flight\.from\) : 'me'/)
  assert.match(index, /beginWork\(room\.name, bot\.name, \{ from: relay \? relay\.from : 'me' \}\)/)
})

test('0.41.4 keeps global presence until every target reaches a terminal state', () => {
  const client = productClient()
  assert.match(client, /const terminal = new Set\(\)/)
  assert.match(client, /pending\.targets\.filter\(\(name\) => name && name !== '__route__'\)/)
  assert.match(client, /names\.every\(\(name\) => terminal\.has\(String\(name\)\)\)/)
  // Reduced motion never starts a flight animation or a tool scene loop.
  assert.match(client, /window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches/)
  assert.match(client, /tk-flightPath\{display:none\}/)
})
