import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

function host(dataDir, onTurn) {
  const tools = new Map()
  const routes = new Map()
  const rootAgent = {
    session: { id: 'root-session' },
    options: { provider: 'test', model: 'mock' },
  }
  const ctx = {
    effect(fn) { fn() },
    on() { return () => {} },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'agentTeams') return { setEnabled: async () => {} }
      if (name === 'subagents') {
        return {
          startActivation({ name }) {
            const childId = 'child-' + name
            return {
              childId,
              result: (async () => {
                await new Promise((resolve) => setImmediate(resolve))
                const toolResult = await onTurn({ session: { id: childId } }, tools)
                return { text: typeof toolResult === 'string' ? toolResult : JSON.stringify(toolResult) }
              })(),
            }
          },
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
  return { tools, routes }
}

async function call(route, body) {
  const request = new Request('http://local' + route.path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

test('live chief turns are hard-bound to their room and cannot use supervisor', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-isolation-'))
  let probe
  const { tools, routes } = host(dir, async (agent, registry) => {
    probe = await registry.get('teamkit').execute({
      action: 'send', room: 'research-lab', bot: 'chief', message: 'cross-room probe',
    }, { agent, signal: AbortSignal.timeout(1000) })
    const deniedSuper = await registry.get('supervisor').execute({ action: 'rooms' }, { agent })
    return { probe, deniedSuper }
  })
  try {
    for (const name of ['eng-squad', 'research-lab']) {
      const r = await tools.get('teamkit').execute({
        action: 'import',
        template: JSON.stringify({ name, lead: 'chief', bots: [{ name: 'chief', persona: 'Coordinate this room.' }] }),
      })
      assert.equal(r.ok, true)
    }
    const sent = await call(routes.get('/api/teamkit/send'), {
      room: 'eng-squad', bot: 'chief', message: 'start a controlled turn',
    })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    assert.equal(probe.ok, false)
    assert.equal(probe.crossRoom, true)
    assert.match(probe.error, /eng-squad/)
    const parsed = JSON.parse(sent.body.results[0].text)
    assert.equal(parsed.deniedSuper.ok, false)
    assert.match(parsed.deniedSuper.error, /只有全局唯一的总 Bot/)
    // No cross-room message reached the other room's event log.
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
    const foreign = events.split('\n').filter(Boolean).map((l) => JSON.parse(l))
      .filter((e) => e.room === 'research-lab' && e.kind === 'send')
    assert.equal(foreign.length, 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('operator imports stay available and the supervisor room rejects writes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-super-route-'))
  const { tools, routes } = host(dir, async () => 'unused')
  try {
    const modelDelete = await tools.get('context_bank').execute({ action: 'fact-delete', id: 1, confirm: true })
    assert.equal(modelDelete.ok, false)
    assert.match(modelDelete.error, /只能由操作者删除/)
    const removed = await call(routes.get('/api/teamkit/remove'), { room: 'supervisor', confirm: true })
    assert.equal(removed.status, 400)
    assert.match(removed.body.error, /不能删除/)
    const changed = await call(routes.get('/api/teamkit/room'), { room: 'supervisor', title: '改写' })
    assert.equal(changed.status, 400)
    assert.match(changed.body.error, /只支持对话与只读查询/)
    const task = await call(routes.get('/api/teamkit/task'), { room: 'supervisor', subject: 'reserved write' })
    assert.equal(task.status, 400)
    const info = await routes.get('/api/teamkit/superbot').fetch(new Request('http://local/api/teamkit/superbot'))
    assert.equal(info.status, 200)
    assert.equal((await info.json()).bot.name, 'atlas')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
