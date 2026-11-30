import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import {
  ACP_PRESETS, AcpClient, AcpError, AcpManager, acpEnvironment, acpSignature,
  normalizeAcpBinding, testAcpBinding,
} from '../lib/acp.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FIXTURE = path.join(HERE, 'fixtures', 'fake-acp-agent.mjs')

function binding(extra = {}) {
  return {
    preset: 'custom',
    command: process.execPath,
    args: [FIXTURE],
    cwd: '',
    env: [],
    permission: 'reject',
    ...extra,
  }
}

function client(extra = {}) {
  return new AcpClient(binding(extra), { timeoutMs: 5000, cancelGraceMs: 300 })
}

test('ACP presets and bindings reject shell/secret material and bad env maps', () => {
  assert.ok(ACP_PRESETS.some((p) => p.id === 'hermes' && p.command === 'hermes'))
  assert.ok(ACP_PRESETS.some((p) => p.id === 'custom'))
  const ok = normalizeAcpBinding({
    preset: 'hermes', command: 'hermes', args: ['acp'], cwd: os.tmpdir(),
    env: ['HERMES_HOME', 'HERMES_HOME'], permission: 'allow',
  })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.value.args, ['acp'])
  assert.deepEqual(ok.value.env, ['HERMES_HOME'])
  assert.equal(ok.value.permission, 'allow')
  assert.equal(acpSignature(ok.value), acpSignature(ok.value))
  assert.notEqual(acpSignature(ok.value), acpSignature({ ...ok.value, permission: 'reject' }))

  assert.equal(normalizeAcpBinding({ command: '' }).ok, false)
  assert.equal(normalizeAcpBinding({ command: 'hermes', args: 'acp' }).ok, false)
  assert.equal(normalizeAcpBinding({ command: 'hermes', cwd: 'relative' }).ok, false)
  assert.equal(normalizeAcpBinding({ command: 'hermes', env: { HERMES_HOME: '/tmp/x' } }).ok, false)
  assert.equal(normalizeAcpBinding({ command: 'hermes', env: ['LD_PRELOAD'] }).ok, false)
  assert.equal(normalizeAcpBinding({ command: 'hermes', args: ['--api-key=sk-live-12345678'] }).ok, false)
  // A saved preset can be inspected before it has a command.
  assert.equal(normalizeAcpBinding({ preset: 'custom', command: '' }, { requireCommand: false }).ok, true)
})

test('ACP client initializes, creates one session, and reuses it across prompts', async () => {
  const c = client()
  try {
    const info = await c.start()
    assert.equal(info.protocolVersion, 1)
    assert.match(info.sessionId, /^fake-session-/)
    assert.equal(info.agentInfo.name, 'fake-acp-agent')
    const first = await c.prompt('HELLO-ACP')
    assert.match(first.text, /ACP-ECHO:HELLO-ACP/)
    assert.equal(first.stopReason, 'completed')
    assert.equal(first.sessionId, info.sessionId)
    const second = await c.prompt('SECOND-ACP')
    assert.match(second.text, /ACP-ECHO:SECOND-ACP/)
    assert.equal(second.sessionId, info.sessionId)
  } finally {
    await c.close()
  }
})

test('ACP permission policy denies by default and allows only when configured', async () => {
  const denied = client({ permission: 'reject' })
  try {
    const r = await denied.prompt('PERMISSION')
    assert.match(r.text, /PERMISSION-DENIED/)
    assert.equal(r.permission.denied, 1)
    assert.equal(r.permission.allowed, 0)
  } finally { await denied.close() }

  const allowed = client({ permission: 'allow' })
  try {
    const r = await allowed.prompt('PERMISSION')
    assert.match(r.text, /PERMISSION-ALLOWED/)
    assert.equal(r.permission.allowed, 1)
  } finally { await allowed.close() }
})

test('ACP tool call updates become live steps without leaking a title', async () => {
  const c = client()
  const events = []
  try {
    const r = await c.prompt('TOOL', { onTool: (e) => events.push(e) })
    assert.match(r.text, /ACP-TOOL-DONE/)
    assert.equal(events.length, 2)
    assert.equal(events[0].id, 'tool-1')
    assert.equal(events[0].kind, 'execute')
    assert.equal(events[0].status, 'pending')
    assert.equal(events[1].status, 'completed')
  } finally { await c.close() }
})

test('ACP cancellation sends session/cancel and closes the stale process', async () => {
  const c = client()
  const ctrl = new AbortController()
  try {
    const p = c.prompt('SLOW', { signal: ctrl.signal })
    setTimeout(() => ctrl.abort(), 100)
    await assert.rejects(p, (e) => e instanceof AcpError && e.code === 'ACP_CANCELLED')
    assert.equal(c.alive, false)
  } finally { await c.close() }
})

test('ACP manager serializes turns, reuses a session, and replaces a changed binding', async () => {
  const manager = new AcpManager({ timeoutMs: 5000, maxSessions: 2 })
  try {
    const a = manager.send('room', 'bot', binding(), 'ONE')
    const b = manager.send('room', 'bot', binding(), 'TWO')
    const [r1, r2] = await Promise.all([a, b])
    assert.match(r1.text, /ACP-ECHO:ONE/)
    assert.match(r2.text, /ACP-ECHO:TWO/)
    assert.equal(r1.sessionId, r2.sessionId)
    assert.deepEqual(manager.stats(), { sessions: 1, active: 0, maxSessions: 2 })

    const changed = await manager.send('room', 'bot', binding({ args: [FIXTURE, '--flag'] }), 'THREE')
    assert.match(changed.text, /ACP-ECHO:THREE/)
    assert.notEqual(changed.sessionId, r1.sessionId)
    assert.equal(manager.stats().sessions, 1)
  } finally {
    await manager.dispose()
  }
})

test('ACP spawn failure surfaces a redacted error and leaves no session behind', async () => {
  const missing = path.join(os.tmpdir(), 'teamkit-definitely-missing-acp-' + process.pid)
  const c = new AcpClient({ command: missing, args: [] }, { timeoutMs: 1000 })
  await assert.rejects(c.start(), (e) => e instanceof AcpError && /无法启动|启动失败/.test(e.message))
  await c.close()

  // A Node loader crash is shortened to the actual error line; a 500-char
  // stack repeated in every transcript is noise, not a diagnostic.
  const missingScript = path.join(os.tmpdir(), 'teamkit-missing-script-' + process.pid + '.mjs')
  const d = new AcpClient({ command: process.execPath, args: [missingScript] }, { timeoutMs: 3000 })
  await assert.rejects(d.start(), (e) => {
    const text = [e.message, e.detail].filter(Boolean).join(' · ')
    assert.match(text, /Cannot find module/)
    assert.doesNotMatch(text, /requireStack|node:internal\/modules/)
    return true
  })
  await d.close()
})

test('ACP child crash rejects the pending turn without an unhandled stream error', async () => {
  const c = client()
  try {
    await assert.rejects(c.prompt('CRASH'), (e) => e instanceof AcpError && e.code === 'ACP_EXIT')
    assert.equal(c.alive, false)
  } finally { await c.close() }
})

test('ACP environment passes named variables only, never provider keys by default', async () => {
  const oldTest = process.env.TEST_ACP_SECRET
  const oldProvider = process.env.OPENAI_API_KEY
  process.env.TEST_ACP_SECRET = 'present-for-fixture'
  process.env.OPENAI_API_KEY = 'sk-fixture-must-not-inherit'
  try {
    const env = acpEnvironment(['TEST_ACP_SECRET'])
    assert.equal(env.TEST_ACP_SECRET, 'present-for-fixture')
    assert.equal(env.OPENAI_API_KEY, undefined)
    const c = client({ env: ['TEST_ACP_SECRET'] })
    try {
      const r = await c.prompt('ENV')
      assert.match(r.text, /ENV:yes;OPENAI:no/)
    } finally { await c.close() }
  } finally {
    if (oldTest === undefined) delete process.env.TEST_ACP_SECRET
    else process.env.TEST_ACP_SECRET = oldTest
    if (oldProvider === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = oldProvider
  }
})

test('ACP test handshake and empty output stay observable', async () => {
  const info = await testAcpBinding(binding(), { timeoutMs: 3000 })
  assert.match(info.sessionId, /^fake-session-/)
  const c = client()
  try {
    const r = await c.prompt('EMPTY')
    assert.equal(r.text, '')
    assert.equal(r.stopReason, 'completed')
  } finally { await c.close() }
})