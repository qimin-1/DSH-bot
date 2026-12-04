import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PrefsStore, normalizePrefs } from '../lib/prefs.js'

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-prefs-')), 'prefs.json')

test('normalizePrefs keeps only known keys with valid values', () => {
  const out = normalizePrefs({
    reduceMotion: true, notifyOn: 'yes', density: 'compact', timeMode: 'abs',
    favRooms: ['ops', '', 42, 'research'], injected: { admin: true },
    defaultProvider: '  x  ', defaultModel: ' global/model ',
  })
  assert.deepEqual(out, {
    reduceMotion: true, density: 'compact', timeMode: 'abs', favRooms: ['ops', 'research'],
    defaultProvider: 'x', defaultModel: 'global/model',
  })
  assert.deepEqual(normalizePrefs(null), {})
  assert.deepEqual(normalizePrefs([]), {})
  assert.deepEqual(normalizePrefs({ density: 'huge' }), {})
})

test('prefs round-trip and merge without losing other keys', () => {
  const store = new PrefsStore(tmpFile())
  assert.deepEqual(store.read(), {})
  store.write({ reduceMotion: true })
  store.write({ timeMode: 'abs' })
  assert.deepEqual(store.read(), { reduceMotion: true, timeMode: 'abs' })
  // A fresh instance reads the same file, which is the point of the store.
  assert.deepEqual(new PrefsStore(store.file).read(), { reduceMotion: true, timeMode: 'abs' })
  store.write({ reduceMotion: false })
  assert.deepEqual(store.read(), { reduceMotion: false, timeMode: 'abs' })
  store.write({ defaultProvider: 'x', defaultModel: 'global/model' })
  assert.equal(new PrefsStore(store.file).read().defaultModel, 'global/model')
  store.write({ defaultProvider: '', defaultModel: '' })
  assert.equal(store.read().defaultProvider, '')
  assert.equal(store.read().defaultModel, '')
})

test('a corrupt prefs file is set aside, not overwritten from an empty state', () => {
  const file = tmpFile()
  fs.writeFileSync(file, '{not json')
  const store = new PrefsStore(file)
  assert.deepEqual(store.read(), {})
  const quarantined = fs.readdirSync(path.dirname(file)).find((n) => n.startsWith('prefs.json.corrupt-'))
  assert.ok(quarantined, 'corrupt file preserved for manual recovery')
  assert.equal(fs.readFileSync(path.join(path.dirname(file), quarantined), 'utf8'), '{not json')
  store.write({ density: 'compact' })
  assert.deepEqual(new PrefsStore(file).read(), { density: 'compact' })
})

test('write is atomic: no leftover tmp file after a successful save', () => {
  const store = new PrefsStore(tmpFile())
  store.write({ notifyOn: true })
  const names = fs.readdirSync(path.dirname(store.file))
  assert.deepEqual(names, ['prefs.json'])
})
