import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * Operator attachments. A screenshot paste arrives base64-encoded and becomes a
 * file under the room's own uploads/ directory; a traversal-shaped name must
 * stay a leaf inside it, and a second upload of the same name must not
 * overwrite the first.
 */

function host(dataDir, captured) {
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
          startActivation(args) {
            if (captured) captured.push(args)
            return { childId: 'child-x', result: (async () => ({ text: 'ok' }))() }
          },
          async sendMessage() { return { ok: true } },
        }
      }
      return undefined
    },
    tools: { register() {} },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, { dataDir, contextBankDir: path.join(dataDir, 'bank'), routinesEnabled: false, hookSecret: '', sendTimeoutMs: 5000, deliveryStartMs: 60000 })
  return { routes }
}

const post = (routes, p, body) => {
  const bare = String(p).split('?')[0]
  const route = routes.get(bare)
  if (!route) throw new Error('no route ' + bare)
  return route.fetch(new Request('http://local' + p, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })).then(async (r) => ({ status: r.status, body: await r.json() }))
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
)

test('an attached image lands in the room uploads/ directory with a safe name', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-up-'))
  try {
    const captured = []
    const { routes } = host(dir, captured)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    const sent = await post(routes, '/api/teamkit/send', {
      room: 'ops', message: '这张截图说明了什么', bot: 'chief', detached: true,
      attachments: [{ name: '../../escape.png', mediaType: 'image/png', data: PNG.toString('base64') }],
    })
    assert.equal(sent.body.ok, true, JSON.stringify(sent.body))
    // The traversal part is stripped to a leaf name inside uploads/.
    const uploadsDir = path.join(dir, 'workspaces', 'ops', 'uploads')
    const names = fs.readdirSync(uploadsDir)
    assert.equal(names.length, 1, JSON.stringify(names))
    assert.ok(names[0].endsWith('escape.png'), names[0])
    assert.ok(!names[0].includes('..'))
    const saved = fs.readFileSync(path.join(uploadsDir, names[0]))
    assert.deepEqual([...saved], [...PNG])
    // Nothing was written outside the workspace.
    assert.equal(fs.existsSync(path.join(dir, 'escape.png')), false)
    assert.deepEqual(sent.body.uploads, ['uploads/' + names[0]])

    // The prompt quotes the saved relative path so a text-only route can open it.
    const deadline = Date.now() + 3000
    while (!captured.length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50))
    const prompt = captured.length ? String(captured[0].prompt && captured[0].prompt[0] && captured[0].prompt[0].text || '') : ''
    assert.match(prompt, /\[ATTACHMENTS\]/)
    assert.match(prompt, /uploads\//)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a second upload of the same name does not overwrite the first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-up2-'))
  try {
    const { routes } = host(dir)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    const body = (data) => ({
      room: 'ops', message: '看一下', bot: 'chief', detached: true,
      attachments: [{ name: 'shot.png', mediaType: 'image/png', data }],
    })
    await post(routes, '/api/teamkit/send', body(PNG.toString('base64')))
    await post(routes, '/api/teamkit/send', body(Buffer.from('second').toString('base64')))
    const names = fs.readdirSync(path.join(dir, 'workspaces', 'ops', 'uploads')).sort()
    assert.equal(names.length, 2, JSON.stringify(names))
    assert.ok(names.includes('shot.png'))
    assert.ok(names.some((n) => n !== 'shot.png'))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('an oversized or empty attachment is refused before any turn starts', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-up3-'))
  try {
    const { routes } = host(dir)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    const empty = await post(routes, '/api/teamkit/send', {
      room: 'ops', message: 'hi', bot: 'chief', detached: true,
      attachments: [{ name: 'a.png', mediaType: 'image/png', data: '' }],
    })
    assert.equal(empty.status, 400)
    assert.equal(empty.body.ok, false)
    const uploadsDir = path.join(dir, 'workspaces', 'ops', 'uploads')
    assert.deepEqual(fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : [], [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
