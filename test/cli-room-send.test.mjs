import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply } from '../lib/index.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FIXTURE = path.join(HERE, 'fixtures', 'fake-cli-agent.mjs')

/** Minimal DSH host for a room that never materializes a native child. */
function host(dataDir) {
  const routes = new Map()
  const listeners = new Map()
  const fire = (name, ...args) => {
    for (const fn of listeners.get(name) || []) fn(...args)
  }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'test', model: 'mock' } }
  const ctx = {
    effect(fn) { fn() },
    on(name, fn) {
      const list = listeners.get(name) || []
      list.push(fn)
      listeners.set(name, list)
      return () => listeners.set(name, (listeners.get(name) || []).filter((item) => item !== fn))
    },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'agentTeams') {
        return { setEnabled: async () => {}, listTasks: () => [], createTask: async () => ({ id: 't1' }) }
      }
      return undefined
    },
    tools: { register() {} },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, {
    dataDir,
    contextBankDir: path.join(dataDir, 'bank'),
    routinesEnabled: false,
    hookSecret: '',
    sendTimeoutMs: 5000, deliveryStartMs: 60000,
  })
  return { routes, fire }
}

async function call(route, body) {
  const request = new Request('http://local' + route.path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

test('a bot bound to a local CLI answers a room message without a DSH child', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-cli-send-'))
  const { routes } = host(dir)
  try {
    const imported = await call(routes.get('/api/teamkit/import'), {
      template: JSON.stringify({
        name: 'cli-room',
        bots: [
          { name: 'chief', persona: 'Coordinate the room.' },
          { name: 'scout', persona: 'Search.' },
        ],
      }),
    })
    assert.equal(imported.body.ok, true, JSON.stringify(imported.body))

    const bound = await call(routes.get('/api/teamkit/bot'), {
      room: 'cli-room',
      bot: 'chief',
      label: 'Conductor',
      persona: 'Coordinate the room.',
      agent: 'cli',
      cli: {
        preset: 'cli-test',
        command: process.execPath,
        args: [FIXTURE],
        cwd: '',
        env: [],
      },
    })
    assert.equal(bound.body.ok, true, JSON.stringify(bound.body))
    assert.equal(bound.body.bot.agent, 'cli')
    assert.equal(bound.body.bot.cli.command, process.execPath)

    const sent = await call(routes.get('/api/teamkit/send'), {
      room: 'cli-room',
      bot: 'chief',
      message: 'report status',
    })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    const first = (sent.body.results || [])[0] || {}
    assert.match(first.text, /CLI-ECHO:/)
    assert.match(first.text, /report status/)

    // The next turn starts a fresh CLI process, so continuity comes from the
    // compacted memory block re-injected into the prompt rather than a session.
    const again = await call(routes.get('/api/teamkit/send'), {
      room: 'cli-room',
      bot: 'chief',
      message: 'continue from the previous report',
    })
    assert.equal(again.body.ok, true, JSON.stringify(again.body))
    const secondText = ((again.body.results || [])[0] || {}).text || ''
    assert.match(secondText, /LONG-TERM MEMORY/)
    assert.match(secondText, /report status/)

    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
    const reply = events.find((e) => e.kind === 'reply' && e.detail.bot === 'chief')
    assert.ok(reply, JSON.stringify(events))
    assert.equal(reply.detail.agent, 'cli')
    assert.match(reply.detail.text, /CLI-ECHO:/)
    assert.equal(events.some((e) => e.detail && e.detail.childId), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})