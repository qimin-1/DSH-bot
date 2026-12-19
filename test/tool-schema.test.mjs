import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * What a tool registers is the whole of what a model can call. A handler
 * branch whose action is missing from the enum is unreachable, and an action
 * the description never names is one the model cannot know when to use. A live
 * bot answered "teamkit 没有 request-approval 这个动作" for exactly that reason:
 * the branch existed, the enum and the description did not. These checks read
 * the registered tool object, never source text, except where the question is
 * itself about the source (a branch the registration forgot).
 */

function host(dataDir, { onLive } = {}) {
  const tools = new Map()
  const routes = new Map()
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  const ctx = {
    effect(fn) { fn() },
    on() { return () => {} },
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
                // One macrotask later the host has registered the live-work row
                // that authorizes a bot to act on its own room.
                await new Promise((resolve) => setTimeout(resolve, 0))
                if (onLive) await onLive({ childId, tools })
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
})).then((r) => r.json())
// The route map is keyed by the bare path; the query belongs to the URL only.
const get = (routes, p) => routes.get(String(p).split('?')[0]).fetch(new Request('http://local' + p)).then((r) => r.json())

const TOOLS = ['teamkit', 'supervisor', 'context_bank']

for (const name of TOOLS) {
  test(name + ': every offered action is named in the description', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-schema-'))
    try {
      const { tools } = host(dir)
      const tool = tools.get(name)
      assert.ok(tool, name + ' is registered')
      const offered = tool.parameters.properties.action.enum
      assert.ok(Array.isArray(offered) && offered.length > 0, 'the action list is an enum')
      assert.deepEqual(offered.filter((action) => !String(tool.description).includes(action)), [])
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
}

test('teamkit: every offered action reaches a handler from a live bot turn', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-schema-live-'))
  try {
    let reached = null
    const { tools, routes } = host(dir, {
      onLive: async ({ childId, tools: live }) => {
        const tool = live.get('teamkit')
        reached = {}
        // No arguments on purpose: each action must then stop on its own
        // validation, or succeed as a read. Nothing here may mutate the room.
        for (const action of tool.parameters.properties.action.enum) {
          reached[action] = await tool.execute({ action }, { agent: { session: { id: childId } } })
        }
      },
    })
    const made = await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    assert.equal(made.ok, true, JSON.stringify(made))
    const sent = await post(routes, '/api/teamkit/send', { room: 'ops', bot: 'chief', message: 'hello' })
    assert.equal(sent.ok, true, JSON.stringify(sent))
    assert.ok(reached, 'the live turn ran')
    const offered = Object.keys(reached)
    assert.ok(offered.length >= 15, 'the whole enum was exercised, got ' + offered.length)
    for (const action of offered) {
      const result = reached[action]
      assert.ok(result && typeof result === 'object', action + ' answered with an object')
      assert.equal(typeof result.ok, 'boolean', action + ' answered with ok')
      assert.doesNotMatch(String(result.error || ''), /unknown action/, action + ' fell through the dispatcher')
    }
    // Approval is the one action that must wait for the operator, and with no
    // title it must stop before any card exists.
    assert.equal(reached['request-approval'].error, 'title required')
    assert.equal((await get(routes, '/api/teamkit/approvals?room=ops')).pending.length, 0)
    const rooms = (await get(routes, '/api/teamkit/rooms')).rooms.map((room) => room.name)
    assert.deepEqual(rooms, ['ops'], 'no argument-less call removed or added a room')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('no handler branch exists for an action the enum does not offer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-schema-branches-'))
  try {
    const { tools } = host(dir)
    const here = (file) => fs.readFileSync(new URL('../lib/' + file, import.meta.url), 'utf8')
    // Each tool's registration block: from its own register call to the next.
    // A tool may be wrapped (`losslessTool(`) on its way into the registry.
    const hostSource = here('index.js')
    const marks = [...hostSource.matchAll(/ctx\.tools\.register\((?:losslessTool\()?\{/g)].map((m) => m.index)
    const blockOf = (name) => {
      const at = hostSource.indexOf("name: '" + name + "'")
      const start = marks.filter((mark) => mark < at).pop()
      const end = marks.find((mark) => mark > at) ?? hostSource.length
      return hostSource.slice(start, end)
    }
    const sources = {
      teamkit: blockOf('teamkit'),
      supervisor: blockOf('supervisor'),
      context_bank: here('context-bank.js'),
    }
    const patterns = {
      teamkit: /a\.action === '([a-z-]+)'/g,
      supervisor: /a\.action === '([a-z-]+)'/g,
      context_bank: /action === '([a-z-]+)'/g,
    }
    for (const name of TOOLS) {
      const offered = new Set(tools.get(name).parameters.properties.action.enum)
      const branches = new Set([...sources[name].matchAll(patterns[name])].map((m) => m[1]))
      // A floor, so that renaming the argument cannot turn this into a test
      // that compares an empty list and passes.
      assert.ok(branches.size >= offered.size - 1, name + ': found ' + branches.size + ' branches')
      assert.deepEqual([...branches].filter((action) => !offered.has(action)), [], name + ' has an unreachable branch')
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
