/**
 * Structured receipt for a completed room assignment.
 *
 * The human-readable callback still exists, but coordinators also need a
 * lossless record they can inspect later: who answered, which board task it
 * belonged to, what changed, and which artifacts are evidence. This module is
 * deliberately pure: it reads the room record, never starts work or writes it.
 */
import { redactSecrets } from './library.js'

const TEXT_LIMIT = 12000
const ARTIFACT_LIMIT = 20

function clean(value, max = TEXT_LIMIT) {
  return redactSecrets(String(value == null ? '' : value)).replace(/\r\n?/g, '\n').trim().slice(0, max)
}

function artifactRows(bot) {
  return (Array.isArray(bot?.artifacts) ? bot.artifacts : []).slice(0, ARTIFACT_LIMIT).map((a) => ({
    path: String(a.path || ''),
    root: String(a.root || ''),
    size: Number(a.size) || 0,
    mtime: Number(a.mtime) || 0,
    ext: String(a.ext || ''),
    updatedAt: Number(a.updatedAt) || 0,
  }))
}

function taskRows(room, member) {
  const tasks = Array.isArray(room.tasks) ? room.tasks : []
  const task = tasks.find((t) => t.id === member.dispatchTaskId)
    || tasks.find((t) => member.dispatchKey && t.dispatchKey === member.dispatchKey)
  if (!task) return null
  return {
    id: task.id,
    revision: Number(task.revision) || 1,
    subject: clean(task.subject, 200),
    status: task.status,
    ownerName: clean(task.ownerName, 64),
    blockedBy: Array.isArray(task.blockedBy) ? task.blockedBy.slice() : [],
    lastError: clean(task.lastError, 500),
    createdAt: Number(task.createdAt) || 0,
    updatedAt: Number(task.updatedAt) || 0,
  }
}

function workRow(work) {
  if (!work) return null
  return {
    id: work.id,
    status: work.status,
    objective: clean(work.objective || work.message, 1000),
    revision: Number(work.revision) || 0,
    lastError: clean(work.lastError, 500),
    reportedAt: Number(work.reportedAt) || 0,
    verifiedAt: Number(work.verifiedAt) || 0,
    deliveredAt: Number(work.deliveredAt) || 0,
    evidence: clean(work.evidence, 2000),
  }
}

export function buildCallbackPack({ room, threadId = '', members = [], work = null, now = Date.now() } = {}) {
  const bots = new Map((Array.isArray(room?.bots) ? room.bots : []).map((b) => [b.name, b]))
  const rows = members.map((member) => {
    const bot = bots.get(member.bot) || {}
    const error = clean(member.error, 1200)
    const text = clean(member.text, TEXT_LIMIT)
    return {
      bot: String(member.bot || ''),
      label: clean(bot.label || member.bot, 80),
      agent: bot.agent || 'native',
      ok: !error,
      error,
      text,
      dispatchKey: clean(member.dispatchKey, 180),
      task: taskRows(room, member),
      artifacts: artifactRows(bot),
    }
  })
  const succeeded = rows.filter((row) => row.ok).length
  const failed = rows.length - succeeded
  const roomName = String(room?.name || '')
  const workId = work?.id || ''
  return {
    version: 1,
    id: 'callback-' + (workId || threadId || rows[0]?.dispatchKey || now),
    room: { id: room?.id, name: roomName, title: clean(room?.title || roomName, 120) },
    threadId: String(threadId || ''),
    workId,
    status: work?.status || (failed ? 'failed' : 'reported'),
    ok: failed === 0,
    summary: {
      members: rows.length,
      succeeded,
      failed,
      tasks: rows.filter((row) => row.task).length,
      artifacts: rows.reduce((n, row) => n + row.artifacts.length, 0),
    },
    members: rows,
    work: workRow(work),
    text: rows.map((row) => row.error || row.text).filter(Boolean).join('\n\n').slice(0, TEXT_LIMIT),
    reportedAt: Number(now) || Date.now(),
    evidence: {
      tasks: '/api/teamkit/tasks?room=' + encodeURIComponent(roomName),
      events: '/api/teamkit/events?room=' + encodeURIComponent(roomName) + '&limit=50',
      artifacts: '/api/teamkit/workspace/files?room=' + encodeURIComponent(roomName),
    },
  }
}
