import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient, productClientPath } from './_client-build.mjs'
import fs from 'node:fs'
import { botActionDenied } from '../lib/tool-policy.js'
import { contextBankAction } from '../lib/context-bank.js'

const chief = { room: 'eng-squad', bot: 'chief' }
const index = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
const client = productClient()

test('a room bot cannot send, route, read or configure another room', () => {
  for (const action of ['send', 'route', 'member-add', 'member-config', 'member-prompt', 'task-create', 'tasks']) {
    const denied = botActionDenied(chief, action, 'research-lab')
    assert.match(denied, /不能跨房间操作/, action)
    assert.match(denied, /eng-squad/)
    assert.equal(botActionDenied(chief, action, 'eng-squad'), '', action + ' same room')
    assert.equal(botActionDenied(chief, action, ''), '', action + ' defaults to caller room')
  }
})

test('imports and deletions are operator-only even inside the caller room', () => {
  for (const action of ['import', 'remove']) {
    assert.match(botActionDenied(chief, action, 'eng-squad'), /只能由操作者/)
    assert.equal(botActionDenied(null, action, 'anything'), '')
  }
})

test('the host binds every action before list/read/send and scopes bot visibility', () => {
  assert.match(index, /const actionDenied = botActionDenied\(callerTurn, a\.action, a\.room\)/)
  assert.ok(index.indexOf('const actionDenied = botActionDenied') < index.indexOf("if (a.action === 'import')"))
  assert.match(index, /store\.byName\(callerTurn \? callerTurn\.room : String\(a\.room \|\| ''\)\)/)
  assert.match(index, /store\.list\(\)\.filter\(\(r\) => r\.name === callerTurn\.room\)/)
  assert.match(index, /room: callerTurn \? callerTurn\.room : \(a\.room/)
})

test('model-called fact deletion is denied by default; only operator HTTP opts in', () => {
  const calls = []
  const library = {
    removeBasic: (id) => { calls.push(id); return { ok: true, item: { id } } },
    stats: () => ({}),
  }
  assert.equal(contextBankAction(library, { action: 'fact-delete', id: 3, confirm: true }).ok, false)
  assert.equal(calls.length, 0)
  assert.equal(contextBankAction(library, { action: 'fact-delete', id: 3, confirm: true }, { allowDelete: true }).ok, true)
  assert.deepEqual(calls, [3])
  assert.match(index, /contextBankAction\(library, args, \{ allowDelete: true \}\)/)
  assert.match(index, /fact-delete is operator-HTTP only/)
})

test('supervisor is a pinned room row with guarded cross-room polling', () => {
  // 0.41: the separate overlay is gone. The supervisor renders through the
  // ordinary room surface, so switching to another room is a single click.
  assert.doesNotMatch(client, /function SuperPanel\(/)
  assert.doesNotMatch(client, /className: 'tk-superRoot'/)
  assert.match(client, /function SuperOverview\(/)
  assert.match(client, /className: 'tk-roomTab' \+ \(r\.super === true \? ' tk-roomTabSuper' : ''\)/)
  assert.match(client, /const pinned = list\.filter\(\(r\) => r\.super === true\)/)
  assert.match(client, /getJSON\(API \+ '\/rooms\?includeSuper=1'\)/)
  assert.match(client, /\? h\(SuperOverview, \{ room, labelOf, now: nowTs, onSelect:/)
  // A late poll cannot overwrite a newer room/event snapshot.
  assert.match(client, /ticket !== seq\.current/)
  // The reserved row has no overlay shell left, only the inline overview.
  assert.doesNotMatch(client, /\.tk-superBody\{/)
})

test('supervisor reserved-room write routes have an explicit guard', () => {
  assert.match(index, /const superWriteDenied = \(room\)/)
  const guarded = (index.match(/superWriteDenied\(room\)/g) || []).length
  assert.ok(guarded >= 4, 'guard used at member/bot/prompt/room routes')
  assert.match(index, /if \(target\.name === MAIN_BOT\.name\) return \{ ok: false, error: '主 Bot 的提示词固定/)
})
