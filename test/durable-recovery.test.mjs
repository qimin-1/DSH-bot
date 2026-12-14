import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'
import { RoomStore } from '../lib/store.js'
import { LibraryStore } from '../lib/library.js'
import { BotNotes } from '../lib/bot-notes.js'
import { SuperWorkStore } from '../lib/super-work.js'
import { makeTurnCheckpoint } from '../lib/turn-checkpoint.js'
import { allEvents, pageEvents, readTail, recoverEventSequence, rotateIfLarge } from '../lib/feed.js'

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-recovery-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
const row = (seq, room = 'ops', kind = 'reply', detail = {}) =>
  JSON.stringify({ ts: 1, seq, room, kind, detail }) + '\n'
const seqs = (items) => items.map((item) => item.seq)
const roomDef = () => ({
  name: 'ops', bots: [
    { name: 'sre', persona: '你只负责核对我方仓库的入库单，按库位排序。' },
    { name: 'my-agent', persona: '整理历史备忘', summaryZh: '整理历史备忘，工作日更新' },
  ],
})
const mockHost = (dir) => {
  const routes = new Map()
  const calls = []
  apply({
    effect(fn) { fn() }, on() { return () => {} },
    get(name) {
      if (name === 'subagents') return {
        startActivation: () => calls.push('start'), sendMessage: () => calls.push('resume'),
      }
    },
    tools: { register() {} },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }, { dataDir: dir, contextBankDir: path.join(dir, 'bank'), routinesEnabled: false })
  return { calls, routes }
}

test('the tail and cursor cross both rotations, including a rotation between pages', (t) => {
  const file = path.join(project(t), 'events.jsonl')
  fs.writeFileSync(file, row(1) + row(2, 'other') + row(3))
  assert.equal(rotateIfLarge(file, 1), true)
  fs.writeFileSync(file, row(4) + row(5) + row(6, 'other'))
  const latest = pageEvents(file, 'ops', 2)
  assert.deepEqual(seqs(latest.items), [4, 5])
  assert.equal(latest.total, 4)
  assert.equal(rotateIfLarge(file, 1), true)
  fs.writeFileSync(file, row(7) + row(8, 'other'))
  const older = pageEvents(file, 'ops', 2, null, latest.start)
  assert.deepEqual(seqs(older.items), [1, 3])
  assert.equal(older.hasMore, false)
  assert.deepEqual(seqs(readTail(file, 'ops', 10).items), [1, 3, 4, 5, 7])
  assert.equal(readTail(file, 'ops', 10).truncated, false)
  assert.equal(readTail(file, 'ops', 4).truncated, true)
  assert.deepEqual(seqs(allEvents(file, 'ops')), [7], 'legacy current-only API preserved')
})

test('an exact byte window retains its first complete UTF-8 line and shares the archive budget', (t) => {
  const file = path.join(project(t), 'events.jsonl')
  const tail = row(2, 'ops', 'reply', { text: '可完整显示，丸子🥟' })
  fs.writeFileSync(file + '.1', row(1) + tail)
  fs.writeFileSync(file, row(3))
  const budget = Buffer.byteLength(tail + row(3))
  const got = readTail(file, 'ops', 50, budget)
  assert.deepEqual(seqs(got.items), [2, 3])
  assert.equal(got.items[0].detail.text, '可完整显示，丸子🥟')
  assert.equal(got.truncated, true)
  assert.deepEqual(seqs(readTail(file, 'ops', 50, budget - 1).items), [3])
})

test('recovery uses top-level event ids across rotations and separates interrupted writes', (t) => {
  const file = path.join(project(t), 'events.jsonl')
  fs.writeFileSync(file + '.2', row(85, 'ops', 'reply', { seq: 99000 }))
  fs.writeFileSync(file + '.1', row(86))
  assert.equal(recoverEventSequence(file), 86, 'rotation may have finished before the new file was created')
  const partial = row(87) + '{"seq":99999,"kind":'
  fs.writeFileSync(file, partial)
  assert.equal(recoverEventSequence(file), 87)
  assert.equal(recoverEventSequence(file), 87)
  assert.equal(fs.readFileSync(file, 'utf8'), partial + '\n')
  fs.appendFileSync(file, row(88))
  assert.deepEqual(seqs(allEvents(file, 'ops', true)), [85, 86, 87, 88])
  const noLf = row(89).trimEnd()
  fs.writeFileSync(file, noLf)
  assert.equal(recoverEventSequence(file), 89)
  fs.appendFileSync(file, row(90))
  assert.deepEqual(seqs(pageEvents(file, 'ops', 2).items), [89, 90])
})

test('new occupants of a retired room see only their own messages in history, metrics and tail', (t) => {
  const file = path.join(project(t), 'events.jsonl')
  fs.writeFileSync(file + '.2', row(1) + row(2, 'other'))
  fs.writeFileSync(file + '.1', row(3) + row(4, 'ops', 'room-removed') + row(5))
  fs.writeFileSync(file, row(6))
  assert.deepEqual(seqs(pageEvents(file, 'ops', 50).items), [5, 6])
  assert.deepEqual(seqs(allEvents(file, 'ops', true)), [5, 6])
  assert.deepEqual(seqs(readTail(file, 'ops').items), [5, 6])
  assert.deepEqual(seqs(allEvents(file, 'other', true)), [2])
  assert.deepEqual(seqs(allEvents(file, '', true)), [1, 2, 3, 4, 5, 6], 'global audit is intact')
})

test('history cache ignores caller mutations and detects equal-sized atomic replacements', (t) => {
  const file = path.join(project(t), 'events.jsonl')
  fs.writeFileSync(file, row(1))
  const dt = new Date('2026-01-01T00:00:00Z')
  fs.utimesSync(file, dt, dt)
  pageEvents(file, 'ops').items[0].seq = 100
  assert.deepEqual(seqs(pageEvents(file, 'ops').items), [1])
  fs.writeFileSync(file + '.next', row(2))
  fs.utimesSync(file + '.next', dt, dt)
  fs.renameSync(file + '.next', file)
  assert.deepEqual(seqs(pageEvents(file, 'ops').items), [2])
})

test('one host restart offers explicit continuation once and never replays a partial review', async (t) => {
  const dir = project(t)
  const store = new RoomStore({ dataDir: dir })
  const room = store.upsert(roomDef())
  store.setPendingTurn(room.id, 'sre', makeTurnCheckpoint({ id: 'one', message: '核对进度' }))
  store.bindChild(room.id, 'sre', 'child-a', 4, 'high')
  store.setPendingTurn(room.id, 'my-agent', {
    ...makeTurnCheckpoint({ id: 'two', message: '临时会审' }), review: true,
  })
  const file = path.join(dir, 'events.jsonl')
  fs.writeFileSync(file + '.1', row(340))
  const readOnly = new RoomStore({ dataDir: dir })
  assert.equal(readOnly.byName('ops').bots[1].pendingTurn.status, 'running')
  const { routes, calls } = mockHost(dir)
  assert.deepEqual(calls, [])
  const recovered = readOnly.byName('ops').bots
  assert.equal(recovered[1].pendingTurn.status, 'paused')
  assert.equal(recovered[1].pendingTurn.message, '核对进度')
  assert.equal(recovered[1].pendingTurn.childId, 'child-a')
  assert.equal(recovered[2].pendingTurn, undefined)
  const res = await routes.get('/api/teamkit/events').fetch(new Request('http://local/api/teamkit/events?room=ops&offset=0'))
  const feed = (await res.json()).events
  assert.deepEqual(seqs(feed), [340, 341, 342])
  assert.deepEqual(feed.map((ev) => ev.kind), ['reply', 'send-paused', 'turn-stopped'])
  assert.deepEqual(mockHost(dir).calls, [])
  assert.deepEqual(seqs(allEvents(file, 'ops', true)), [340, 341, 342])
})

test('room and bot copies, settings edits and context resets cannot inherit resumable work', (t) => {
  const dir = project(t)
  const store = new RoomStore({ dataDir: dir })
  const room = store.upsert({ ...roomDef(), routines: [
    { cron: '0 8 * * *', prompt: '检查当天情况', enabled: true, id: 'rerun', lastRunAt: 10, lastStatus: 'ok' },
  ] })
  store.bindChild(room.id, 'sre', 'child', 2, 'medium')
  store.setContextUsage(room.id, 'sre', 6000)
  store.setPendingTurn(room.id, 'sre', { id: 'turn', childId: 'child', status: 'paused', message: '唯一一份' })
  const copied = store.duplicateRoom(room.id).room
  const bot = store.duplicateBot(room.id, 'sre').bot
  assert.equal(copied.routines[0].enabled, false)
  assert.notEqual(copied.routines[0].id, 'rerun')
  assert.equal(copied.routines[0].lastRunAt, undefined)
  assert.equal(room.routines[0].enabled, true)
  assert.equal(room.bots[1].pendingTurn.message, '唯一一份')
  assert.equal(store.updateBot(room.id, 'sre', { model: 'replacement' }).ok, true)
  for (const b of [copied.bots[1], bot, room.bots[1]]) {
    assert.equal(b.pendingTurn, undefined)
    assert.equal(b.childId, undefined)
    assert.equal(b.childEffort, undefined)
    assert.equal(b.seq, 0)
    assert.equal(b.contextUsed, 0)
  }
  const saved = new RoomStore({ dataDir: dir }).byName('ops')
  assert.equal(saved.bots[1].persona, roomDef().bots[0].persona)
  assert.equal(saved.bots[2].summaryZh, roomDef().bots[1].summaryZh)
})

test('an interrupted chief and supervisor keep their checkpoint through a prompt upgrade', (t) => {
  const dir = project(t)
  const file = path.join(dir, 'rooms.json')
  const rooms = ['chief', 'atlas'].map((name, i) => ({
    name: i ? 'supervisor' : 'ops', super: !!i, id: i + 1,
    bots: [{ name, persona: 'Legacy role', childId: name + '-id',
      pendingTurn: makeTurnCheckpoint({ id: 'turn-' + name, message: '保留进度' }) }],
  }))
  fs.writeFileSync(file, JSON.stringify({ rooms }))
  assert.deepEqual(mockHost(dir).calls, [])
  const store = new RoomStore({ dataDir: dir })
  for (const room of store.listWithSuper()) {
    const b = room.bots[0]
    assert.equal(b.pendingTurn.status, 'paused')
    assert.equal(b.pendingTurn.childId, b.name + '-id')
    assert.equal(b.persona, 'Legacy role')
  }
})

test('a bad live edit cannot empty rooms or shared facts, and its bytes survive repair', (t) => {
  const dir = project(t)
  const store = new RoomStore({ dataDir: dir })
  const library = new LibraryStore({ dataDir: dir })
  const room = store.upsert(roomDef())
  library.addBasic({ content: '保留这条' })
  const malformed = '{"version":1,"rooms":{},"basicInfo":"bad"}'
  for (const file of [store.file, library.file]) fs.writeFileSync(file, malformed)
  assert.equal(store.list().length, 1)
  assert.equal(library.listBasic().length, 1)
  store.updateRoom(room.id, { title: '普通更新' })
  library.addBasic({ content: '新条目' })
  assert.equal(new RoomStore({ dataDir: dir }).list().length, 1)
  assert.equal(new LibraryStore({ dataDir: dir }).listBasic().length, 2)
  const kept = fs.readdirSync(dir).filter((file) => file.includes('.corrupt-'))
  assert.equal(kept.length, 2)
  for (const file of kept) assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), malformed)
})

test('stale id counters repair without dropping optional metadata', (t) => {
  const dir = project(t)
  fs.writeFileSync(path.join(dir, 'rooms.json'), JSON.stringify({
    version: 2, custom: '保留', nextId: 1, rooms: [{ id: 29, ...roomDef() }],
  }))
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify({
    nextBasicId: 2, basicInfo: [{ id: 32, content: '内容' }], qa: [{ id: 46, question: '旧记录' }],
  }))
  const store = new RoomStore({ dataDir: dir })
  const library = new LibraryStore({ dataDir: dir })
  assert.equal(store.upsert({ ...roomDef(), name: 'second' }).id, 30)
  const raw = JSON.parse(fs.readFileSync(store.file, 'utf8'))
  assert.equal(raw.custom, '保留')
  assert.equal(raw.version, 2)
  assert.equal(library.addBasic({ content: '测试' }).item.id, 33)
  assert.equal(library.addQa({ name: 'ops' }, '新问题', '新回答', { name: 'sre' }).item.id, 47)
})

test('failed commits leave no phantom edits, temporary files or partially updated snapshots', (t) => {
  const dir = project(t)
  const store = new RoomStore({ dataDir: dir })
  const library = new LibraryStore({ dataDir: dir })
  const room = store.upsert(roomDef())
  library.addBasic({ content: '保留' })
  const rename = fs.renameSync
  const failure = t.mock.method(fs, 'renameSync', (src, dst) => {
    if (dst === store.file || dst === library.file) throw new Error('simulated commit failure')
    return rename(src, dst)
  })
  assert.throws(() => store.remove(room.id), /simulated/)
  assert.throws(() => library.addBasic({ content: '写入失败的事实' }), /simulated/)
  failure.mock.restore()
  assert.equal(store.list().length, 1)
  assert.equal(library.listBasic().length, 1)
  assert.equal(fs.readdirSync(dir).some((f) => f.includes('.tmp-')), false)
  store.updateRoom(room.id, { title: '重试成功' })
  library.addBasic({ content: '第二条' })
  assert.equal(new RoomStore({ dataDir: dir }).byName('ops').title, '重试成功')
  assert.deepEqual(new LibraryStore({ dataDir: dir }).listBasic().map((r) => r.content), ['保留', '第二条'])
})

test('I/O errors never quarantine an existing file or directory as if its JSON were corrupt', (t) => {
  const dir = project(t)
  for (const name of ['rooms.json', 'library.json', 'notes.json', 'work.json']) fs.mkdirSync(path.join(dir, name))
  assert.throws(() => new RoomStore({ dataDir: dir }), /普通文件/)
  assert.throws(() => new LibraryStore({ dataDir: dir }), /普通文件/)
  assert.throws(() => new BotNotes(path.join(dir, 'notes.json')).list(), /普通文件/)
  assert.throws(() => new SuperWorkStore(path.join(dir, 'work.json')).list(), /普通文件/)
  assert.deepEqual(fs.readdirSync(dir).sort(), ['library.json', 'notes.json', 'rooms.json', 'work.json'])
})

test('resolving an existing room session for a board read is a true no-op', (t) => {
  const dir = project(t)
  const store = new RoomStore({dataDir:dir})
  const room = store.upsert(roomDef())
  assert.equal(store.bindSession(room.id,'current').ok,true)
  const before = fs.statSync(store.file)
  const again = store.bindSession(room.id,'current')
  assert.equal(again.changed,false)
  assert.equal(fs.statSync(store.file).ino,before.ino)
  assert.equal(fs.statSync(store.file).mtimeMs,before.mtimeMs)
  store.bindSession(room.id,'moved')
  assert.equal(new RoomStore({dataDir:dir}).byName(room.name).sessionId,'moved')
})
