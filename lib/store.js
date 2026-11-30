/**
 * Durable room store: <dataDir>/rooms.json, atomic temp+rename, mtime+size
 * reload so an external edit is picked up instead of being overwritten by a
 * stale in-memory copy (the same lesson as dsh-perception 1.3.1/1.3.2).
 *
 * Two durability rules:
 * - an unparsable file never becomes an empty in-memory state: the last good
 *   copy stays authoritative, so the next bind/upsert cannot wipe the rooms;
 * - a file that is already corrupt at startup is moved to
 *   `rooms.json.corrupt-<ts>` instead of being overwritten, so the user can
 *   recover it by hand.
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { MAX_INSTRUCTIONS_CHARS, MAX_ROOM_TITLE, MAX_ROOM_GOAL, validateRoom } from './template.js'
import { normalizeAcpBinding, acpSignature } from './acp.js'
import { roleBrief } from './protocol.js'
import { BOT_CATALOG, MAIN_BOT } from './catalog.js'
import {
  DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_OUTPUT_TOKENS, DEFAULT_REASONING_EFFORT,
  REASONING_EFFORTS, MIN_CONTEXT_WINDOW, MAX_CONTEXT_WINDOW,
  MIN_MAX_OUTPUT_TOKENS, MAX_MAX_OUTPUT_TOKENS,
  normalizeContextWindow, normalizeMaxOutputTokens, normalizeReasoningEffort, normalizeRunConfig,
} from './run-config.js'

function now() { return Date.now() }

/** Strict integer used by an explicit operator edit; invalid input is an error. */
function strictInt(value, min, max) {
  if (typeof value === 'string' && value.trim() === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) return null
  return n
}

function emptyState() {
  return { version: 1, nextId: 1, rooms: [] }
}

/**
 * Old rooms stored the catalog's one-line duty as the whole persona. The
 * structured role card keeps that duty as `brief`, so an exact match is safe to
 * upgrade; a persona the operator edited no longer matches and is left alone.
 */
const LEGACY_ROLE_CARDS = new Map(
  [...BOT_CATALOG, MAIN_BOT].map((b) => [b.name, b]),
)

/** Fill fields added after the first rooms were written; keep every unknown key. */
function normalizeRoomRecord(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const bots = Array.isArray(r.bots) ? r.bots.map((b) => {
    if (!b || typeof b !== 'object') return b
    // Old rooms have neither field; an unreadable ACP record falls back to
    // native rather than launching an executable from a half-edited file.
    let acp = null
    if (b.acp && typeof b.acp === 'object' && !Array.isArray(b.acp)) {
      const n = normalizeAcpBinding(b.acp, { requireCommand: false })
      if (n.ok) acp = n.value
    }
    const card = LEGACY_ROLE_CARDS.get(String(b.name || ''))
    const oldPersona = typeof b.persona === 'string' ? b.persona : ''
    const migrated = Boolean(card && oldPersona.trim() === String(card.brief || '').trim())
    const persona = migrated ? card.persona : oldPersona
    return {
      ...b,
      persona,
      provider: typeof b.provider === 'string' ? b.provider : '',
      model: typeof b.model === 'string' ? b.model : '',
      brief: typeof b.brief === 'string' && b.brief.trim()
        ? b.brief.trim().slice(0, 180)
        : (migrated ? card.brief : roleBrief(persona)),
      contextWindow: normalizeContextWindow(b.contextWindow, DEFAULT_CONTEXT_WINDOW),
      maxOutputTokens: normalizeMaxOutputTokens(b.maxOutputTokens, DEFAULT_MAX_OUTPUT_TOKENS),
      reasoningEffort: normalizeReasoningEffort(b.reasoningEffort, DEFAULT_REASONING_EFFORT),
      // Internal, host-maintained estimate: how much of this bot's independent
      // child session has been consumed. It only drives session recycling.
      contextUsed: Number.isSafeInteger(b.contextUsed) && b.contextUsed > 0 ? b.contextUsed : 0,
      agent: b.agent === 'acp' && acp ? 'acp' : 'native',
      acp,
    }
  }) : []
  const lead = typeof r.lead === 'string' && r.lead
    ? r.lead
    : (bots[0] && bots[0].name ? bots[0].name : '')
  return {
    ...r,
    title: typeof r.title === 'string' ? r.title : String(r.name || ''),
    goal: typeof r.goal === 'string' ? r.goal : '',
    lead,
    basicInfoIds: Array.isArray(r.basicInfoIds)
      ? r.basicInfoIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0)
      : [],
    bots,
    routines: Array.isArray(r.routines) ? r.routines : [],
    playbooks: Array.isArray(r.playbooks) ? r.playbooks : [],
    pins: Array.isArray(r.pins) ? r.pins.filter((p) => p && typeof p === 'object'
      && typeof p.key === 'string' && p.key.length > 0
      && typeof p.text === 'string' && p.text.length > 0).slice(0, 50).map((p) => ({
      key: p.key.slice(0, 200),
      bot: typeof p.bot === 'string' ? p.bot.slice(0, 64) : '',
      who: typeof p.who === 'string' ? p.who.slice(0, 64) : '',
      text: p.text.slice(0, 4000),
      ts: Number.isFinite(Number(p.ts)) ? Number(p.ts) : 0,
    })) : [],
  }
}

function normalizeState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  return {
    version: 1,
    nextId: Number.isSafeInteger(s.nextId) && s.nextId > 0 ? s.nextId : 1,
    rooms: Array.isArray(s.rooms) ? s.rooms.map(normalizeRoomRecord) : [],
  }
}

export class RoomStore {
  constructor(options = {}) {
    this.dir = options.dataDir
      ? path.resolve(options.dataDir)
      : path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'teamkit')
    this.file = path.join(this.dir, 'rooms.json')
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
    // A broken external edit keeps the last good in-memory state; the next
    // persist repairs the file with the rooms instead of emptying them.
  }

  #read() {
    try {
      return { ok: true, state: normalizeState(JSON.parse(fs.readFileSync(this.file, 'utf8'))) }
    } catch (e) {
      return { ok: false, error: e }
    }
  }

  /** Preserve a corrupt file for manual recovery before starting empty. */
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

  list() {
    this.#reloadIfChanged()
    return this.state.rooms.slice()
  }

  get(id) {
    this.#reloadIfChanged()
    return this.state.rooms.find((r) => r.id === Number(id)) || null
  }

  byName(name) {
    this.#reloadIfChanged()
    return this.state.rooms.find((r) => r.name === name) || null
  }

  /** Insert or replace a room by name; returns the stored room. */
  upsert(room) {
    this.#reloadIfChanged()
    const existing = this.state.rooms.find((r) => r.name === room.name)
    if (existing) {
      const normalized = normalizeRoomRecord(room)
      normalized.basicInfoIds = existing.basicInfoIds || normalized.basicInfoIds
      // Pins are operator-created room data, not part of an installable
      // template; a re-import must not erase them.
      normalized.pins = Array.isArray(existing.pins) ? existing.pins : normalized.pins
      // A template imports native bots by design, but a re-import must not
      // silently unbind an operator's ACP pairing or reset the run settings
      // they tuned. Keep only those durable choices, not the old child/session.
      const oldBindings = new Map((existing.bots || []).map((b) => [b.name, b]))
      normalized.bots = (normalized.bots || []).map((b) => {
        const old = oldBindings.get(b.name)
        if (!old) return b
        return {
          ...b,
          ...(old.agent === 'acp' && old.acp ? { agent: 'acp', acp: old.acp } : {}),
          contextWindow: old.contextWindow,
          maxOutputTokens: old.maxOutputTokens,
          reasoningEffort: old.reasoningEffort,
          contextUsed: old.contextUsed,
        }
      })
      Object.assign(existing, normalized, { id: existing.id, createdAt: existing.createdAt, updatedAt: now() })
      this.#persist()
      return existing
    }
    const rec = normalizeRoomRecord({ ...room, id: this.state.nextId++, createdAt: now(), updatedAt: now() })
    this.state.rooms.push(rec)
    this.#persist()
    return rec
  }

  remove(id) {
    this.#reloadIfChanged()
    const i = this.state.rooms.findIndex((r) => r.id === Number(id))
    if (i < 0) return { ok: false, error: 'no room ' + id }
    const [gone] = this.state.rooms.splice(i, 1)
    this.#persist()
    return { ok: true, room: gone }
  }

  /** Edit room-level fields without touching bot bindings or the session. */
  updateRoom(id, patch) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    if (patch && typeof patch.instructions === 'string') {
      r.instructions = patch.instructions.slice(0, MAX_INSTRUCTIONS_CHARS)
    }
    if (patch && typeof patch.title === 'string') {
      r.title = patch.title.trim().slice(0, MAX_ROOM_TITLE) || r.name
    }
    if (patch && typeof patch.goal === 'string') {
      r.goal = patch.goal.trim().slice(0, MAX_ROOM_GOAL)
    }
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r }
  }

  /**
   * Select which shared basic-information entries enter this room's prompt.
   * The list is sanitized against the library's own id space; an unknown id is
   * harmless (it simply never resolves) but a non-positive/duplicate one is not
   * stored.
   */
  setBasicInfoIds(id, ids) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const seen = new Set()
    const next = []
    for (const raw of Array.isArray(ids) ? ids : []) {
      const n = Number(raw)
      if (!Number.isSafeInteger(n) || n <= 0 || seen.has(n)) continue
      seen.add(n)
      next.push(n)
      if (next.length >= 500) break
    }
    r.basicInfoIds = next
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r }
  }

  /**
   * Pin one transcript row. The key is derived by the panel from the event
   * timestamp/kind, so pinning is idempotent and survives a reload. The text is
   * bounded and never carries credentials from the prompt; the caller already
   * redacts room content before it reaches the panel.
   */
  pinMessage(id, pin) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const key = typeof (pin && pin.key) === 'string' ? pin.key.trim() : ''
    const text = typeof (pin && pin.text) === 'string' ? pin.text.trim() : ''
    if (!key || !text) return { ok: false, error: 'key and text required' }
    if (key.length > 200) return { ok: false, error: 'key too long' }
    if (text.length > 4000) return { ok: false, error: 'text too long' }
    const next = {
      key,
      bot: typeof pin.bot === 'string' ? pin.bot.slice(0, 64) : '',
      who: typeof pin.who === 'string' ? pin.who.slice(0, 64) : '',
      text: text.slice(0, 4000),
      ts: Number.isFinite(Number(pin.ts)) ? Number(pin.ts) : now(),
    }
    const pins = Array.isArray(r.pins) ? r.pins.filter((p) => p.key !== key) : []
    pins.unshift(next)
    r.pins = pins.slice(0, 50)
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r, pin: next }
  }

  unpinMessage(id, key) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const target = String(key || '')
    const before = Array.isArray(r.pins) ? r.pins.length : 0
    r.pins = (Array.isArray(r.pins) ? r.pins : []).filter((p) => p.key !== target)
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r, removed: before - r.pins.length }
  }

  /**
   * Edit one bot in place. A route or persona change invalidates the existing
   * child session: a resumed DSH child keeps the model and prompt it was
   * created with, so the next turn must spawn a fresh child to honor the edit.
   * Label-only edits keep the conversation.
   */
  updateBot(id, botName, patch) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const idx = (r.bots || []).findIndex((x) => x.name === botName)
    if (idx < 0) return { ok: false, error: 'no bot ' + botName }
    const old = r.bots[idx]
    const next = { ...old }
    if (patch && typeof patch.label === 'string') next.label = patch.label.trim().slice(0, 24)
    if (patch && typeof patch.persona === 'string') next.persona = patch.persona.trim()
    if (patch && typeof patch.provider === 'string') next.provider = patch.provider.trim()
    if (patch && typeof patch.model === 'string') next.model = patch.model.trim()
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'contextWindow')) {
      const n = strictInt(patch.contextWindow, MIN_CONTEXT_WINDOW, MAX_CONTEXT_WINDOW)
      if (n === null) return { ok: false, error: '上下文窗口必须是 ' + MIN_CONTEXT_WINDOW + '–' + MAX_CONTEXT_WINDOW + ' 的整数' }
      next.contextWindow = n
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'maxOutputTokens')) {
      const n = strictInt(patch.maxOutputTokens, MIN_MAX_OUTPUT_TOKENS, MAX_MAX_OUTPUT_TOKENS)
      if (n === null) return { ok: false, error: '最大输出必须是 ' + MIN_MAX_OUTPUT_TOKENS + '–' + MAX_MAX_OUTPUT_TOKENS + ' 的整数' }
      next.maxOutputTokens = n
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'reasoningEffort')) {
      const e = String(patch.reasoningEffort == null ? '' : patch.reasoningEffort).trim().toLowerCase()
      if (!REASONING_EFFORTS.includes(e)) return { ok: false, error: '思考深度必须是 ' + REASONING_EFFORTS.join('/') }
      next.reasoningEffort = e
    }
    if (patch && (patch.agent === 'native' || patch.agent === 'acp')) next.agent = patch.agent
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'acp')) {
      if (patch.acp == null) {
        next.acp = null
      } else {
        const acp = normalizeAcpBinding(patch.acp, { requireCommand: next.agent === 'acp' })
        if (!acp.ok) return { ok: false, error: acp.error }
        next.acp = acp.value
      }
    }
    // Switching to native keeps the stored ACP fields editable but inactive;
    // validation still enforces that an active ACP bot has a usable command.
    if (next.agent === 'acp' && !next.acp) return { ok: false, error: 'ACP 运行方式需要命令' }
    // A structured persona starts with role framing; keep the router's brief
    // aligned with the actual responsibility sentence after an edit.
    if (patch && typeof patch.persona === 'string') next.brief = roleBrief(next.persona)
    const candidate = { ...r, bots: r.bots.map((b, i) => (i === idx ? next : b)) }
    const err = validateRoom(candidate)
    if (err) return { ok: false, error: err }
    // A resumed DSH child keeps the maxTokens/reasoningEffort it was created
    // with, so those two changes require a fresh child. A context-budget change
    // only affects when the host recycles the session and keeps the child.
    const reset = String(old.persona || '') !== String(next.persona || '')
      || String(old.provider || '') !== String(next.provider || '')
      || String(old.model || '') !== String(next.model || '')
      || String(old.agent || 'native') !== String(next.agent || 'native')
      || Number(old.maxOutputTokens || 0) !== Number(next.maxOutputTokens || 0)
      || String(old.reasoningEffort || '') !== String(next.reasoningEffort || '')
      || acpSignature(old.acp) !== acpSignature(next.acp)
    Object.assign(old, next)
    if (reset) {
      delete old.childId
      old.seq = 0
    }
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r, reset }
  }

  /** Append members after one whole-room validation (names, cap, personas). */
  addBots(id, entries) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    if (!Array.isArray(entries) || !entries.length) return { ok: false, error: '没有要添加的成员' }
    const run = (b) => normalizeRunConfig(b)
    const incoming = entries.map((b) => ({
      name: String(b && b.name || '').trim(),
      label: b && b.label ? String(b.label).trim().slice(0, 24) : '',
      persona: String(b && b.persona || '').trim(),
      brief: String(b && b.brief || '').trim().slice(0, 180) || roleBrief(b && b.persona),
      provider: b && b.provider ? String(b.provider).trim() : '',
      model: b && b.model ? String(b.model).trim() : '',
      ...run(b || {}),
      contextUsed: 0,
      // A tool or a catalog picker can add members, but only the authenticated
      // bot settings route may choose an executable; new members start native.
      agent: 'native',
      acp: null,
    }))
    const candidate = { ...r, bots: [...(r.bots || []), ...incoming] }
    const err = validateRoom(candidate)
    if (err) return { ok: false, error: err }
    r.bots = candidate.bots
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r, added: incoming }
  }

  /** Record the live root session id once a room is materialized. */
  bindSession(id, sessionId) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    r.sessionId = sessionId
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r }
  }

  /** Record a bot's latest spawned child so turns can resume across restarts. */
  bindChild(id, botName, childId, seq) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const b = (r.bots || []).find((x) => x.name === botName)
    if (!b) return { ok: false, error: 'no bot ' + botName }
    b.childId = childId
    b.seq = seq
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r }
  }

  /**
   * Forget a child after a failed run. `bindChild` happens before the result
   * settles so concurrent sends can resume; if that run never produced text,
   * keeping the id would make every later send resume a dead session.
   */
  clearChild(id, botName) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const b = (r.bots || []).find((x) => x.name === botName)
    if (!b) return { ok: false, error: 'no bot ' + botName }
    delete b.childId
    b.seq = 0
    b.contextUsed = 0
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r }
  }

  /**
   * Approximate the child-session token use so a long-lived bot can be
   * recycled at its per-bot budget. The estimate is deliberately conservative;
   * DSH's own compaction remains authoritative for the model's hard window.
   */
  addContextUsage(id, botName, tokens) {
    const n = Math.max(0, Math.min(10_000_000, Math.round(Number(tokens) || 0)))
    if (!n) return { ok: true, changed: false }
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const b = (r.bots || []).find((x) => x.name === botName)
    if (!b) return { ok: false, error: 'no bot ' + botName }
    b.contextUsed = Math.max(0, Number(b.contextUsed) || 0) + n
    r.updatedAt = now()
    this.#persist()
    return { ok: true, changed: true, contextUsed: b.contextUsed }
  }

  /** Forget a bot's independent child session and its usage estimate. */
  resetContext(id, botName) {
    return this.clearChild(id, botName)
  }

  stats() {
    this.#reloadIfChanged()
    let bots = 0
    let acpBots = 0
    for (const r of this.state.rooms) {
      const list = r.bots || []
      bots += list.length
      for (const b of list) if (b.agent === 'acp') acpBots += 1
    }
    return { rooms: this.state.rooms.length, bots, acpBots }
  }
}