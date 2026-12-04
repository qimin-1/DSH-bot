import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import {
  CliError, cleanCliOutput, cliSignature, normalizeCliBinding, runCli,
} from '../lib/cli.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FIXTURE = path.join(HERE, 'fixtures', 'fake-cli-agent.mjs')

function binding(extra = {}) {
  return {
    preset: 'cli-test',
    command: process.execPath,
    args: [FIXTURE],
    cwd: '',
    env: [],
    ...extra,
  }
}

test('CLI bindings reject shell/secret material, bad env maps and relative cwd', () => {
  const ok = normalizeCliBinding(binding({ env: ['TEST_CLI_SECRET', 'TEST_CLI_SECRET'] }))
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.value.env, ['TEST_CLI_SECRET'])
  assert.equal(cliSignature(ok.value), cliSignature(ok.value))
  assert.notEqual(cliSignature(ok.value), cliSignature({ ...ok.value, args: ['-p'] }))

  assert.equal(normalizeCliBinding({ command: '' }).ok, false)
  assert.equal(normalizeCliBinding({ command: 'claude', args: '-p' }).ok, false)
  assert.equal(normalizeCliBinding({ command: 'claude', cwd: 'relative' }).ok, false)
  assert.equal(normalizeCliBinding({ command: 'claude', env: { ANTHROPIC_API_KEY: 'x' } }).ok, false)
  assert.equal(normalizeCliBinding({ command: 'claude', env: ['LD_PRELOAD'] }).ok, false)
  assert.equal(normalizeCliBinding({ command: 'claude', args: ['--api-key=sk-live-12345678'] }).ok, false)
  assert.equal(normalizeCliBinding({ preset: 'custom', command: '' }, { requireCommand: false }).ok, true)
})

test('CLI bridge writes the prompt to stdin and returns cleaned stdout', async () => {
  const r = await runCli(binding(), 'HELLO-CLI', { timeoutMs: 5000 })
  assert.equal(r.text, 'CLI-ECHO:HELLO-CLI')
  assert.equal(r.truncated, false)
  assert.equal(r.exitCode, 0)
  assert.match(r.stderr, /^$/)
})

test('CLI bridge passes named env vars only and strips ANSI controls', async () => {
  const oldTest = process.env.TEST_CLI_SECRET
  const oldProvider = process.env.OPENAI_API_KEY
  process.env.TEST_CLI_SECRET = 'present-for-fixture'
  process.env.OPENAI_API_KEY = 'sk-fixture-must-not-inherit'
  try {
    const env = await runCli(binding({ env: ['TEST_CLI_SECRET'] }), 'ENV', { timeoutMs: 5000 })
    assert.equal(env.text, 'ENV:yes;OPENAI:no')
    const ansi = await runCli(binding(), 'ANSI', { timeoutMs: 5000 })
    assert.equal(ansi.text, 'CLI-ANSI')
    assert.equal(cleanCliOutput('\u001B[31mred\u001B[0m\r\n'), 'red')
  } finally {
    if (oldTest === undefined) delete process.env.TEST_CLI_SECRET
    else process.env.TEST_CLI_SECRET = oldTest
    if (oldProvider === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = oldProvider
  }
})

test('CLI bridge reports a non-zero exit with a redacted diagnostic', async () => {
  await assert.rejects(runCli(binding(), 'CRASH', { timeoutMs: 5000 }), (e) => {
    assert.ok(e instanceof CliError)
    assert.equal(e.code, 'CLI_EXIT')
    assert.match(e.message, /code 3/)
    assert.match(e.detail, /fake-cli: crash requested/)
    return true
  })
})

test('CLI bridge cancels and times out without leaving a live process', async () => {
  const ctrl = new AbortController()
  const p = runCli(binding(), 'SLOW', { signal: ctrl.signal, timeoutMs: 5000 })
  setTimeout(() => ctrl.abort(), 100)
  await assert.rejects(p, (e) => e instanceof CliError && e.code === 'CLI_CANCELLED')

  await assert.rejects(
    runCli(binding(), 'SLOW', { timeoutMs: 100 }),
    (e) => e instanceof CliError && e.code === 'CLI_TIMEOUT',
  )
})

test('CLI bridge bounds output and reports truncation', async () => {
  const r = await runCli(binding(), 'HELLO-CLI', { timeoutMs: 5000, maxOutputChars: 10 })
  assert.equal(r.text, 'CLI-ECHO:H')
  assert.equal(r.truncated, true)
})

test('CLI bridge surfaces spawn failure and a missing script', async () => {
  const missing = path.join(os.tmpdir(), 'teamkit-definitely-missing-cli-' + process.pid)
  await assert.rejects(runCli({ command: missing, args: [] }, 'HELLO', { timeoutMs: 1000 }), (e) => {
    assert.ok(e instanceof CliError)
    assert.match(e.code, /CLI_(SPAWN|EXIT)/)
    return true
  })
  const missingScript = path.join(os.tmpdir(), 'teamkit-missing-cli-script-' + process.pid + '.mjs')
  await assert.rejects(
    runCli({ command: process.execPath, args: [missingScript] }, 'HELLO', { timeoutMs: 3000 }),
    (e) => e instanceof CliError && e.code === 'CLI_EXIT' && /Cannot find module/.test(e.detail),
  )
})