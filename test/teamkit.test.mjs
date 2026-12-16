import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseTemplate, parseYamlSubset, looksForbidden, validateRoom, MAX_ROOM_BOTS, MAX_INSTRUCTIONS_CHARS } from '../lib/template.js'
import { parseRoute, buildRoutePrompt, routeMessageText, ROUTE_FLOOR } from '../lib/router.js'
import { OverlapGate, cronMatches } from '../lib/trigger.js'
import { RoomStore } from '../lib/store.js'
import { activationName, messageError, botPrompt, normalizeQuote, MAX_MESSAGE_CHARS, describeTool, safeWorkText, safeWorkBody, toolExitFailed, routeLabel } from '../lib/index.js'
import { tailEvents, readTail, clampLimit, rotateIfLarge, pageEvents, allEvents } from '../lib/feed.js'
import { transcriptMarkdown, exportFileName, stamp } from '../lib/export.js'
import { BOT_CATALOG, BOT_CATEGORIES, roomTemplateFromBots } from '../lib/catalog.js'

const GOOD = `---
name: ops-room
lead: chief
bots:
  - name: chief
    label: 值班协调
    persona: You coordinate the room and delegate.
    model: deepseek-v4.1-flash
  - name: reviewer
    persona: You review diffs and flag risk.
routines:
  - cron: "*/30 * * * *"
    prompt: summarize open work
playbooks:
  - name: incident
    steps:
      - triage
      - assign
---
Room instructions live in the body.
`

test('live work rows map DSH tools to Chinese activities and redact secrets', () => {
  const shell = describeTool('bash', JSON.stringify({ command: 'pnpm test --filter teamkit' }))
  assert.equal(shell.activity, 'command')
  assert.equal(shell.label, '执行命令：pnpm test --filter teamkit')

  assert.equal(describeTool('write_file', JSON.stringify({ path: 'src/app.ts' })).activity, 'write')
  assert.equal(describeTool('web_search', JSON.stringify({ query: 'dsh plugin' })).activity, 'web')
  assert.equal(describeTool('read_file', JSON.stringify({ file_path: '/tmp/a' })).activity, 'read')

  // A pasted token must never reach the live view, even when it is the only
  // argument the tool received.
  const secret = describeTool('bash', JSON.stringify({ command: 'curl -H API_TOKEN=abcdef123456 https://example.com' }))
  assert.ok(!secret.label.includes('abcdef123456'), secret.label)
  assert.match(secret.label, /\[redacted\]/)
  const bearer = describeTool('bash', JSON.stringify({ command: 'curl -H "Authorization: Bearer abcdef1234567890" https://example.com' }))
  assert.ok(!bearer.label.includes('abcdef1234567890'), bearer.label)
  const password = describeTool('bash', JSON.stringify({ command: 'mysql --password=hunter2 -u root' }))
  assert.ok(!password.label.includes('hunter2'), password.label)
  const basic = describeTool('bash', JSON.stringify({ command: 'curl -H "Authorization: Basic dXNlcjpwYXNzd29yZA==" https://example.com' }))
  assert.ok(!basic.label.includes('dXNlcjpwYXNzd29yZA'), basic.label)
  const mysql = describeTool('bash', JSON.stringify({ command: 'mysql -uroot -phunter2 app' }))
  assert.ok(!mysql.label.includes('hunter2'), mysql.label)

  // Unknown or malformed arguments still produce a safe row.
  assert.equal(describeTool('mystery', 'not-json').label, '调用工具')
  assert.equal(describeTool('bash', '{bad').label, '执行命令')
  assert.equal(safeWorkText('x'.repeat(100), 20).length, 20)
  assert.equal(safeWorkText('  a \n b  ', 20), 'a b')
  // Live bodies keep their line structure; the newest tail is what matters.
  assert.equal(safeWorkBody('第一行\n  第二行  \n\n\n第三行', 80), '第一行\n  第二行\n\n第三行')
  assert.equal(safeWorkBody('x'.repeat(50), 20), '…' + 'x'.repeat(19))
  assert.equal(safeWorkBody('x'.repeat(50), 20, { head: true }), 'x'.repeat(19) + '…')
  assert.ok(!safeWorkBody('Bearer abcdef1234567890\nok', 80).includes('abcdef1234567890'))

  // DSH's shell often returns a failed command as a normal result with an
  // exit marker; the live strip must not paint that as a green check.
  assert.equal(toolExitFailed('ok\n[exit code: 0]', false), false)
  assert.equal(toolExitFailed('ls: no such file\n[exit code: 2]', false), true)
  assert.equal(toolExitFailed('exit code 1', false), true)
  assert.equal(toolExitFailed('anything', true), true)
  assert.equal(toolExitFailed('', false), false)

  // The live routing row names the chosen teammate and keeps a fallback
  // explicit instead of pretending the router was confident.
  const room = { bots: [{ name: 'chief', label: '值班协调' }] }
  assert.equal(routeLabel(room, { name: 'chief', confidence: 0.92 }), '已选择 值班协调（92%）')
  assert.equal(routeLabel(room, { name: 'chief', confidence: 0, fallback: true }), '回退给 值班协调（0%）')
  assert.equal(routeLabel({ bots: [] }, { name: 'outsider' }), '已选择 outsider')
  assert.equal(routeLabel(room, null), '已选择 负责人')
})

test('built-in bot roster covers peer role families and is importable', () => {
  assert.equal(BOT_CATALOG.length, 135)
  assert.equal(BOT_CATEGORIES.length, 11)
  assert.equal(new Set(BOT_CATALOG.map((b) => b.name)).size, 135)
  assert.equal(new Set(BOT_CATALOG.map((b) => b.label)).size, 135)
  for (const cat of BOT_CATEGORIES) {
    assert.ok(BOT_CATALOG.filter((b) => b.category === cat.id).length >= 12)
  }
  // Peer teams make these explicit: OpenMausBot Tech Lead, MetaGPT architect,
  // SEO Growth/100x Marketing/Community/Video roles.
  for (const name of ['architect', 'tech-lead', 'seo-strategist', 'keyword-research', 'technical-seo', 'distribution', 'community', 'sales-ops', 'video-editor']) {
    assert.ok(BOT_CATALOG.some((b) => b.name === name), name)
  }
  for (const bot of BOT_CATALOG) {
    assert.match(bot.name, /^[a-z][a-z0-9-]{0,31}$/)
    assert.ok(bot.label && bot.persona && bot.categoryLabel)
    // Every persona is a substantial English brief with a boundary, not a job title.
    assert.ok(bot.persona.length >= 1200, bot.name + ' persona length ' + bot.persona.length)
    assert.doesNotMatch(bot.persona, /[\u3400-\u9fff]/, bot.name + ' persona must be English')
    assert.match(bot.persona, /MISSION[\s\S]*BOUNDARIES/, bot.name)
    assert.match(bot.persona, /Never (send|fabricate)/, bot.name)
  }
  const md = roomTemplateFromBots('team-probe', 'backend', BOT_CATALOG.slice(0, 6), '只做真实工作')
  const parsed = parseTemplate(md)
  assert.equal(parsed.ok, true, parsed.error)
  assert.equal(parsed.room.name, 'team-probe')
  assert.equal(parsed.room.lead, 'backend')
  assert.equal(parsed.room.bots.length, 6)
  assert.match(parsed.room.instructions, /只做真实工作/)
  assert.equal(roomTemplateFromBots('team-probe', 'missing', BOT_CATALOG.slice(0, 2), '').includes('lead: architect'), true)
})

test('parses a Markdown+YAML team template', () => {
  const r = parseTemplate(GOOD)
  assert.equal(r.ok, true, r.error)
  assert.equal(r.room.name, 'ops-room')
  assert.equal(r.room.lead, 'chief')
  assert.equal(r.room.bots.length, 2)
  assert.equal(r.room.bots[0].label, '值班协调')
  assert.equal(r.room.bots[1].name, 'reviewer')
  assert.equal(r.room.routines[0].cron, '*/30 * * * *')
  assert.deepEqual(r.room.playbooks[0].steps, ['triage', 'assign'])
  assert.match(r.room.instructions, /Room instructions/)
})

test('parses a JSON team template', () => {
  const r = parseTemplate(JSON.stringify({ name: 'json-room', bots: [{ name: 'a', persona: 'p' }] }))
  assert.equal(r.ok, true, r.error)
  assert.equal(r.room.lead, 'a')
})

test('rejects credentials and operator addresses in templates', () => {
  assert.equal(looksForbidden('key sk-abcdefghijklmnop'), true)
  assert.equal(looksForbidden('password = hunter2'), true)
  assert.equal(looksForbidden('host 10.0.0.5'), true)
  assert.equal(looksForbidden('Bearer abcdefghijkl'), true)
  assert.equal(looksForbidden('plain persona text'), false)
  const bad = GOOD.replace('You coordinate the room and delegate.', 'use sk-abcdefghijklmnop')
  const r = parseTemplate(bad)
  assert.equal(r.ok, false)
  assert.match(r.error, /credential/)
})

test('rejects invalid names, duplicates, missing persona, foreign lead', () => {
  assert.equal(parseTemplate('---\nname: Bad_Name\nbots:\n  - name: a\n    persona: p\n---').ok, false)
  assert.equal(parseTemplate('---\nname: r\nbots:\n  - name: a\n    persona: p\n  - name: a\n    persona: q\n---').ok, false)
  assert.equal(parseTemplate('---\nname: r\nbots:\n  - name: a\n---').ok, false)
  assert.equal(parseTemplate('---\nname: r\nlead: ghost\nbots:\n  - name: a\n    persona: p\n---').ok, false)
  assert.equal(parseTemplate('---\nname: r\nbots: []\n---').ok, false)
})

test('room holds up to the peer 200-bot ceiling and truncates instructions', () => {
  const bots = (n) => Array.from({ length: n }, (_, i) => ({ name: 'b' + i, persona: 'p' + i }))
  assert.equal(parseTemplate(JSON.stringify({ name: 'big', bots: bots(MAX_ROOM_BOTS) })).ok, true)
  const over = parseTemplate(JSON.stringify({ name: 'big', bots: bots(MAX_ROOM_BOTS + 1) }))
  assert.equal(over.ok, false)
  assert.match(over.error, /at most 200/)
  const long = parseTemplate(JSON.stringify({
    name: 'r', bots: bots(1), instructions: 'x'.repeat(MAX_INSTRUCTIONS_CHARS + 50),
  }))
  assert.equal(long.ok, true)
  assert.equal(long.room.instructions.length, MAX_INSTRUCTIONS_CHARS)
})

test('yaml subset handles nested lists and rejects anchors', () => {
  const o = parseYamlSubset('a: 1\nb:\n  - x\n  - y\nc:\n  - name: n\n    steps:\n      - s1\n      - s2\n')
  assert.equal(o.a, 1)
  assert.deepEqual(o.b, ['x', 'y'])
  assert.deepEqual(o.c[0].steps, ['s1', 's2'])
  assert.throws(() => parseYamlSubset('a: &anchor\n'))
})

const ROOM = { name: 'r', lead: 'chief', bots: [{ name: 'chief', persona: 'p' }, { name: 'reviewer', persona: 'q' }] }

test('router routes a confident known name', () => {
  const r = parseRoute('{"name":"reviewer","confidence":0.9}', ROOM)
  assert.equal(r.name, 'reviewer')
  assert.equal(r.fallback, false)
})

test('router falls back to lead on low confidence, unknown name, garbage', () => {
  assert.equal(parseRoute('{"name":"reviewer","confidence":0.2}', ROOM).name, 'chief')
  assert.equal(parseRoute('{"name":"reviewer","confidence":0.2}', ROOM).reason, 'low-confidence')
  assert.equal(parseRoute('{"name":"ghost","confidence":0.9}', ROOM).reason, 'unknown-name')
  assert.equal(parseRoute('not json', ROOM).reason, 'unparsable')
  assert.equal(parseRoute('{"name":"chief","confidence":0.9}', ROOM).name, 'chief')
})

test('route prompt names the roster and the lead', () => {
  const p = buildRoutePrompt(ROOM, 'hello')
  assert.match(p, /reviewer/)
  assert.match(p, /chief/)
  assert.match(p, /hello/)
})

test('router prompt keeps both ends of a long message and bounds personas', () => {
  const long = 'HEAD-' + 'x'.repeat(10000) + '-TAIL'
  const seen = routeMessageText(long)
  assert.ok(seen.startsWith('HEAD-'))
  assert.ok(seen.endsWith('-TAIL'))
  assert.ok(seen.length < long.length)
  assert.equal(routeMessageText('short'), 'short')

  const bots = Array.from({ length: 25 }, (_, i) => ({ name: 'b' + i, persona: 'persona-' + i }))
  const prompt = buildRoutePrompt({ name: 'r', lead: 'b0', bots }, 'hi')
  assert.match(prompt, /b19: persona-19/)
  assert.match(prompt, /b20\b/)
  assert.equal(prompt.includes('persona-20'), false)
  // Every member is still nameable, so a 25-bot room can route to any of them.
  assert.match(prompt, /b24/)
})

test('message bound matches the peer 20,000-character ceiling', () => {
  assert.equal(MAX_MESSAGE_CHARS, 20000)
  assert.equal(messageError(''), 'message required')
  assert.equal(messageError('   '), 'message required')
  assert.equal(messageError('ok'), '')
  assert.match(messageError('x'.repeat(MAX_MESSAGE_CHARS + 1)), /at most 20000/)
})

test('room instructions reach every bot turn, not just the room view', () => {
  const room = { instructions: '生产运维协作；删除与发布必须人工确认。' }
  const p = botPrompt(room, '你负责值班', '现在查一下 5xx')
  assert.ok(p.startsWith('你负责值班\n\n'))
  assert.match(p, /\[ROOM INSTRUCTIONS — applies every turn, takes priority over chat history\]/)
  assert.match(p, /生产运维协作/)
  assert.ok(p.includes('现在查一下 5xx'))
  assert.ok(p.indexOf('现在查一下 5xx') < p.indexOf('[ROOM REPLY]'))
  // A resumed child gets the same current instructions without its persona.
  const resumed = botPrompt(room, '', '继续')
  assert.match(resumed, /生产运维协作/)
  assert.ok(resumed.includes('继续'))
  // No room instructions: the persona comes first, the shared team protocol
  // follows, and the task is the last thing before the compact reply footer.
  const bare = botPrompt({}, 'persona', 'task')
  assert.ok(bare.startsWith('persona\n\nTEAM PROTOCOL'))
  assert.ok(bare.includes('task'))
  assert.ok(bare.indexOf('task') < bare.indexOf('[ROOM REPLY]'))
  // An edit is visible on the very next turn (the stale-context fix).
  assert.match(botPrompt({ instructions: '新的口径' }, '', 'task'), /新的口径/)
})

test('a quoted message reaches the prompt and is bounded', () => {
  const room = { bots: [{ name: 'seo', label: 'SEO 策略' }], instructions: '只做真实工作' }
  const q = normalizeQuote(room, { bot: 'seo', text: '  原话：先看证据。  ' })
  assert.deepEqual(q, { bot: 'seo', who: 'SEO 策略', text: '原话：先看证据。' })
  assert.deepEqual(normalizeQuote(room, { bot: '', text: '我的原话' }), { bot: '', who: '我', text: '我的原话' })
  assert.equal(normalizeQuote(room, { bot: 'seo', text: '   ' }), null)
  assert.equal(normalizeQuote(room, null), null)
  const p = botPrompt(room, 'persona', '继续', q)
  assert.match(p, /<<< QUOTED MESSAGE FROM SEO 策略\n原话：先看证据。\n>>>/)
  assert.match(p, /原话：先看证据。/)
  assert.ok(p.includes('继续'))
  assert.ok(p.indexOf('继续') < p.indexOf('[ROOM REPLY]'))
  // A 2,000-character quote is cut to the 1,000-character prompt bound.
  const long = normalizeQuote(room, { bot: 'seo', text: 'x'.repeat(2000) })
  assert.equal(long.text.length, 1000)
})

test('overlap gate skips overlapping and too-early ticks', () => {
  const g = new OverlapGate()
  assert.equal(g.shouldRun('k', 1000, 60000).run, true)
  g.begin('k', 1000)
  assert.equal(g.shouldRun('k', 2000, 60000).reason, 'overlap')
  g.end('k')
  assert.equal(g.shouldRun('k', 2000, 60000).reason, 'interval')
  assert.equal(g.shouldRun('k', 61000, 60000).run, true)
})

test('cron matcher handles stars, steps, ranges, lists', () => {
  const d = new Date(2026, 10, 29, 10, 30) // Sun? compute below; use fixed fields
  assert.equal(cronMatches('30 10 * * *', d), true)
  assert.equal(cronMatches('*/30 * * * *', d), true)
  assert.equal(cronMatches('0 10 * * *', d), false)
  assert.equal(cronMatches('30 10 29 11 *', d), true)
  assert.equal(cronMatches('bad', d), false)
})

test('store round-trips, upserts by name, reloads external edits', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-'))
  const store = new RoomStore({ dataDir: dir })
  const a = store.upsert({ name: 'r1', lead: 'a', bots: [{ name: 'a', persona: 'p' }], routines: [], playbooks: [] })
  assert.equal(store.list().length, 1)
  const b = store.upsert({ name: 'r1', lead: 'a', bots: [{ name: 'a', persona: 'p2' }], routines: [], playbooks: [] })
  assert.equal(b.id, a.id)
  assert.equal(store.list().length, 1)
  // external edit is picked up, not overwritten
  const file = path.join(dir, 'rooms.json')
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  raw.rooms.push({ id: 999, name: 'external', lead: 'x', bots: [], routines: [], playbooks: [] })
  fs.writeFileSync(file, JSON.stringify(raw))
  assert.ok(store.list().some((r) => r.id === 999))
  store.upsert({ name: 'r2', lead: 'a', bots: [{ name: 'a', persona: 'p' }], routines: [], playbooks: [] })
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).rooms.some((r) => r.id === 999))
  assert.equal(store.remove(a.id).ok, true)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('activation names stay unique and inside the 32-char grammar', () => {
  assert.equal(activationName('chief', 1), 'chief')
  assert.equal(activationName('chief', 2), 'chief-2')
  assert.equal(activationName('chief', 123), 'chief-123')
  const long = 'a'.repeat(32)
  const n = activationName(long, 42)
  assert.ok(n.length <= 32)
  assert.match(n, /^[a-z][a-z0-9-]{0,31}$/)
  assert.ok(n.endsWith('-42'))
})

test('store binds a bot child durably and rejects unknown rooms/bots', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-'))
  const store = new RoomStore({ dataDir: dir })
  const r = store.upsert({ name: 'r1', lead: 'a', bots: [{ name: 'a', persona: 'p' }], routines: [], playbooks: [] })
  assert.equal(store.bindChild(r.id, 'a', 'child-1', 1).ok, true)
  // a fresh store instance (restart) sees the binding on disk
  const again = new RoomStore({ dataDir: dir })
  const bot = again.byName('r1').bots.find((b) => b.name === 'a')
  assert.equal(bot.childId, 'child-1')
  assert.equal(bot.seq, 1)
  // let mtime advance: same-ms + same-size writes are indistinguishable by stamp
  await new Promise((res) => setTimeout(res, 10))
  assert.equal(store.bindChild(r.id, 'a', 'child-2', 2).ok, true)
  assert.equal(again.byName('r1').bots.find((b) => b.name === 'a').childId, 'child-2')
  // The effort the child was created with survives a restart, and clearing the
  // child drops it so a stale route cannot be mistaken for the current one.
  store.bindChild(r.id, 'a', 'child-3', 3, 'high')
  assert.equal(again.byName('r1').bots.find((b) => b.name === 'a').childEffort, 'high')
  store.clearChild(r.id, 'a')
  assert.equal(again.byName('r1').bots.find((b) => b.name === 'a').childEffort, undefined)
  assert.equal(store.bindChild(999, 'a', 'x', 1).ok, false)
  assert.equal(store.bindChild(r.id, 'ghost', 'x', 1).ok, false)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('updateRoom edits instructions and keeps bot bindings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-'))
  const store = new RoomStore({ dataDir: dir })
  const r = store.upsert({ name: 'r1', lead: 'a', bots: [{ name: 'a', persona: 'x' }], instructions: 'old' })
  store.bindChild(r.id, 'a', 'child-1', 1)
  const u = store.updateRoom(r.id, { instructions: 'new instructions' })
  assert.equal(u.ok, true)
  assert.equal(u.room.instructions, 'new instructions')
  const again = new RoomStore({ dataDir: dir })
  assert.equal(again.byName('r1').instructions, 'new instructions')
  assert.equal(again.byName('r1').bots.find((b) => b.name === 'a').childId, 'child-1')
  assert.equal(store.updateRoom(999, { instructions: 'x' }).ok, false)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('an unparsable rooms.json never wipes the last good state', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-'))
  const store = new RoomStore({ dataDir: dir })
  store.upsert({ name: 'r1', lead: 'a', bots: [{ name: 'a', persona: 'x' }] })
  fs.writeFileSync(path.join(dir, 'rooms.json'), 'not json at all')
  // The live copy stays authoritative, so a bind/upsert repairs the file
  // instead of persisting an empty room list.
  assert.equal(store.list().length, 1)
  store.upsert({ name: 'r2', lead: 'a', bots: [{ name: 'a', persona: 'x' }] })
  const raw = JSON.parse(fs.readFileSync(path.join(dir, 'rooms.json'), 'utf8'))
  assert.deepEqual(raw.rooms.map((r) => r.name).sort(), ['r1', 'r2'])
  fs.rmSync(dir, { recursive: true, force: true })
})

test('a corrupt file at startup is quarantined instead of overwritten', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-'))
  fs.writeFileSync(path.join(dir, 'rooms.json'), 'garbage')
  const store = new RoomStore({ dataDir: dir })
  assert.equal(store.list().length, 0)
  const kept = fs.readdirSync(dir).filter((n) => n.startsWith('rooms.json.corrupt-'))
  assert.equal(kept.length, 1)
  assert.equal(fs.readFileSync(path.join(dir, kept[0]), 'utf8'), 'garbage')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('event feed filters by room, keeps order, skips broken lines', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-'))
  const file = path.join(dir, 'events.jsonl')
  const lines = [
    '{"ts":1,"kind":"import","room":"a","detail":{}}',
    'not json at all',
    '{"ts":2,"kind":"send","room":"b","detail":{}}',
    '{"ts":3,"kind":"spawn","room":"a","detail":{}}',
    '',
    '{"ts":4,"kind":"route","room":"a","detail":{}}',
  ]
  fs.writeFileSync(file, lines.join('\n'))
  const a = tailEvents(file, 'a', 10)
  assert.equal(a.length, 3)
  assert.deepEqual(a.map((e) => e.ts), [1, 3, 4])
  assert.equal(tailEvents(file, '', 2).length, 2)
  assert.deepEqual(tailEvents(file, '', 2).map((e) => e.ts), [3, 4])
  assert.deepEqual(tailEvents(file, 'missing', 10), [])
  assert.deepEqual(tailEvents(path.join(dir, 'nope.jsonl'), 'a', 10), [])
  assert.equal(clampLimit('0'), 50)
  assert.equal(clampLimit('500'), 200)
  assert.equal(clampLimit('7'), 7)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('event feed reads a bounded tail instead of the whole log', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-'))
  const file = path.join(dir, 'events.jsonl')
  const rows = []
  for (let i = 1; i <= 400; i++) {
    rows.push(JSON.stringify({ ts: i, kind: 'send', room: 'a', detail: { pad: 'x'.repeat(200) } }))
  }
  fs.writeFileSync(file, rows.join('\n') + '\n')
  // A 4 KiB window can only hold the last handful of 200-byte records; the
  // reader must start on a record boundary, not mid-line.
  const got = tailEvents(file, 'a', 200, 4096)
  assert.ok(got.length > 0)
  assert.ok(got.length < 400)
  assert.equal(got[got.length - 1].ts, 400)
  for (const rec of got) assert.equal(typeof rec.ts, 'number')
  // Ascending order is preserved inside the window.
  for (let i = 1; i < got.length; i++) assert.ok(got[i].ts > got[i - 1].ts)
  // The byte window bound is disclosed, so a classifier does not read "no
  // failure in the window" as "no failure".
  assert.equal(readTail(file, 'a', 200, 4096).truncated, true)
  // A record-count bound is disclosed too: 400 records exist and the reader
  // only returned 200, so an older failure could be outside the window.
  assert.equal(readTail(file, 'a', 200).truncated, true)
  assert.equal(readTail(file, 'a', 5).truncated, true)
  // Nothing is truncated when the window holds the whole file. The record
  // bound is clamped to 200, so the untruncated case needs a file that fits.
  const small = path.join(dir, 'small.jsonl')
  fs.writeFileSync(small, rows.slice(0, 120).join('\n') + '\n')
  assert.equal(readTail(small, 'a', 200, 1024 * 1024).truncated, false)
  assert.equal(readTail(small, 'a', 200, 1024 * 1024).items.length, 120)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('event log rotates once past the cap and keeps two previous generations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-'))
  const file = path.join(dir, 'events.jsonl')
  fs.writeFileSync(file, 'small\n')
  assert.equal(rotateIfLarge(file, 1024 * 1024), false)
  assert.equal(fs.existsSync(file), true)
  fs.writeFileSync(file, 'x'.repeat(2048))
  assert.equal(rotateIfLarge(file, 1024), true)
  assert.equal(fs.existsSync(file), false)
  assert.equal(fs.readFileSync(file + '.1', 'utf8').length, 2048)
  // A fresh append plus a second rotation moves the first one aside instead of
  // deleting it, so a room that logs past the cap twice between two visits
  // still has its transcript.
  fs.writeFileSync(file, 'y'.repeat(2048))
  assert.equal(rotateIfLarge(file, 1024), true)
  assert.equal(fs.readFileSync(file + '.1', 'utf8')[0], 'y')
  assert.equal(fs.readFileSync(file + '.2', 'utf8')[0], 'x')
  // A third rotation drops the oldest generation and keeps the other two.
  fs.writeFileSync(file, 'z'.repeat(2048))
  assert.equal(rotateIfLarge(file, 1024), true)
  assert.equal(fs.readFileSync(file + '.1', 'utf8')[0], 'z')
  assert.equal(fs.readFileSync(file + '.2', 'utf8')[0], 'y')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('history pages backwards by offset without timestamp collisions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-'))
  const file = path.join(dir, 'events.jsonl')
  const rows = []
  for (let i = 1; i <= 130; i++) rows.push(JSON.stringify({ ts: 1000, kind: 'send', room: 'a', detail: { n: i } }))
  rows.push(JSON.stringify({ ts: 1001, kind: 'send', room: 'b', detail: { n: 999 } }))
  fs.writeFileSync(file, rows.join('\n') + '\n')
  const p1 = pageEvents(file, 'a', 50, 0)
  assert.equal(p1.total, 130)
  assert.equal(p1.items.length, 50)
  assert.equal(p1.items[0].detail.n, 81)
  assert.equal(p1.items[49].detail.n, 130)
  assert.equal(p1.hasMore, true)
  const p2 = pageEvents(file, 'a', 50, 50)
  assert.equal(p2.items[0].detail.n, 31)
  assert.equal(p2.items[49].detail.n, 80)
  const p3 = pageEvents(file, 'a', 50, 100)
  assert.equal(p3.items.length, 30)
  assert.equal(p3.items[0].detail.n, 1)
  assert.equal(p3.hasMore, false)
  const p4 = pageEvents(file, 'a', 50, 500)
  assert.deepEqual(p4.items, [])
  assert.equal(p4.hasMore, false)
  // A cursor (`before`) survives appends between pages: the next older page is
  // still 31..80, not shifted by the two new rows.
  const latest = pageEvents(file, 'a', 50, 0)
  assert.equal(latest.start, 80)
  fs.appendFileSync(file, JSON.stringify({ ts: 1002, kind: 'send', room: 'a', detail: { n: 131 } }) + '\n'
    + JSON.stringify({ ts: 1003, kind: 'send', room: 'a', detail: { n: 132 } }) + '\n')
  const older = pageEvents(file, 'a', 50, null, latest.start)
  assert.equal(older.items[0].detail.n, 31)
  assert.equal(older.items[49].detail.n, 80)
  assert.equal(older.hasMore, true)
  assert.equal(pageEvents(file, 'a', 10, null, 0).items.length, 0)
  // A negative/invalid offset starts at the newest page rather than throwing.
  assert.equal(pageEvents(file, 'a', 10, -5).items[9].detail.n, 132)
  assert.equal(allEvents(file, 'b').length, 1)
  assert.equal(allEvents(file, 'a').length, 132)
  // Export reads both rotated generations first, then the live file.
  fs.writeFileSync(file + '.1', JSON.stringify({ ts: 999, kind: 'send', room: 'a', detail: { n: 0 } }) + '\n')
  fs.writeFileSync(file + '.2', JSON.stringify({ ts: 998, kind: 'send', room: 'a', detail: { n: -1 } }) + '\n')
  const whole = allEvents(file, 'a', true)
  assert.equal(whole.length, 134)
  assert.equal(whole[0].detail.n, -1)
  assert.equal(whole[1].detail.n, 0)
  assert.equal(whole[whole.length - 1].detail.n, 132)
  assert.equal(allEvents(file, 'a').length, 132)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('transcript export quotes user text and keeps route decisions', () => {
  const when = new Date(2026, 10, 29, 17, 5).getTime()
  const room = {
    name: 'ops-room', lead: 'chief', instructions: 'line one\nline two',
    bots: [{ name: 'chief', label: '值班协调' }, { name: 'scout', label: '取证员' }],
  }
  const events = [
    { ts: when, kind: 'send', room: 'ops-room', detail: { bot: 'scout', message: '排查\n# 这不是标题', quote: { bot: 'chief', text: '先看日志' } } },
    { ts: when, kind: 'route', room: 'ops-room', detail: { name: 'scout', confidence: 0.98, fallback: false } },
    { ts: when, kind: 'reply', room: 'ops-room', detail: { bot: 'scout', text: '结论：正常' } },
    { ts: when, kind: 'task-update', room: 'ops-room', detail: { id: 'task-7', status: 'completed' } },
    { ts: when, kind: 'spawn', room: 'ops-room', detail: {} },
    { ts: when, kind: 'route-debug', room: 'ops-room', detail: { reason: 'x' } },
  ]
  const md = transcriptMarkdown(room, events, when)
  assert.equal(stamp(when), '2026-11-29 17:05')
  assert.match(md, /^# ops-room · DSH-Bot 对话/m)
  assert.match(md, /> line one\n> line two/)
  assert.match(md, /> # 这不是标题/)
  assert.match(md, /> 引用 值班协调：先看日志/)
  assert.match(md, /\*2026-11-29 17:05 · 路由到 取证员 · 98%\*/)
  assert.match(md, /### 取证员 · 2026-11-29 17:05/)
  assert.match(md, /负责人：值班协调/)
  assert.match(md, /成员：值班协调、取证员/)
  assert.match(md, /任务 task-7 · 已完成/)
  assert.equal(/spawn|route-debug/.test(md), false)
  assert.equal(exportFileName('ops-room', when), 'teamkit-ops-room-20261129.md')
  assert.equal(exportFileName('Bad Name/../x', when), 'teamkit-bad-name-x-20261129.md')
})