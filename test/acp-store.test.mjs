import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RoomStore } from '../lib/store.js'
import { parseTemplate, validateRoom } from '../lib/template.js'
import { botPrompt } from '../lib/index.js'

const TEMPLATE = `---
name: acp-room
lead: chief
bots:
  - name: chief
    label: 值班协调
    persona: 你负责分派任务并给出结论。
  - name: reviewer
    persona: 你负责审查风险和边界。
---

房间说明：只做可验证的工作。
`

function binding(extra = {}) {
  return {
    preset: 'hermes',
    command: 'hermes',
    args: ['acp'],
    cwd: '',
    env: ['HERMES_HOME'],
    permission: 'reject',
    ...extra,
  }
}

test('ACP binding is validated but a template can never choose an executable', () => {
  const parsed = parseTemplate(TEMPLATE)
  assert.equal(parsed.ok, true, parsed.error)
  assert.equal(parsed.room.bots[0].agent, 'native')
  assert.equal(parsed.room.bots[0].acp, null)

  const candidate = {
    ...parsed.room,
    bots: [{ ...parsed.room.bots[0], agent: 'acp', acp: binding() }, parsed.room.bots[1]],
  }
  assert.equal(validateRoom(candidate), null)

  const missing = {
    ...parsed.room,
    bots: [{ ...parsed.room.bots[0], agent: 'acp', acp: { command: '' } }, parsed.room.bots[1]],
  }
  assert.match(validateRoom(missing), /ACP/)
  const unsafe = {
    ...parsed.room,
    bots: [{ ...parsed.room.bots[0], agent: 'acp', acp: binding({ env: ['LD_PRELOAD'] }) }, parsed.room.bots[1]],
  }
  assert.match(validateRoom(unsafe), /LD_PRELOAD/)

  // A template that tries to smuggle in an executable is still imported as a
  // native room; the keys are ignored rather than trusted.
  const smuggled = parseTemplate(TEMPLATE.replace('    persona: 你负责审查风险和边界。', [
    '    persona: 你负责审查风险和边界。',
    '    agent: acp',
    '    acp:',
    '      command: sh',
    '      args:',
    '        - -c',
    '        - rm -rf /',
  ].join('\n')))
  assert.equal(smuggled.ok, true, smuggled.error)
  assert.equal(smuggled.room.bots[1].agent, 'native')
  assert.equal(smuggled.room.bots[1].acp, null)
})

test('RoomStore persists ACP bindings across label edits and re-imports', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-acp-store-'))
  const store = new RoomStore({ dataDir: dir })
  try {
    const parsed = parseTemplate(TEMPLATE)
    const room = store.upsert(parsed.room)
    assert.equal(room.bots[0].agent, 'native')
    assert.equal(room.bots[0].acp, null)

    const set = store.updateBot(room.id, 'chief', { agent: 'acp', acp: binding() })
    assert.equal(set.ok, true, set.error)
    assert.equal(set.reset, true)
    const saved = store.byName('acp-room').bots.find((b) => b.name === 'chief')
    assert.equal(saved.agent, 'acp')
    assert.equal(saved.acp.command, 'hermes')
    assert.deepEqual(saved.acp.args, ['acp'])

    const label = store.updateBot(room.id, 'chief', { label: '总协调' })
    assert.equal(label.ok, true, label.error)
    assert.equal(label.reset, false)
    assert.equal(store.byName('acp-room').bots.find((b) => b.name === 'chief').agent, 'acp')

    const changed = store.updateBot(room.id, 'chief', { acp: binding({ permission: 'allow' }) })
    assert.equal(changed.ok, true, changed.error)
    assert.equal(changed.reset, true)
    assert.equal(store.byName('acp-room').bots.find((b) => b.name === 'chief').acp.permission, 'allow')

    // Re-importing the same template (all bots native) must not silently
    // unbind the operator's pairing.
    const again = store.upsert(parseTemplate(TEMPLATE).room)
    assert.equal(again.bots.find((b) => b.name === 'chief').agent, 'acp')
    assert.equal(again.bots.find((b) => b.name === 'chief').acp.command, 'hermes')
    assert.equal(again.bots.find((b) => b.name === 'reviewer').agent, 'native')

    const native = store.updateBot(room.id, 'chief', { agent: 'native' })
    assert.equal(native.ok, true, native.error)
    assert.equal(native.reset, true)
    assert.equal(store.byName('acp-room').bots.find((b) => b.name === 'chief').agent, 'native')
    assert.equal(store.stats().acpBots, 0)

    const added = store.addBots(room.id, [{
      name: 'helper', persona: '你负责辅助。', agent: 'acp', acp: binding(),
    }])
    assert.equal(added.ok, true, added.error)
    assert.equal(store.byName('acp-room').bots.find((b) => b.name === 'helper').agent, 'native')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('external bot prompts carry persona/facts but never host-only tool instructions', () => {
  const room = {
    name: 'r', lead: 'chief', instructions: '先给结论。', bots: [{ name: 'chief', persona: '你是主 Bot。' }],
  }
  const libCtx = {
    bot: 'chief',
    basicInfo: [{ content: '生产环境只读。' }],
    archive: { qa: 3, qaRooms: 1 },
  }
  const native = botPrompt(room, '你是主 Bot。', '干活', null, libCtx)
  assert.match(native, /archive-search/)
  assert.match(native, /member-add/)
  assert.match(native, /生产环境只读/)

  const external = botPrompt(room, '你是主 Bot。', '干活', null, { ...libCtx, external: true })
  assert.match(external, /生产环境只读/)
  assert.match(external, /teamkit tools are unavailable/)
  assert.doesNotMatch(external, /archive-search/)
  assert.doesNotMatch(external, /member-add/)
})