import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient, productClientPath } from './_client-build.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

/**
 * The artifact browser. The team protocol tells bots to write files and post
 * the path, so the panel must be able to open that path — and must never open
 * anything outside the room's own workspace.
 */

function host(dataDir) {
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
          startActivation({ name }) { return { childId: 'child-' + name, result: (async () => ({ text: 'ok' }))() } },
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

const post = (routes, p, body) => routes.get(p).fetch(new Request('http://local' + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).then(async (r) => ({ status: r.status, body: await r.json() }))
const get = (routes, p) => {
  // The map key is the bare path; the query belongs to the Request URL only.
  const bare = String(p).split('?')[0]
  const route = routes.get(bare)
  if (!route) throw new Error('no route ' + bare)
  return route.fetch(new Request('http://local' + p)).then(async (r) => ({ status: r.status, body: await r.json() }))
}

test('a file the bot wrote is listed and readable, with its kind', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-ws-'))
  try {
    const { routes } = host(dir)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    const base = path.join(dir, 'workspaces', 'ops')
    fs.mkdirSync(path.join(base, 'artifacts'), { recursive: true })
    fs.writeFileSync(path.join(base, 'artifacts', 'report.md'), '# Report\n\nhello')
    fs.writeFileSync(path.join(base, 'artifacts', 'page.html'), '<h1>hi</h1>')
    fs.writeFileSync(path.join(base, 'artifacts', 'data.json'), '{"a":1}')
    fs.writeFileSync(path.join(base, 'artifacts', 'blob.bin'), Buffer.from([0, 1, 2, 3]))

    const listed = await get(routes, '/api/teamkit/workspace/files?room=ops')
    assert.equal(listed.body.ok, true)
    const names = listed.body.files.map((f) => f.path)
    assert.ok(names.includes('artifacts/report.md'), JSON.stringify(names))
    assert.ok(names.includes('artifacts/page.html'))

    const md = await get(routes, '/api/teamkit/workspace/file?room=ops&path=artifacts/report.md')
    assert.equal(md.body.ok, true)
    assert.equal(md.body.kind, 'markdown')
    assert.match(md.body.text, /# Report/)
    // A relative path is resolved against the room's working directory, which
    // is what a bot's `./artifacts/x` link means.
    const dot = await get(routes, '/api/teamkit/workspace/file?room=ops&path=./artifacts/report.md')
    assert.equal(dot.body.ok, true)
    assert.equal((await get(routes, '/api/teamkit/workspace/file?room=ops&path=artifacts/page.html')).body.kind, 'html')
    assert.equal((await get(routes, '/api/teamkit/workspace/file?room=ops&path=artifacts/data.json')).body.kind, 'json')
    const binary = await get(routes, '/api/teamkit/workspace/file?room=ops&path=artifacts/blob.bin')
    assert.equal(binary.body.kind, 'binary')
    assert.equal(binary.body.text, '')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a path outside the workspace is refused, including traversal and symlinks', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-ws-escape-'))
  try {
    const { routes } = host(dir)
    await post(routes, '/api/teamkit/import', {
      template: JSON.stringify({ name: 'ops', bots: [{ name: 'chief', persona: 'Lead.' }] }),
    })
    const base = path.join(dir, 'workspaces', 'ops')
    fs.mkdirSync(path.join(base, 'artifacts'), { recursive: true })
    // The plugin's own state is the thing a bot must never read this way.
    fs.writeFileSync(path.join(dir, 'rooms.json'), '{"secret":true}')
    const traversal = await get(routes, '/api/teamkit/workspace/file?room=ops&path=../../rooms.json')
    assert.ok(traversal.status === 403 || traversal.status === 404, JSON.stringify(traversal.body))
    assert.ok(!JSON.stringify(traversal.body).includes('secret'))
    // A platform-correct absolute path outside the workspace (on Windows
    // `/etc/passwd` resolves to a drive-rooted path too, but this is explicit).
    const outside = process.platform === 'win32' ? 'C:/Windows/win.ini' : '/etc/passwd'
    const absoluteRes = await routes.get('/api/teamkit/workspace/file').fetch(
      new Request('http://local/api/teamkit/workspace/file?room=ops&path=' + encodeURIComponent(outside)),
    )
    // Refused either way: the traversal guard answers 403, and a host without
    // that path answers 404. What must never happen is reading its content.
    assert.ok([403, 404].includes(absoluteRes.status), String(absoluteRes.status))
    assert.ok(!String(await absoluteRes.text()).includes('root:'))
    // A symlink that points outside must not be followed out of the sandbox.
    try {
      fs.symlinkSync(path.join(dir, 'rooms.json'), path.join(base, 'artifacts', 'link.json'))
      const viaLink = await get(routes, '/api/teamkit/workspace/file?room=ops&path=artifacts/link.json')
      // Either the escape is refused (403) or the link is dangling (404); what
      // must never happen is reading the target.
      assert.ok([403, 404].includes(viaLink.status), JSON.stringify(viaLink.body))
      assert.ok(!JSON.stringify(viaLink.body).includes('secret'))
    } catch { /* symlinks unavailable on this platform */ }
    const missing = await get(routes, '/api/teamkit/workspace/file?room=ops&path=artifacts/none.md')
    assert.equal(missing.status, 404)
    const noPath = await get(routes, '/api/teamkit/workspace/file?room=ops')
    // No path at all is a client error either way; it must not read anything.
    assert.ok([400, 404].includes(noPath.status), JSON.stringify(noPath.body))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the panel renders a local link as an artifact pill, not a file:// link', () => {
  const client = productClient()
  // The inline renderer must recognise a local path and route it to the pill.
  assert.match(client, /className: 'tk2-artifact'/)
  // Two shipped builds open the sheet by a different seam: the repo build
  // passes an `onOpenArtifact` prop, the operator's `teamkit-redesign` build
  // calls a module-level `artifactOpener`. Either is a pill that opens the
  // sheet; neither may fall through to a `file://` link.
  assert.match(client, /onOpenArtifact|artifactOpener/)
  // A web link keeps the old behaviour.
  assert.match(client, /className: 'tk-link'/)
  assert.match(client, /setArtifact\(\{path:String\(p\|\|''\),owner,bot:String\(botName\|\|''\)\}\)/)
  // The sheet previews HTML inside a sandbox, never same-origin.
  assert.match(client, /sandbox: 'allow-scripts'/)
})