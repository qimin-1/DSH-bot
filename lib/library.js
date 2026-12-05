/**
 * Durable knowledge library for a team workspace.
 *
 * Two collections live in one atomically-written file:
 * - basic information: operator-owned facts (title, content, category) that a
 *   room can select and inject into every bot turn as a fact source;
 * - user archive: answered question/answer pairs from room transcripts, kept
 *   for later lookup. Archive answers are historical, so prompts present them
 *   as reference material, never as current facts.
 *
 * The file is local runtime data. Nothing here reads a credential source or
 * calls a network. Obvious key-shaped values are redacted before persistence,
 * because a pasted question is not a safe place for a live secret.
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { hasSecret, maskSecrets } from './secret-mask.js'

/** Bounds keep one local file predictable and the panel paginated. */
export const MAX_BASIC_ITEMS = 500
export const MAX_QA_PAIRS = 10000
export const MAX_BASIC_TITLE = 80
export const MAX_BASIC_CONTENT = 4000
export const MAX_BASIC_CATEGORY = 32
export const MAX_QA_TEXT = 20000
export const DEFAULT_QA_PAGE = 50
export const MAX_QA_PAGE = 200

const SECRET_PATTERNS = [
  [/\b(?:sk-[A-Za-z0-9_-]{8,}|ck_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9_-]{8,}|xoxb-[A-Za-z0-9-]{8,})\b/gi, '[redacted]'],
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [redacted]'],
  [/\b(Basic)\s+[A-Za-z0-9+/]{16,}={0,2}/gi, '$1 [redacted]'],
  [/(\bmysql\b[^\n]{0,120}?\s-p)(\S+)/gi, '$1[redacted]'],
  [/(--?(?:password|passwd|token|api[-_]?key|secret)(?:=|\s+))([^\s]+)/gi, '$1[redacted]'],
  [/\b([A-Z0-9_]*(?:TOKEN|KEY|SECRET|PASSWORD)[A-Z0-9_]*)=([^\s]+)/gi, '$1=[redacted]'],
]

const ASSIGN_RE = /\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S+/i
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._-]{8,}/i

/** Replace key-shaped values without flattening the surrounding text. */
export function redactSecrets(value) {
  let s = String(value == null ? '' : value)
  // Span detection first: it covers the shapes a flat rule list cannot see
  // (PEM blocks, JWTs, cloud access keys, fine-grained tokens, URL passwords)
  // and merges overlaps, so a token inside a larger credential is never left
  // half-visible. The assignment rules below then cover the generic
  // `KEY=value` / `Bearer …` forms that carry no recognisable prefix.
  s = maskSecrets(s)
  for (const [re, replacement] of SECRET_PATTERNS) s = s.replace(re, replacement)
  return s
}

/** True when text clearly contains a credential assignment, not merely a word. */
export function looksSecretLike(value) {
  const s = String(value || '')
  // The span detector covers the prefixed shapes; the assignment forms cover a
  // credential written as `password=hunter2` with no recognisable prefix.
  return hasSecret(s) || ASSIGN_RE.test(s) || BEARER_RE.test(s) || /\bsk-[A-Za-z0-9_-]{8,}\b/.test(s)
}

function now() { return Date.now() }

function emptyState() {
  return { version: 1, nextBasicId: 1, nextQaId: 1, basicInfo: [], qa: [] }
}

function text(value, max) {
  return String(value == null ? '' : value).trim().slice(0, max)
}

function normalizeState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  return {
    version: 1,
    nextBasicId: Number.isSafeInteger(s.nextBasicId) && s.nextBasicId > 0 ? s.nextBasicId : 1,
    nextQaId: Number.isSafeInteger(s.nextQaId) && s.nextQaId > 0 ? s.nextQaId : 1,
    basicInfo: Array.isArray(s.basicInfo) ? s.basicInfo.filter((x) => x && typeof x === 'object') : [],
    qa: Array.isArray(s.qa) ? s.qa.filter((x) => x && typeof x === 'object') : [],
  }
}

function basicTitle(content, title) {
  const t = text(title, MAX_BASIC_TITLE)
  if (t) return t
  const flat = String(content || '').replace(/\s+/g, ' ').trim()
  return flat.length > 24 ? flat.slice(0, 23) + '…' : (flat || '未命名')
}

/** Shape one basic-information record for both storage and the panel. */
export function normalizeBasic(raw, id) {
  const content = redactSecrets(text(raw && raw.content, MAX_BASIC_CONTENT))
  return {
    id: Number.isSafeInteger(id) && id > 0 ? id : 0,
    title: basicTitle(content, raw && raw.title),
    content,
    category: text(raw && raw.category, MAX_BASIC_CATEGORY),
    sortOrder: Number.isFinite(Number(raw && raw.sortOrder)) ? Number(raw.sortOrder) : 0,
    createdAt: Number(raw && raw.createdAt) || now(),
    updatedAt: Number(raw && raw.updatedAt) || 0,
  }
}

function normalizePair(raw, id) {
  return {
    id: Number.isSafeInteger(id) && id > 0 ? id : Number(raw && raw.id) || 0,
    room: text(raw && raw.room, 64),
    roomTitle: text(raw && raw.roomTitle, 120),
    roomGoal: text(raw && raw.roomGoal, 300),
    asker: text(raw && raw.asker, 80) || '用户',
    bot: text(raw && raw.bot, 64),
    botLabel: text(raw && raw.botLabel, 120),
    question: redactSecrets(text(raw && raw.question, MAX_QA_TEXT)),
    answer: redactSecrets(text(raw && raw.answer, MAX_QA_TEXT)),
    answered: Boolean(raw && raw.answered),
    createdAt: Number(raw && raw.createdAt) || now(),
    answeredAt: Number(raw && raw.answeredAt) || 0,
  }
}

/**
 * The bank is shared by every DSH agent (normal conversations, Super Agent and
 * Team Rooms), so its default directory is not one plugin's private data dir.
 * The constructor still accepts an explicit directory for tests and custom
 * deployments, and can copy a pre-shared teamkit file on first use.
 */
export class LibraryStore {
  constructor(options = {}) {
    this.dir = options.dataDir
      ? path.resolve(options.dataDir)
      : path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'context-bank')
    this.file = path.join(this.dir, 'library.json')
    // One-time copy from the pre-shared teamkit file. Never delete the source:
    // an older plugin build may still read it after a rollback.
    if (!fs.existsSync(this.file) && options.migrateFrom && fs.existsSync(options.migrateFrom)) {
      try {
        fs.mkdirSync(this.dir, { recursive: true })
        fs.copyFileSync(options.migrateFrom, this.file)
      } catch { /* a failed migration leaves an empty bank; the source stays intact */ }
    }
    this.stamp = null
    const first = this.#read()
    if (first.ok) {
      this.state = first.state
    } else {
      this.state = emptyState()
      this.#quarantine()
    }
    this.#stampNow()
  }

  #stampNow() {
    try {
      const st = fs.statSync(this.file)
      this.stamp = `${st.mtimeMs}:${st.size}`
    } catch { this.stamp = null }
  }

  #reloadIfChanged() {
    let stamp = null
    try {
      const st = fs.statSync(this.file)
      stamp = `${st.mtimeMs}:${st.size}`
    } catch {
      this.stamp = null
      return
    }
    if (this.stamp === stamp) return
    this.stamp = stamp
    const res = this.#read()
    if (res.ok) this.state = res.state
    // A malformed external edit keeps the last good state; the next write
    // repairs the file rather than turning the library into an empty one.
  }

  #read() {
    try {
      return { ok: true, state: normalizeState(JSON.parse(fs.readFileSync(this.file, 'utf8'))) }
    } catch (e) {
      return { ok: false, error: e }
    }
  }

  #quarantine() {
    try {
      const st = fs.statSync(this.file)
      if (!st.size) return
      fs.renameSync(this.file, this.file + '.corrupt-' + Date.now())
    } catch { /* nothing to preserve */ }
  }

  #persist() {
    fs.mkdirSync(this.dir, { recursive: true })
    const tmp = this.file + '.tmp-' + process.pid
    const fd = fs.openSync(tmp, 'w')
    try {
      fs.writeFileSync(fd, JSON.stringify(this.state, null, 2), 'utf8')
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(tmp, this.file)
    this.#stampNow()
  }

  listBasic() {
    this.#reloadIfChanged()
    return this.state.basicInfo.slice().sort((a, b) => {
      const so = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0)
      return so || (Number(a.id) || 0) - (Number(b.id) || 0)
    })
  }

  getBasic(id) {
    this.#reloadIfChanged()
    return this.state.basicInfo.find((x) => x.id === Number(id)) || null
  }

  addBasic(raw) {
    this.#reloadIfChanged()
    const content = text(raw && raw.content, MAX_BASIC_CONTENT)
    if (!content) return { ok: false, error: '基础信息内容不能为空' }
    if (looksSecretLike(content)) return { ok: false, error: '基础信息不能保存凭据；请改用密钥服务' }
    if (this.state.basicInfo.length >= MAX_BASIC_ITEMS) {
      return { ok: false, error: '基础信息最多 ' + MAX_BASIC_ITEMS + ' 条' }
    }
    const item = normalizeBasic({ ...raw, content }, this.state.nextBasicId++)
    this.state.basicInfo.push(item)
    this.#persist()
    return { ok: true, item }
  }

  updateBasic(id, patch) {
    this.#reloadIfChanged()
    const item = this.state.basicInfo.find((x) => x.id === Number(id))
    if (!item) return { ok: false, error: '基础信息不存在' }
    const content = text(patch && patch.content, MAX_BASIC_CONTENT)
    if (!content) return { ok: false, error: '基础信息内容不能为空' }
    if (looksSecretLike(content)) return { ok: false, error: '基础信息不能保存凭据；请改用密钥服务' }
    item.title = basicTitle(content, patch && patch.title)
    item.content = redactSecrets(content)
    item.category = text(patch && patch.category, MAX_BASIC_CATEGORY)
    if (patch && Number.isFinite(Number(patch.sortOrder))) item.sortOrder = Number(patch.sortOrder)
    item.updatedAt = now()
    this.#persist()
    return { ok: true, item }
  }

  removeBasic(id) {
    this.#reloadIfChanged()
    const i = this.state.basicInfo.findIndex((x) => x.id === Number(id))
    if (i < 0) return { ok: false, error: '基础信息不存在' }
    const [removed] = this.state.basicInfo.splice(i, 1)
    this.#persist()
    return { ok: true, item: removed }
  }

  /** Entries a room selected, in display order. */
  basicForRoom(room) {
    const ids = Array.isArray(room && room.basicInfoIds) ? room.basicInfoIds.map(Number).filter((n) => n > 0) : []
    if (!ids.length) return []
    const wanted = new Set(ids)
    return this.listBasic().filter((x) => wanted.has(Number(x.id)))
  }

  /**
   * Archive one answered turn. A repeated question in the same room updates
   * the existing answer instead of filling the library with duplicates.
   */
  addQa(room, question, answer, bot) {
    this.#reloadIfChanged()
    const q = redactSecrets(text(question, MAX_QA_TEXT))
    const a = redactSecrets(text(answer, MAX_QA_TEXT))
    if (!q || !a) return { ok: false, error: '问答内容为空' }
    const roomName = text(room && room.name, 64)
    if (!roomName) return { ok: false, error: '房间名为空' }
    const existing = this.state.qa.find((x) => x.room === roomName && x.question === q)
    if (existing) {
      existing.answer = a
      existing.answered = true
      existing.answeredAt = now()
      existing.bot = text(bot && bot.name, 64)
      existing.botLabel = text(bot && (bot.label || bot.name), 120)
      existing.roomTitle = text(room.title || room.name, 120)
      existing.roomGoal = text(room.goal, 300)
      this.#persist()
      return { ok: true, item: existing, updated: true }
    }
    if (this.state.qa.length >= MAX_QA_PAIRS) {
      return { ok: false, error: '用户信息库已达 ' + MAX_QA_PAIRS + ' 组上限' }
    }
    const item = normalizePair({
      room: roomName,
      roomTitle: room.title || roomName,
      roomGoal: room.goal || '',
      asker: '用户',
      bot: bot && bot.name,
      botLabel: bot && (bot.label || bot.name),
      question: q,
      answer: a,
      answered: true,
      createdAt: now(),
      answeredAt: now(),
    }, this.state.nextQaId++)
    this.state.qa.push(item)
    this.#persist()
    return { ok: true, item, updated: false }
  }

  /** One archived pair by id, for a direct fetch from any agent. */
  getQa(id) {
    this.#reloadIfChanged()
    return this.state.qa.find((x) => x.id === Number(id)) || null
  }

  /**
   * Search across rooms. Summaries describe the filtered set (not just the
   * current page), so the drawer can show the true room count while paging.
   */
  searchQa(options = {}) {
    this.#reloadIfChanged()
    const needle = String(options.q || '').trim().toLowerCase()
    const room = String(options.room || '').trim()
    const limit = Math.max(1, Math.min(Number(options.limit) || DEFAULT_QA_PAGE, MAX_QA_PAGE))
    const offset = Math.max(0, Number(options.offset) || 0)
    const matched = this.state.qa.filter((x) => {
      if (room && x.room !== room) return false
      if (!needle) return true
      return [x.room, x.roomTitle, x.roomGoal, x.question, x.answer, x.bot, x.botLabel]
        .some((v) => String(v || '').toLowerCase().includes(needle))
    }).slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0) || (Number(b.id) || 0) - (Number(a.id) || 0))

    const byRoom = new Map()
    for (const x of matched) {
      let s = byRoom.get(x.room)
      if (!s) {
        s = {
          room: x.room,
          title: x.roomTitle || x.room,
          goal: x.roomGoal || '',
          count: 0,
          answered: 0,
          lastAt: 0,
        }
        byRoom.set(x.room, s)
      }
      s.count++
      if (x.answered) s.answered++
      s.lastAt = Math.max(Number(s.lastAt) || 0, Number(x.createdAt) || 0)
      if (!s.title && x.roomTitle) s.title = x.roomTitle
      if (!s.goal && x.roomGoal) s.goal = x.roomGoal
    }
    const rooms = Array.from(byRoom.values()).sort((a, b) => (Number(b.lastAt) || 0) - (Number(a.lastAt) || 0))
    return {
      ok: true,
      total: matched.length,
      rooms,
      pairs: matched.slice(offset, offset + limit),
      offset,
      limit,
      hasMore: offset + limit < matched.length,
    }
  }

  /**
   * Remove one archived pair. The user owns this local history; a two-step
   * confirmation lives in the panel, while the server still requires the flag.
   */
  removeQa(id) {
    this.#reloadIfChanged()
    const i = this.state.qa.findIndex((x) => x.id === Number(id))
    if (i < 0) return { ok: false, error: '问答不存在' }
    const [removed] = this.state.qa.splice(i, 1)
    this.#persist()
    return { ok: true, item: removed }
  }

  stats() {
    this.#reloadIfChanged()
    const rooms = new Set(this.state.qa.map((x) => x.room).filter(Boolean))
    return {
      basicInfo: this.state.basicInfo.length,
      qa: this.state.qa.length,
      qaRooms: rooms.size,
      answered: this.state.qa.filter((x) => x.answered).length,
    }
  }
}