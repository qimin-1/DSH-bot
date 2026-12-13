import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'
import { treeMemberOf, handoffTargets } from '../lib/turn-guard.js'

/**
 * A bot acting on its room from inside its own turn. Two defects in one live
 * room stood the room still for an hour:
 *
 *   - the lead forwarded an operator's "@everyone …" to two members and the
 *     mention in the text overrode the teammates it had named, so every
 *     member, the lead included, answered the same message again;
 *   - a delivery watchdog had dropped that lead's live turn registration, so
 *     its `send` was treated as the operator's: it waited inside its own turn
 *     for a chain that was itself waiting for that turn.
 */

const FOUR = JSON.stringify({
  name: 'squad',
  bots: [
    { name: 'chief', persona: 'Coordinate.' },
    { name: 'a1', persona: 'One.' },
    { name: 'a2', persona: 'Two.' },
    { name: 'a3', persona: 'Three.' },
  ],
})

/**
 * Fake DSH host. `onLive` runs once inside the bot's own turn, with the tool
 * registry a real child would reach. `namesOf` is the host's answer to "is
 * this session a tree member"; leave it out for a host without that method.
 */
function host(dataDir, { onLive, namesOf } = {}) {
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
                // One macrotask later the host has registered the live turn.
                await new Promise((resolve) => setTimeout(resolve, 0))
                if (onLive) await onLive({ childId, tools })
                return { text: 'ok' }
              })(),
            }
          },
          async sendMessage() { return { ok: true } },
          ...(namesOf ? { namesOf } : {}),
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
const get = (routes, p) => routes.get(String(p).split('?')[0]).fetch(new Request('http://local' + p)).then((r) => r.json())
const events = (dir) => fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
  .split('\n').filter(Boolean).map((line) => JSON.parse(line))

/** Resolve to the settled value, or to `'HUNG'` when nothing settles in time. */
const within = (promise, ms = 2500) => Promise.race([
  promise,
  new Promise((resolve) => setTimeout(() => resolve('HUNG'), ms).unref()),
])

/** Wait until `probe()` yields something (a detached send starts its turn late). */
async function until(probe, ms = 3000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const value = probe()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return probe()
}

/** The rooms an operator made; the reserved supervisor room is always there. */
const operatorRooms = (listed) => listed.rooms.filter((room) => !room.super).map((room) => room.name).sort()

test('treeMemberOf: a root is not a member, a descendant is, with or without the host method', () => {
  const root = { session: { id: 'root', header: { origin: 'user' } } }
  const child = { session: { id: 'c-1', header: { origin: 'subagent' } } }
  // The host answers `{ self: 'lead' }` for a root and adds the creator for a
  // descendant.
  assert.equal(treeMemberOf({ namesOf: () => ({ self: 'lead' }) }, root), false)
  assert.equal(treeMemberOf({ namesOf: () => ({ self: 'chief-2', parent: 'lead' }) }, child), true)
  // A descendant whose runtime owner is gone: the method refuses, the header
  // still says subagent.
  const refusing = { namesOf: () => { throw new Error('agent has no active runtime owner') } }
  assert.equal(treeMemberOf(refusing, child), true)
  assert.equal(treeMemberOf(refusing, root), false)
  // A host without the method, and callers that are not agents at all.
  assert.equal(treeMemberOf({}, child), true)
  assert.equal(treeMemberOf({}, root), false)
  assert.equal(treeMemberOf(null, null), false)
  assert.equal(treeMemberOf(null, { session: { id: 'x' } }), false)
})

test('handoffTargets: the named teammate routes, never the text and never the caller', () => {
  // The live case: `bot` names a2 while the forwarded text says @everyone.
  assert.deepEqual(handoffTargets({ bot: 'a2', mentioned: ['a2'], self: 'chief' }), ['a2'])
  assert.deepEqual(handoffTargets({ bot: 'a4', mentioned: ['a1', 'a2', 'a3', 'a4', 'chief'], self: 'chief' }), ['a4'])
  // Several teammates in one call; blanks and duplicates collapse.
  assert.deepEqual(handoffTargets({ bot: ' a2, a3，a2 ', mentioned: [], self: 'chief' }), ['a2', 'a3'])
  // Without `bot`, a teammate named in the text still counts.
  assert.deepEqual(handoffTargets({ bot: '', mentioned: ['qa'], self: 'backend' }), ['qa'])
  // @everyone alone hands to nobody, and nobody hands to itself.
  assert.deepEqual(handoffTargets({ bot: '', mentioned: [], self: 'chief' }), [])
  assert.deepEqual(handoffTargets({ bot: 'chief', mentioned: [], self: 'chief' }), [])
  assert.deepEqual(handoffTargets(), [])
})

test('a bot handoff reaches only the teammate it names, whatever the text says', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-handoff-'))
  try {
    let asked = null
    const { routes } = host(dir, {
      onLive: ({ childId, tools }) => {
        asked = tools.get('teamkit').execute({
          action: 'send', bot: 'a2', message: '@everyone 各用一句话说明你负责什么',
        }, { agent: { session: { id: childId } } })
      },
    })
    const made = await post(routes, '/api/teamkit/import', { template: FOUR })
    assert.equal(made.ok, true, JSON.stringify(made))
    const sent = await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'chief', message: 'go', detached: true })
    assert.equal(sent.ok, true, JSON.stringify(sent))
    const result = await within(await until(() => asked))
    assert.notEqual(result, 'HUNG', 'the handoff returned inside the turn')
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(result.deferred, true)
    assert.deepEqual(result.bots, ['a2'], 'the named teammate only')
    const started = events(dir).filter((e) => e.kind === 'chain-start')
    assert.equal(started.length, 1, 'the handoff continued the chain: ' + JSON.stringify(started.map((e) => e.detail)))
    const work = await get(routes, '/api/teamkit/work?room=squad')
    const handed = (work.work || []).map((row) => row.bot).filter((bot) => bot !== 'chief')
    assert.deepEqual([...new Set(handed)], ['a2'], JSON.stringify(handed))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a bot cannot turn @everyone in its text into a broadcast', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-handoff-every-'))
  try {
    let asked = null
    const { routes } = host(dir, {
      onLive: ({ childId, tools }) => {
        asked = tools.get('teamkit').execute({
          action: 'send', message: '@everyone 各用一句话说明你负责什么',
        }, { agent: { session: { id: childId } } })
      },
    })
    await post(routes, '/api/teamkit/import', { template: FOUR })
    await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'chief', message: 'go', detached: true })
    const result = await within(await until(() => asked))
    assert.notEqual(result, 'HUNG')
    assert.equal(result.ok, false, JSON.stringify(result))
    assert.match(result.error, /bot 指定队友/)
    assert.equal(events(dir).filter((e) => e.kind === 'chain-start').length, 1, 'no second chain')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a bot whose turn lost its registration cannot act on the room, and never waits inline', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-handoff-stray-'))
  try {
    // The host knows the caller is a member of the room's tree; the plugin's
    // own live turn map does not (the registration was dropped under it).
    const { tools, routes } = host(dir, { namesOf: () => ({ self: 'chief-1', parent: 'lead' }) })
    await post(routes, '/api/teamkit/import', { template: FOUR })
    const afterImport = events(dir).length
    const stray = { agent: { session: { id: 'child-orphaned-chief' } } }
    const tool = tools.get('teamkit')
    const sent = await within(tool.execute({ action: 'send', bot: 'a2', message: 'please look' }, stray))
    assert.notEqual(sent, 'HUNG', 'a bot caller must never wait for a chain inside its turn')
    assert.equal(sent.ok, false, JSON.stringify(sent))
    assert.equal(sent.unregistered, true)
    // The operator-only actions stay closed to it as well.
    const imported = await within(tool.execute({ action: 'import', template: JSON.stringify({ name: 'planted', bots: [{ name: 'x', persona: 'p' }] }) }, stray))
    assert.equal(imported.ok, false, JSON.stringify(imported))
    const removed = await within(tool.execute({ action: 'remove', room: 'squad', confirm: true }, stray))
    assert.equal(removed.ok, false, JSON.stringify(removed))
    assert.deepEqual(operatorRooms(await get(routes, '/api/teamkit/rooms?includeSuper=1')), ['squad'], 'no room was planted or removed')
    assert.equal(events(dir).slice(afterImport).filter((e) => e.kind === 'import' || e.kind === 'remove').length, 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a registered bot turn keeps its tools, and a caller outside any room tree is unchanged', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-handoff-keep-'))
  try {
    const asked = []
    // The host names the tree root `lead`; only a descendant has a creator.
    const { tools, routes } = host(dir, {
      namesOf: (agent) => (String(agent.session.id) === 'root-session'
        ? { self: 'lead' }
        : { self: 'a1-1', parent: 'lead' }),
      onLive: ({ childId, tools: live }) => {
        asked.push(live.get('teamkit').execute({ action: 'list' }, { agent: { session: { id: childId } } }))
      },
    })
    await post(routes, '/api/teamkit/import', { template: FOUR })
    await post(routes, '/api/teamkit/send', { room: 'squad', bot: 'a1', message: 'go', detached: true })
    const listed = await within(await until(() => asked[0]))
    assert.equal(listed.ok, true, 'a registered turn still reads its room: ' + JSON.stringify(listed))
    // The host's own conversation is the root of no room tree: the tool still
    // works for it as before, request and response.
    const tool = tools.get('teamkit')
    const root = { agent: { session: { id: 'root-session' } } }
    const fromRoot = await within(tool.execute({ action: 'list' }, root))
    assert.equal(fromRoot.ok, true, JSON.stringify(fromRoot))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
