import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseTemplate } from '../lib/template.js'
import { RoomStore } from '../lib/store.js'
import { parseRoute } from '../lib/router.js'

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-room-030-'))
}

test('a JSON room can hold one bot and declares its policy', () => {
  const raw = {
    name: 'solo-chat',
    title: '资料管家',
    lead: 'archivist',
    responder: 'lead',
    relayDepth: 2,
    instructions: '只处理资料整理。',
    bots: [{
      name: 'archivist',
      label: '资料管家',
      persona: 'You are the archivist. Keep sources and dates.',
    }],
  }
  const parsed = parseTemplate(JSON.stringify(raw))
  assert.equal(parsed.ok, true, parsed.error)
  assert.equal(parsed.room.bots.length, 1)
  assert.equal(parsed.room.responder, 'lead')
  assert.equal(parsed.room.relayDepth, 2)
})

test('YAML templates accept responder and relayDepth', () => {
  const text = `---
name: research
lead: scout
responder: everyone
relayDepth: 3
bots:
  - name: scout
    persona: Find primary sources.
  - name: editor
    persona: Check facts and write the brief.
---
`
  const parsed = parseTemplate(text)
  assert.equal(parsed.ok, true, parsed.error)
  assert.equal(parsed.room.responder, 'everyone')
  assert.equal(parsed.room.relayDepth, 3)
})

test('store defaults old rooms to auto, persists policy and preserves it on re-import', () => {
  const dir = tmp()
  try {
    const store = new RoomStore({ dataDir: dir })
    const room = store.upsert({
      name: 'ops', lead: 'chief',
      bots: [
        { name: 'chief', persona: 'Coordinate.' },
        { name: 'sre', persona: 'Own availability.' },
      ],
    })
    assert.equal(room.responder, 'auto')
    assert.equal(room.relayDepth, 4)

    const edited = store.updateRoom(room.id, { responder: 'mentions', relayDepth: 2 })
    assert.equal(edited.ok, true)
    assert.equal(store.byName('ops').responder, 'mentions')
    assert.equal(store.byName('ops').relayDepth, 2)

    // Re-importing an older template without a policy must not reset the
    // operator's choice.
    store.upsert({
      name: 'ops', lead: 'chief',
      bots: [
        { name: 'chief', persona: 'Coordinate.' },
        { name: 'sre', persona: 'Own availability.' },
      ],
    })
    assert.equal(store.byName('ops').responder, 'mentions')
    assert.equal(store.byName('ops').relayDepth, 2)

    const reloaded = new RoomStore({ dataDir: dir })
    assert.equal(reloaded.byName('ops').responder, 'mentions')
    assert.equal(reloaded.byName('ops').relayDepth, 2)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a one-specialist room gains the fixed coordinator and keeps it first', () => {
  const dir = tmp()
  try {
    const store = new RoomStore({ dataDir: dir })
    const room = store.upsert({
      name: 'solo', title: 'Solo', lead: 'solo',
      bots: [{ name: 'solo', persona: 'One job, done well.' }],
    })
    assert.equal(room.bots.length, 2)
    assert.equal(room.lead, 'chief')
    // Two members now: the router defaults to auto and still falls back to chief.
    assert.equal(room.responder, 'auto')
    assert.equal(store.byName('solo').bots[0].name, 'chief')
    assert.equal(store.byName('solo').bots[1].name, 'solo')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('router can ask for the whole room without inventing a name', () => {
  const room = { lead: 'chief', bots: [{ name: 'chief' }, { name: 'sre' }, { name: 'qa' }] }
  const all = parseRoute('{"name":"__all__","confidence":0.91}', room)
  assert.equal(all.all, true)
  assert.equal(all.name, '__all__')
  assert.equal(all.fallback, false)
  const weak = parseRoute('{"name":"__all__","confidence":0.2}', room)
  assert.equal(weak.all, undefined)
  assert.equal(weak.fallback, true)
})