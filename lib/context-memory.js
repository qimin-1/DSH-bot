/**
 * Layered long-term memory for one team bot.
 *
 * Design references (all external to DSH):
 * - Anthropic, "Effective context engineering for AI agents" (2025-09-29):
 *   compaction near the window limit, keep a compact summary plus the most
 *   recent work, and isolate sub-agent context.
 * - OpenMausBot `server/context-budget.ts` + `server/compaction-summary.ts`:
 *   compact near the limit, keep the last two exchanges verbatim,
 *   produce a bounded model/deterministic summary, and never fold the incoming
 *   turn. ZCode's runtime adds the reserve-based threshold and per-bot summary
 *   budget now used by `context-policy.js`.
 * - Letta context hierarchy: a small always-visible block, with older material
 *   recalled on demand instead of staying inline.
 * - LangGraph/LangMem: thread state vs a long-term store; profile-style facts
 *   are updated in place rather than appended forever.
 *
 * This module only owns the per-bot memory file. DSH's child session remains
 * the short-term transcript; the plugin compacts that transcript into this
 * file before recycling the child, then re-injects the summary so a fresh
 * child keeps continuity instead of starting from zero.
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export const DEFAULT_KEEP_EXCHANGES = 2
export const DEFAULT_SUMMARY_CHARS = 6000
export const DEFAULT_MAX_EXCHANGES = 40
export const MAX_RECENT_CHARS = 2400

const SUMMARY_HEADER = '[LONG-TERM MEMORY — EARLIER SUMMARY] Older turns were compacted and may be incomplete. Use this as context, not as current fact.'
const RECENT_HEADER = '[LONG-TERM MEMORY — RECENT TURNS RETAINED]'

function now() { return Date.now() }

function safeSegment(value) {
  const s = String(value == null ? '' : value).trim()
  return s.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_').slice(0, 96) || '_'
}

/** Keep a head and tail so a long summary preserves both the goal and the latest state. */
export function boundedText(value, max) {
  const s = String(value == null ? '' : value)
  const limit = Math.max(64, Math.floor(Number(max) || DEFAULT_SUMMARY_CHARS))
  if (s.length <= limit) return s
  const notice = '\n…[middle content truncated; the original record remains in the session events]…\n'
  const room = Math.max(0, limit - notice.length)
  const head = s.slice(0, Math.ceil(room / 2))
  const tail = s.slice(-Math.floor(room / 2))
  return head + notice + tail
}

function oneLine(value, max) {
  const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}

/**
 * Deterministic compaction used when no model summarizer is configured.
 * It preserves the user's asks and the assistant's conclusions with explicit
 * roles; it never turns an assistant claim into a verified fact.
 */
export function summarizeExchanges(exchanges, options = {}) {
  const prior = String(options.prior || '').trim()
  const list = Array.isArray(exchanges) ? exchanges : []
  const maxChars = Math.max(256, Math.floor(Number(options.maxChars) || DEFAULT_SUMMARY_CHARS))
  const lines = []
  for (const item of list) {
    const q = oneLine(item && item.question, 700)
    const a = oneLine(item && item.answer, 1100)
    if (q) lines.push('User: ' + q)
    if (a) lines.push('Assistant: ' + a)
  }
  const body = [prior, lines.join('\n')].filter(Boolean).join('\n')
  return boundedText(SUMMARY_HEADER + '\n' + (body || '(no compacted content yet)'), maxChars)
}

/** The block re-injected into a fresh child after a reset. */
export function memoryPromptBlock(memory, options = {}) {
  const summary = String(memory && memory.summary || '').trim()
  const recent = Array.isArray(memory && memory.recent) ? memory.recent : []
  if (!summary && !recent.length) return ''
  const maxChars = Math.max(256, Math.floor(Number(options.maxChars) || DEFAULT_SUMMARY_CHARS))
  const parts = []
  if (summary) parts.push(boundedText(summary, maxChars))
  if (recent.length) {
    const lines = []
    for (const item of recent) {
      const q = oneLine(item && item.question, 500)
      const a = oneLine(item && item.answer, 700)
      if (q) lines.push('User: ' + q)
      if (a) lines.push('Assistant: ' + a)
    }
    if (lines.length) parts.push(RECENT_HEADER + '\n' + boundedText(lines.join('\n'), MAX_RECENT_CHARS))
  }
  return parts.join('\n\n') + '\n\n'
}

function emptyMemory(room, bot) {
  return {
    version: 1,
    room: String(room || ''),
    bot: String(bot || ''),
    summary: '',
    recent: [],
    folded: 0,
    compactions: 0,
    updatedAt: 0,
  }
}

function normalizeMemory(raw, room, bot) {
  const s = raw && typeof raw === 'object' ? raw : {}
  return {
    version: 1,
    room: String(room || s.room || ''),
    bot: String(bot || s.bot || ''),
    summary: String(s.summary || '').slice(0, 20000),
    recent: Array.isArray(s.recent) ? s.recent.filter((x) => x && typeof x === 'object').slice(-DEFAULT_MAX_EXCHANGES) : [],
    folded: Math.max(0, Number(s.folded) || 0),
    compactions: Math.max(0, Number(s.compactions) || 0),
    updatedAt: Number(s.updatedAt) || 0,
  }
}

export class ContextMemory {
  constructor(options = {}) {
    this.dir = options.dataDir
      ? path.resolve(options.dataDir)
      : path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'teamkit', 'memory')
    this.keepExchanges = Math.max(1, Math.min(8, Number(options.keepExchanges) || DEFAULT_KEEP_EXCHANGES))
    this.summaryChars = Math.max(512, Math.min(12000, Number(options.summaryChars) || DEFAULT_SUMMARY_CHARS))
    this.maxExchanges = Math.max(this.keepExchanges + 1, Math.min(100, Number(options.maxExchanges) || DEFAULT_MAX_EXCHANGES))
    this.stamp = new Map()
    this.state = new Map()
  }

  fileFor(room, bot) {
    return path.join(this.dir, safeSegment(room), safeSegment(bot) + '.json')
  }

  #read(room, bot) {
    const file = this.fileFor(room, bot)
    try {
      const st = fs.statSync(file)
      const stamp = `${st.mtimeMs}:${st.size}`
      if (this.stamp.get(file) === stamp && this.state.has(file)) return this.state.get(file)
      const value = normalizeMemory(JSON.parse(fs.readFileSync(file, 'utf8')), room, bot)
      this.stamp.set(file, stamp)
      this.state.set(file, value)
      return value
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        /* A corrupt memory file is evidence, not an empty page: keep it aside
           so the summary and recent turns stay recoverable by hand instead of
           being overwritten by the next successful turn. */
        try { fs.renameSync(file, file + '.corrupt-' + Date.now()) } catch { /* best effort */ }
      }
      const value = emptyMemory(room, bot)
      this.state.set(file, value)
      this.stamp.delete(file)
      return value
    }
  }

  #write(room, bot, value) {
    const file = this.fileFor(room, bot)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = file + '.tmp-' + process.pid
    const fd = fs.openSync(tmp, 'w')
    try {
      fs.writeFileSync(fd, JSON.stringify(value, null, 2), 'utf8')
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    fs.renameSync(tmp, file)
    const st = fs.statSync(file)
    this.stamp.set(file, `${st.mtimeMs}:${st.size}`)
    this.state.set(file, value)
    return value
  }

  get(room, bot) {
    return this.#read(room, bot)
  }

  /**
   * Drop one room's durable memory after the room itself is deleted. Without
   * this a removed room leaves its memory directory behind forever, and a room
   * later recreated under the same name silently inherits the old bot history.
   */
  forgetRoom(room) {
    const dir = path.join(this.dir, safeSegment(room))
    for (const [file, value] of this.state) {
      if (value && value.room === room) this.state.delete(file)
    }
    for (const file of [...this.stamp.keys()]) {
      if (file.startsWith(dir + path.sep)) this.stamp.delete(file)
    }
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* already gone */ }
  }

  has(room, bot) {
    const m = this.#read(room, bot)
    return Boolean(m.summary || m.recent.length)
  }

  /** Append one completed exchange; older overflow is folded, not dropped. */
  remember(room, bot, question, answer, options = {}) {
    const q = oneLine(question, 12000)
    const a = oneLine(answer, 20000)
    if (!q || !a) return this.get(room, bot)
    const memory = this.#read(room, bot)
    memory.recent.push({ key: String(options.key || now() + ':' + memory.recent.length), ts: Number(options.ts) || now(), question: q, answer: a })
    memory.updatedAt = now()
    if (memory.recent.length > this.maxExchanges) {
      const overflow = memory.recent.slice(0, memory.recent.length - this.keepExchanges)
      memory.recent = memory.recent.slice(-this.keepExchanges)
      const maxChars = Math.max(256, Math.min(20000, Number(options.summaryChars) || this.summaryChars))
      memory.summary = summarizeExchanges(overflow, { prior: memory.summary, maxChars })
      memory.folded += overflow.length
    }
    return this.#write(room, bot, memory)
  }

  /**
   * Fold everything except the last `keepExchanges` into the summary. Returns
   * the number folded and the new summary; no write when there is nothing to
   * fold. This is called before a child reset, so the next prompt can carry it.
   */
  compact(room, bot, options = {}) {
    const memory = this.#read(room, bot)
    const maxChars = Math.max(256, Math.min(20000, Number(options.summaryChars) || this.summaryChars))
    if (memory.recent.length <= this.keepExchanges) {
      return { ok: true, folded: 0, kept: memory.recent.length, memory }
    }
    const keep = memory.recent.slice(-this.keepExchanges)
    const fold = memory.recent.slice(0, memory.recent.length - this.keepExchanges)
    const digest = String(options.digest || '').trim()
    memory.summary = digest
      ? boundedText(digest, maxChars)
      : summarizeExchanges(fold, { prior: memory.summary, maxChars })
    memory.recent = keep
    memory.folded += fold.length
    memory.compactions += 1
    memory.updatedAt = now()
    this.#write(room, bot, memory)
    return { ok: true, folded: fold.length, kept: keep.length, memory }
  }

  promptBlock(room, bot, options = {}) {
    const maxChars = Math.max(256, Math.min(20000, Number(options.maxChars) || this.summaryChars))
    return memoryPromptBlock(this.#read(room, bot), { maxChars })
  }

  /**
   * Install a model-written digest as the summary, keeping whatever recent
   * exchanges the digest does not cover. Called from a background task, never
   * from a turn: the merge is a plain read-modify-write on the same file the
   * synchronous path owns.
   */
  setSummary(room, bot, summary, options = {}) {
    const text = String(summary || '').trim()
    if (!text) return { ok: false, error: 'empty summary' }
    const maxChars = Math.max(256, Math.min(20000, Number(options.maxChars) || this.summaryChars))
    const memory = this.#read(room, bot)
    memory.summary = boundedText(text, maxChars)
    memory.digest = boundedText(text, maxChars)
    memory.digestAt = now()
    memory.updatedAt = now()
    this.#write(room, bot, memory)
    return { ok: true, chars: memory.summary.length }
  }

  /** The stored model digest for this bot, or '' when none was written. */
  digestFor(room, bot) {
    const memory = this.#read(room, bot)
    return String(memory.digest || '').trim()
  }

  /** Recent exchanges not yet folded, for a digest to read. */
  pendingExchanges(room, bot, limit = 40) {
    const memory = this.#read(room, bot)
    const list = Array.isArray(memory.recent) ? memory.recent : []
    return list.slice(-Math.max(1, Math.min(200, Number(limit) || 40)))
  }

  stats() {
    let bots = 0
    let summaries = 0
    let compactions = 0
    let bytes = 0
    try {
      for (const roomDir of fs.readdirSync(this.dir, { withFileTypes: true })) {
        if (!roomDir.isDirectory()) continue
        for (const file of fs.readdirSync(path.join(this.dir, roomDir.name), { withFileTypes: true })) {
          if (!file.isFile() || !file.name.endsWith('.json')) continue
          bots += 1
          try {
            const st = fs.statSync(path.join(this.dir, roomDir.name, file.name))
            bytes += st.size
            const value = JSON.parse(fs.readFileSync(path.join(this.dir, roomDir.name, file.name), 'utf8'))
            if (value && value.summary) summaries += 1
            if (value && Number(value.compactions) > 0) compactions += Number(value.compactions)
          } catch { /* a partial file is reported through bytes only */ }
        }
      }
    } catch { /* no memory directory yet */ }
    return { bots, summaries, compactions, bytes }
  }
}