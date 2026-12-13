import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient } from './_client-build.mjs'
import fs from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')

test('0.34 adds the humanization features', () => {
  const client = productClient()
  // Edit-and-resend
  assert.match(client, /const startEdit = useCallback/)
  assert.match(client, /onEdit: startEdit/)
  assert.match(client, /tk4-editRibbon/)
  // Voice input
  assert.match(client, /window\.SpeechRecognition \|\| window\.webkitSpeechRecognition/)
  assert.match(client, /const toggleVoice = useCallback/)
  assert.match(client, /tk4-micBtn/)
  // Browser notifications
  assert.match(client, /Notification\.requestPermission/)
  assert.match(client, /new Notification\(/)
  assert.match(client, /const toggleNotify = useCallback/)
  // Favorite rooms
  assert.match(client, /const toggleFav = useCallback/)
  assert.match(client, /teamkit:favRooms/)
  assert.match(client, /tk4-favStar/)
  // Task drag-and-drop
  assert.match(client, /const dropTask = \(status, e\)/)
  assert.match(client, /e\.dataTransfer\.getData\('text\/plain'\)/)
  assert.match(client, /draggable: true/)
  // Transcript skeleton + search history + per-room context scroll
  assert.match(client, /tk4-msgSkel/)
  assert.match(client, /teamkit:searchHistory/)
  assert.match(client, /teamkit:ctxScroll:/)
  // Preferences
  assert.match(client, /teamkit:timeMode/)
  assert.match(client, /teamkit:reduceMotion/)
  assert.match(client, /tk-root\.tk-reduce/)
})

test('0.34 CSS affordances are present and reduced-motion covered', () => {
  const client = productClient()
  for (const name of [
    'tk4-queueChip', 'tk4-liveMore', 'tk4-toastIcon::after',
    'tk-dateSep', 'tk-col[data-drop', 'tk-task[data-status="in_progress"]::before',
    'tk-codePre::-webkit-scrollbar', 'tk4-searchChip', 'tk-composerInput{transition:height',
  ]) {
    assert.ok(client.includes(name), 'missing: ' + name)
  }
  const reduceAt = client.lastIndexOf('@media (prefers-reduced-motion: reduce)')
  const reduce = client.slice(reduceAt)
  for (const name of ['tk4-editRibbon', 'tk4-msgSkelRow', 'tk4-queueChip', 'tk4-toastIcon::after', 'tk4-micBtn.is-on']) {
    assert.ok(reduce.includes(name), 'missing reduced-motion entry: ' + name)
  }
})

test('0.34 ledger documents UI61–UI100 as 40/40', () => {
  const doc = read('PRODUCT-0.34.md')
  assert.match(doc, /UI61/)
  assert.match(doc, /UI100/)
  assert.match(doc, /40 \/ 40/)
  assert.match(doc, /user-preference|adoption|stars/i)
})

test('package version is at least the 0.34.0 humanization baseline', () => {
  const pkg = JSON.parse(read('package.json'))
  const [major, minor, patch] = pkg.version.split('.').map(Number)
  assert.ok(major > 0 || (major === 0 && (minor > 34 || (minor === 34 && patch >= 0))))
})
