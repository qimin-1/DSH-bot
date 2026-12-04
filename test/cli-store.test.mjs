import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RoomStore } from '../lib/store.js'
import { parseTemplate, validateRoom } from '../lib/template.js'

const TEMPLATE = `---
name: cli-room
lead: chief
bots:
  - name: chief
    persona: You coordinate the room.
  - name: reviewer
    persona: You review diffs.
---

Room instructions.
`

function binding(extra = {}) {
  return {
    preset: 'cli-claude',
    command: 'claude',
    args: ['-p'],
    cwd: '',
    env: ['ANTHROPIC_API_KEY'],
    ...extra,
  }
}

test('CLI bindings are validated but a template can never choose an executable', () => {
  const parsed = parseTemplate(TEMPLATE)
  assert.equal(parsed.ok, true, parsed.error)
  assert.equal(parsed.room.bots[0].agent, 'native')
  assert.equal(parsed.room.bots[0].cli, null)

  const candidate = {
    ...parsed.room,
    bots: [{ ...parsed.room.bots[0], agent: 'cli', cli: binding() }, parsed.room.bots[1]],
  }
  assert.equal(validateRoom(candidate), null)

  const missing = {
    ...parsed.room,
    bots: [{ ...parsed.room.bots[0], agent: 'cli', cli: { command: '' } }, parsed.room.bots[1]],
  }
  assert.match(validateRoom(missing), /CLI/)
  const unsafe = {
    ...parsed.room,
    bots: [{ ...parsed.room.bots[0], agent: 'cli', cli: binding({ env: ['LD_PRELOAD'] }) }, parsed.room.bots[1]],
  }
  assert.match(validateRoom(unsafe), /LD_PRELOAD/)
  assert.match(validateRoom({
    ...parsed.room,
    bots: [{ ...parsed.room.bots[0], agent: 'shell', cli: binding() }, parsed.room.bots[1]],
  }), /unknown agent mode/)
})

test('RoomStore persists CLI bindings across label edits, re-imports and restarts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-cli-store-'))
  try {
    const store = new RoomStore({ dataDir: dir })
    const room = store.upsert(parseTemplate(TEMPLATE).room)
    assert.equal(room.bots[0].agent, 'native')

    const set = store.updateBot(room.id, 'chief', { agent: 'cli', cli: binding() })
    assert.equal(set.ok, true, set.error)
    assert.equal(set.reset, true)
    const saved = store.byName('cli-room').bots.find((b) => b.name === 'chief')
    assert.equal(saved.agent, 'cli')
    assert.equal(saved.cli.command, 'claude')
    assert.deepEqual(saved.cli.args, ['-p'])

    const label = store.updateBot(room.id, 'chief', { label: 'Coordinator' })
    assert.equal(label.ok, true, label.error)
    assert.equal(label.reset, false)
    assert.equal(store.byName('cli-room').bots.find((b) => b.name === 'chief').agent, 'cli')

    const changed = store.updateBot(room.id, 'chief', { cli: binding({ args: ['--print'] }) })
    assert.equal(changed.ok, true, changed.error)
    assert.equal(changed.reset, true)
    assert.deepEqual(store.byName('cli-room').bots.find((b) => b.name === 'chief').cli.args, ['--print'])

    // Re-importing the template (all bots native) must not silently unbind it.
    const again = store.upsert(parseTemplate(TEMPLATE).room)
    assert.equal(again.bots.find((b) => b.name === 'chief').agent, 'cli')
    assert.equal(again.bots.find((b) => b.name === 'chief').cli.command, 'claude')

    // A fresh store reads the CLI binding back from disk.
    const reopened = new RoomStore({ dataDir: dir })
    const reloaded = reopened.byName('cli-room').bots.find((b) => b.name === 'chief')
    assert.equal(reloaded.agent, 'cli')
    assert.deepEqual(reloaded.cli.args, ['--print'])
    assert.equal(reopened.stats().cliBots, 1)

    const native = reopened.updateBot(room.id, 'chief', { agent: 'native' })
    assert.equal(native.ok, true, native.error)
    assert.equal(native.reset, true)
    assert.equal(reopened.byName('cli-room').bots.find((b) => b.name === 'chief').agent, 'native')
    assert.equal(reopened.stats().cliBots, 0)

    const added = reopened.addBots(room.id, [{
      name: 'helper', persona: 'You help.', agent: 'cli', cli: binding(),
    }])
    assert.equal(added.ok, true, added.error)
    assert.equal(reopened.byName('cli-room').bots.find((b) => b.name === 'helper').agent, 'native')
    assert.equal(reopened.byName('cli-room').bots.find((b) => b.name === 'helper').cli, null)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})