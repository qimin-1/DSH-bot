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
import { JsonSnapshot, nextRecordId, validateRows } from './durable-json.js'
import { pauseTurnCheckpoint } from './turn-checkpoint.js'
import path from 'node:path'
import os from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { MAX_INSTRUCTIONS_CHARS, MAX_ROOM_TITLE, MAX_ROOM_GOAL, MAX_PERSONA_CHARS, validateRoom } from './template.js'
import { normalizeAcpBinding, acpSignature } from './acp.js'
import { normalizeCliBinding, cliSignature } from './cli.js'
import { roleBrief } from './protocol.js'
import { normalizeResponder, normalizeRelayDepth } from './room-chat.js'
import { BOT_CATALOG, MAIN_BOT } from './catalog.js'
import { addUsage, emptyUsage, normalizeUsage } from './usage.js'
import { mergeArtifactRecords, normalizeArtifacts } from './artifacts.js'
import { createLocalTask, normalizeLocalTasks, updateLocalTask } from './local-tasks.js'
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
 * Old rooms stored either the catalog's one-line duty or the pre-0.29 Chinese
 * role card as the whole persona. Both shapes are deterministic, so an exact
 * brief match or the Chinese card header is safe to upgrade. A persona the
 * operator edited no longer matches and is left alone.
 */
const LEGACY_ROLE_CARDS = new Map(
  [...BOT_CATALOG, MAIN_BOT].map((b) => [b.name, b]),
)

function isPreEnglishRoleCard(text) {
  const s = String(text || '').trim()
  return /^你是「[^」]+」，团队里的[^\n]+角色。\n\n【职责】/.test(s)
    || /^你是本房间的主 Bot（Chief）/.test(s)
}

/**
 * SHA-256 (first 64 bits) of every pre-0.29 one-line Chinese catalog duty,
 * generated from the last committed catalog. A room seeded from that catalog
 * stored the duty as the whole persona, so an exact hash is a safe upgrade;
 * a persona the operator edited will not match and stays untouched. Only
 * hashes are kept here, not the Chinese source text.
 */
const LEGACY_DUTY_HASHES = new Set([
  // A pre-0.28 backend duty. Match by content, never by the Chinese prefix 你.
  '0c84317cd7807b27',
  '0cae81b9846f73b5', 'd4727e165e5243c0', '632ee92551c6f0ea', '5dfbe54d0c0ac90b',
  'b8664510f9cbc9da', 'd14a27c1de650de4', 'f84d1f82878babcd', 'f3816d9fcaeec537',
  '9cd114de4ffdcaa0', 'b015ffe52f3429e7', '5451d01210b798ce', '1365ad1f417ca87d',
  '7052f09d0b00672e', 'cc8a48e749c892b7', 'c6f5f0d77de56723', '86f509e30eaef41d',
  'e004076384d72ffd', '4344270f54c274de', '64bc8504c5c806b6', '547d51579b6489cc',
  'a1657319c68a9083', '3ff7fd87b17b298a', '63283adfee53fbdf', 'a4870981772ec9de',
  '33821671aaae4db9', 'ea412e36c8707390', '159a862aa55e9095', 'd02d63c5551e40e5',
  '833640670b4445b5', '3dd040b031281e6c', 'e39bb1d0393b849d', '27e3983cbf918ef4',
  'ab1ae94258fdb298', 'f934679f9c275c0f', '980bec0c4aa4603d', 'b812fdc200abb6dd',
  '2459a8668e5a18c4', '42c6fc2226ed7ce4', 'ba20c60e91483b7b', 'd6184c7da798ae82',
  '8dab94b5c5a8be72', 'a30d8ccbf9bf874d', '9202fcbf0d96c9b1', '9fcd94f9dc70ef7f',
  '903e2c79c6fa2a79', '636d451dd7992ce1', 'dab89d5b7d8fa058', '30dab630cdc89dea',
  'bef1e61d4d97544d', '07163f2a74dbda5e', '4a801797a023a7ac', '2cbe824b45002094',
  'bab82341487ba095', 'b949eb7287f5f358', '0bed1fdc0840371c', '94c07d6eb29df5ea',
  '3be8b452a42287a4', '5a835588a9d1deda', 'bf5d028404469ba1', '62e3057c925f80a4',
  '94b4911672cd3d69', '5a7d1a5c0db22afa', '3be85383f7bf834b', 'e07aac6ad63b2f5b',
  '5f429b7e3aabed9c', 'a5da81308cf3958c', 'ab7b1a60b0ad1602', '81cfad3517c85ca3',
  '544d5eb9aff9e394', '60ea553c9e899ed0', '25aa6fd091048387', '7048b05ba92266be',
  '6ccaa4ad4527198e', 'd5d091226db6c554', 'd89fd9bbbc23cb47', 'c362f038ef1d5ed2',
  'a446d5dee807fa50', '816717ea98f3707e', '97a66267fce61a8a', 'd9a9aa998257be1c',
  '5450499ba8d6056d', '0bbf43f43f85b91f', '8026e68a258f0af7', 'c9d4877ed54645d6',
  '0182292f623649ca', '11e11559e2dd6f24', '024111d83a09aa11', '99888d92d9104b8e',
  'ff04455e988b8c07', '7770ef1242176458', 'eb5d8ccc41ce2a37', '7ca6907ff9abb7ac',
  '1cc81cc6c7b170c2', '5b1aa30549b8a47a', 'd8bc1a3df1650109', '2557a06f00cf9f4e',
  'cacacd59547e39fa', 'd2f98e53e3bf0019', 'f54f90b194274f3d', '94ee0d6403c07143',
  'd57f04ce509b1e71', 'b0074128820a85fd', '0a4ac7566848808a', '2dd766d166e2b56d',
  '2e3cf3fa6007ea32', '2b22b75daecd09ec', 'e74661180be0ffa7', 'a9b9d04814320708',
  '94e2843cb0e315e0', '88de2c2627cd08c9', 'b6b5b45410ec422a', '118d8ef2855d5110',
  'ac81c4a87e8d955d', '8b7a9cfe916248fb', 'f534828187d359f9', 'b66d1a379ce9e86c',
  '34db0abb408d0ea6', '5fbe4c5b8e979502', 'd68149276cdc069b', '182fa7e948dcc586',
  '39081e4026f310b3', 'be8536b3cbfb68ad', '602c2cfd2840d497', 'a0ece21bd5116b0b',
  '6f55ef090a4440e7', '0b3ae82ff9648157', 'f30040bce929bcf1', 'e07de171e71a834b',
  'ffc104ad065e8271', '3e7e513429233ba3', 'f456a9e3c0cf2889', 'da50db897a6002fe',
  'ffb0298a2356c749', 'c5695d7fd767922d', 'ab9b2dd09b5142bd',
])

function legacyDutyHash(text) {
  return createHash('sha256')
    .update(String(text || '').replace(/\s+/g, ' ').trim())
    .digest('hex')
    .slice(0, 16)
}

/** Fill fields added after the first rooms were written; keep every unknown key. */
function normalizeRoomRecord(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const standalone = r.standalone === true
  const bots = Array.isArray(r.bots) ? r.bots.map((b) => {
    if (!b || typeof b !== 'object') return b
    // Old rooms have neither field; an unreadable ACP record falls back to
    // native rather than launching an executable from a half-edited file.
    let acp = null
    if (b.acp && typeof b.acp === 'object' && !Array.isArray(b.acp)) {
      const n = normalizeAcpBinding(b.acp, { requireCommand: false })
      if (n.ok) acp = n.value
    }
    let cli = null
    if (b.cli && typeof b.cli === 'object' && !Array.isArray(b.cli)) {
      const n = normalizeCliBinding(b.cli, { requireCommand: false })
      if (n.ok) cli = n.value
    }
    const card = LEGACY_ROLE_CARDS.get(String(b.name || ''))
    const oldPersona = typeof b.persona === 'string' ? b.persona : ''
    // chief is one fixed role across every room: a custom import or an old
    // executor-style persona must not turn it back into a specialist. Provider,
    // model and run budgets remain operator-tunable independently.
    const fixedChief = String(b.name || '') === MAIN_BOT.name
    const stockChief = fixedChief && oldPersona.trim().startsWith('You are the Chief of Staff for this room.')
    const migrated = Boolean(card && (stockChief || oldPersona.trim() === String(card.brief || '').trim()
      || isPreEnglishRoleCard(oldPersona)
      || LEGACY_DUTY_HASHES.has(legacyDutyHash(oldPersona))))
    // A pending turn must remain resumable across an upgrade. Leave its old
    // prefix in place until the next load after settlement, then retire it.
    const deferChief = fixedChief && oldPersona && b.pendingTurn && b.pendingTurn.id
    const persona = deferChief ? oldPersona
      : (fixedChief ? MAIN_BOT.persona : (migrated ? card.persona : oldPersona))
    // A resumed chief keeps its creation prompt in the child prefix. If the
    // canonical persona changed, drop that child so the next turn cannot keep
    // running the old executor role from cache.
    const resetChief = fixedChief && !deferChief && oldPersona !== MAIN_BOT.persona
    return {
      ...b,
      ...(resetChief ? { childId: undefined, seq: 0, childEffort: undefined, pendingTurn: undefined } : {}),
      persona,
      provider: typeof b.provider === 'string' ? b.provider : '',
      model: typeof b.model === 'string' ? b.model : '',
      // A Chinese one-liner for the member card. `brief` is the English
      // executable persona's first sentence and must stay English; the card
      // tests it for Chinese characters, which is how every built-in role was
      // labelled 自定义角色.
      summaryZh: fixedChief ? (MAIN_BOT.summaryZh || '主 Bot · 团队核心')
        : (() => {
            const stored = typeof b.summaryZh === 'string' ? b.summaryZh.trim() : ''
            const canonical = String(
              (card && card.summaryZh) || (LEGACY_ROLE_CARDS.get(String(b.name || '')) || {}).summaryZh || '',
            ).trim()
            /* A built-in role stored before 0.51 may carry the old placeholder
               `label · category` — a label, not a duty. That exact shape is
               rewritten from the catalog, so an existing room shows the real
               summary without being re-imported. Any other stored wording is
               the operator's own and is kept. */
            const placeholder = card
              ? String(card.label || b.label || b.name || '') + ' · ' + String(card.categoryLabel || '')
              : ''
            const stale = Boolean(stored && canonical) && stored === placeholder
            const out = stale ? canonical : (stored || canonical)
            return String(out || '').slice(0, 80)
          })(),
      brief: fixedChief ? MAIN_BOT.brief : (migrated
        ? card.brief
        : (typeof b.brief === 'string' && b.brief.trim()
            ? b.brief.trim().slice(0, 180)
            : roleBrief(persona))),
      contextWindow: normalizeContextWindow(b.contextWindow, DEFAULT_CONTEXT_WINDOW),
      maxOutputTokens: normalizeMaxOutputTokens(b.maxOutputTokens, DEFAULT_MAX_OUTPUT_TOKENS),
      reasoningEffort: normalizeReasoningEffort(b.reasoningEffort, DEFAULT_REASONING_EFFORT),
      // Internal, host-maintained estimate: how much of this bot's independent
      // child session has been consumed. It only drives session recycling.
      contextUsed: !resetChief && Number.isSafeInteger(b.contextUsed) && b.contextUsed > 0 ? b.contextUsed : 0,
      // Cumulative provider usage and produced-file history belong to this
      // bot record: they survive child recycling, context resets and restarts.
      // A copy is a new bot and starts with no inherited usage or artifacts.
      usage: normalizeUsage(b.usage),
      artifacts: normalizeArtifacts(b.artifacts),
      agent: b.agent === 'acp' && acp ? 'acp' : (b.agent === 'cli' && cli ? 'cli' : 'native'),
      acp,
      cli,
    }
  }) : []
  // Every room shares the same fixed coordinator. An imported template or an
  // old record may name another lead or omit chief entirely; the room is
  // repaired on load instead of letting each room drift to a different main
  // bot. The coordinator always sits first so the UI can pin it.
  // The supervisor's own hidden room is the one exception: it has no chief,
  // because the supervisor itself is the only member.
  if (r.super !== true && !standalone && !bots.some((b) => b.name === MAIN_BOT.name)) {
    bots.unshift({
      ...MAIN_BOT,
      contextWindow: DEFAULT_CONTEXT_WINDOW,
      maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
      reasoningEffort: DEFAULT_REASONING_EFFORT,
      contextUsed: 0,
      agent: 'native',
      acp: null,
      cli: null,
    })
  } else if (r.super !== true && !standalone) {
    const i = bots.findIndex((b) => b.name === MAIN_BOT.name)
    if (i > 0) bots.unshift(bots.splice(i, 1)[0])
  }
  const lead = r.super === true || standalone
    ? (bots[0] && bots[0].name ? bots[0].name : '')
    : MAIN_BOT.name
  const standaloneTitle = bots[0] && (bots[0].label || bots[0].name) ? (bots[0].label || bots[0].name) : String(r.name || '')
  return {
    ...r,
    standalone,
    title: r.super === true
      ? '总 Bot'
      : (standalone
        ? (typeof r.title === 'string' && r.title.trim() ? r.title : standaloneTitle)
        : (typeof r.title === 'string' ? r.title : String(r.name || ''))),
    goal: typeof r.goal === 'string' ? r.goal : '',
    // Optional absolute directory this room works in; empty means the host
    // derives `<dataDir>/workspaces/<room>/`. Kept verbatim (no length games)
    // because a wrong path is worse than a long one, and validated as an
    // absolute string by the room route.
    workspaceDir: typeof r.workspaceDir === 'string' ? r.workspaceDir.trim() : '',
    lead,
    // Rooms written before 0.30 have no policy field. Their behavior was the
    // router's "one fitting bot, fall back to the lead", which is `auto`.
    responder: normalizeResponder(r.responder, bots),
    relayDepth: normalizeRelayDepth(r.relayDepth),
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
    // Files changed during overlapping turns in a shared workspace have no
    // provable author. Keep them at room level instead of attributing them
    // to whichever member happened to finish first.
    unattributedArtifacts: normalizeArtifacts(r.unattributedArtifacts),
    // The room-owned board used when native Agent Teams mode is off.
    tasks: normalizeLocalTasks(r.tasks),
  }
}

function normalizeState(raw) {
  const rows = validateRows(raw?.rooms, 'rooms', (room) =>
    typeof room.name === 'string' && room.name.trim() &&
    (room.bots === undefined || validateRows(room.bots, 'bots', (b) => typeof b.name === 'string')))
  return {
    ...raw,
    version: raw.version ?? 1,
    nextId: nextRecordId(rows, raw.nextId),
    rooms: rows.map(normalizeRoomRecord),
  }
}

/** A child, its checkpoint, effort and usage always belong to one binding. */
function detachChild(bot) {
  delete bot.childId
  delete bot.childEffort
  delete bot.childWorkspaceDir
  delete bot.pendingTurn
  bot.seq = 0
  bot.contextUsed = 0
  return bot
}

export class RoomStore {
  constructor(options = {}) {
    this.dir = options.dataDir
      ? path.resolve(options.dataDir)
      : path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'teamkit')
    this.file = path.join(this.dir, 'rooms.json')
    this.snapshot = new JsonSnapshot(this.file, normalizeState, emptyState)
    this.state = this.snapshot.state
  }

  #reloadIfChanged() {
    this.state = this.snapshot.refresh()
  }

  #persist() {
    try { this.snapshot.commit() } finally { this.state = this.snapshot.state }
  }

  list() {
    this.#reloadIfChanged()
    // The supervisor is host infrastructure, not a user team: room routers,
    // health panels, exports and stats never include it. The panel asks for it
    // explicitly with `includeSuper` so it can appear as the top room while the
    // same conversation surface (send, queue, tasks, transcript) is reused.
    return this.state.rooms.filter((r) => r.super !== true && r.standalone !== true)
  }

  /** Standalone one-to-one bots; they have no room semantics. */
  listStandalone() {
    this.#reloadIfChanged()
    return this.state.rooms.filter((r) => r.super !== true && r.standalone === true)
  }

  /**
   * Everything that can actually run a turn: user rooms plus standalone bots,
   * excluding only the host-owned supervisor. Scheduling, health and the
   * supervisor brief must use this — `list()` deliberately hides standalone
   * bots, so a caller using it silently never saw them.
   */
  listAllRunnable() {
    this.#reloadIfChanged()
    return this.state.rooms.filter((r) => r.super !== true)
  }

  /** User rooms plus the hidden supervisor row, for the panel's own room list. */
  listWithSuper() {
    this.#reloadIfChanged()
    return this.state.rooms.filter((r) => r.standalone !== true)
  }

  /** The single hidden supervisor room, or null before it is provisioned. */
  superRoom() {
    this.#reloadIfChanged()
    return this.state.rooms.find((r) => r.super === true) || null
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
      // An import can never replace the supervisor's hidden room.
      if (existing.super === true && room.super !== true) return existing
      // A standalone bot and a room are different shapes; never convert one
      // into the other by name collision.
      if (existing.standalone === true && room.standalone !== true) return existing
      if (existing.standalone !== true && room.standalone === true) return existing
      const normalized = normalizeRoomRecord(room)
      normalized.basicInfoIds = existing.basicInfoIds || normalized.basicInfoIds
      // A template never carries a workspace binding; re-import must keep the
      // operator's pinned project directory.
      if (room.workspaceDir === undefined) normalized.workspaceDir = existing.workspaceDir
      normalized.unattributedArtifacts = normalizeArtifacts(existing.unattributedArtifacts)
      // The task board is accumulated operator/bot work, not template structure.
      normalized.tasks = normalizeLocalTasks(existing.tasks)
      // Pins are operator-created room data, not part of an installable
      // template; a re-import must not erase them.
      normalized.pins = Array.isArray(existing.pins) ? existing.pins : normalized.pins
      // A re-import must not silently reset the room's conversation policy;
      // only a template that names one may change it.
      if (room.responder === undefined) normalized.responder = existing.responder
      if (room.relayDepth === undefined) normalized.relayDepth = existing.relayDepth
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
          ...(old.agent === 'cli' && old.cli ? { agent: 'cli', cli: old.cli } : {}),
          contextWindow: old.contextWindow,
          maxOutputTokens: old.maxOutputTokens,
          reasoningEffort: old.reasoningEffort,
          contextUsed: old.contextUsed,
          // Re-importing the same template refreshes its structure, not the
          // operator's accumulated usage accounting or artifact provenance.
          usage: normalizeUsage(old.usage),
          artifacts: normalizeArtifacts(old.artifacts),
          // Explicit run locks and a paused turn are operator/host state, not
          // template structure: re-import must not drop a paused task.
          ...(old.execution ? { execution: old.execution } : {}),
          ...(old.botDefault ? { botDefault: old.botDefault } : {}),
          ...(old.pendingTurn ? { pendingTurn: old.pendingTurn } : {}),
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
    if (this.state.rooms[i].super === true) return { ok: false, error: '总 Bot 是全局唯一实例，不能删除' }
    const [gone] = this.state.rooms.splice(i, 1)
    this.#persist()
    return { ok: true, room: gone }
  }

  /**
   * Edit room-level fields without touching bot bindings or the session.
   *
   * `routines` is allowed on a standalone bot as well: a one-to-one bot is
   * exactly the kind of thing a schedule should drive (a daily digest), and the
   * global scheduler iterates `listAllRunnable()` partly because of it. Every
   * other room-level field stays room-only.
   */
  updateRoom(id, patch) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const routinesOnly = Boolean(patch)
      && Object.keys(patch).length > 0
      && Object.keys(patch).every((key) => key === 'routines')
    if (r.standalone === true && !routinesOnly) return { ok: false, error: '独立 Bot 没有房间设置' }
    if (patch && Array.isArray(patch.routines)) {
      r.routines = patch.routines.slice(0, 50)
    }
    if (patch && typeof patch.instructions === 'string') {
      r.instructions = patch.instructions.slice(0, MAX_INSTRUCTIONS_CHARS)
    }
    if (patch && typeof patch.title === 'string') {
      r.title = patch.title.trim().slice(0, MAX_ROOM_TITLE) || r.name
    }
    if (patch && typeof patch.goal === 'string') {
      r.goal = patch.goal.trim().slice(0, MAX_ROOM_GOAL)
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'responder')) {
      r.responder = normalizeResponder(patch.responder, r.bots)
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'relayDepth')) {
      r.relayDepth = normalizeRelayDepth(patch.relayDepth, r.relayDepth)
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
  setExecution(id, choice, source='user') {
    this.#reloadIfChanged()
    const room=this.state.rooms.find(r=>r.id===id)
    if(!room||!['auto','sandbox','full'].includes(choice))throw Error('房间或权限无效')
    if(source==='model'){
      if(room.super||room.execution&&room.execution!=='auto')throw Error('用户已固定房间权限')
      room.botDefault=choice==='auto'?undefined:choice
    }else{
      room.execution=choice
      delete room.botDefault
    }
    this.#persist()
    return room
  }

  /**
   * Per-bot execution override inside a room. User choices are explicit locks
   * (bot.execution); supervisor changes only fill bot.botDefault while the
   * user has not locked that member.
   */
  setBotExecution(id, botName, choice, source='user') {
    this.#reloadIfChanged()
    const room=this.state.rooms.find(r=>r.id===Number(id))
    const bot=room&&(room.bots||[]).find(b=>b.name===botName)
    if(!room||!bot||!['auto','sandbox','full'].includes(choice))throw Error('成员或权限无效')
    // Fields are deleted, never assigned undefined: a stored bot object goes
    // back out through tool results, and an own `undefined` is not lossless JSON.
    if(source==='model'){
      if(bot.execution&&bot.execution!=='auto')throw Error('用户已固定成员权限')
      // A room-level lock holds every member too. Raising one member past it
      // here ran the next turn with full access on a sandbox-locked room.
      if(room.execution&&room.execution!=='auto')throw Error('用户已固定房间权限')
      if(choice==='auto')delete bot.botDefault
      else bot.botDefault=choice
    }else if(choice==='auto'){
      delete bot.execution
      delete bot.botDefault
    }else{
      bot.execution=choice
      delete bot.botDefault
    }
    room.updatedAt=now()
    this.#persist()
    return room
  }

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
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'execution')) {
      const e = String(patch.execution == null ? 'auto' : patch.execution)
      if (!['auto', 'sandbox', 'full'].includes(e)) return { ok: false, error: '执行权限必须是 auto、sandbox 或 full' }
      // 'auto' clears both the user lock and the supervisor default; an
      // explicit choice is a user lock and replaces any supervisor default.
      next.execution = e === 'auto' ? undefined : e
      next.botDefault = undefined
    }
    if (patch && typeof patch.label === 'string') next.label = patch.label.trim().slice(0, 24)
    if (patch && typeof patch.persona === 'string') {
      // The same bound the import path applies. A persona is repeated in
      // every prompt, so an unbounded paste becomes a context bill on each
      // turn; an empty one leaves a bot with no identity at all.
      const persona = patch.persona.trim()
      if (!persona) return { ok: false, error: '人设不能为空' }
      if (persona.length > MAX_PERSONA_CHARS) {
        return { ok: false, error: '人设最多 ' + MAX_PERSONA_CHARS + ' 个字符，现在是 ' + persona.length + ' 个' }
      }
      next.persona = persona
    }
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
    if (patch && (patch.agent === 'native' || patch.agent === 'acp' || patch.agent === 'cli')) next.agent = patch.agent
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'acp')) {
      if (patch.acp == null) {
        next.acp = null
      } else {
        const acp = normalizeAcpBinding(patch.acp, { requireCommand: next.agent === 'acp' })
        if (!acp.ok) return { ok: false, error: acp.error }
        next.acp = acp.value
      }
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'cli')) {
      if (patch.cli == null) {
        next.cli = null
      } else {
        const cli = normalizeCliBinding(patch.cli, { requireCommand: next.agent === 'cli' })
        if (!cli.ok) return { ok: false, error: cli.error }
        next.cli = cli.value
      }
    }
    // Switching to native keeps the stored external bindings editable but
    // inactive; validation still enforces that an active bot has a command.
    if (next.agent === 'acp' && !next.acp) return { ok: false, error: 'ACP 运行方式需要命令' }
    if (next.agent === 'cli' && !next.cli) return { ok: false, error: 'CLI 运行方式需要命令' }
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
      || cliSignature(old.cli) !== cliSignature(next.cli)
    Object.assign(old, next)
    if (reset) detachChild(old)
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r, reset }
  }

  /**
   * Promote another member to lead. The lead is only a routing/label choice;
   * every child session stays intact, so promoting does not reset anyone.
   */
  setLead(id, botName) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    if (r.standalone === true) return { ok: false, error: '独立 Bot 没有主 Bot 概念' }
    const name = String(botName || '').trim()
    if (name !== MAIN_BOT.name) return { ok: false, error: '主 Bot 固定为每个房间的协调者，不能更换' }
    if (!(r.bots || []).some((b) => b.name === name)) return { ok: false, error: 'no bot ' + name }
    const previous = r.lead
    r.lead = name
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r, previous, lead: name }
  }

  /**
   * Remove one member. A room always keeps at least one bot; removing the
   * current lead promotes the first remaining member instead of leaving a
   * dangling lead reference. The bot's separate memory file is left on disk
   * (it is not part of rooms.json and may still be useful for audit).
   */
  removeBot(id, botName) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    if (r.standalone === true) return { ok: false, error: '独立 Bot 不能移除自身；请删除这个独立 Bot' }
    const name = String(botName || '').trim()
    const idx = (r.bots || []).findIndex((b) => b.name === name)
    if (idx < 0) return { ok: false, error: 'no bot ' + name }
    if (name === MAIN_BOT.name) return { ok: false, error: '主 Bot 是房间的固定协调者，不能移除' }
    if ((r.bots || []).length <= 1) return { ok: false, error: '房间至少保留一位成员' }
    const [gone] = r.bots.splice(idx, 1)
    const oldLead = r.lead
    if (r.lead === name) r.lead = r.bots[0].name
    const err = validateRoom(r)
    if (err) {
      r.bots.splice(idx, 0, gone)
      r.lead = oldLead
      return { ok: false, error: err }
    }
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r, removed: gone, lead: r.lead }
  }

  /** Copy one member under a unique slug; the copy starts with a fresh child. */
  duplicateBot(id, botName) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    if (r.standalone === true) return { ok: false, error: '独立 Bot 不能复制成员' }
    const source = (r.bots || []).find((b) => b.name === String(botName || '').trim())
    if (!source) return { ok: false, error: 'no bot ' + botName }
    const names = new Set((r.bots || []).map((b) => b.name))
    const base = source.name.slice(0, 27) + '-copy'
    let name = base
    let n = 2
    while (names.has(name)) { name = (base.slice(0, 26) + '-' + n).slice(0, 32); n += 1 }
    const next = detachChild({
      ...structuredClone(source),
      name,
      label: ((source.label || source.name) + ' 副本').slice(0, 24),
    })
    next.usage = emptyUsage()
    next.artifacts = []
    const candidate = { ...r, bots: [...(r.bots || []), next] }
    const err = validateRoom(candidate)
    if (err) return { ok: false, error: err }
    r.bots = candidate.bots
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r, bot: next, source: source.name }
  }

  /**
   * Copy a room's structure (bots, instructions, routines, playbooks, selected
   * facts) without copying live child/session state or operator pins. The name
   * is derived from the source and kept unique within the store.
   */
  duplicateRoom(id) {
    this.#reloadIfChanged()
    const source = this.state.rooms.find((x) => x.id === Number(id))
    if (!source) return { ok: false, error: 'no room ' + id }
    if (source.super === true) return { ok: false, error: '总 Bot 是全局唯一实例，不能复制' }
    const names = new Set(this.state.rooms.map((r) => r.name))
    const base = source.name.slice(0, 27) + '-copy'
    let name = base
    let n = 2
    while (names.has(name)) { name = (base.slice(0, 26) + '-' + n).slice(0, 32); n += 1 }
    const copy = JSON.parse(JSON.stringify(source))
    delete copy.id
    delete copy.sessionId
    delete copy.createdAt
    delete copy.updatedAt
    delete copy.pins
    // Cloning is a structural operation. The original room's live schedule
    // would otherwise run twice (and report a fictitious previous run).
    copy.routines = (copy.routines || []).map((routine) => {
      const next = { ...routine, id: 'routine-' + randomUUID(), enabled: false, createdAt: now() }
      for (const key of ['lastRunAt', 'lastError', 'lastStatus', 'lastScheduledMinute']) delete next[key]
      return next
    })
    copy.name = name
    copy.title = ((source.title || source.name) + ' 副本').slice(0, 80)
    copy.unattributedArtifacts = []
    copy.tasks = []
    copy.bots = (copy.bots || []).map((bot) => {
      detachChild(bot)
      bot.usage = emptyUsage()
      bot.artifacts = []
      return bot
    })
    const rec = normalizeRoomRecord({
      ...copy, id: this.state.nextId, createdAt: now(), updatedAt: now(),
    })
    const err = validateRoom(rec)
    if (err) return { ok: false, error: err }
    this.state.nextId++
    this.state.rooms.push(rec)
    this.#persist()
    return { ok: true, room: rec, source: source.name }
  }

  /** Append members after one whole-room validation (names, cap, personas). */
  addBots(id, entries) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    if (r.standalone === true) return { ok: false, error: '独立 Bot 不能添加成员' }
    if (!Array.isArray(entries) || !entries.length) return { ok: false, error: '没有要添加的成员' }
    const run = (b) => normalizeRunConfig(b)
    const incoming = entries.map((b) => ({
      name: String(b && b.name || '').trim(),
      label: b && b.label ? String(b.label).trim().slice(0, 24) : '',
      persona: String(b && b.persona || '').trim(),
      brief: String(b && b.brief || '').trim().slice(0, 180) || roleBrief(b && b.persona),
      summaryZh: String(b && b.summaryZh || '').trim().slice(0, 80),
      provider: b && b.provider ? String(b.provider).trim() : '',
      model: b && b.model ? String(b.model).trim() : '',
      ...run(b || {}),
      contextUsed: 0,
      usage: emptyUsage(),
      artifacts: [],
      // A tool or a catalog picker can add members, but only the authenticated
      // bot settings route may choose an executable; new members start native.
      agent: 'native',
      acp: null,
      cli: null,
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
    // A task-board read resolves the existing host agent. It must not touch
    // every room's modification time or rewrite rooms.json on each poll.
    if (r.sessionId === sessionId) return { ok: true, room: r, changed: false }
    r.sessionId = sessionId
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r }
  }

  /**
   * Persist a cron slot before dispatch. A process restart must not issue a
   * second model/tool call just because the in-memory overlap gate is empty.
   * A missed or interrupted slot is never replayed automatically.
   */
  claimRoutineMinute(roomId, index, expected, minute) {
    this.#reloadIfChanged()
    const room = this.state.rooms.find((item) => item.id === roomId)
    const routine = room?.routines?.[index]
    if (!routine || routine !== expected || routine.enabled === false
      || !Number.isSafeInteger(minute) || routine.lastScheduledMinute === minute) return false
    routine.lastScheduledMinute = minute
    this.#persist()
    return true
  }

  /**
   * Called once by the running host, never when a second reader opens the
   * store. A crash leaves no live worker to finish a running checkpoint.
   * Preserve its task and child for an explicit continuation. A review
   * instead relies on transient peer input and must not run as a solo turn.
   */
  recoverInterruptedTurns() {
    this.#reloadIfChanged()
    const recovered = []
    for (const room of this.state.rooms) {
      for (const bot of room.bots) {
        const turn = bot.pendingTurn
        if (!turn || !turn.id || (!turn.review && turn.status !== 'running')) continue
        if (turn.review) delete bot.pendingTurn
        else {
          bot.pendingTurn = pauseTurnCheckpoint(turn,
            '服务重启，执行结果尚未确认。请先核对已有进度，再决定是否继续。', bot.childId || turn.childId)
        }
        room.updatedAt = now()
        recovered.push({
          room: room.name, bot: bot.name, turnId: turn.id,
          threadId: turn.threadId || '', review: !!turn.review,
        })
      }
    }
    if (recovered.length) this.#persist()
    return recovered
  }

  /** Persist a native turn so a timeout/restart leaves an explicit resume action. */
  setPendingTurn(id, botName, checkpoint) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const b = (r.bots || []).find((x) => x.name === botName)
    if (!b) return { ok: false, error: 'no bot ' + botName }
    b.pendingTurn = checkpoint && typeof checkpoint === 'object' ? { ...checkpoint } : null
    if (!b.pendingTurn) delete b.pendingTurn
    r.updatedAt = now()
    this.#persist()
    return { ok: true, room: r }
  }

  clearPendingTurn(id, botName, turnId = '') {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const b = (r.bots || []).find((x) => x.name === botName)
    if (!b) return { ok: false, error: 'no bot ' + botName }
    if (turnId && b.pendingTurn && b.pendingTurn.id !== turnId) return { ok: true, changed: false }
    const changed = Boolean(b.pendingTurn)
    delete b.pendingTurn
    if (changed) { r.updatedAt = now(); this.#persist() }
    return { ok: true, changed }
  }

  /** Record a bot's latest spawned child so turns can resume across restarts. */
  bindChild(id, botName, childId, seq, effort, workspaceDir) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const b = (r.bots || []).find((x) => x.name === botName)
    if (!b) return { ok: false, error: 'no bot ' + botName }
    b.childId = childId
    b.seq = seq
    if (b.pendingTurn?.status === 'running') b.pendingTurn.childId = childId
    // The child keeps this value for its whole life; record it so a later
    // capability change can detect a stale child instead of resuming it.
    if (effort !== undefined) b.childEffort = String(effort || '')
    // A child's working directory is fixed when it is first activated. Record
    // it so a global workspace switch can recycle a child bound elsewhere.
    if (workspaceDir !== undefined) b.childWorkspaceDir = String(workspaceDir || '')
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
    detachChild(b)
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

  /**
   * Replace the bot's context reading with the provider's own number instead of
   * adding an estimate.
   *
   * The host reports `usage.inputTokens` for every assistant message; that value
   * IS the current context depth of the child (input + cached input, output
   * excluded). The old additive estimate only counted teamkit's own short
   * prompt, so a bot whose real context was 156,645 tokens showed a few
   * thousand and never reached the compaction threshold.
   */
  setContextUsage(id, botName, tokens) {
    const n = Math.max(0, Math.min(10_000_000, Math.round(Number(tokens) || 0)))
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const b = (r.bots || []).find((x) => x.name === botName)
    if (!b) return { ok: false, error: 'no bot ' + botName }
    if (!n) return { ok: true, changed: false, contextUsed: Math.max(0, Number(b.contextUsed) || 0) }
    // A stale reading must never move the number backwards: the same child
    // reports a growing context, and a smaller value would only come from a
    // compaction the host already applied.
    if (n <= (Number(b.contextUsed) || 0)) return { ok: true, changed: false, contextUsed: Number(b.contextUsed) || 0 }
    b.contextUsed = n
    r.updatedAt = now()
    this.#persist()
    return { ok: true, changed: true, contextUsed: b.contextUsed }
  }

  /**
   * Add one provider usage report to a bot's cumulative counters. Child
   * recycling does not erase these (unlike contextUsed).
   */
  addBotUsage(id, botName, delta) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const b = (r.bots || []).find((x) => x.name === botName)
    if (!b) return { ok: false, error: 'no bot ' + botName }
    const before = normalizeUsage(b.usage)
    const after = addUsage(before, delta)
    if (JSON.stringify(before) === JSON.stringify(after)) return { ok: true, changed: false, usage: after }
    b.usage = after
    r.updatedAt = now()
    this.#persist()
    return { ok: true, changed: true, usage: after }
  }

  /** Merge files a bot produced this turn into its durable artifact history. */
  recordBotArtifacts(id, botName, entries, at = Date.now()) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const b = (r.bots || []).find((x) => x.name === botName)
    if (!b) return { ok: false, error: 'no bot ' + botName }
    const result = mergeArtifactRecords(b.artifacts, entries, at)
    if (!result.changed) return { ok: true, changed: false, artifacts: normalizeArtifacts(b.artifacts), touched: [] }
    b.artifacts = result.artifacts
    r.updatedAt = now()
    this.#persist()
    return { ok: true, changed: true, artifacts: result.artifacts, touched: result.touched }
  }

  /** Add one task to the room-owned board (used when native Team mode is off). */
  addRoomTask(id, request) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const result = createLocalTask(r.tasks, request)
    if (!result.ok) return result
    r.tasks = result.tasks
    r.updatedAt = now()
    this.#persist()
    // `duplicate` must survive: the caller skips a second `task-create` for a replayed dispatch.
    return { ok: true, task: result.task, ...(result.duplicate ? { duplicate: true } : {}) }
  }

  /** Apply a compare-and-set transition to one room-owned task. */
  changeRoomTask(id, request) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const result = updateLocalTask(r.tasks, request)
    if (!result.ok) return result
    r.tasks = result.tasks
    r.updatedAt = now()
    this.#persist()
    return { ok: true, task: result.task }
  }

  /** Merge files whose author cannot be proven because turns shared a workspace. */
  recordUnattributedArtifacts(id, entries, at = Date.now()) {
    this.#reloadIfChanged()
    const r = this.state.rooms.find((x) => x.id === Number(id))
    if (!r) return { ok: false, error: 'no room ' + id }
    const result = mergeArtifactRecords(r.unattributedArtifacts, entries, at)
    if (!result.changed) {
      return { ok: true, changed: false, artifacts: normalizeArtifacts(r.unattributedArtifacts), touched: [] }
    }
    r.unattributedArtifacts = result.artifacts
    r.updatedAt = now()
    this.#persist()
    return { ok: true, changed: true, artifacts: result.artifacts, touched: result.touched }
  }

  /**
   * A global model change must reach bots that rely on it. Native bots with no
   * explicit provider/model are recycled in one atomic write; pinned bots and
   * ACP agents are untouched. Durable per-bot memory is separate and remains.
   */
  clearInheritedChildren() {
    this.#reloadIfChanged()
    let bots = 0
    for (const r of this.state.rooms) {
      let roomChanged = false
      for (const b of (r.bots || [])) {
        if (!b || (b.agent && b.agent !== 'native') || b.provider || b.model) continue
        if (!b.childId && !b.pendingTurn && !b.seq && !b.contextUsed) continue
        detachChild(b)
        bots += 1
        roomChanged = true
      }
      if (roomChanged) r.updatedAt = now()
    }
    if (bots) this.#persist()
    return { ok: true, bots }
  }

  stats() {
    this.#reloadIfChanged()
    let bots = 0
    let acpBots = 0
    let cliBots = 0
    let standaloneBots = 0
    for (const r of this.state.rooms) {
      if (r.super === true) continue
      const list = r.bots || []
      bots += list.length
      if (r.standalone === true) standaloneBots += list.length
      for (const b of list) {
        if (b.agent === 'acp') acpBots += 1
        else if (b.agent === 'cli') cliBots += 1
      }
    }
    return {
      rooms: this.state.rooms.filter((r) => r.super !== true && r.standalone !== true).length,
      bots, standaloneBots, acpBots, cliBots,
    }
  }
}
