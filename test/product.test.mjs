import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RoomStore } from '../lib/store.js'
import { nextCronRun, cronMatches } from '../lib/trigger.js'
import { summarizeRuns, searchEvents, percentile, snippetOf } from '../lib/analytics.js'
import { transcriptHtml, transcriptJson, exportFileName } from '../lib/export.js'

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'teamkit-product-'))
}

test('pins are validated, idempotent and survive a reload', () => {
  const dir = tmp()
  try {
    const store = new RoomStore({ dataDir: dir })
    const room = store.upsert({ name: 'ops', lead: 'chief', bots: [{ name: 'chief', persona: '协调' }] })
    assert.deepEqual(room.pins, [])
    assert.equal(store.pinMessage(room.id, { key: 'k1', text: '第一条' }).ok, true)
    assert.equal(store.pinMessage(room.id, { key: 'k1', text: '更新后' }).ok, true)
    assert.equal(store.byName('ops').pins.length, 1)
    assert.equal(store.byName('ops').pins[0].text, '更新后')
    assert.equal(store.pinMessage(room.id, { key: '', text: 'x' }).ok, false)
    assert.equal(store.pinMessage(room.id, { key: 'k2', text: '' }).ok, false)
    const reloaded = new RoomStore({ dataDir: dir })
    assert.equal(reloaded.byName('ops').pins.length, 1)
    // A template re-import must not erase operator-created pins.
    reloaded.upsert({ name: 'ops', lead: 'chief', bots: [{ name: 'chief', persona: '协调' }] })
    assert.equal(reloaded.byName('ops').pins.length, 1)
    assert.equal(reloaded.unpinMessage(room.id, 'k1').removed, 1)
    assert.equal(reloaded.byName('ops').pins.length, 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('member lead/remove/duplicate and room duplicate preserve room invariants', () => {
  const dir = tmp()
  try {
    const store = new RoomStore({ dataDir: dir })
    const room = store.upsert({
      name: 'ops', title: '运维', lead: 'chief',
      bots: [
        { name: 'chief', label: '协调', persona: '协调房间' },
        { name: 'writer', label: '写作', persona: '写报告' },
      ],
    })
    store.bindChild(room.id, 'writer', 'child-1', 3)
    store.pinMessage(room.id, { key: 'k1', text: '保留的房间图钉' })

    // The coordinator is fixed: no member can be promoted over chief.
    const lead = store.setLead(room.id, 'writer')
    assert.equal(lead.ok, false)
    assert.equal(store.byName('ops').lead, 'chief')
    assert.equal(store.setLead(room.id, 'missing').ok, false)

    const copy = store.duplicateBot(room.id, 'writer')
    assert.equal(copy.ok, true)
    assert.equal(copy.bot.name, 'writer-copy')
    assert.match(copy.bot.label, /副本/)
    assert.equal(copy.bot.childId, undefined)
    assert.equal(copy.bot.contextUsed, 0)

    const removed = store.removeBot(room.id, 'writer')
    assert.equal(removed.ok, true)
    assert.equal(removed.room.lead, 'chief')
    assert.equal((removed.room.bots || []).some((b) => b.name === 'writer'), false)
    assert.equal((removed.room.bots || []).length, 2)

    const roomCopy = store.duplicateRoom(room.id)
    assert.equal(roomCopy.ok, true)
    assert.equal(roomCopy.room.name, 'ops-copy')
    assert.match(roomCopy.room.title, /副本/)
    assert.equal(roomCopy.room.pins.length, 0, 'operator pins are not copied')
    assert.equal(roomCopy.room.sessionId, undefined)
    assert.equal((roomCopy.room.bots || []).some((b) => b.childId), false)

    // The fixed coordinator is protected even before the one-member rule runs.
    const one = store.upsert({ name: 'solo', lead: 'chief', bots: [{ name: 'chief', persona: '独自工作' }] })
    const denied = store.removeBot(one.id, 'chief')
    assert.equal(denied.ok, false)
    assert.match(denied.error, /固定协调者/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('nextCronRun finds the next matching minute and rejects impossible dates', () => {
  const base = new Date('2026-11-30T10:00:30').getTime()
  const next = nextCronRun('*/15 * * * *', base)
  assert.ok(next > base)
  assert.equal(new Date(next).getMinutes(), 15)
  const daily = nextCronRun('30 2 * * *', base)
  assert.equal(new Date(daily).getHours(), 2)
  assert.equal(new Date(daily).getMinutes(), 30)
  assert.equal(nextCronRun('0 0 31 2 *', base), null)
  assert.equal(cronMatches('*/15 * * * *', new Date(next)), true)
})

test('run analytics aggregate per bot, percentiles and reset counts', () => {
  const events = [
    { ts: 1, kind: 'send', detail: { bot: 'a', message: 'hello' } },
    { ts: 2, kind: 'reply', detail: { bot: 'a', text: 'world' } },
    { ts: 3, kind: 'work-run', detail: { bot: 'a', elapsedMs: 100, status: 'ok', steps: [{}, {}] } },
    { ts: 4, kind: 'work-run', detail: { bot: 'a', elapsedMs: 300, status: 'error', steps: [{}] } },
    { ts: 5, kind: 'work-run', detail: { bot: 'b', elapsedMs: 200, status: 'ok', steps: [] } },
    { ts: 6, kind: 'context-reset', detail: { bot: 'b', compacted: true, folded: 4, kept: 2 } },
    { ts: 7, kind: 'route', detail: { bot: '__route__', floor: '0.55', latencyMs: 120, fallback: true, reason: 'low-confidence' } },
    { ts: 8, kind: 'route', detail: { bot: '__route__', floor: '0.55', latencyMs: 80 } },
  ]
  const r = summarizeRuns(events)
  assert.equal(r.totals.runs, 3)
  assert.equal(r.totals.ok, 2)
  assert.equal(r.totals.failed, 1)
  assert.equal(r.totals.successRate, 67)
  assert.equal(r.totals.resets, 1)
  assert.equal(r.totals.compactions, 1)
  assert.equal(r.totals.routes, 2)
  assert.equal(r.totals.routeFallbacks, 1)
  assert.equal(r.totals.routeLowConfidence, 1)
  assert.equal(r.totals.routeAvgMs, 100)
  assert.equal(r.totals.sends, 1)
  assert.equal(r.totals.replies, 1)
  assert.equal(r.bots.length, 2)
  const a = r.bots.find((x) => x.bot === 'a')
  assert.equal(a.runs, 2)
  assert.equal(a.p50Ms, 100)
  assert.equal(a.p95Ms, 300)
  assert.equal(a.steps, 3)
  assert.equal(percentile([5, 1, 3], 0.5), 3)
  assert.equal(percentile([], 0.5), 0)
})

test('server search returns bounded snippets and conversation keys', () => {
  const events = [
    { ts: 10, kind: 'send', detail: { bot: 'chief', message: '请检查磁盘空间，然后汇报' } },
    { ts: 11, kind: 'reply', detail: { bot: 'sre', text: '磁盘空间充足，剩余 42%' } },
    { ts: 12, kind: 'work-run', detail: { bot: 'sre', elapsedMs: 1, status: 'ok', steps: [] } },
  ]
  const r = searchEvents(events, '磁盘')
  assert.equal(r.total, 2)
  assert.equal(r.hits[0].key, '11:reply:sre')
  assert.match(r.hits[0].text, /磁盘空间/)
  assert.equal(searchEvents(events, '不存在').total, 0)
  const snip = snippetOf('a'.repeat(100) + 'needle' + 'b'.repeat(100), 'needle', 50)
  assert.match(snip.text, /needle/)
  assert.ok(snip.text.length <= 52)
})

test('HTML/JSON export escape content and name the format', () => {
  const room = { name: 'ops', title: '<b>运维</b>', lead: 'chief', bots: [{ name: 'chief', label: '协调' }] }
  const events = [
    { ts: 1, kind: 'send', detail: { bot: 'chief', message: '<script>alert(1)</script>' } },
    { ts: 2, kind: 'reply', detail: { bot: 'chief', text: '收到 & 执行' } },
  ]
  const html = transcriptHtml(room, events, 1700000000000)
  assert.match(html, /&lt;b&gt;运维&lt;\/b&gt;/)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.ok(!html.includes('<script>alert(1)</script>'))
  assert.match(html, /&amp; 执行/)
  const json = transcriptJson(room, events, 1700000000000)
  assert.equal(json.format, 'dsh-teamkit/transcript@1')
  assert.equal(json.room.name, 'ops')
  assert.equal(json.events.length, 2)
  assert.match(exportFileName('ops', 1700000000000, 'html'), /^teamkit-ops-\d{8}\.html$/)
})