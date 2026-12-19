/**
 * Room-owned task board used when the host's native Agent Teams mode is not
 * enabled for that room's root session. The native board needs Team mode,
 * whose prompt/tools conflict with this plugin's own coordination protocol,
 * so new rooms keep Team mode off and store their board here instead.
 *
 * Shapes match the native TeamTaskView (id/revision/subject/description/
 * status/blockedBy/writeScopes/ownerName/ready/writeScopeWarnings) so the
 * panel, supervisor brief and teamkit tasks tool do not need a second model.
 */
import { redactSecrets } from './library.js'

export const LOCAL_TASKS_MAX = 200
const MAX_SUBJECT = 200
const MAX_DESCRIPTION = 16384

function text(value, max = 256) {
  return redactSecrets(String(value == null ? '' : value)).replace(/\r\n?/g, '\n').trim().slice(0, max)
}

function stamp(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

function taskNumber(id) {
  const m = /^task-(\d+)$/.exec(String(id || ''))
  const n = m ? Number(m[1]) : 0
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

function nextTaskId(tasks, prefix = 'task') {
  let max = 0
  for (const task of tasks) {
    // A plain string turns "\d" into a literal "d"; a character class keeps the match real.
    const match = new RegExp('^' + prefix + '-([0-9]+)$').exec(String(task.id || ''))
    if (match) max = Math.max(max, Number(match[1]) || 0)
  }
  let n = max + 1
  const used = new Set(tasks.map((task) => task.id))
  while (used.has(prefix + '-' + n)) n += 1
  return prefix + '-' + n
}

export function normalizeLocalTasks(raw) {
  const out = []
  const used = new Set()
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== 'object') continue
    let id = text(item.id, 80)
    if (!id || used.has(id)) continue
    const subject = text(item.subject, MAX_SUBJECT)
    if (!subject) continue
    used.add(id)
    const status = ['pending', 'in_progress', 'completed'].includes(item.status) ? item.status : 'pending'
    const blockedBy = [...new Set((Array.isArray(item.blockedBy) ? item.blockedBy : [])
      .map((x) => text(x, 80)).filter((x) => x && x !== id))]
    const writeScopes = [...new Set((Array.isArray(item.writeScopes) ? item.writeScopes : [])
      .map((x) => text(x, 200)).filter(Boolean))]
    const ownerName = text(item.ownerName, 64)
    const revision = Number.isSafeInteger(Number(item.revision)) && Number(item.revision) > 0 ? Number(item.revision) : 1
    out.push({
      id,
      revision,
      subject,
      description: text(item.description, MAX_DESCRIPTION) || subject,
      status,
      ...(ownerName ? { ownerName } : {}),
      blockedBy,
      writeScopes,
      ...(text(item.dispatchKey, 180) ? { dispatchKey: text(item.dispatchKey, 180) } : {}),
      ...(text(item.workId, 100) ? { workId: text(item.workId, 100) } : {}),
      ...(text(item.threadId, 150) ? { threadId: text(item.threadId, 150) } : {}),
      ...(text(item.lastError, 500) ? { lastError: text(item.lastError, 500) } : {}),
      ...(stamp(item.createdAt) ? { createdAt: stamp(item.createdAt) } : {}),
      ...(stamp(item.updatedAt) ? { updatedAt: stamp(item.updatedAt) } : {}),
    })
    if (out.length >= LOCAL_TASKS_MAX) break
  }
  return out
}

function readyOf(tasks, task) {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  return task.status === 'pending' && task.blockedBy.every((id) => byId.get(id)?.status === 'completed')
}

function view(tasks, task) {
  return {
    id: task.id,
    revision: task.revision,
    subject: task.subject,
    description: task.description,
    status: task.status,
    ...(task.ownerName ? { ownerName: task.ownerName } : {}),
    ...(task.dispatchKey ? { dispatchKey: task.dispatchKey } : {}),
    ...(task.workId ? { workId: task.workId } : {}),
    ...(task.threadId ? { threadId: task.threadId } : {}),
    ...(task.lastError ? { lastError: task.lastError } : {}),
    blockedBy: [...task.blockedBy],
    writeScopes: [...task.writeScopes],
    ready: readyOf(tasks, task),
    writeScopeWarnings: [],
    createdAt: stamp(task.createdAt),
    updatedAt: stamp(task.updatedAt),
  }
}

export function listLocalTasks(tasks) {
  const list = normalizeLocalTasks(tasks)
  return list.map((task) => view(list, task))
}

export function createLocalTask(tasks, request = {}) {
  const list = normalizeLocalTasks(tasks)
  const subject = text(request.subject, MAX_SUBJECT)
  if (!subject) return { ok: false, error: '任务标题不能为空' }
  // A dispatch that is replayed (a resume) must find its task even on a full board.
  const dispatchKey = text(request.dispatchKey, 180)
  if (dispatchKey) {
    const existing = list.find((task) => task.dispatchKey === dispatchKey)
    if (existing) return { ok: true, duplicate: true, task: view(list, existing), tasks: list }
  }
  if (list.length >= LOCAL_TASKS_MAX) return { ok: false, error: '任务数量已达上限' }
  const description = text(request.description, MAX_DESCRIPTION) || subject
  const byId = new Map(list.map((task) => [task.id, task]))
  const blockedBy = []
  for (const raw of Array.isArray(request.blockedBy) ? request.blockedBy : []) {
    const id = text(raw, 80)
    if (!id) continue
    if (!byId.has(id)) return { ok: false, error: '依赖任务不存在：' + id }
    if (!blockedBy.includes(id)) blockedBy.push(id)
  }
  const at = Date.now()
  const task = {
    id: nextTaskId(list, request.idPrefix === 'dispatch' ? 'dispatch' : 'task'),
    revision: 1,
    subject,
    description,
    status: 'pending',
    blockedBy,
    writeScopes: [],
    ...(dispatchKey ? { dispatchKey } : {}),
    ...(text(request.workId, 100) ? { workId: text(request.workId, 100) } : {}),
    ...(text(request.threadId, 150) ? { threadId: text(request.threadId, 150) } : {}),
    createdAt: at,
    updatedAt: at,
  }
  list.push(task)
  return { ok: true, task: view(list, task), tasks: list }
}

export function updateLocalTask(tasks, request = {}) {
  const list = normalizeLocalTasks(tasks)
  const index = list.findIndex((task) => task.id === String(request.taskId || ''))
  if (index < 0) return { ok: false, error: '任务不存在' }
  const current = list[index]
  if (Number(request.expectedRevision) !== current.revision) {
    return { ok: false, error: '任务已被更新，请刷新后重试' }
  }
  const action = String(request.action || '')
  const actor = text(request.actor, 64)
  let next
  if (action === 'claim') {
    if (current.status !== 'pending') return { ok: false, error: '只有待认领任务可以认领' }
    if (!readyOf(list, current)) return { ok: false, error: '任务还有未完成的依赖，暂时不能认领' }
    next = { ...current, status: 'in_progress', ownerName: actor || '操作者' }
    delete next.lastError
  } else if (action === 'release') {
    if (current.status !== 'in_progress') return { ok: false, error: '只有进行中的任务可以释放' }
    next = { ...current, status: 'pending' }
    delete next.ownerName
    delete next.lastError
  } else if (action === 'complete') {
    if (current.status !== 'in_progress') return { ok: false, error: '只有进行中的任务可以完成' }
    next = { ...current, status: 'completed' }
    delete next.lastError
  } else if (action === 'fail') {
    // Internal lifecycle action for automatic dispatch tasks. A failed turn is
    // not a completed task: it returns to pending with the reason preserved.
    if (!['pending', 'in_progress'].includes(current.status)) return { ok: false, error: '只有未完成的任务可以标记失败' }
    next = { ...current, status: 'pending', lastError: text(request.error, 500) || '任务未完成' }
    delete next.ownerName
  } else if (action === 'reopen') {
    if (current.status !== 'completed') return { ok: false, error: '只有已完成的任务可以重新打开' }
    next = { ...current, status: 'pending' }
    delete next.ownerName
    delete next.lastError
  } else {
    return { ok: false, error: '不支持的任务操作' }
  }
  next.revision = current.revision + 1
  next.updatedAt = Date.now()
  list[index] = next
  return { ok: true, task: view(list, next), tasks: list }
}
