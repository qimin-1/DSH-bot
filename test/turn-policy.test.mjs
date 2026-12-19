import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { apply } from '../lib/index.js'
import { turnPolicyBlock, readOnlyTeamkitActions } from '../lib/delegation.js'

/**
 * Round 0.66.1 — the machine-readable turn action policy. The reviewers'
 * feedback (2026-12-19) was that a bot learned its read-only bounds only by
 * hitting a refusal mid-turn; the prompt now states them up front, built from
 * the same constants the guard enforces.
 */

const tmp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix))
const clean = (dir) => fs.rmSync(dir, { recursive: true, force: true })
async function until(check, label, ms = 4000) {
  const end = Date.now() + ms
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > end) throw new Error('timed out waiting for ' + label)
    await sleep(20)
  }
}

/* ------------------------------- the block ------------------------------- */

test('the supervisor policy names the only mounted tool', () => {
  const block = turnPolicyBlock({ supervisor: true })
  assert.match(block, /^\[TURN ACTION POLICY — machine-readable, host-enforced\]/)
  assert.match(block, /allowed_tools: supervisor \(the only mounted tool/)
  assert.match(block, /forbidden: executing tasks yourself/)
})

test('the read-only policy lists tools, teamkit actions and the forbidden set', () => {
  const block = turnPolicyBlock({ readOnly: true })
  assert.match(block, /allowed_tools: read, glob, grep, ls, teamkit/)
  assert.match(block, new RegExp('teamkit_actions: ' + readOnlyTeamkitActions.join(', ')))
  assert.match(block, /forbidden: running commands, writing files, dispatching work, re-running the task under review/)
  assert.doesNotMatch(block, /context_bank/, 'plain read-only keeps the archive')
})

test('an isolated job composes with read-only and stands alone', () => {
  const both = turnPolicyBlock({ readOnly: true, isolated: true })
  assert.match(both, /context_bank: unavailable \(isolated job\)/)
  assert.match(both, /forbidden: running commands/)
  const alone = turnPolicyBlock({ isolated: true })
  assert.equal(alone, '[TURN ACTION POLICY — machine-readable, host-enforced]\ncontext_bank: unavailable (isolated job)')
})

test('a normal execute turn states no policy block', () => {
  assert.equal(turnPolicyBlock({}), '')
  assert.equal(turnPolicyBlock({ supervisor: false, readOnly: false, isolated: false }), '')
})

/* --------------------------- the real turn flow --------------------------- */

function host(dataDir, { hold } = {}) {
  const routes = new Map()
  const tools = new Map()
  const listeners = new Map()
  const rootAgent = { session: { id: 'root-session' }, options: { provider: 'vendor', model: 'm' } }
  const fire = (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) }
  const specs = []
  const finish = (id, text) => {
    fire('session/event', { id }, { type: 'turn/start', data: {} })
    fire('session/event', { id }, {
      type: 'assistant/message',
      data: { message: { role: 'assistant', content: [{ type: 'text', text }] } },
    })
    fire('agent/turn-stopping', { agent: { session: { id } } })
    fire('session/event', { id }, { type: 'turn/end', data: {} })
  }
  const ctx = {
    effect(fn) { const d = fn(); return () => { if (typeof d === 'function') d() } },
    on(name, fn) {
      const list = listeners.get(name) || []
      list.push(fn)
      listeners.set(name, list)
      return () => listeners.set(name, (listeners.get(name) || []).filter((item) => item !== fn))
    },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }), list: async () => [] }
      if (name === 'subagents') {
        return {
          startActivation(spec) {
            specs.push(spec)
            const held = hold ? hold(spec) : undefined
            const result = held
              ? held.then(() => ({ text: 'ok ' + spec.name }))
              : (async () => { await sleep(5); finish(spec.childId, 'ok ' + spec.name); return { text: 'ok ' + spec.name } })()
            return { childId: spec.childId, result }
          },
          async sendMessage() { return { ok: true } },
        }
      }
      return undefined
    },
    tools: { register(tool) { tools.set(tool.name, tool) }, guard() { return () => {} } },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, {
    dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled: false,
    hookSecret: '', sendTimeoutMs: 20000, deliveryStartMs: 60000,
  })
  return { tools, routes, specs }
}

const call = (route, p, init) => route.fetch(new Request('http://local' + p, init))
const post = (routes, p, body) => call(routes.get(p), p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}).then(async (r) => ({ status: r.status, body: await r.json() }))
const get = (routes, p) => call(routes.get(String(p).split('?')[0]), p).then(async (r) => ({ status: r.status, body: await r.json() }))

const promptText = (spec) => String(spec?.prompt?.[0]?.text || '')

/** Hold the supervisor's own turn open so its child stays bound for tool calls. */
async function bindSupervisor(routes) {
  const sent = await post(routes, '/api/teamkit/send', { room: 'supervisor', message: '在吗', detached: true })
  assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
  const bot = await until(async () => {
    const r = await get(routes, '/api/teamkit/rooms?includeSuper=1')
    const room = r.body.rooms.find((x) => x.super === true)
    return room && room.bots[0].childId ? room.bots[0] : null
  }, 'the supervisor child to be bound')
  return bot
}

test('a delegated reviewer receives the policy block; the executor and supervisor each get their own', async () => {
  const dir = tmp('tk-policy-')
  const held = { release: null }
  try {
    const { tools, routes, specs } = host(dir, {
      hold: (spec) => (String(spec.name).startsWith('atlas') ? new Promise((resolve) => { held.release = resolve }) : undefined),
    })
    const bot = await bindSupervisor(routes)

    const supervisor = tools.get('supervisor')
    const plan = {
      action: 'delegate', title: '只读复核演示', goal: '输出一份可复查的结论',
      prompt: '整理结论并交核验员复核',
      bots: [{ label: '执行员', persona: '你负责调研并整理数据，输出可复查的结论与证据，不编造。', access: 'execute' },
        { label: '核验员', persona: '你负责核对结论与证据是否一致，只提出会阻塞交付的问题，不重做调研。', access: 'review' }],
    }
    const made = await supervisor.execute(plan, { agent: { session: { id: bot.childId } } })
    assert.equal(made.ok, true, JSON.stringify(made))

    // Wait for both specialist activations, then inspect the prompts they ran with.
    await until(() => specs.some((s) => String(s.name).includes('expert-1')) && specs.some((s) => String(s.name).includes('expert-2')),
      'both specialists to activate')
    const executor = specs.find((s) => String(s.name).includes('expert-1'))
    const reviewer = specs.find((s) => String(s.name).includes('expert-2'))
    const chief = specs.find((s) => String(s.name).startsWith('atlas'))

    const exPrompt = promptText(executor)
    const rvPrompt = promptText(reviewer)
    assert.match(rvPrompt, /\[TURN ACTION POLICY — machine-readable, host-enforced\]/,
      'the reviewer must see the policy before acting, not after a refusal')
    assert.match(rvPrompt, /allowed_tools: read, glob, grep, ls, teamkit/)
    assert.match(rvPrompt, new RegExp('teamkit_actions: ' + readOnlyTeamkitActions.join(', ')))
    assert.match(rvPrompt, /forbidden: running commands, writing files, dispatching work, re-running the task under review/)
    // The executor is not read-only (no forbidden line), but a delegated room
    // is an isolated job: its block states the archive boundary, and the
    // normal-capabilities block still carries the rest.
    assert.doesNotMatch(exPrompt, /forbidden: running commands/)
    assert.match(exPrompt, /context_bank: unavailable \(isolated job\)/)
    assert.match(exPrompt, /实际能力/)
    // The supervisor's own prompt states its single-tool policy.
    assert.match(promptText(chief), /allowed_tools: supervisor \(the only mounted tool/)
  } finally {
    held.release?.()
    clean(dir)
  }
})

test('the read-only teamkit whitelist stays one shared list', async () => {
  // Drift guard: the refusal message, the tool whitelist and the prompt block
  // all quote readOnlyTeamkitActions; the block must name every entry.
  const dir = tmp('tk-policy-msg-')
  const held = { release: null }
  try {
    const { tools, routes, specs } = host(dir, {
      hold: (spec) => (String(spec.name).startsWith('atlas') ? new Promise((resolve) => { held.release = resolve }) : undefined),
    })
    const bot = await bindSupervisor(routes)
    const supervisor = tools.get('supervisor')
    const made = await supervisor.execute({
      action: 'delegate', title: '复核边界', goal: '结论可复查',
      prompt: '整理结论并复核',
      bots: [{ label: '执行员', persona: '你负责调研并整理数据，输出可复查的结论与证据，不编造。', access: 'execute' },
        { label: '核验员', persona: '你负责核对结论与证据是否一致，只提出会阻塞交付的问题，不重做调研。', access: 'review' }],
    }, { agent: { session: { id: bot.childId } } })
    assert.equal(made.ok, true, JSON.stringify(made))
    await until(() => specs.some((s) => String(s.name).includes('expert-2')), 'the reviewer to activate')
    const block = turnPolicyBlock({ readOnly: true })
    for (const action of readOnlyTeamkitActions) {
      assert.ok(block.includes(action), 'the block names ' + action)
    }
  } finally {
    held.release?.()
    clean(dir)
  }
})
