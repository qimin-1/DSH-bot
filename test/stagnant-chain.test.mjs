import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * A turn counter cannot tell progress from repetition. This host makes the
 * chief delegate the identical task on every turn and the member answer with
 * the identical sentence, which is the loop a real room falls into when a
 * chief keeps re-dispatching on an unchanged receipt.
 */
function host(dataDir) {
  const tools = new Map()
  const routes = new Map()
  const listeners = new Map()
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  let activations = 0
  const delegate = (id) => tools.get('teamkit').execute(
    { action: 'send', room: 'r1', bot: 'scout', message: '处理这个任务' },
    { agent: { session: { id } } },
  ).catch(() => {})
  const ctx = {
    effect(fn) { fn() },
    on(name, fn) {
      const list = listeners.get(name) || []
      list.push(fn)
      listeners.set(name, list)
      return () => listeners.set(name, (listeners.get(name) || []).filter((item) => item !== fn))
    },
    get(name) {
      if (name === 'llm') {
        return { listProviders: () => [{ id: 'vendor' }], async listModels() { return [{ id: 'm' }] } }
      }
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'agentTeams') return { setEnabled: async () => {}, listTasks: () => [], createTask: async () => ({ id: 't' }) }
      if (name === 'subagents') {
        return {
          startActivation({ name }) {
            activations += 1
            const childId = 'c-' + name + '-' + activations
            return {
              childId,
              result: (async () => {
                // Real DSH registers the session before a model can call a tool.
                await new Promise((resolve) => setTimeout(resolve, 0))
                if (String(name).startsWith('chief')) await delegate(childId)
                return { text: '没有新的进展。' }
              })(),
            }
          },
          async sendMessage(agent, id) {
            await new Promise((resolve) => setTimeout(resolve, 10))
            // A resumed chief delegates again with the identical task.
            if (String(id).includes('chief')) await delegate(id)
            fire('session/event', { id }, { type: 'assistant/message', data: { message: { text: '没有新的进展。' } } })
            fire('session/event', { id }, { type: 'turn/end', data: { reason: { kind: 'stop' } } })
            fire('agent/turn-stopping', { agent: { session: { id } } })
            return { ok: true }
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
    stagnationLimit: 3,
  })
  return { routes }
}

test('a chain that repeats the same request and result is stopped instead of burning its budget', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stagnant-'))
  try {
    const { routes } = host(dir)
    const post = (p, body) => routes.get(p).fetch(new Request('http://local' + p, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })).then((r) => r.json())
    const imported = await post('/api/teamkit/import', {
      template: JSON.stringify({
        name: 'r1',
        bots: [{ name: 'chief', persona: 'Lead.' }, { name: 'scout', persona: 'Research.' }],
      }),
    })
    assert.equal(imported.ok, true, JSON.stringify(imported))
    await post('/api/teamkit/send', { room: 'r1', bot: 'chief', message: '调查这个问题' })
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
      .trim().split('\n').map((line) => JSON.parse(line))
    const stagnant = events.filter((event) => event.kind === 'chain-stagnant')
    assert.equal(stagnant.length, 1, 'the loop is reported exactly once')
    assert.equal(stagnant[0].detail.bot, 'scout')
    assert.equal(stagnant[0].detail.repeats, 3)
    // The guard ends the chain: no turn runs after the report.
    const reportedAt = stagnant[0].ts
    const later = events.filter((event) => event.ts > reportedAt && ['reply', 'send', 'dispatch'].includes(event.kind))
    assert.deepEqual(later, [], 'nothing is dispatched after the chain is called stagnant')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
