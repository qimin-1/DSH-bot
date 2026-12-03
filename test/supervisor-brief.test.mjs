import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSupervisorBrief } from '../lib/supervisor-brief.js'

const room = (name, bots = 2) => ({
  name,
  title: name + ' title',
  goal: 'goal for ' + name,
  lead: 'chief',
  bots: Array.from({ length: bots }, (_, i) => ({ name: 'bot-' + i })),
})

const event = (ts, kind, detail = {}) => ({ ts, kind, detail })

test('brief separates live work, reported replies, failures and actual task evidence', () => {
  const brief = buildSupervisorBrief({
    generatedAt: 1000,
    rows: [
      {
        room: room('research', 3),
        events: [
          event(100, 'reply', { bot: 'scout' }),
          event(200, 'supervisor-message', { to: 'chief' }),
        ],
        work: [{ bot: 'chief', stage: 'tool', startedAt: 150, updatedAt: 180 }],
        meta: { queue: 1, queueBots: ['analyst'], lastEventAt: 180 },
        tasks: [
          { id: 't1', subject: 'waiting dependency', status: 'pending', ready: false, blockedBy: ['t0'] },
          { id: 't2', subject: 'unowned analysis', status: 'in_progress' },
          { id: 't3', subject: 'finished evidence', status: 'completed', ownerName: 'scout' },
        ],
      },
      {
        room: room('ops'),
        events: [event(200, 'send-failed', { bot: 'chief', error: 'old failure' }), event(300, 'reply', { bot: 'chief' })],
        tasks: [],
      },
      {
        room: room('eng'),
        events: [event(100, 'reply', { bot: 'chief' }), event(400, 'send-failed', { bot: 'chief', error: 'provider failed' })],
        tasks: [],
      },
    ],
  })
  assert.equal(brief.ok, true)
  assert.equal(brief.readOnly, true)
  assert.equal(brief.generatedAt, 1000)
  assert.equal(brief.totals.rooms, 3)
  assert.equal(brief.totals.members, 7)
  assert.equal(brief.totals.running, 1)
  assert.equal(brief.totals.queued, 1)
  assert.equal(brief.totals.blockedTasks, 1)
  assert.equal(brief.totals.unownedOpenTasks, 2)
  assert.equal(brief.totals.awaitingReceipts, 1)
  assert.equal(brief.totals.recentFailures, 1)
  const research = brief.rooms.find((row) => row.name === 'research')
  assert.equal(research.status, 'in_progress')
  assert.deepEqual(research.work.queueBots, ['analyst'])
  assert.equal(research.tasks.counts.completed, 1)
  assert.equal(research.tasks.open.length, 2)
  assert.ok(research.signals.includes('awaiting_receipt'))
  assert.ok(research.signals.includes('blocked_tasks'))
  assert.ok(research.signals.includes('unowned_open'))
  const ops = brief.rooms.find((row) => row.name === 'ops')
  assert.equal(ops.status, 'idle')
  assert.ok(!ops.signals.includes('latest_turn_failed'), 'a later reply supersedes the older failure signal')
  const eng = brief.rooms.find((row) => row.name === 'eng')
  assert.equal(eng.status, 'failed')
  assert.equal(eng.events.failureText, 'provider failed')
  assert.match(brief.completionPolicy.dispatched, /never evidence of completion/)
  assert.match(brief.completionPolicy.replied, /not independently verified/)
  assert.ok(brief.attention.some((row) => row.room === 'eng' && row.evidence.some((ref) => ref.ts === 400)))
})

test('a failed task read is unknown, never an empty healthy board', () => {
  const brief = buildSupervisorBrief({ rows: [{ room: room('eng'), taskError: 'materialize failed', tasks: [] }] })
  const row = brief.rooms[0]
  assert.equal(row.status, 'partial')
  assert.equal(row.taskError, 'materialize failed')
  assert.ok(row.signals.includes('task_read_failed'))
  assert.equal(brief.totals.taskReadFailures, 1)
  assert.equal(row.tasks.counts.total, 0)
})

test('open task lists are bounded without undercounting the global totals', () => {
  const tasks = Array.from({ length: 15 }, (_, i) => ({ id: 't' + i, subject: 'task ' + i, status: 'pending' }))
  const brief = buildSupervisorBrief({ rows: [{ room: room('large'), tasks }] })
  const row = brief.rooms[0]
  assert.equal(row.tasks.open.length, 12)
  assert.equal(row.tasks.openTruncated, 3)
  assert.equal(row.tasks.unowned.length, 12)
  assert.equal(row.tasks.counts.unownedOpen, 15)
  assert.equal(brief.totals.unownedOpenTasks, 15)
})

test('brief redacts failure text and does not mutate source snapshots', () => {
  const rows = [{
    room: room('secure'),
    events: [event(10, 'send-failed', { bot: 'chief', error: 'api_key=abcdef1234567890 failed' })],
  }]
  const before = JSON.stringify(rows)
  const brief = buildSupervisorBrief({ rows })
  assert.equal(JSON.stringify(rows), before)
  assert.ok(!JSON.stringify(brief).includes('abcdef1234567890'))
  assert.match(brief.rooms[0].events.failureText, /\[redacted\]/)
})

test('an empty installation returns a valid zero brief', () => {
  const brief = buildSupervisorBrief({ rows: [], generatedAt: 42 })
  assert.equal(brief.generatedAt, 42)
  assert.equal(brief.totals.rooms, 0)
  assert.deepEqual(brief.attention, [])
  assert.deepEqual(brief.rooms, [])
})
