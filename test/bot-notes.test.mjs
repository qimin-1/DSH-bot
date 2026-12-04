import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BotNotes } from '../lib/bot-notes.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tk-notes-'))
const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true })
const make = (dir) => new BotNotes(path.join(dir, 'superbot', 'bot-notes.json'))

test('notes are scoped to one room and bot, and stay unread until marked', () => {
  const dir = tmp()
  try {
    const notes = make(dir)
    const added = notes.add({ room: 'research', bot: 'chief', text: '优先看缓存命中率' })
    assert.equal(added.ok, true)
    assert.equal(notes.unread('research', 'chief').length, 1)
    assert.equal(notes.unread('research', 'scout').length, 0, 'another member never sees it')
    assert.equal(notes.unread('ops', 'chief').length, 0, 'another room never sees it')
    const again = notes.unread('research', 'chief')
    assert.equal(again.length, 1, 'reading does not consume')
    assert.equal(notes.markRead([again[0].id]).changed, 1)
    assert.equal(notes.unread('research', 'chief').length, 0)
    assert.equal(notes.markRead([again[0].id]).changed, 0, 'marking twice is idempotent')
  } finally { cleanup(dir) }
})

test('notes survive a restart and keep insertion order', () => {
  const dir = tmp()
  try {
    const first = make(dir).add({ room: 'r', bot: 'b', text: '第一条' })
    const second = make(dir).add({ room: 'r', bot: 'b', text: '第二条' })
    const reopened = make(dir)
    assert.deepEqual(reopened.unread('r', 'b').map((n) => n.text), ['第一条', '第二条'])
    assert.notEqual(first.note.id, second.note.id)
    assert.equal(reopened.list({ room: 'r', bot: 'b' }).length, 2)
  } finally { cleanup(dir) }
})

test('notes reject empty targets and redact credential-shaped text', () => {
  const dir = tmp()
  try {
    const notes = make(dir)
    assert.equal(notes.add({ room: 'r', bot: 'b', text: '' }).ok, false)
    assert.equal(notes.add({ room: '', bot: 'b', text: '有效内容' }).ok, false)
    assert.equal(notes.add({ room: 'r', bot: '', text: '有效内容' }).ok, false)
    notes.add({ room: 'r', bot: 'b', text: '记住 api_key=abcdef1234567890' })
    assert.ok(!JSON.stringify(notes.list({ room: 'r' })).includes('abcdef1234567890'))
  } finally { cleanup(dir) }
})

test('a corrupt notes file is quarantined instead of overwritten silently', () => {
  const dir = tmp()
  try {
    const notes = make(dir)
    notes.add({ room: 'r', bot: 'b', text: '先写一条' })
    fs.writeFileSync(notes.file, '{broken')
    assert.deepEqual(notes.list({}), [])
    assert.ok(fs.readdirSync(path.dirname(notes.file)).some((name) => name.startsWith('bot-notes.json.corrupt-')))
    assert.equal(notes.add({ room: 'r', bot: 'b', text: '坏文件之后还能写' }).ok, true)
  } finally { cleanup(dir) }
})