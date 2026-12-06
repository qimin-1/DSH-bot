/**
 * Read-only, evidence-bearing cross-room brief for the global supervisor.
 *
 * This module owns classification only. The host supplies the current room,
 * event, work and task snapshots; it performs no model, UI, filesystem or DSH
 * service calls. A brief deliberately distinguishes activity from evidence of
 * completion so "queued" can never be rendered as "done" by the orchestrator.
 */
import { redactSecrets } from './library.js'

const OPEN_STATUSES = new Set(['pending', 'in_progress', 'blocked'])
const MAX_OPEN_TASKS = 12

function text(value, max = 240) {
  return redactSecrets(String(value == null ? '' : value)).replace(/\s+/g, ' ').trim().slice(0, max)
}

function stamp(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

function eventRef(event) {
  if (!event) return null
  const detail = event.detail || {}
  return {
    kind: text(event.kind, 40),
    ts: stamp(event.ts),
    ...(detail.bot ? { bot: text(detail.bot, 64) } : {}),
  }
}

function taskStatus(task) {
  return text(task && task.status, 32).toLowerCase() || 'unknown'
}

function taskOwner(task) {
  return text(task && (task.ownerName || task.owner || task.assignee), 80)
}

function taskRow(task) {
  const status = taskStatus(task)
  const blockedBy = Array.isArray(task && task.blockedBy)
    ? task.blockedBy.map((id) => text(id, 80)).filter(Boolean).slice(0, 12)
    : []
  return {
    id: text(task && task.id, 80),
    subject: text(task && (task.subject || task.title || task.description), 160),
    status,
    owner: taskOwner(task),
    ready: task && task.ready === false ? false : true,
    blockedBy,
  }
}

function summarizeTasks(tasks) {
  const list = Array.isArray(tasks) ? tasks : []
  const counts = { total: list.length, pending: 0, in_progress: 0, completed: 0, blocked: 0, unownedOpen: 0, unknown: 0 }
  const open = []
  const unowned = []
  const blocked = []
  for (const task of list) {
    const row = taskRow(task)
    if (Object.hasOwn(counts, row.status)) counts[row.status] += 1
    else counts.unknown += 1
    if (OPEN_STATUSES.has(row.status)) open.push(row)
    const isBlocked = row.status === 'blocked' || (row.status === 'pending' && row.ready === false)
    if (isBlocked) {
      blocked.push(row)
      if (row.status !== 'blocked') counts.blocked += 1
    }
    if (OPEN_STATUSES.has(row.status) && !row.owner) {
      unowned.push(row)
      counts.unownedOpen += 1
    }
  }
  return {
    counts,
    open: open.slice(0, MAX_OPEN_TASKS),
    openTruncated: Math.max(0, open.length - MAX_OPEN_TASKS),
    unowned: unowned.slice(0, MAX_OPEN_TASKS).map((task) => task.id),
    blocked: blocked.slice(0, MAX_OPEN_TASKS).map((task) => task.id),
  }
}

function summarizeEvents(events, truncated = false) {
  const list = Array.isArray(events) ? events : []
  const counts = { replies: 0, failures: 0, paused: 0, supervisorMessages: 0, supervisorCallbacks: 0 }
  let lastEvent = null
  let lastReply = null
  let lastFailure = null
  let lastPaused = null
  let lastSupervisorMessage = null
  let lastSupervisorCallback = null
  let failureText = ''
  let pausedText = ''
  // A pause belongs to one bot, so "has it been resumed" has to be answered per
  // bot. In a relay or a broadcast another member's reply must not clear a
  // durable, operator-resumable pause that is still open.
  const lastReplyByBot = new Map()
  for (const event of list) {
    if (!event || typeof event !== 'object') continue
    if (!lastEvent || stamp(event.ts) >= lastEvent.ts) lastEvent = eventRef(event)
    if (event.kind === 'reply' && !(event.detail && event.detail.interim)) {
      counts.replies += 1
      const ref = eventRef(event)
      if (!lastReply || ref.ts >= lastReply.ts) lastReply = ref
      const bot = text(event.detail && event.detail.bot, 64)
      if (bot && (!lastReplyByBot.has(bot) || ref.ts > lastReplyByBot.get(bot))) lastReplyByBot.set(bot, ref.ts)
    } else if (event.kind === 'send-failed' || event.kind === 'chain-error') {
      counts.failures += 1
      if (!lastFailure || stamp(event.ts) >= lastFailure.ts) {
        lastFailure = eventRef(event)
        failureText = text(event.detail && (event.detail.error || event.detail.message), 320)
      }
    } else if (event.kind === 'send-paused') {
      // A resumable pause is not a hard failure, but it must never look like an
      // idle room: the turn stopped with no reply and someone has to resume it.
      counts.paused += 1
      if (!lastPaused || stamp(event.ts) >= lastPaused.ts) {
        lastPaused = eventRef(event)
        pausedText = text(event.detail && (event.detail.error || event.detail.message), 320)
      }
    } else if (event.kind === 'supervisor-message') {
      counts.supervisorMessages += 1
      if (!lastSupervisorMessage || stamp(event.ts) >= lastSupervisorMessage.ts) lastSupervisorMessage = eventRef(event)
    } else if (event.kind === 'supervisor-callback') {
      counts.supervisorCallbacks += 1
      if (!lastSupervisorCallback || stamp(event.ts) >= lastSupervisorCallback.ts) lastSupervisorCallback = eventRef(event)
    }
  }
  // The pause is open until the bot that paused answers again.
  const pausedBot = lastPaused ? lastPaused.bot || '' : ''
  const resumedBy = pausedBot ? lastReplyByBot.get(pausedBot) : undefined
  const pauseOpen = Boolean(lastPaused) && !(resumedBy !== undefined && resumedBy > lastPaused.ts)
  return {
    counts,
    lastEvent,
    lastReply,
    lastFailure,
    lastPaused,
    failureText,
    pausedText,
    lastSupervisorMessage,
    lastSupervisorCallback,
    pauseOpen,
    awaitingReceipts: Math.max(0, counts.supervisorMessages - counts.supervisorCallbacks),
    // The window is bounded by both a record count and a byte budget, so this
    // must come from the reader: "no failure in the window" is not evidence of
    // no failure when the window did not hold everything recent.
    windowLimited: truncated || list.length >= 200,
  }
}

function summarizeWork(work, meta) {
  const rows = Array.isArray(work) ? work : []
  const running = rows.filter((row) => row && !row.endedAt).map((row) => ({
    bot: text(row.bot, 64),
    stage: text(row.stage, 32),
    startedAt: stamp(row.startedAt),
    updatedAt: stamp(row.updatedAt),
  }))
  const m = meta && typeof meta === 'object' ? meta : {}
  return {
    running,
    queued: Math.max(0, Number(m.queue) || 0),
    queueBots: Array.isArray(m.queueBots) ? m.queueBots.map((bot) => text(bot, 64)).filter(Boolean).slice(0, 12) : [],
    lastEventAt: stamp(m.lastEventAt),
  }
}

function roomBrief(input) {
  const room = input.room || {}
  const events = summarizeEvents(input.events, input.eventsTruncated === true)
  const work = summarizeWork(input.work, input.meta)
  const taskError = text(input.taskError, 320)
  const tasks = summarizeTasks(input.tasks)
  const signals = []
  if (taskError) signals.push('task_read_failed')
  if (work.running.length) signals.push('running')
  if (work.queued) signals.push('queued')
  if (tasks.counts.blocked) signals.push('blocked_tasks')
  if (tasks.unowned.length) signals.push('unowned_open')
  // Recency decides between "the last thing that happened was a hard failure"
  // and "the last thing that happened was a pause". A fixed priority would let
  // a pause mask the failure that followed it on the resume attempt.
  const failedLast = Boolean(events.lastFailure)
    && (!events.lastReply || events.lastFailure.ts > events.lastReply.ts)
    && (!events.lastPaused || events.lastFailure.ts >= events.lastPaused.ts)
  const pausedOpen = Boolean(events.lastPaused) && !failedLast && events.pauseOpen
  if (failedLast) signals.push('latest_turn_failed')
  if (pausedOpen) signals.push('paused_turn')
  if (events.awaitingReceipts) signals.push('awaiting_receipt')
  let status = 'idle'
  if (taskError) status = 'partial'
  else if (work.running.length || work.queued) status = 'in_progress'
  else if (events.awaitingReceipts) status = 'waiting'
  else if (pausedOpen) status = 'waiting'
  else if (failedLast) status = 'failed'
  else if (tasks.counts.blocked) status = 'blocked'
  const evidence = [
    events.lastReply, events.lastFailure, events.lastPaused,
    events.lastSupervisorCallback, events.lastSupervisorMessage, events.lastEvent,
  ]
    .filter(Boolean)
    .filter((row, index, rows) => rows.findIndex((other) => other.kind === row.kind && other.ts === row.ts) === index)
    .slice(0, 6)
  return {
    name: text(room.name, 80),
    title: text(room.title, 120),
    goal: text(room.goal, 320),
    lead: text(room.lead, 64),
    members: Array.isArray(room.bots) ? room.bots.length : 0,
    status,
    signals,
    work,
    tasks,
    taskError,
    events,
    evidence,
  }
}

/** Build one bounded snapshot. Inputs are current observations, never a cache. */
export function buildSupervisorBrief({ rows, generatedAt = Date.now() } = {}) {
  const rooms = (Array.isArray(rows) ? rows : []).map(roomBrief)
  const totals = {
    rooms: rooms.length,
    members: rooms.reduce((n, room) => n + room.members, 0),
    running: rooms.reduce((n, room) => n + room.work.running.length, 0),
    queued: rooms.reduce((n, room) => n + room.work.queued, 0),
    blockedTasks: rooms.reduce((n, room) => n + room.tasks.counts.blocked, 0),
    unownedOpenTasks: rooms.reduce((n, room) => n + room.tasks.counts.unownedOpen, 0),
    awaitingReceipts: rooms.reduce((n, room) => n + room.events.awaitingReceipts, 0),
    pausedTurns: rooms.filter((room) => room.signals.includes('paused_turn')).length,
    recentFailures: rooms.filter((room) => room.signals.includes('latest_turn_failed')).length,
    taskReadFailures: rooms.filter((room) => room.taskError).length,
    attentionRooms: rooms.filter((room) => room.signals.length).length,
  }
  return {
    ok: true,
    generatedAt: stamp(generatedAt),
    readOnly: true,
    completionPolicy: {
      dispatched: 'accepted work only; never evidence of completion',
      replied: 'a member or chief answer; report it as reported, not independently verified',
      verified: 'requires a concrete artifact, task state or checkable evidence',
      blocked: 'name the missing dependency, why it prevents progress and the next owner/action',
      freshness: 're-read this brief before a new status answer; old snapshots are not current truth',
    },
    totals,
    attention: rooms.filter((room) => room.signals.length).map((room) => ({
      room: room.name,
      status: room.status,
      signals: room.signals,
      evidence: room.evidence,
    })),
    rooms,
  }
}
