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
import { readJsonOrQuarantine, validateRows, writeJsonAtomic } from './durable-json.js'
import { randomUUID } from 'node:crypto'
import { redactSecrets } from './library.js'

export const WORK_STATUSES = ['queued', 'running', 'waiting_input', 'reported', 'verified', 'delivered', 'failed', 'interrupted', 'cancelled']
const CLOSED_STATUSES = new Set(['delivered', 'cancelled'])
const OPEN_STATUSES = new Set(WORK_STATUSES.filter((status) => !CLOSED_STATUSES.has(status)))
const MAX_EVENTS = 50
const MAX_ADDITIONS = 50
const MAX_OPEN_WORKS = 100
const MAX_WORKS = 250
/** How long an identical, still-queued order is treated as the same request. */
const REPEAT_WINDOW_MS = 2 * 60 * 1000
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
    return readJsonOrQuarantine(this.file, (raw) => {
      const works = validateRows(raw?.works, 'works', (w) =>
        typeof w.id === 'string' && Array.isArray(w.events)
        && (w.additions === undefined || Array.isArray(w.additions)))
      for (const w of works) {
        w.additions ??= []
        w.revision ??= w.additions.length
      }
      return { version: 1, ...raw, works }
    }, () => ({ version: 1, works: [] }))
  }

  #write(state) {
    writeJsonAtomic(this.file, state)
    return state
  }

  #with(id, mutate) {
    const state = this.#readState()
    const work = state.works.find((w) => w.id === String(id || ''))
    if (!work) return { ok: false, error: 'no such work order' }
    const result = mutate(work)
    if (result.ok && !result.duplicate) this.#write(state)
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

  create({ room, chief, message, objective = '', artifact = '', evidence = [], assignment } = {}) {
    const state = this.#readState()
    const open = state.works.filter((w) => OPEN_STATUSES.has(w.status)).length
    if (open >= MAX_OPEN_WORKS) return { ok: false, error: '开放工作单已达 ' + MAX_OPEN_WORKS + '，先处理或核对现有结果' }
    const objectiveText = clean(objective, 'objective')
    const order = {
      id: 'work-' + randomUUID(),
      ...(assignment?{assignment}:{}),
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
      question: null,
      cancelReason: '',
      delivery: { text: '' },
      events: [],
    }
    if (!order.room || !order.chief || !order.message) return { ok: false, error: 'room/chief/message required' }
    // A retried tool call (the host replays a step after a transport hiccup)
    // or a supervisor that repeats itself must not open the same order twice:
    // an identical order created moments ago and still queued is this one.
    const repeatFrom = Date.now() - REPEAT_WINDOW_MS
    const repeat = state.works.find((w) => w.status === 'queued' && w.room === order.room && w.chief === order.chief
      && w.message === order.message && w.objective === order.objective && stamp(w.createdAt) >= repeatFrom)
    if (repeat) return { ok: true, work: repeat, duplicate: true }
    this.#event(order, 'created', order.message)
    state.works.push(order)
    while (state.works.length > MAX_WORKS) {
      const firstClosed = state.works.findIndex((w) => CLOSED_STATUSES.has(w.status))
      if (firstClosed < 0) break
      state.works.splice(firstClosed, 1)
    }
    this.#write(state)
    return { ok: true, work: order }
  }

  checkpoint(id, patch) {
    return this.#with(id,work=>{
      if(!work.assignment||work.status!=='running')return {ok:false,error:'工单状态已变更'}
      Object.assign(work.assignment,patch)
      return {ok:true,work}
    })
  }

  resume(id,roomId) {
    return this.#with(id,work=>{
      if(!work.assignment||work.assignment.roomId!==roomId||!['failed','interrupted'].includes(work.status))
        return {ok:false,error:'当前任务不可恢复，请核对最新状态'}
      work.status='running'
      this.#event(work,'resumed','从检查点继续，先核对已完成操作')
      return {ok:true,work}
    })
  }

  /** Reopen a plain supervisor work order after an operator resume. */
  reopen(id,roomName) {
    return this.#with(id,work=>{
      if(work.assignment||String(work.room)!==String(roomName||''))
        return {ok:false,error:'工作单不属于这个房间'}
      if(!['failed','interrupted','queued','running'].includes(work.status))
        return {ok:false,error:'当前工作单是 '+work.status+'，不能继续'}
      work.status='running'
      work.lastError=''
      this.#event(work,'resumed','从检查点继续，先核对已完成操作')
      return {ok:true,work}
    })
  }

  append(id, text) {
    const addition = redactSecrets(String(text||'')).trim().slice(0,22000)
    if (addition.length < 1) return { ok: false, error: '追加内容不能为空' }
    return this.#with(id, (work) => {
      if (work.status === 'delivered') return { ok: false, error: '工作单已交付，追加请另建工作单' }
      if (work.status === 'cancelled') return { ok: false, error: '工作单已取消，追加请另建工作单' }
      if (!['queued', 'running', 'waiting_input', 'reported'].includes(work.status)) {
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

  /**
   * The working bot pauses its tracked order to ask the supervisor a blocking
   * question. The order keeps its id and history: an answer resumes the same
   * turn instead of opening a second work item.
   */
  ask(id, question) {
    const text = clean(question, 'message')
    if (text.length < 2) return { ok: false, error: '提问内容不能为空' }
    return this.#with(id, (work) => {
      if (work.status === 'waiting_input') return { ok: false, error: '这个工作单已经有待回答的问题' }
      if (work.status !== 'running') return { ok: false, error: '只有正在执行的工作单可以提问，当前是 ' + work.status }
      work.status = 'waiting_input'
      work.question = { text, askedAt: Date.now(), answeredAt: 0, answer: '' }
      this.#event(work, 'asked', text)
      return { ok: true, work }
    })
  }

  /** Record the worker's final text while a question stays open; never closes it. */
  noteWaitReply(id, text) {
    const body = clean(text, 'message')
    if (!body) return { ok: true, duplicate: true }
    return this.#with(id, (work) => {
      if (work.status !== 'waiting_input') return { ok: true, work, duplicate: true }
      this.#event(work, 'waiting-reply', body)
      return { ok: true, work }
    })
  }

  /** The supervisor answers; the order becomes runnable again on the same id. */
  answer(id, text) {
    const body = clean(text, 'message')
    if (body.length < 1) return { ok: false, error: '回答内容不能为空' }
    return this.#with(id, (work) => {
      if (work.status !== 'waiting_input' || !work.question) {
        return { ok: false, error: '工作单当前是 ' + work.status + '，没有待回答的问题' }
      }
      work.question.answer = body
      work.question.answeredAt = Date.now()
      work.status = 'running'
      this.#event(work, 'answered', body)
      return { ok: true, work }
    })
  }

  /** Stop an open order; a late reply is ignored instead of reviving it. */
  cancel(id, reason = '已取消') {
    const why = clean(reason, 'error') || '已取消'
    return this.#with(id, (work) => {
      if (work.status === 'delivered') return { ok: false, error: '工作单已交付，不能取消' }
      if (work.status === 'cancelled') return { ok: true, work, duplicate: true }
      work.status = 'cancelled'
      work.cancelReason = why
      this.#event(work, 'cancelled', why)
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
      if (work.status === 'cancelled') return { ok: false, error: '工作单已取消，迟到回执不再接收', work }
      if (work.status === 'waiting_input') {
        const body = clean(text, 'message')
        if (body) this.#event(work, 'waiting-reply', body)
        return { ok: true, work, waiting: true }
      }
      if (['verified', 'delivered'].includes(work.status)) return { ok: true, work, duplicate: true }
      work.status = 'reported'
      work.reportedAt = Date.now()
      this.#event(work, 'reported', text)
      return { ok: true, work }
    })
  }

  /** Persist the structured receipt beside the human-readable work order. */
  attachCallback(id, pack) {
    return this.#with(id, (work) => {
      if (!pack || typeof pack !== 'object') return { ok: false, error: 'callback pack required' }
      work.callback = pack
      this.#event(work, 'callback', pack.status || (pack.ok ? 'reported' : 'failed'))
      return { ok: true, work }
    })
  }

  markFailed(id, error) {
    return this.#with(id, (work) => {
      if (work.status === 'cancelled') return { ok: true, work, duplicate: true }
      if (work.status === 'waiting_input') {
        // The turn failed while its question is still open. Keep the question:
        // an answer can start a fresh turn, or the supervisor can cancel.
        work.lastError = clean(error, 'error')
        this.#event(work, 'waiting-failed', work.lastError)
        return { ok: true, work, waiting: true }
      }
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
      if (work.status === 'cancelled') return { ok: false, error: '工作单已取消' }
      if (work.status === 'waiting_input') return { ok: false, error: '工作单在等待回答，先回答或取消' }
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
      if (work.status === 'cancelled') return { ok: false, error: '工作单已取消，不能当作结果交付' }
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
        ...(work.status === 'waiting_input' && work.question
          ? { question: work.question.text, askedAt: work.question.askedAt }
          : {}),
      })),
      awaitingVerification: counts.reported,
      awaitingAnswer: counts.waiting_input,
      interrupted: counts.interrupted,
      cancelled: counts.cancelled,
    }
  }
}
