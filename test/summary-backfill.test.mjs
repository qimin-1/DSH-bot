import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RoomStore } from '../lib/store.js'

/**
 * A built-in member imported before 0.51 stored the placeholder
 * `label · category` as its summary. Reloading must replace that placeholder
 * with the catalog's real duty line, while an operator's own wording survives.
 */

function storeWith(bots) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-sum-'))
  fs.writeFileSync(path.join(dir, 'rooms.json'), JSON.stringify({
    version: 2,
    rooms: [{
      id: 'r1', name: 'ops', title: 'ops', lead: 'chief', responder: 'lead',
      bots,
    }],
  }))
  return { dir, store: new RoomStore({ dataDir: dir }) }
}

test('the old label-only placeholder is replaced by the catalog summary', () => {
  const { dir, store } = storeWith([
    { name: 'chief', label: '主 Bot', persona: 'Lead.' },
    { name: 'backend', label: '后端工程师', persona: 'You are the Backend Engineer, the engineering specialist on this team.', summaryZh: '后端工程师 · 工程研发' },
  ])
  try {
    const room = store.byName('ops')
    const backend = room.bots.find((b) => b.name === 'backend')
    assert.match(backend.summaryZh, /产出/)
    assert.notEqual(backend.summaryZh, '后端工程师 · 工程研发')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('an operator-written summary is preserved', () => {
  const custom = '我自己写的职责说明，处理订单与对账'
  const { dir, store } = storeWith([
    { name: 'chief', label: '主 Bot', persona: 'Lead.' },
    { name: 'backend', label: '后端工程师', persona: 'You are the Backend Engineer, the engineering specialist on this team.', summaryZh: custom },
  ])
  try {
    const room = store.byName('ops')
    assert.equal(room.bots.find((b) => b.name === 'backend').summaryZh, custom)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a genuinely custom role stays without a catalog summary', () => {
  const { dir, store } = storeWith([
    { name: 'chief', label: '主 Bot', persona: 'Lead.' },
    { name: 'scout', label: '侦察员', persona: 'You watch a very specific market for me.' },
  ])
  try {
    const room = store.byName('ops')
    const scout = room.bots.find((b) => b.name === 'scout')
    // No catalog entry, no stored line: the panel shows it as custom, which is
    // the truthful answer for a persona this plugin never shipped.
    assert.equal(scout.summaryZh, '')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
