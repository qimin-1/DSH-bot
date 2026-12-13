import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ContextMemory } from '../lib/context-memory.js'

const root = new URL('..', import.meta.url)
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8')
const index = read('lib/index.js')
const memorySrc = read('lib/context-memory.js')

test('0.37.8 every event string is scrubbed before it reaches the JSONL log', () => {
  assert.match(index, /const redactDetail = \(v\) =>/)
  assert.match(index, /detail: redactDetail\(detail\)/)
  assert.match(index, /if \(typeof v === 'string'\) return redactSecrets\(v\)/)
})

test('0.37.8 removing a room cancels its queue and settles its chains', () => {
  assert.match(index, /c\.cancelled = true/)
  assert.match(index, /st\.queue\.length = 0/)
  assert.match(index, /fanouts\.delete\(room\.name\)/)
  // The drain body became a function, so `continue` is `return`. Assert the
  // behaviour the line encodes — a cancelled chain settles instead of running —
  // not one spelling of it (a cancelled turn also waives the report it owed).
  assert.match(index, /if \(task\.chain\.cancelled\) \{[^}]*settleChain\(task\.chain\); return \}/)
})

test('0.37.8 timer and listener callbacks cannot kill the host', () => {
  // The relay timeout wraps its persistence work in try/catch and always
  // resolves the waiter.
  const timerStart = index.indexOf('const timer = waiter')
  const timer = index.slice(timerStart, timerStart + 1600)
  assert.match(timer, /try \{/)
  assert.match(index, /resolveWaiter\(paused\)/)
  assert.match(index, /store\.setPendingTurn\(w\.room\.id, w\.bot, paused\)/)
  assert.doesNotMatch(timer, /store\.clearChild\(/)
})

test('0.37.8 a delivered reply is never reclassified by a memory failure', () => {
  assert.match(index, /try \{ memoryFor\(room\)\.remember\(room\.name, bot\.name, stored, reply\) \} catch/)
})

test('0.37.8 deferred handoff rejects unknown targets synchronously', () => {
  assert.match(index, /const unknown = names\.filter\(\(n\) => !known\.has\(n\)\)/)
  assert.match(index, /error: '目标成员不存在：' \+ unknown\.join\('、'\)/)
})

test('0.37.8 webhook trusts the peer address over the Host header', () => {
  assert.match(index, /request\.socket && request\.socket\.remoteAddress/)
  assert.ok(index.includes('::ffff:127'), 'mapped loopback address is accepted')
})

test('0.37.8 corrupt memory is quarantined instead of overwritten', () => {
  assert.match(memorySrc, /fs\.renameSync\(file, file \+ '\.corrupt-' \+ Date\.now\(\)\)/)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-mem-'))
  const mem = new ContextMemory({ dataDir: dir })
  const file = path.join(dir, 'ops', 'chief.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{broken')
  // Reading a corrupt file yields an empty memory, but the original survives.
  mem.remember('ops', 'chief', 'q', 'a')
  const names = fs.readdirSync(path.dirname(file))
  assert.ok(names.some((n) => n.startsWith('chief.json.corrupt-')), 'corrupt original preserved')
  assert.ok(names.includes('chief.json'), 'new state written after quarantine')
  assert.equal(fs.readFileSync(names.length ? path.join(path.dirname(file), names.find((n) => n.startsWith('chief.json.corrupt-'))) : '', 'utf8'), '{broken')
})
