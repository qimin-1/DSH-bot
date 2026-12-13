import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient } from './_client-build.mjs'
import fs from 'node:fs'

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8')

test('global model is editable in settings and is the visible default', () => {
  const client = productClient()
  assert.match(client, /globalModelDraft/)
  assert.match(client, /'全局模型'/)
  assert.match(client, /saveGlobalModel/)
  assert.match(client, /defaultProvider: globalModelDraft\.provider/)
  assert.match(client, /defaultModel: globalModelDraft\.model\.trim\(\)/)
  // A model-less member shows the actual global route, not the old generic
  // "following the room" label, and new-room pickers start from that route.
  assert.match(client, /return '全局 · ' \+ defProvider \+ ' \/ ' \+ defModel/)
  assert.match(client, /provider: \(botModels\[b\.name\] \|\| \{\}\)\.provider \|\| globalModel\.provider/)
  assert.match(client, /model: \(botModels\[b\.name\] \|\| \{\}\)\.model \|\| globalModel\.model/)
})

test('per-bot and supervisor model edits persist through the existing bot route', () => {
  const client = productClient()
  const index = read('lib/index.js')
  // The member sheet re-syncs when the selected room or persisted route
  // changes, so switching rooms with two bots named chief cannot reuse stale
  // local state after a refresh.
  assert.match(client, /\}, \[bot\.name, bot\.label, bot\.persona, bot\.provider, bot\.model, bot\.agent, room\.name\]\)/)
  assert.match(client, /const superBot = room\.super === true/)
  assert.match(client, /const payload = \(reset\) => superBot/)
  // The supervisor may change model/run settings, never its persona or agent
  // mode; those keys stay immutable server-side as well.
  assert.match(index, /总 Bot 只允许修改模型与运行参数/)
  assert.match(index, /if \(!provider && !model\) \{/)
  assert.match(index, /routeSource = 'global'/)
  assert.match(index, /routeSource = inherited\.provider && inherited\.model \? 'room'/)
  assert.match(index, /'defaultProvider' in body \|\| 'defaultModel' in body/)
  assert.match(index, /store\.clearInheritedChildren\(\)/)
  assert.match(read('lib/store.js'), /clearInheritedChildren\(\)/)
})