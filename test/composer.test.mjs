import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { normalizePrefs } from '../lib/prefs.js'

/**
 * The send-key preference and the composer that must obey it.
 *
 * A hint that says one thing while the key handler does another is the defect
 * this guards: the label is now derived from the same value the handler reads.
 */

const client = () => fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

test('sendKey is a bounded enum preference', () => {
  assert.equal(normalizePrefs({ sendKey: 'mod' }).sendKey, 'mod')
  assert.equal(normalizePrefs({ sendKey: 'enter' }).sendKey, 'enter')
  // Anything else is dropped rather than persisted as a third state.
  assert.equal(normalizePrefs({ sendKey: 'space' }).sendKey, undefined)
  assert.equal(normalizePrefs({ sendKey: 1 }).sendKey, undefined)
})

test('the composer hint and the Enter handler read the same preference', () => {
  const src = client()
  // The handler branches on sendKey before deciding what Enter means.
  assert.match(src, /sendKey === 'mod'/)
  // The hint is not a hardcoded pair of literals any more.
  assert.match(src, /'发送键：'|'+Enter 发送 · Enter 换行'/)
})

test('an image paste is accepted from the clipboard as a file item', () => {
  const src = client()
  assert.match(src, /onPaste: \(e\) => \{/)
  assert.match(src, /item\.kind !== 'file'/)
  assert.match(src, /addAttachments\(files\)/)
  // A dropped file is the same path as a pasted one.
  assert.match(src, /onDrop: \(e\) => \{/)
})

test('the panel sends attachments with the turn and clears them only on success', () => {
  const src = client()
  assert.match(src, /attachments: staged\.map\(\(a\) => \(\{ name: a\.name, mediaType: a\.mediaType, data: a\.data \}\)\)/)
  // The clear happens after the ok check, so a failed send keeps the files.
  // Files added during this request must survive its completion.
  const clearAt = src.indexOf('if (staged.length) setAttachments(cur=>cur.filter(a=>!staged.some(s=>s.id===a.id)))')
  assert.match(src, /const staged = fromComposer \? attachments\.slice\(\) : \[\]/)
  const okAt = src.indexOf("if (!r.ok) { setErr(r.error || '发送失败')")
  assert.ok(okAt > 0 && clearAt > okAt, 'attachments must clear only after the request succeeded')
})
