import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * The approval gate, end to end: a bot asks inside its own live turn, the card
 * appears, and the operator's decision releases that same call. A policy
 * shortcut covers only read-only work inside the room's own workspace.
 */

function host(dataDir, { onLive } = {}) {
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
      if (name === 'subagents') {
        return {
          startActivation({ name }) {
            const childId = 'child-' + name
            return {
              childId,
              result: (async () => {
                // Wait one macrotask: the host registers the live-work row right
                // after startActivation returns, and that row is what authorizes
                // a bot to act on its own room (exactly like a real child, whose
                // tool call happens in a later step).
                if (onLive) {
                  await new Promise((resolve) => setTimeout(resolve, 0))
                  await onLive({ childId, tools, routes })
                }
                return { text: 'ok' }
              })(),
            }
          },
          async sendMessage() { return { ok: true } },
        }
      }
      return undefined
    },
    tools: { register(tool) { tools.set(tool.name, tool) } },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, { dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled: false, hookSecret: '', sendTimeoutMs: 20000, deliveryStartMs: 60000 })
  return { tools, routes }
}

const post = (routes, p, body) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))
const get = (routes, p) => {
  const [bare] = String(p).split('?')
  return routes.get(bare).fetch(new Request('http://local' + p)).then(async (r) => r.json())
}

async function importRoom(routes, name = 'ops') {
  const made = await post(routes, '/api/teamkit/import', {
    template: JSON.stringify({ name, bots: [{ name: 'chief', persona: 'Lead.' }] }),
  })
  assert.equal(made.body.ok, true, JSON.stringify(made.body))
}

/** Poll the pending list until one card appears, then hand it to `decide`. */
async function decideWhenListed(routes, decide) {
  for (let i = 0; i < 60; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 25))
    const listed = await get(routes, '/api/teamkit/approvals?room=ops')
    if (listed.pending && listed.pending.length) {
      const card = listed.pending[0]
      const decided = await decide(card)
      return { card, decided }
    }
  }
  throw new Error('the approval card never appeared')
}

test('a bot request blocks, then the operator decision releases the same call', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-approval-e2e-'))
  try {
    let asked = null
    let cardSeen = null
    const { routes } = host(dir, {
      onLive: async ({ childId, tools, routes: r }) => {
        asked = tools.get('teamkit').execute({
          action: 'request-approval',
          title: 'delete the build directory',
          detail: 'rm -rf build · impact: the next build is cold · rollback: rebuild',
          kind: 'command', command: 'rm -rf build',
        }, { agent: { session: { id: childId } } })
        cardSeen = await decideWhenListed(r, (card) => post(r, '/api/teamkit/approval', { id: card.id, decision: 'approve' }))
      },
    })
    await importRoom(routes)
    const sent = await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'clean up' })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    const result = await asked
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(result.approved, true)
    assert.equal(cardSeen.card.kind, 'bot-request')
    assert.match(cardSeen.card.detail, /rollback/)
    assert.equal((await get(routes, '/api/teamkit/approvals?room=ops')).pending.length, 0)
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line))
    assert.ok(events.some((e) => e.kind === 'approval-requested'))
    assert.ok(events.some((e) => e.kind === 'approval-decided' && e.detail.decision === 'approve'))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a denial stops the operation with a stated reason', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-approval-deny-'))
  try {
    let asked = null
    const { routes } = host(dir, {
      onLive: async ({ childId, tools, routes: r }) => {
        asked = tools.get('teamkit').execute({
          action: 'request-approval', title: 'publish the site',
          detail: 'deploy to production', kind: 'command', command: 'deploy.sh prod',
        }, { agent: { session: { id: childId } } })
        await decideWhenListed(r, (card) => post(r, '/api/teamkit/approval', { id: card.id, decision: 'deny', note: 'not today' }))
      },
    })
    await importRoom(routes)
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'ship' })
    const result = await asked
    assert.equal(result.ok, false)
    assert.equal(result.approved, false)
    assert.match(result.error, /拒绝/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('allow-session covers the next identical request without a card', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-approval-session-'))
  try {
    let second = null
    const { routes } = host(dir, {
      onLive: async ({ childId, tools, routes: r }) => {
        const exec = { agent: { session: { id: childId } } }
        const tool = tools.get('teamkit')
        const first = tool.execute({
          action: 'request-approval', title: 'run the migration', kind: 'command', command: 'migrate up',
        }, exec)
        await decideWhenListed(r, (card) => post(r, '/api/teamkit/approval', { id: card.id, decision: 'allow-session' }))
        const firstResult = await first
        assert.equal(firstResult.ok, true, JSON.stringify(firstResult))
        // Wait for the ledger to settle the decision before asking again.
        await new Promise((resolve) => setTimeout(resolve, 50))
        const pendingNow = await get(r, '/api/teamkit/approvals?room=ops')
        assert.equal(pendingNow.pending.length, 0, 'the first card was decided: ' + JSON.stringify(pendingNow))
        second = await tool.execute({
          action: 'request-approval', title: 'run the migration', kind: 'command', command: 'migrate up',
        }, exec)
      },
    })
    await importRoom(routes)
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'migrate' })
    assert.equal(second.ok, true, JSON.stringify(second))
    assert.equal((await get(routes, '/api/teamkit/approvals?room=ops')).pending.length, 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('read-only work inside the workspace needs no card', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-approval-auto-'))
  try {
    let auto = null
    let pendingDuring = null
    const { routes } = host(dir, {
      onLive: async ({ childId, tools, routes: r }) => {
        const workspace = path.join(dir, 'workspaces', 'ops')
        auto = await tools.get('teamkit').execute({
          action: 'request-approval', title: 'read the report',
          kind: 'read', path: path.join(workspace, 'artifacts', 'report.md'),
        }, { agent: { session: { id: childId } } })
        pendingDuring = (await get(r, '/api/teamkit/approvals?room=ops')).pending.length
      },
    })
    await importRoom(routes)
    await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'read it' })
    assert.equal(auto.ok, true, JSON.stringify(auto))
    assert.equal(auto.auto, true, 'the read-only policy answered it')
    assert.equal(pendingDuring, 0, 'no card was ever created')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
test('request-approval is part of the tool schema the model actually sees', async () => {
  // The branch existed while the enum did not, so a live bot reported
  // "teamkit 没有 request-approval 这个动作" and could never raise a card.
  // Assert on the tool object the host receives, not on source text.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-approval-schema-'))
  try {
    const { tools } = host(dir)
    const tool = tools.get('teamkit')
    assert.ok(tool, 'the teamkit tool is registered')
    const props = tool.parameters.properties
    assert.ok(Array.isArray(props.action.enum), 'the action list is an enum')
    assert.ok(props.action.enum.includes('request-approval'), 'request-approval must be an offered action')
    // The fields the branch reads must be declared too, or a strict schema drops them.
    for (const field of ['title', 'detail', 'kind', 'command', 'path']) {
      assert.ok(props[field], 'schema declares ' + field)
      assert.equal(props[field].type, 'string', field + ' is a string')
    }
    // A name in the enum the description never explains is one the model
    // cannot know when to use.
    assert.match(String(tool.description), /request-approval/, 'the description explains the action')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
