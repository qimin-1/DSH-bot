import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * The panel keys a row by `seq`. A content key (ts + kind + detail) cannot
 * identify a record: two real events written in the same millisecond with the
 * same shape would be collapsed into one row, so the transcript would lose an
 * event the operator needs.
 */
function host(dataDir) {
  const tools = new Map()
  const routes = new Map()
  const listeners = new Map()
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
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
      if (name === 'agentTeams') return { setEnabled: async () => {}, listTasks: () => [], createTask: async () => ({ id: 't' }) }
      if (name === 'subagents') {
        return {
          startActivation({ name }) {
            return { childId: 'child-' + name, result: (async () => ({ text: 'ok' }))() }
          },
          async sendMessage() { return { ok: true } },
        }
      }
      return undefined
    },
    tools: { register(tool) { tools.set(tool.name, tool) } },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, {
    dataDir,
    contextBankDir: path.join(dataDir, 'bank'),
    routinesEnabled: false,
    hookSecret: '',
    sendTimeoutMs: 5000, deliveryStartMs: 60000,
  })
  return { routes }
}

test('every logged event carries a distinct identity, even in the same millisecond', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-seq-'))
  try {
    const { routes } = host(dir)
    const post = (p, body) => routes.get(p).fetch(new Request('http://local' + p, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })).then((r) => r.json())
    await post('/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    // Two detached sends in one burst: several events share a millisecond.
    // Detached keeps the test from waiting on a fake child that never settles.
    await Promise.all([
      post('/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'one', detached: true }),
      post('/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'two', detached: true }),
    ])
    await new Promise((resolve) => setTimeout(resolve, 200))
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .trim().split('\n').map((line) => JSON.parse(line))
    assert.ok(events.length > 3, 'the burst logged several events')
    const seqs = events.map((event) => event.seq)
    assert.ok(seqs.every((seq) => Number.isInteger(seq) && seq > 0), 'every record has a seq')
    assert.equal(new Set(seqs).size, events.length, 'no two records share a seq')
    // Identity is per record, not per content: any two records that happen to
    // be indistinguishable by ts + kind + detail must still be distinguishable
    // by seq. This fixture does not force such a pair, so the property is
    // asserted conditionally on the records it actually produced.
    const byContent = new Map()
    for (const event of events) {
      const key = event.ts + '|' + event.kind + '|' + JSON.stringify(event.detail)
      const seen = byContent.get(key) || []
      seen.push(event.seq)
      byContent.set(key, seen)
    }
    for (const [key, ids] of byContent) {
      assert.equal(new Set(ids).size, ids.length, 'content-identical records keep distinct ids: ' + key)
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the panel keys a row by seq and falls back for older records', () => {
  const client = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  const start = client.indexOf('function eventKey(ev) {')
  assert.ok(start > 0, 'eventKey exists')
  const body = client.slice(start, start + 700)
  assert.match(body, /ev\.seq !== undefined && ev\.seq !== null/, 'seq is the identity')
  assert.match(body, /String\(ev && ev\.ts\)/, 'a content key remains for records without seq')
})

test('a restart continues the sequence instead of colliding with earlier records', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-seq-restart-'))
  try {
    // A log left by an earlier run, with seq already used.
    fs.writeFileSync(path.join(dir, 'events.jsonl'), [
      JSON.stringify({ ts: 1, seq: 7, kind: 'send', room: 'ops', detail: { bot: 'chief' } }),
      JSON.stringify({ ts: 2, seq: 8, kind: 'reply', room: 'ops', detail: { bot: 'chief' } }),
    ].join('\n') + '\n')
    const { routes } = host(dir)
    const post = (p, body) => routes.get(p).fetch(new Request('http://local' + p, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })).then((r) => r.json())
    await post('/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .trim().split('\n').map((line) => JSON.parse(line))
    const seqs = events.map((event) => event.seq)
    assert.equal(new Set(seqs).size, events.length, 'no collision with the earlier run')
    assert.ok(Math.min(...seqs.slice(2)) > 8, 'new records continue past the old maximum')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
