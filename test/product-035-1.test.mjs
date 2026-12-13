import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient } from './_client-build.mjs'
import fs from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')
const client = productClient()

test('0.35.1 compact layouts have a real team tab and view state', () => {
  assert.match(client, /className: 'tk-segBtn tk5-overviewTab'/)
  assert.match(client, /tab === 'overview' \? 'true' : 'false'/)
  assert.match(client, /onClick: \(\) => setTab\('overview'\)/)
  assert.match(client, /'data-view': tab/)
  assert.match(client, /tab === 'feed' \|\| tab === 'overview'/)
})

test('0.35.1 default compact chat removes deck, member strip and hidden-rail controls', () => {
  assert.match(client, /\.tk5-overviewTab\{display:none\}/)
  assert.match(client, /\.tk5-focusBtn,\.tk-contextToggle\{display:none\}/)
  assert.match(client, /\.tk-root:not\(\[data-view="overview"\]\) \.tk5-deck,/)
  assert.match(client, /\.tk-root:not\(\[data-view="overview"\]\) \.tk-members,/)
  assert.match(client, /\.tk-root:not\(\[data-view="overview"\]\) \.tk2-membersTools\{display:none\}/)
})

test('0.35.1 team page reuses the full deck and diagnostic rail', () => {
  assert.match(client, /room && room\.standalone !== true && \(contextOpen \|\| tab === 'overview'\)\) \? h\('aside'/)
  assert.match(client, /\.tk-root\[data-view="overview"\] \.tk-feedMain\{display:none\}/)
  assert.match(client, /\.tk-root\[data-view="overview"\] \.tk-context\{display:flex/)
  assert.match(client, /\.tk-root\[data-view="overview"\] \.tk-members\{display:flex/)
  assert.match(client, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
  // Cards use overflow:hidden; auto grid rows would otherwise shrink to fit the
  // rail and overlap. Content-sized rows are the regression guard.
  assert.match(client, /grid-auto-rows:max-content;align-items:start;align-content:start/)
  // 0.37 dropped the hero deck; "梳理进展" is a composer quick action instead,
  // so it must leave the user on the chat tab with the prompt filled in.
  assert.match(client, /id: 'summary', label: '总结进展'/)
})

test('package version is at least 0.35.1', () => {
  const [major, minor, patch] = JSON.parse(read('package.json')).version.split('.').map(Number)
  assert.ok(major > 0 || (major === 0 && (minor > 35 || (minor === 35 && patch >= 1))))
})
