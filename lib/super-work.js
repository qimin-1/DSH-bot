/**
 * Durable work-order ledger for the global supervisor.
 *
 * A "message to a chief" is not the unit of work; the tracked unit is one
 * work order with an objective, expected deliverable, acceptance evidence and
 * a lifecycle the host owns:
 * queued -> running -> reported -> verified -> delivered
 * (or failed / interrupted). `delivered` means the result was emitted into the
 * supervisor room, not merely written into notes.
 *
 * The file is the single source of truth. Every public method re-reads and
 * atomically rewrites it, so a restart cannot invent progress. An append to a
 * running order is serialized into a new chief turn instead of opening a
 * second writer; recovery after a restart only marks unknown outcomes, it
 * never replays a possibly-completed action.
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { redactSecrets } from './library.js'

export const WORK_STATUSES = ['queued', 'running', 'reported', 'verified', 'delivered', 'failed', 'interrupted']
const OPEN_STATUSES = new Set(WORK_STATUSES.filter((status) => status !== 'delivered'))
const MAX_EVENTS = 50
const MAX_ADDITIONS = 50
const MAX_OPEN_WORKS = 100
const MAX_WORKS = 250
const MAX_TEXT = { message: 4000, objective: 2000, artifact: 800, evidence: 1000, error: 1000 }

function clean(value, kind = 'message') {
  const cap = MAX_TEXT[kind] || 1000
  return redactSecrets(String(value == null ? '' : value)).replace(/\r\n/g, '\n').trim().slice(0, cap)
}

function stamp(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

function eventText(value, max = 4000) {
  return clean(value, 'message').slice(0, max)
}

export class SuperWorkStore {
  constructor(file) {
    this.file = file
  }

  #readState() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      const works = Array.isArray(raw.works) ? raw.works : []
      return {
        version: 1,
        works: works.filter((w) => w && typeof w === 'object' && Array.isArray(w.events)),
      }
    } catch (e) {
      if (e && e.code === 'ENOENT') return { version: 1, works: [] }
      // A corrupt ledger is preserved for forensics and starts clean; no
      // in-memory record can silently overwrite what was on disk.
      try { fs.renameSync(this.file, this.file + '.corrupt-' + Date.now()) } catch { /* read-only fs */ }
      return { version: 1, works: [] }
    }
  }

  #write(state) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = this.file + '.tmp-' + process.pid
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2))
    fs.renameSync(tmp, this.file)
    return state
  }

  #with(id, mutate) {
    const state = this.#readState()
    const work = state.works.find((w) => w.id === String(id || ''))
    if (!work) return { ok: false, error: 'no such work order' }
    const result = mutate(work)
    this.#write(state)
    return result
  }

  #event(work, kind, text) {
    work.events.push({ ts: Date.now(), kind, text: text ? eventText(text, 1200) : '' })
    while (work.events.length > MAX_EVENTS) work.events.shift()
    work.updatedAt = Date.now()
  }

  get(id) {
    return this.#readState().works.find((w) => w.id === String(id || '')) || null
  }

  list({ openOnly = false, limit = 0 } = {}) {
    const works = this.#readState().works
    const rows = openOnly ? works.filter((w) => OPEN_STATUSES.has(w.status)) : works.slice()
    const ordered = rows.sort((a, b) => stamp(b.updatedAt) - stamp(a.updatedAt))
    return limit > 0 ? ordered.slice(0, limit) : ordered
  }

  create({ room, chief, message, objective = '', artifact = '', evidence = [] } = {}) {
    const state = this.#readState()
    const open = state.works.filter((w) => OPEN_STATUSES.has(w.status)).length
    if (open >= MAX_OPEN_WORKS) return { ok: false, error: '开放工作单已达 ' + MAX_OPEN_WORKS + '，先处理或核对现有结果' }
    const objectiveText = clean(objective, 'objective')
    const order = {
      id: 'work-' + randomUUID(),
      room: String(room || '').slice(0, 80),
      chief: String(chief || '').slice(0, 64),
      message: clean(message, 'message'),
      objective: objectiveText || clean(message, 'objective'),
      artifact: clean(artifact, 'artifact'),
      evidenceRequired: (Array.isArray(evidence) ? evidence : [])
        .map((item) => clean(item, 'evidence')).filter(Boolean).slice(0, 10),
      status: 'queued',
      revision: 0,
      additions: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      startedAt: 0,
      reportedAt: 0,
      verifiedAt: 0,
      deliveredAt: 0,
      lastError: '',
      evidence: '',
      delivery: { text: '' },
      events: [],
    }
    if (!order.room || !order.chief || !order.message) return { ok: false, error: 'room/chief/message required' }
    this.#event(order, 'created', order.message)
    state.works.push(order)
    while (state.works.length > MAX_WORKS) {
      const firstDelivered = state.works.findIndex((w) => w.status === 'delivered')
      if (firstDelivered < 0) break
      state.works.splice(firstDelivered, 1)
    }
    this.#write(state)
    return { ok: true, work: order }
  }

  append(id, text) {
    const addition = clean(text, 'message')
    if (addition.length < 1) return { ok: false, error: '追加内容不能为空' }
    return this.#with(id, (work) => {
      if (work.status === 'delivered') return { ok: false, error: '工作单已交付，追加请另建工作单' }
      if (!['queued', 'running', 'reported'].includes(work.status)) {
        return { ok: false, error: '当前状态是 ' + work.status + '，先核对结果再追加' }
      }
      if (work.additions.length >= MAX_ADDITIONS) return { ok: false, error: '追加次数已达上限' }
      work.revision += 1
      work.additions.push({ ts: Date.now(), text: addition })
      if (work.status === 'reported') work.status = 'running'
      this.#event(work, 'appended', addition)
      return { ok: true, work }
    })
  }

  markRunning(id) {
    return this.#with(id, (work) => {
      if (work.status !== 'queued') return { ok: true, work, duplicate: true }
      work.status = 'running'
      if (!work.startedAt) work.startedAt = Date.now()
      this.#event(work, 'running', '')
      return { ok: true, work }
    })
  }

  markReported(id, text) {
    return this.#with(id, (work) => {
      if (['verified', 'delivered'].includes(work.status)) return { ok: true, work, duplicate: true }
      work.status = 'reported'
      work.reportedAt = Date.now()
      this.#event(work, 'reported', text)
      return { ok: true, work }
    })
  }

  markFailed(id, error) {
    return this.#with(id, (work) => {
      if (['failed', 'reported', 'verified', 'delivered'].includes(work.status)) return { ok: true, work, duplicate: true }
      work.status = 'failed'
      work.lastError = clean(error, 'error')
      this.#event(work, 'failed', work.lastError)
      return { ok: true, work }
    })
  }

  verify(id, evidence) {
    const proof = clean(evidence, 'evidence')
    if (proof.length < 2) return { ok: false, error: '核验必须写明看过的证据' }
    return this.#with(id, (work) => {
      if (work.status === 'delivered') return { ok: false, error: '工作单已交付' }
      if (work.status !== 'reported') return { ok: false, error: '只有主 Bot 已回复的工作单可以核验' }
      work.status = 'verified'
      work.verifiedAt = Date.now()
      work.evidence = proof
      this.#event(work, 'verified', proof)
      return { ok: true, work }
    })
  }

  deliver(id, text) {
    const body = clean(text, 'message')
    if (body.length < 1) return { ok: false, error: '交付内容不能为空' }
    return this.#with(id, (work) => {
      if (work.status === 'delivered') return { ok: true, work, duplicate: true }
      if (!['reported', 'verified', 'failed', 'interrupted'].includes(work.status)) {
        return { ok: false, error: '任务还在 ' + work.status + '，不能当作结果交付' }
      }
      work.status = 'delivered'
      work.deliveredAt = Date.now()
      work.delivery = { text: body }
      this.#event(work, 'delivered', body)
      return { ok: true, work }
    })
  }

  /** Mark only unknown outcomes after a restart; never replay the action. */
  recover(reason = '进程重启，结果未知') {
    const state = this.#readState()
    const changed = []
    for (const work of state.works) {
      if (work.status !== 'queued' && work.status !== 'running') continue
      work.status = 'interrupted'
      work.lastError = clean(reason, 'error')
      this.#event(work, 'interrupted', work.lastError)
      changed.push(work)
    }
    if (changed.length) this.#write(state)
    return changed
  }

  summary() {
    const works = this.list()
    const counts = WORK_STATUSES.reduce((acc, status) => ({ ...acc, [status]: 0 }), {})
    for (const work of works) counts[work.status] += 1
    return {
      total: works.length,
      openCount: works.filter((w) => OPEN_STATUSES.has(w.status)).length,
      counts,
      open: works.filter((w) => OPEN_STATUSES.has(w.status)).slice(0, 20).map((work) => ({
        id: work.id,
        room: work.room,
        objective: work.objective,
        status: work.status,
        revision: work.revision,
        additions: work.additions.length,
        updatedAt: work.updatedAt,
        lastError: work.lastError,
      })),
      awaitingVerification: counts.reported,
      interrupted: counts.interrupted,
    }
  }
}
