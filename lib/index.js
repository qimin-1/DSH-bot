/**
 * dsh-teamkit - host half.
 *
 * A thin kit over DSH's native Agent Teams: installable team templates become
 * rooms whose bots are in-process DSH subagents (provider `spawn`) by default.
 * A bot may instead bind to an external ACP agent (`lib/acp.js`); the binding
 * is opt-in per bot and the native path stays the default. Routing asks the
 * session model for one roster name with a confidence and falls back to the
 * lead below the floor. Routines fire on a 5-field cron with overlap-skip; a
 * loopback webhook can post into a room.
 *
 * Everything is effect-scoped and degrades gracefully: without the session /
 * subagent services the store, importer, router and panel still work, and
 * status reports exactly which seam is missing.
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { RoomStore } from './store.js'
import { PrefsStore } from './prefs.js'
import { parseTemplate, looksForbidden, MAX_ROOM_TITLE, MAX_ROOM_GOAL } from './template.js'
import { buildRoutePrompt, parseRoute, ROUTE_FLOOR } from './router.js'
import { OverlapGate, cronMatches, nextCronRun } from './trigger.js'
import { tailEvents, readTail, pageEvents, allEvents, rotateIfLarge } from './feed.js'
import { transcriptMarkdown, transcriptHtml, transcriptJson, exportFileName } from './export.js'
import { summarizeRuns, searchEvents } from './analytics.js'
import { BOT_CATALOG, BOT_CATEGORIES, MAIN_BOT } from './catalog.js'
import { SUPER_BOT, SUPER_ROOM_NAME, SUPER_BOT_NAME, SuperNotes } from './superbot.js'
import { BotNotes } from './bot-notes.js'
import { EffortCaps } from './effort-caps.js'
import { buildSupervisorBrief } from './supervisor-brief.js'
import { SuperWorkStore } from './super-work.js'
import { disciplineBlock } from './discipline.js'
import { LibraryStore, redactSecrets } from './library.js'
import { contextBankAction } from './context-bank.js'
import { ContextMemory, DEFAULT_KEEP_EXCHANGES, DEFAULT_SUMMARY_CHARS } from './context-memory.js'
import { contextPolicy, summaryCharsFor } from './context-policy.js'
import { recordTurn } from './turn-record.js'
import { listModelCatalog, modelCapabilities, modelListIncludes, normalizeModelRoute } from './models.js'
import { fenceUntrusted, inlineUntrusted } from './untrusted.js'
import { DEFAULT_STAGNATION_LIMIT, progressSignature, recordProgress } from './stagnation.js'
import { isTokenContextOverflow, learnedWindow } from './context-overflow.js'
import { createNarration, isPassText } from './narration.js'
import { AcpManager, ACP_PRESETS, normalizeAcpBinding } from './acp.js'
import { runCli, normalizeCliBinding } from './cli.js'
import { protocolBlock, roleBrief } from './protocol.js'
import { insertQueuedTask } from './queue-policy.js'
import {
  staticTargets, parseMentions, relayTargets, normalizeRelayDepth, normalizeResponder,
  RESPONDER_MODES, DEFAULT_RELAY_DEPTH,
} from './room-chat.js'
import { activeCallerTurn, raceAbort } from './turn-guard.js'
import { botActionDenied } from './tool-policy.js'
import {
  DEFAULT_TURN_TIMEOUT_MS, normalizeTurnTimeout,
  makeTurnCheckpoint, pauseTurnCheckpoint, continuationPrompt,
} from './turn-checkpoint.js'
import { discoverAgents, scanAgents } from './discover.js'
import {
  DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_OUTPUT_TOKENS, DEFAULT_REASONING_EFFORT,
  REASONING_EFFORTS, REASONING_LABELS, CONTEXT_RESET_RATIO,
  normalizeRunConfig, effectiveRunOptions, nearestReasoningEffort,
} from './run-config.js'

export const name = 'dsh-teamkit'
export const inject = ['tools', 'connection']

/** Catalog category lookup for the per-turn discipline block. */
const CATALOG_BY_NAME = new Map(BOT_CATALOG.map((b) => [b.name, b]))

function disciplineFor(botName) {
  const name = String(botName || '')
  if (name === MAIN_BOT.name) return disciplineBlock('lead', name)
  const hit = CATALOG_BY_NAME.get(name)
  return disciplineBlock(hit && hit.category ? hit.category : 'general', name)
}

/** Bound for the selected facts injected into one turn; the library keeps full text. */
export const MAX_BASIC_CONTEXT_CHARS = 6000

/**
 * Peer message ceiling: OpenMausBot's bot API accepts 20,000 characters per
 * message (server/bot-api.ts BOT_API_MAX_MESSAGE_CHARS). The panel and the
 * HTTP route enforce the same bound so a long paste is stored and exported in
 * full instead of being silently cut to a preview.
 */
export const MAX_MESSAGE_CHARS = 20000

/** Reported by /api/teamkit/status; kept next to the code it describes. */
const VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || '0.0.0'
  } catch { return '0.0.0' }
})()

export const DEFAULT_CONFIG = {
  dataDir: '',
  /** Working directory for room root sessions. */
  workspace: '',
  /** Extra non-recursive directories for known ACP launch recipes. */
  agentDirs: [],
  /** Confidence floor for auto-routing; below it the lead answers. */
  routeFloor: ROUTE_FLOOR,
  /** Explicit router model route; empty discovers the first live provider. */
  routeProvider: '',
  routeModel: '',
  /** Hard ceiling for one routing decision; a hung provider falls back to the lead. */
  routeTimeoutMs: 45000,
  /** Turns a chain may repeat the same request→result before it is stopped. */
  stagnationLimit: DEFAULT_STAGNATION_LIMIT,
  /** One native/ACP turn may run for up to an hour by default. A timeout is a
   * resumable pause, not proof that the child session should be forgotten. */
  sendTimeoutMs: DEFAULT_TURN_TIMEOUT_MS,
  /** Routine tick interval. */
  tickMs: 60000,
  /** Enable the cron routine loop. */
  routinesEnabled: true,
  /** Secret path suffix for the loopback webhook; empty disables it. */
  hookSecret: '',
  /** Agent preset for a room root session; empty uses the host default. */
  agentPreset: 'standard',
  /** Shared DSH knowledge bank; empty uses $DSH_HOME/context-bank. */
  contextBankDir: '',
  /** Compact a bot's child context at this ratio ceiling (ZCode reserves output + buffer first; default 0.9). */
  contextCompactAt: 0.9,
  /** Exchanges kept verbatim when older history is folded into the summary. */
  contextKeepExchanges: DEFAULT_KEEP_EXCHANGES,
  /** Bound for the per-bot durable summary. */
  contextSummaryChars: DEFAULT_SUMMARY_CHARS,
}

function text(value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

/**
 * Display text for a live work step. Tool arguments can contain commands,
 * paths, or pasted configuration, so secrets are redacted before the string
 * leaves the server, then the line is flattened and bounded.
 */
function redactWork(value) {
  return String(value == null ? '' : value)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{8,}|ck_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9_-]{8,}|xoxb-[A-Za-z0-9-]{8,})\b/gi, '[redacted]')
    .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [redacted]')
    .replace(/\b(Basic)\s+[A-Za-z0-9+/]{16,}={0,2}/gi, '$1 [redacted]')
    .replace(/(\bmysql\b[^\n]{0,120}?\s-p)(\S+)/gi, '$1[redacted]')
    .replace(/(--?(?:password|passwd|token|api[-_]?key|secret)(?:=|\s+))([^\s]+)/gi, '$1[redacted]')
    .replace(/\b([A-Z0-9_]*(?:TOKEN|KEY|SECRET|PASSWORD)[A-Z0-9_]*)=([^\s]+)/gi, '$1=[redacted]')
}

/** One-line label: tool names, status rows and feed steps. */
export function safeWorkText(value, max) {
  const s = redactWork(value).replace(/\s+/g, ' ').trim()
  const n = Number(max) || 80
  return s.length > n ? s.slice(0, n - 1) + '…' : s
}

/**
 * Multi-line live body: reasoning and streaming answer text keep their line
 * breaks so the thought cloud scrolls like a terminal instead of showing one
 * re-flowed paragraph per poll. The tail is kept because it is the newest.
 */
export function safeWorkBody(value, max, options = {}) {
  const s = redactWork(value).trim()
  const n = Number(max) || 800
  if (s.length <= n) return s
  return options.head ? s.slice(0, n - 1) + '…' : '…' + s.slice(-(n - 1))
}

const TOOL_ACTIVITY = [
  [/bash|shell|exec|command|terminal/i, 'command'],
  [/write|create_file/i, 'write'],
  [/edit|apply_patch|replace|patch/i, 'edit'],
  [/read|view|open_file/i, 'read'],
  [/web_search|search_web/i, 'web'],
  [/web_fetch|fetch_url|read_page|open_url/i, 'fetch'],
  [/grep|glob|find|search/i, 'search'],
  [/screenshot|screen_capture/i, 'screen'],
]
const ACTIVITY_LABEL = {
  command: '执行命令', write: '写入文件', edit: '修改文件', read: '读取文件',
  web: '搜索网页', fetch: '读取网页', search: '检索文件', screen: '截屏', tool: '调用工具',
  team: '团队协作',
}

/** True when a tool result represents a failure, including shell exit codes. */
export function toolExitFailed(text, isError) {
  if (isError) return true
  const body = String(text || '')
  const m = body.match(/\[exit code:\s*(-?\d+)\]/i) || body.match(/\bexit code[:\s]+(-?\d+)/i)
  return Boolean(m && Number(m[1]) !== 0)
}

/** One-line result for the live routing row: who was chosen and how sure. */
export function routeLabel(room, decision) {
  const name = decision && decision.name ? String(decision.name) : ''
  const bot = room && Array.isArray(room.bots) ? room.bots.find((b) => b.name === name) : null
  const label = decision && decision.all ? '全员' : (bot ? (bot.label || bot.name) : (name || '负责人'))
  const confidence = decision && typeof decision.confidence === 'number' && Number.isFinite(decision.confidence)
    ? decision.confidence
    : null
  const pct = confidence === null ? '' : '（' + Math.round(confidence * 100) + '%）'
  return (decision && decision.fallback ? '回退给 ' : '已选择 ') + label + pct
}

/** Maps one DSH tool call to the short Chinese activity row the panel shows. */
export function describeTool(name, rawArguments) {
  const tool = String(name || 'tool')
  const activity = (TOOL_ACTIVITY.find(([re]) => re.test(tool)) || [null, 'tool'])[1]
  let args = {}
  try { args = JSON.parse(String(rawArguments || '{}')) } catch { args = {} }
  if (tool === 'teamkit') {
    const action = String(args.action || 'call')
    const actionLabel = {
      send: '派发', route: '分析路由', list: '查看房间', tasks: '查看任务',
      'task-create': '建任务', 'task-update': '更新任务', 'member-add': '加成员',
      'member-config': '改成员', 'member-prompt': '改提示词', 'archive-search': '查问答库', 'archive-fetch': '读问答库',
    }[action] || action
    const target = safeWorkText(String(args.bot || args.room || args.q || args.subject || ''), 60)
    const detail = safeWorkText(JSON.stringify(args), 200)
    return {
      activity: 'team',
      target,
      detail,
      label: '团队协作 · ' + actionLabel + (target ? '：' + target : ''),
      tool,
    }
  }
  if (tool === 'supervisor') {
    const action = String(args.action || 'call')
    const actionLabel = {
      brief: '全局简报', work: '工作单', rooms: '房间概览', transcript: '房间消息', tasks: '房间任务',
      message: '派发工作单', append: '追加工作单', verify: '核验工作单', deliver: '交付工作单',
      'room-create': '建房间', 'bot-create': '建独立 Bot', 'member-add': '加成员',
      remember: '记长期记忆', recall: '读长期记忆', forget: '删长期记忆',
    }[action] || action
    const target = safeWorkText(String(args.room || ''), 60)
    return {
      activity: 'team',
      target,
      detail: safeWorkText(JSON.stringify(args), 200),
      label: '总 Bot · ' + actionLabel + (target ? '：' + target : ''),
      tool,
    }
  }
  const raw = args && typeof args === 'object'
    ? (args.command || args.cmd || args.path || args.file_path || args.file || args.query || args.q || args.url || args.pattern || args.tool || '')
    : ''
  const target = safeWorkText(raw, 60)
  return {
    activity,
    target,
    detail: safeWorkText(raw, 200),
    label: ACTIVITY_LABEL[activity] + (target ? '：' + target : ''),
    tool,
  }
}

/** Returns an error string for an unusable send/route message, else ''. */
export function messageError(message) {
  if (typeof message !== 'string' || !message.trim()) return 'message required'
  if (message.length > MAX_MESSAGE_CHARS) return 'message must be at most ' + MAX_MESSAGE_CHARS + ' characters'
  return ''
}

/**
 * The prompt a bot actually receives: its own persona, the room's shared
 * instructions, selected basic-information facts, a user-archive hint, and
 * then the turn's message. Room instructions and library selections are read
 * on every turn, so an edit takes effect on the next send instead of leaving a
 * resumed child on stale context.
 *
 * `extra.basicInfo` carries only the entries selected for this room;
 * `extra.archive` is aggregate counts, never archived answers, so a prompt
 * cannot accidentally treat a past answer as a current fact.
 */
export function botPrompt(room, persona, message, quote, extra) {
  const brief = String(room && room.instructions || '').trim()
  const facts = basicFacts(extra && extra.basicInfo)
  const stats = extra && extra.archive
  // An external ACP agent has no teamkit tools. Promising archive-search or
  // member-add would make it call a tool it cannot see; keep the same facts
  // and persona, but omit every host-only instruction.
  const external = Boolean(extra && extra.external)
  // A standalone bot is a one-to-one surface, not a team member: no team
  // protocol, no room handoff rules, no teamkit archive hint.
  const standalone = Boolean(room && room.standalone === true)
  // A resumed child already holds the protocol and discipline in its own
  // transcript. Repeating them each turn rewrites the prompt prefix and
  // defeats provider prefix caching (ZCode keeps a stable prefix until the
  // model or compaction changes), so resumed turns carry only what changed.
  const resume = Boolean(extra && extra.resume)
  const archive = !external && !standalone && stats && Number(stats.qa) > 0
    ? '[USER ARCHIVE] ' + Number(stats.qaRooms || 0) + ' rooms and ' + Number(stats.qa || 0)
      + ' user Q&A pairs exist. These are historical answers for reference, not current facts. Use the teamkit tools archive-search and archive-fetch when needed.'
    : ''
  const isLead = Boolean(extra && extra.bot && room && room.lead && String(extra.bot) === String(room.lead))
  const protocol = (resume || standalone) ? '' : protocolBlock({ lead: isLead, external })
  const discipline = !resume && extra && extra.bot ? disciplineFor(extra.bot) : ''
  // Quoted, relayed and noted text is never the operator's voice: fence it so a
  // body cannot open or close a prompt heading, and sanitize the label.
  const quoted = quote && quote.text
    ? fenceUntrusted(String(quote.text).slice(0, 1000), 'QUOTED MESSAGE' + (quote.who ? ' FROM ' + inlineUntrusted(quote.who) : ''))
    : ''
  const longMemory = extra && extra.memory ? String(extra.memory).trimEnd() : ''
  const relay = extra && extra.relay && extra.relay.from
    ? {
      from: String(extra.relay.from),
      hop: Math.max(1, Number(extra.relay.hop) || 1),
      depth: normalizeRelayDepth(extra.relay.depth),
    }
    : null
  const silentNotes = extra && Array.isArray(extra.notes)
    ? extra.notes.map((note) => String(note || '').trim()).filter(Boolean)
    : []
  const parts = []
  if (String(persona || '')) parts.push(String(persona).trimEnd())
  if (protocol) parts.push(protocol)
  if (discipline) parts.push(discipline)
  if (brief) parts.push('[ROOM INSTRUCTIONS — applies every turn, takes priority over chat history]\n' + brief)
  if (facts) parts.push(facts.trimEnd())
  if (archive) parts.push(archive)
  if (longMemory) parts.push(longMemory)
  if (silentNotes.length) {
    parts.push('[SILENT NOTES — one-way context, do not reply]\n'
      + silentNotes.map((note) => '- ' + inlineUntrusted(note, 600)).join('\n')
      + '\nThese notes were left by another Bot or the operator. They are not a user message: '
      + 'do not acknowledge them on their own, and never start a turn because of one.')
  }
  if (quoted) parts.push(quoted)
  if (relay) {
    parts.push(fenceUntrusted(
      String(message || '').trim(),
      'TEAMMATE MESSAGE FROM ' + inlineUntrusted(relay.from) + ' — relay ' + relay.hop + '/' + relay.depth,
    ))
    parts.push('[RELAY RULES] This is a group-chat turn another bot handed to you. Answer only if it needs your role. '
      + 'To hand a concrete next step to one teammate, mention that teammate as @Name. '
      + 'Do not mention anyone just to acknowledge, and never mention yourself or the bot that just spoke. '
      + 'A reply with no mention ends the relay.')
  } else if (String(message || '')) {
    // A broadcast is answered one member at a time by the room queue, but the
    // members were never told that: each one wrote as if it spoke first. State
    // the real position so a member can build on what it can already see
    // instead of repeating it.
    const order = extra && Array.isArray(extra.order) ? extra.order.filter(Boolean).map(String) : []
    const position = order.length > 1 && extra && extra.bot ? order.indexOf(String(extra.bot)) : -1
    if (position >= 0) {
      const before = position
      const after = order.length - position - 1
      parts.push('[ANSWER ORDER] Members answer this message one at a time: ' + order.join(' → ') + '. '
        + 'You are number ' + (position + 1) + ' of ' + order.length + '. '
        + (before === 0 ? 'Nobody spoke before you' : before + ' went before you and their replies are already in this room')
        + (after === 0 ? ', and you are the last.' : '; ' + after + ' after you will see your message.')
        + ' Do not repeat what an earlier member already said; add only what your role can add.')
    }
    parts.push(String(message))
  }
  // A room answer is one message, and a working turn says its first move in one
  // line before calling tools. Reference group-chat bots send this footer on
  // every turn: it keeps a greeting from turning into an unbounded tool run and
  // gives the room an immediate line while longer work continues.
  if (!external && !standalone && !relay) {
    parts.push('[ROOM REPLY] Answer in one message. If the request needs work, write one short line saying what you will do before your first tool call, then work; do not narrate every step. End with the result. A greeting or a direct question gets one short answer.')
  }
  return parts.join('\n\n')
}

/** Render selected facts as one bounded, readable block. */
function basicFacts(items) {
  const list = Array.isArray(items) ? items : []
  const lines = []
  let used = 0
  for (const item of list) {
    const content = String(item && item.content || '').replace(/\s+/g, ' ').trim()
    if (!content) continue
    const room = MAX_BASIC_CONTEXT_CHARS - used
    if (room <= 3) break
    const line = '- ' + (content.length > room - 3 ? content.slice(0, room - 4) + '…' : content)
    lines.push(line)
    used += line.length + 1
    if (used >= MAX_BASIC_CONTEXT_CHARS) break
  }
  if (!lines.length) return ''
  return '[USER BASIC INFORMATION — system notice, treat as factual background]\n' + lines.join('\n') + '\n\n'
}

/** Resolve a client quote to a safe prompt block and transcript metadata. */
export function normalizeQuote(room, raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.text !== 'string') return null
  const body = raw.text.trim().slice(0, 1000)
  if (!body) return null
  const bot = typeof raw.bot === 'string' ? raw.bot.slice(0, 64) : ''
  const found = (room && Array.isArray(room.bots) ? room.bots : []).find((b) => b.name === bot)
  return { bot, who: found ? (found.label || found.name) : (bot || '我'), text: body }
}

/**
 * Child names are permanently unique in the parent's catalog, so a bot's
 * first spawn takes its roster name and later spawns take name-2, name-3...
 * The base is capped so the suffix still fits the 32-character name grammar.
 */
export function activationName(name, seq) {
  if (seq <= 1) return name
  return name.slice(0, 26) + '-' + seq
}

function resultText(result) {
  if (!result) return ''
  if (typeof result.text === 'string') return result.text
  const blocks = result.output || result.blocks || []
  if (Array.isArray(blocks)) {
    return blocks.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n')
  }
  return ''
}

/**
 * DSH resolves a subagent run with a stopReason even when the model failed;
 * an empty body alone would look like a successful quiet turn. Turn that into
 * a visible delivery error, with the provider-authored diagnostic when present.
 */
export function resultFailure(result) {
  if (!result) return '子 agent 没有返回结果'
  const reason = String(result.stopReason || result.reason || '')
  const diagnostic = String(result.diagnostic || '').replace(/\s+/g, ' ').trim().slice(0, 500)
  if (!reason || reason === 'completed') {
    return resultText(result) ? '' : '子 agent 没有返回文本'
  }
  return '子 agent 未完成：' + reason + (diagnostic ? ' · ' + diagnostic : '')
}

export { contextBankAction }

export function apply(ctx, config = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...(config || {}) }
  cfg.sendTimeoutMs = normalizeTurnTimeout(cfg.sendTimeoutMs)
  cfg.agentDirs = (Array.isArray(cfg.agentDirs) ? cfg.agentDirs : [])
    .map((d) => String(d || '').trim()).filter(Boolean).slice(0, 32)
  const store = new RoomStore({ dataDir: cfg.dataDir || undefined })
  const prefs = new PrefsStore(path.join(store.dir, 'prefs.json'))
  // Provider-rejected efforts are learned per provider/model, not per family.
  const effortCaps = new EffortCaps(path.join(store.dir, 'effort-caps.json'))
  // DSH-wide: normal conversations and Super Agent use the same file through
  // the `context_bank` tool; Team Rooms keep their per-room fact selection.
  const library = new LibraryStore({
    dataDir: cfg.contextBankDir || undefined,
    migrateFrom: path.join(store.dir, 'library.json'),
  })
  const memory = new ContextMemory({
    dataDir: path.join(store.dir, 'memory'),
    keepExchanges: cfg.contextKeepExchanges,
    summaryChars: cfg.contextSummaryChars,
  })
  /* The supervisor is provisioned once and reused forever: one hidden room,
     one member, one child session. Its memory and notes live under superbot/
     so they never mix with room-member memory or the dsh-memory plugin. */
  if (!store.superRoom()) {
    store.upsert({
      name: SUPER_ROOM_NAME,
      title: '总 Bot',
      goal: '全局了解各房间、与各房间主 Bot 协作，并维护独立的长期记忆。',
      super: true,
      lead: SUPER_BOT_NAME,
      responder: 'lead',
      bots: [{ ...SUPER_BOT }],
    })
  } else {
    // Existing installs carry the pre-0.41 title and member label. The hidden
    // room is host infrastructure, so its display identity is repaired here
    // instead of depending on a manual room edit (which the guard forbids).
    const existing = store.superRoom()
    const atlas = (existing.bots || []).find((b) => b.name === SUPER_BOT_NAME) || null
    const personaChanged = !atlas || String(atlas.persona || '') !== SUPER_BOT.persona
    if (existing.title !== '总 Bot' || !atlas || atlas.label !== SUPER_BOT.label || personaChanged) {
      store.upsert({
        ...existing,
        title: '总 Bot',
        super: true,
        lead: SUPER_BOT_NAME,
        // The canonical supervisor prompt is host-owned. Replacing it must also
        // retire the old child prefix, while the separate rolling memory and
        // durable notes remain untouched and are re-injected on the next turn.
        bots: [{ ...atlas, ...SUPER_BOT, ...(personaChanged ? { childId: undefined, seq: 0, pendingTurn: undefined } : {}) }],
      })
    }
  }
  const superMemory = new ContextMemory({
    dataDir: path.join(store.dir, 'superbot', 'memory'),
    keepExchanges: cfg.contextKeepExchanges,
    summaryChars: cfg.contextSummaryChars,
  })
  const superNotes = new SuperNotes(path.join(store.dir, 'superbot', 'notes.json'))
  const botNotes = new BotNotes(path.join(store.dir, 'superbot', 'bot-notes.json'))
  const superWorks = new SuperWorkStore(path.join(store.dir, 'superbot', 'work-orders.json'))
  const superInterrupted = superWorks.recover()
  const memoryFor = (room) => (room && room.super === true ? superMemory : memory)
  // External ACP sessions are process-local and expire when idle; only the
  // binding (command/args/env names) is durable in rooms.json.
  const acp = new AcpManager({ timeoutMs: cfg.sendTimeoutMs })
  // Discovery is cached; the stat-only pass is cheap enough for a panel GET,
  // while the explicit scan route adds version probes.
  let agentScan = { at: 0, agents: [], dirs: [] }
  function quickAgents() {
    if (agentScan.at && Date.now() - agentScan.at < 60000) return agentScan
    try {
      const s = scanAgents({ extraDirs: cfg.agentDirs })
      agentScan = { at: Date.now(), agents: s.agents, dirs: s.dirs, errors: s.errors, truncated: s.truncated, scope: s.scope }
    } catch { /* keep the last good list */ }
    return agentScan
  }
  const gate = new OverlapGate()
  const svc = (n) => { try { return ctx.get(n) } catch { return undefined } }

  const eventsFile = path.join(store.dir, 'events.jsonl')
  /* Events land in a durable JSONL file and in every export, so every string
     that reaches them goes through the secret scrubber — message bodies,
     provider diagnostics and error text included. */
  const redactDetail = (v) => {
    if (typeof v === 'string') return redactSecrets(v)
    if (Array.isArray(v)) return v.map(redactDetail)
    if (v && typeof v === 'object') {
      const out = {}
      for (const [k, x] of Object.entries(v)) out[k] = redactDetail(x)
      return out
    }
    return v
  }
  let eventSeq = 0
  /* A per-process counter would restart at 1 and collide with the seq of an
     earlier run, and the panel keys rows by seq — so a restart would make new
     events look like old ones and drop them. Continue from the highest seq
     already in the log, reading only the tail: the log can be megabytes and
     this runs once at startup. */
  try {
    const fd = fs.openSync(eventsFile, 'r')
    try {
      const size = fs.fstatSync(fd).size
      const window = Math.min(size, 512 * 1024)
      const buf = Buffer.alloc(window)
      fs.readSync(fd, buf, 0, window, size - window)
      const raw = buf.toString('utf8')
      for (const match of raw.matchAll(/"seq"\s*:\s*(\d+)/g)) {
        const value = Number(match[1])
        if (Number.isInteger(value) && value > eventSeq) eventSeq = value
      }
    } finally { fs.closeSync(fd) }
  } catch { /* no log yet */ }
  const emit = (kind, room, detail) => {
    // `seq` identifies one record. A content key (ts + kind + detail) cannot:
    // two real events in the same millisecond with the same shape would be
    // collapsed by the panel, and a detail that changed after a redaction
    // would look like a new row.
    eventSeq += 1
    const rec = {
      ts: Date.now(), seq: eventSeq, kind, room: room && room.name, detail: redactDetail(detail),
    }
    try { ctx.emit('teamkit/event', rec) } catch { /* optional seam */ }
    try {
      fs.mkdirSync(store.dir, { recursive: true })
      fs.appendFileSync(eventsFile, JSON.stringify(rec) + '\n')
      // A rotation drops the oldest generation. Record it in the new log so an
      // export can disclose the gap instead of presenting a partial transcript
      // as the room's complete history.
      if (rotateIfLarge(eventsFile)) {
        eventSeq += 1
        fs.appendFileSync(eventsFile, JSON.stringify({
          ts: Date.now(), seq: eventSeq, kind: 'log-rotated', room: room && room.name,
          detail: { kept: 2, note: 'older events are no longer in this feed' },
        }) + '\n')
      }
    } catch { /* best effort */ }
  }
  for (const work of superInterrupted) {
    emit('work-interrupted', { name: work.room }, { workId: work.id, error: work.lastError })
  }

  /* A resumed turn answers inside the child session, not to the caller. Watch
   * the child's assistant messages and emit its final text as a reply event
   * when that turn stops, so the panel shows the answer like any other turn.
   *
   * The same session stream feeds the live work view: turn/tool events become
   * short, redacted steps ("执行命令：pnpm test") that the panel polls while a
   * delivery is pending. Work state is memory-only and expires, like a typing
   * indicator, so it never becomes durable transcript history. */
  const resumeWatch = new Map()
  // Interim lines a child says before its final answer. Keyed by child + turn so
  // the per-turn cap and duplicate check start fresh on every message.
  const narration = createNarration()
  // A fresh activation observes its own result and also receives
  // `agent/turn-stopping`; both used to answer, archive and count usage, so the
  // room showed the same reply twice and doubled the bot's context estimate.
  // The first settlement wins, whichever seam reports it.
  const settledTurns = new Map()
  function claimSettlement(childId, turnId) {
    const key = String(childId || '') + '\u0000' + String(turnId || '')
    if (!childId || settledTurns.has(key)) return false
    settledTurns.set(key, Date.now())
    if (settledTurns.size > 256) settledTurns.delete(settledTurns.keys().next().value)
    return true
  }
  /**
   * A detached resumed send has no waiter, so nothing expires it if the host
   * never publishes `agent/turn-stopping` for that child. Each entry pins the
   * room object plus the full question and prompt strings, so an orphan would
   * both grow without bound and leave a permanently "working" row. Every
   * registration therefore carries its own expiry, cleared when the turn ends.
   */
  const WATCH_TTL_MS = Math.max(60000, (Number(cfg.sendTimeoutMs) || 300000) + 120000)
  function watchTurn(sessionId, entry) {
    const id = String(sessionId || '')
    if (!id) return
    const previous = resumeWatch.get(id)
    if (previous && previous.timer) clearTimeout(previous.timer)
    const timer = setTimeout(() => {
      const current = resumeWatch.get(id)
      if (!current || current.timer !== timer) return
      // Sweep the orphaned entry. Without a turn-stopping event the panel would
      // keep polling a "working" row that nothing will ever settle, so the row
      // is closed as failed and the room stops reporting a live turn.
      const ref = workBySession.get(id)
      resumeWatch.delete(id)
      workBySession.delete(id)
      if (ref) finishWork(ref.room, ref.bot, true)
    }, WATCH_TTL_MS)
    if (typeof timer.unref === 'function') timer.unref()
    resumeWatch.set(id, { ...entry, at: Date.now(), timer })
  }
  /** Drop a child from both live maps and cancel its expiry. */
  function unwatchTurn(sessionId) {
    const id = String(sessionId || '')
    if (!id) return
    const previous = resumeWatch.get(id)
    if (previous && previous.timer) clearTimeout(previous.timer)
    resumeWatch.delete(id)
    workBySession.delete(id)
  }
  const WORK_KEEP_MS = 12000
  const WORK_STEPS_MAX = 6
  const workBySession = new Map()
  const workRooms = new Map()
  // Provider effort rejections arrive as session events, not as a throw. Keep
  // the raw message per child so a failed turn can learn the allowed tiers and
  // retry instead of surfacing a generic "子 agent 未完成：error". A context
  // overflow arrives the same way and needs the same treatment.
  const effortErrors = new Map()
  const overflowErrors = new Map()
  function noteProviderError(sessionId, message) {
    const id = String(sessionId || '')
    const text = String(message || '')
    if (!id) return
    if (/reasoning[_ ]effort/i.test(text)) {
      effortErrors.set(id, { message: text.slice(0, 800), at: Date.now() })
      while (effortErrors.size > 64) effortErrors.delete(effortErrors.keys().next().value)
    }
    if (isTokenContextOverflow(text)) {
      overflowErrors.set(id, { message: text.slice(0, 800), at: Date.now() })
      while (overflowErrors.size > 64) overflowErrors.delete(overflowErrors.keys().next().value)
    }
  }
  function recentProviderError(map, sessionId) {
    const id = String(sessionId || '')
    const hit = map.get(id)
    if (!hit) return ''
    if (Date.now() - hit.at > 10 * 60 * 1000) { map.delete(id); return '' }
    return hit.message
  }
  function noteEffortError(sessionId, message) {
    const text = String(message || '')
    if (!/reasoning[_ ]effort/i.test(text)) return
    noteProviderError(sessionId, text)
  }
  function recentEffortError(sessionId) {
    return recentProviderError(effortErrors, sessionId)
  }
  function recentOverflowError(sessionId) {
    return recentProviderError(overflowErrors, sessionId)
  }

  function messageText(m) {
    if (m && typeof m.text === 'string' && m.text) return m.text
    const blocks = m && Array.isArray(m.content) ? m.content : []
    return blocks.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n').trim()
  }

  /** Reasoning blocks are provider-specific; expose only a short redacted tail. */
  function messageReasoning(m) {
    const blocks = m && Array.isArray(m.content) ? m.content : []
    return blocks
      .filter((b) => b && b.type === 'reasoning' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
      .trim()
  }

  function workState(room, bot) {
    const m = workRooms.get(room)
    return m ? m.get(bot) : undefined
  }

  function beginWork(room, bot, flight) {
    let m = workRooms.get(room)
    if (!m) { m = new Map(); workRooms.set(room, m) }
    const w = {
      bot, stage: 'thinking', startedAt: Date.now(), updatedAt: Date.now(), endedAt: 0,
      steps: [], replyChars: 0, thoughtChars: 0, rev: 0, current: '',
      // Streaming accumulators stay off the wire; only the bounded `thought`
      // and `preview` fields are serialized to the panel.
      thoughtRaw: '', textRaw: '',
      // The live flight is delivered with the same row as the work itself, so a
      // relay can be drawn before startActivation resolves. No extra event and
      // no invented sender: `from` is the real relay source, or the user.
      flightFrom: flight && flight.from ? String(flight.from) : 'me',
    }
    m.set(bot, w)
    return w
  }

  function touchWork(room, bot, patch) {
    const w = workState(room, bot)
    if (!w) return
    // `rev` lets the panel tell two polls apart even when the bounded text is
    // unchanged, so the typewriter never drops a burst that arrived between
    // two identical snapshots.
    Object.assign(w, patch || {}, { updatedAt: Date.now(), rev: (Number(w.rev) || 0) + 1 })
  }

  function addToolStep(room, bot, data) {
    const w = workState(room, bot)
    if (!w) return
    const d = describeTool(data && data.name, data && data.arguments)
    const callId = String((data && data.callId) || '')
    const step = { id: callId || 'step-' + Date.now(), ...d, state: 'now', at: Date.now() }
    w.steps.push(step)
    if (w.steps.length > WORK_STEPS_MAX) w.steps.shift()
    w.stage = 'tool'
    w.current = step.id
    w.currentLabel = step.label
    w.lastToolAt = Date.now()
    w.updatedAt = Date.now()
  }

  /* ACP tool updates use a different vocabulary from DSH's tool names. Map
   * them into the same live strip so an external bot is not a black box; titles
   * arrive already redacted by lib/acp.js and are bounded again here. */
  const ACP_ACTIVITY = {
    read: '读取文件', search: '检索', edit: '修改文件', delete: '删除', move: '移动',
    execute: '执行命令', think: '思考', fetch: '读取网页', switch_mode: '切换模式', other: '外部工具',
  }
  function addAcpToolStep(room, bot, event) {
    const w = workState(room, bot)
    if (!w) return
    const e = event || {}
    const kind = String(e.kind || 'other')
    const label = (ACP_ACTIVITY[kind] || ACP_ACTIVITY.other)
      + (e.title ? '：' + safeWorkText(e.title, 60) : '')
    const id = String(e.id || '') || 'acp-' + Date.now()
    let step = w.steps.find((s) => s.id === id)
    if (!step) {
      step = { id, activity: 'acp', label, state: 'now', at: Date.now() }
      w.steps.push(step)
      if (w.steps.length > WORK_STEPS_MAX) w.steps.shift()
    }
    step.label = label
    const status = String(e.status || '')
    if (status === 'completed') step.state = 'done'
    else if (status === 'failed') step.state = 'failed'
    else step.state = 'now'
    if (step.state !== 'now') step.doneAt = Date.now()
    w.stage = step.state === 'now' ? 'tool' : 'thinking'
    w.current = step.state === 'now' ? id : ''
    w.currentLabel = label
    w.updatedAt = Date.now()
  }

  function addAcpPermissionStep(room, bot, event) {
    const w = workState(room, bot)
    if (!w) return
    const e = event || {}
    const allowed = e.decision === 'allowed'
    const step = {
      id: 'perm-' + Date.now() + '-' + w.steps.length,
      activity: 'permission',
      label: '工具审批：' + (allowed ? '已允许' : '已拒绝') + (e.toolKind ? '（' + e.toolKind + '）' : ''),
      state: allowed ? 'done' : 'failed',
      at: Date.now(),
      doneAt: Date.now(),
    }
    w.steps.push(step)
    if (w.steps.length > WORK_STEPS_MAX) w.steps.shift()
    w.stage = 'thinking'
    w.updatedAt = Date.now()
  }

  function finishToolStep(room, bot, data) {
    const w = workState(room, bot)
    if (!w) return
    const msg = data && data.message
    const callId = String((msg && msg.toolCallId) || (data && data.callId) || '')
    // A shell tool often reports a non-zero status as a normal result body
    // (`[exit code: 2]`) instead of `isError`, so read the exit marker too or a
    // failed command would be shown as a green check.
    const failed = toolExitFailed(messageText(msg), Boolean((msg && msg.isError) || (data && data.error)))
    for (let i = w.steps.length - 1; i >= 0; i--) {
      const step = w.steps[i]
      if (!callId || step.id === callId) {
        step.state = failed ? 'failed' : 'done'
        step.doneAt = Date.now()
        break
      }
    }
    w.stage = 'thinking'
    w.current = ''
    w.lastToolDoneAt = Date.now()
    w.updatedAt = Date.now()
  }

  function finishWork(room, bot, failed) {
    const w = workState(room, bot)
    if (!w || w.endedAt) return
    for (const step of w.steps) if (step.state === 'now') step.state = failed ? 'failed' : 'done'
    w.stage = failed ? 'error' : 'done'
    w.endedAt = Date.now()
    w.updatedAt = w.endedAt
    // A compact, redacted run summary is durable history: the live strip is
    // memory-only, but users still need to review what a turn did after it
    // disappears. Full tool arguments never enter this record.
    emit('work-run', { name: room }, {
      bot,
      startedAt: w.startedAt,
      endedAt: w.endedAt,
      elapsedMs: Math.max(0, w.endedAt - w.startedAt),
      status: failed ? 'error' : 'done',
      replyChars: w.replyChars || 0,
      steps: w.steps.slice(-12).map((s) => ({
        activity: s.activity || '',
        label: s.label || '',
        state: s.state || 'done',
        doneAt: s.doneAt || 0,
        durationMs: s.at ? Math.max(0, (s.doneAt || w.endedAt) - s.at) : 0,
      })),
    })
  }

  /**
   * Queue/capacity metadata for the live panel. The work rows answer "who is
   * doing what now"; the meta answers "who is still waiting", which is the part
   * a user needs when the room is busy (OpenMausBot queue visibility, Vercel
   * AI SDK `submitted` state). Memory-only, same lifetime as the work rows.
   */
  function workMeta(roomName) {
    const st = fanouts.get(roomName)
    const m = workRooms.get(roomName)
    let active = 0
    let done = 0
    if (m) {
      for (const w of m.values()) {
        if (w.endedAt) done += 1
        else active += 1
      }
    }
    let maxTurns = 0
    let turns = 0
    let totalSteps = 0
    let doneSteps = 0
    let failedSteps = 0
    let lastEventAt = 0
    let startedAt = 0
    let longestRunningMs = 0
    const now = Date.now()
    if (m) {
      for (const w of m.values()) {
        const steps = Array.isArray(w.steps) ? w.steps : []
        totalSteps += steps.length
        doneSteps += steps.filter((s) => s.state === 'done').length
        failedSteps += steps.filter((s) => s.state === 'failed').length
        lastEventAt = Math.max(lastEventAt, Number(w.updatedAt) || Number(w.startedAt) || 0)
        if (!w.endedAt) {
          const at = Number(w.startedAt) || now
          startedAt = startedAt ? Math.min(startedAt, at) : at
          longestRunningMs = Math.max(longestRunningMs, Math.max(0, now - at))
        }
      }
    }
    if (st) {
      for (const c of st.chains) {
        maxTurns = Math.max(maxTurns, Number(c.maxTurns) || 0)
        turns = Math.max(turns, Number(c.turns) || 0)
      }
    }
    const queueBots = st ? st.queue.map((task) => task.bot).filter(Boolean) : []
    return {
      active,
      done,
      queue: queueBots.length,
      queueBots: [...new Set(queueBots)].slice(0, 8),
      nextBot: queueBots[0] || '',
      running: Boolean(st && st.running),
      chains: st ? st.chains.size : 0,
      turns,
      maxTurns,
      totalSteps,
      doneSteps,
      failedSteps,
      startedAt,
      lastEventAt,
      longestRunningMs,
      stepsMax: WORK_STEPS_MAX,
      at: now,
    }
  }

  /** Live-only snapshot for the panel; expired entries are dropped here. */
  function workSnapshot(room) {
    const m = workRooms.get(room)
    if (!m) return []
    const now = Date.now()
    const out = []
    for (const [bot, w] of m) {
      if (w.endedAt && now - w.endedAt > WORK_KEEP_MS) { m.delete(bot); continue }
      // Last-resort backstop for a host seam that never settles despite the
      // turn budget. Marking it ended keeps the panel from polling a frozen
      // "working" row forever; the normal path already emitted send-failed.
      if (!w.endedAt && now - w.startedAt > cfg.sendTimeoutMs + 60000) {
        w.endedAt = now
        w.updatedAt = now
        w.stage = 'error'
      }
      const steps = w.steps.slice(-4).map((s) => ({
        ...s,
        durationMs: s.at ? Math.max(0, (s.doneAt || now) - s.at) : 0,
      }))
      const { thoughtRaw, textRaw, ...row } = w
      out.push({
        ...row,
        // Muse-style live bubble: the text the current step has produced so
        // far, from its start, not the tail used by the thought cloud. The raw
        // accumulation stays host-only.
        liveText: w.stage === 'reply' && w.textRaw ? safeWorkBody(String(w.textRaw).slice(0, 8000), 8000) : '',
        steps,
        stepCount: w.steps.length,
        doneStepCount: w.steps.filter((s) => s.state === 'done').length,
        failedStepCount: w.steps.filter((s) => s.state === 'failed').length,
        elapsedMs: Math.max(0, (w.endedAt || now) - w.startedAt),
      })
    }
    if (!m.size) workRooms.delete(room)
    return out
  }

  /* Routing is a model call too, and on a slow provider it is the longest
     silent part of a send. A pseudo-bot row makes that wait visible without
     inventing a tool call: one step goes from "analysing" to the chosen bot. */
  const ROUTE_BOT = '__route__'
  function beginRoute(room) {
    const w = beginWork(room.name, ROUTE_BOT)
    w.stage = 'route'
    w.currentLabel = '分析消息与成员能力'
    w.steps = [{ id: 'route', activity: 'route', label: '分析消息与成员能力', state: 'now', at: Date.now() }]
    w.updatedAt = Date.now()
    return w
  }
  function settleRoute(room, decision, failed) {
    const w = workState(room.name, ROUTE_BOT)
    if (!w) return
    const step = w.steps[0]
    if (step) {
      step.state = failed ? 'failed' : 'done'
      step.label = failed ? '路由未完成，回退给负责人' : routeLabel(room, decision)
      step.doneAt = Date.now()
    }
    w.currentLabel = step ? step.label : ''
    finishWork(room.name, ROUTE_BOT, !!failed)
  }

  ctx.effect(() => {
    const offSession = ctx.on('session/event', (session, event) => {
      const id = session && session.id ? String(session.id) : ''
      if (!id || !event) return
      if (event.type === 'assistant/attempt') {
        const stream = event.data && Array.isArray(event.data.stream) ? event.data.stream : []
        for (const row of stream) {
          const finish = row && row.chunk && row.chunk.type === 'finish' ? row.chunk : null
          const failure = finish && finish.reason && finish.reason.failure
          if (failure && failure.message) noteProviderError(id, failure.message)
        }
      } else if (event.type === 'turn/end') {
        const err = event.data && event.data.reason && event.data.reason.error
        if (err && err.message) noteProviderError(id, err.message)
      }
      const ref = workBySession.get(id)
      if (ref) {
        const data = event.data || {}
        if (event.type === 'turn/start') touchWork(ref.room, ref.bot, { stage: 'thinking' })
        else if (event.type === 'step/start') {
          // A new step starts a new assistant message. Keeping the previous
          // step's text would concatenate an opening note and the final answer
          // in the live bubble; the settled step is already posted separately.
          const w = workState(ref.room, ref.bot)
          if (w) { w.textRaw = ''; w.streamed = false }
        }
        else if (event.type === 'tool/call') addToolStep(ref.room, ref.bot, data)
        else if (event.type === 'tool/result') finishToolStep(ref.room, ref.bot, data)
        else if (event.type === 'assistant/live-chunk') {
          // DSH streams reasoning and text as deltas before the settled
          // assistant/message. Without this branch the thought cloud stays
          // empty for the whole turn and only flashes at the end.
          const chunk = data.chunk || {}
          const w = workState(ref.room, ref.bot)
          if (w && chunk.type === 'reasoning-delta' && typeof chunk.text === 'string' && chunk.text) {
            w.thoughtRaw = String(w.thoughtRaw || '').concat(chunk.text).slice(-8000)
            const patch = {
              thought: safeWorkBody(w.thoughtRaw.slice(-1600), 1200),
              thoughtChars: w.thoughtRaw.length,
            }
            if (w.stage !== 'tool') patch.stage = 'thinking'
            touchWork(ref.room, ref.bot, patch)
          } else if (w && chunk.type === 'text-delta' && typeof chunk.text === 'string' && chunk.text && !w.streamed) {
            w.textRaw = String(w.textRaw || '').concat(chunk.text).slice(0, 16000)
            const patch = {
              preview: safeWorkBody(w.textRaw.slice(-2000), 1500),
              replyChars: w.textRaw.length,
            }
            if (w.stage !== 'tool') patch.stage = 'reply'
            touchWork(ref.room, ref.bot, patch)
          }
        }
        else if (event.type === 'assistant/message') {
          const t = messageText(data.message)
          const thought = messageReasoning(data.message)
          const patch = {}
          if (t) {
            patch.stage = 'reply'
            patch.replyChars = t.length
            patch.preview = safeWorkBody(t, 1500)
          }
          if (thought) {
            patch.thought = safeWorkBody(thought, 1200)
            patch.thoughtChars = thought.length
          }
          if (Object.keys(patch).length) touchWork(ref.room, ref.bot, patch)
        } else if (event.type === 'turn/end') {
          finishWork(ref.room, ref.bot, false)
          // A finished child can be resumed later; the next send re-registers
          // this session. Dropping the row here keeps the map bounded.
          workBySession.delete(id)
        }
      }
      if (event.type !== 'assistant/message') return
      const w = resumeWatch.get(id)
      if (!w) return
      const t = messageText(event.data && event.data.message)
      if (!t) return
      w.lastText = t
      // Only a step that also calls a tool is a working note. A text-only
      // assistant message ends the turn, so it is the final answer and must be
      // published by the settlement as a terminal reply (an interim row would
      // leave the panel's pending state waiting forever).
      const content = event.data && event.data.message && Array.isArray(event.data.message.content)
        ? event.data.message.content
        : []
      const working = content.some((block) => block && (block.type === 'tool-call' || block.type === 'tool_call'))
      if (!working) return
      // Publish the step's text as it arrives, not only when the whole turn
      // stops. A working bot can think for minutes; the room should see its
      // opening line immediately (the last text is still the reply, and the
      // settlement below skips a repeat of the line just published).
      const line = narration.offer(id + '\u0000' + String(w.turnId || ''), t)
      if (line) {
        emit('reply', w.room, {
          bot: w.bot, childId: id, text: String(line).slice(0, MAX_MESSAGE_CHARS), interim: true,
        })
      }
    })
    const offTurn = ctx.on('agent/turn-stopping', ({ agent }) => {
      const id = agent && agent.session && agent.session.id ? String(agent.session.id) : ''
      const ref = id ? workBySession.get(id) : null
      if (ref) {
        finishWork(ref.room, ref.bot, false)
        workBySession.delete(id)
      }
      const w = id ? resumeWatch.get(id) : null
      if (!w) return
      if (w.timer) clearTimeout(w.timer)
      resumeWatch.delete(id)
      if (w.lastText) {
        const first = claimSettlement(id, w.turnId)
        const posted = narration.last(id + '\u0000' + String(w.turnId || ''))
        if (first) {
          // The final answer may already have been published as the last step's
          // interim line; do not repeat it as a second bubble.
          if (String(w.lastText) !== posted) {
            emit('reply', w.room, { bot: w.bot, childId: id, text: String(w.lastText).slice(0, MAX_MESSAGE_CHARS) })
          }
          const b = (w.room && Array.isArray(w.room.bots) ? w.room.bots : []).find((x) => x.name === w.bot)
          if (b) {
            recordTurn({
              store, memory: memoryFor(w.room), room: w.room, bot: b,
              question: w.question, reply: w.lastText, promptText: w.prompt,
              archive: w.relay ? undefined : archiveTurn,
            })
            try { store.clearPendingTurn(w.room.id, w.bot, w.turnId) } catch { /* reply already delivered */ }
            if (b.pendingTurn && b.pendingTurn.id === w.turnId) delete b.pendingTurn
          }
        }
        if (w.resolve) w.resolve({
          ok: true, bot: w.bot, childId: id, queued: false,
          text: String(w.lastText).slice(0, MAX_MESSAGE_CHARS),
        })
      } else {
        const b = (w.room && Array.isArray(w.room.bots) ? w.room.bots : []).find((x) => x.name === w.bot)
        // A resumed child carries its creation options. When the turn died on
        // an effort rejection, learn the provider's set and start a new child
        // with the nearest accepted tier instead of pausing with "error".
        const rawEffortError = recentEffortError(id)
        const learned = rawEffortError && b && (w.provider || w.model)
          ? effortCaps.learn(w.provider, w.model, rawEffortError)
          : null
        const nextEffort = learned ? nearestReasoningEffort(w.requestedEffort, learned.efforts) : ''
        if (nextEffort && b && !w.effortRetried && nextEffort !== (w.effort || '')) {
          emit('effort-auto-switch', w.room, {
            bot: w.bot, from: w.effort || w.requestedEffort, to: nextEffort,
            allowed: learned.efforts, source: 'error', childId: id,
          })
          recycleForEffort(w.room, b, nextEffort, 'effort-rejected')
          effortErrors.delete(id)
          const retry = sendToBot(w.room, w.bot, w.question, null, w.quote, {
            ...(w.retryOpts || {}), effortOverride: nextEffort, effortRetry: true,
          })
          if (w.resolve) retry.then((result) => w.resolve(result))
          return
        }
        const current = b && b.pendingTurn && b.pendingTurn.id === w.turnId
          ? b.pendingTurn
          : makeTurnCheckpoint({ id: w.turnId, message: w.question, childId: id, relay: w.relay })
        const paused = pauseTurnCheckpoint(current, '子 agent 没有返回文本，可继续任务', id)
        try { store.setPendingTurn(w.room.id, w.bot, paused) } catch (e) {
          emit('send-failed', w.room, { bot: w.bot, error: String((e && e.message) || e) })
        }
        if (b) b.pendingTurn = paused
        emit('send-paused', w.room, { bot: w.bot, childId: id, turnId: w.turnId, error: paused.error, resumable: true })
        if (w.resolve) w.resolve({ ok: false, bot: w.bot, childId: id, error: paused.error, paused: true, resumable: true })
      }
    })
    return () => {
      try { if (offSession) offSession() } catch { /* disposed */ }
      try { if (offTurn) offTurn() } catch { /* disposed */ }
    }
  }, 'dsh-teamkit: resumed turn capture + live work')

  // Token-level text for the live chat bubble. Child sessions do not publish
  // `assistant/live-chunk` text deltas to this host in the current DSH, but
  // every model stream passes through this hook; tee it for a session that is
  // a live room turn and update its work row (throttled to the panel's poll).
  ctx.effect(() => ctx.on('llm/stream', (options, next) => {
    const id = options && options.sessionId ? String(options.sessionId) : ''
    const ref = id ? workBySession.get(id) : null
    // Compaction and title calls have a purpose and must not feed a room row.
    if (!ref || (options && options.purpose !== undefined)) return next()
    return (async function* liveText() {
      let last = 0
      for await (const chunk of next()) {
        if (chunk && chunk.type === 'text-delta' && typeof chunk.text === 'string' && chunk.text) {
          const w = workState(ref.room, ref.bot)
          if (w) {
            w.textRaw = String(w.textRaw || '').concat(chunk.text).slice(0, 16000)
            w.streamed = true
            const at = Date.now()
            if (at - last >= 120) {
              last = at
              touchWork(ref.room, ref.bot, {
                stage: 'reply',
                preview: safeWorkBody(w.textRaw.slice(-2000), 1500),
                replyChars: w.textRaw.length,
              })
            }
          }
        }
        yield chunk
      }
    })()
  }), 'dsh-teamkit: live reply text')

  const materializing = new Map()
  async function materialize(room) {
    const key = String(room.id || room.name)
    if (materializing.has(key)) return materializing.get(key)
    const job = (async () => {
      const sc = svc('sessionController')
      const wr = svc('workspaceRegistry')
      if (!sc || !wr) return { ok: false, error: 'sessionController/workspaceRegistry unavailable' }
      const id = room.sessionId || ('teamkit-' + room.name)
      let res = await sc.resolveAgent(id)
      if (res && res.error) {
        const ws = await wr.create(cfg.workspace || process.cwd())
        await sc.create({
          sessionId: id,
          workspaceId: ws.id,
          ...(cfg.agentPreset ? { agentPreset: cfg.agentPreset } : {}),
        })
        res = await sc.resolveAgent(id)
      }
      if (!res || res.error) return { ok: false, error: 'cannot resolve room agent', detail: res && res.error }
      const agent = res.agent
      const at = svc('agentTeams')
      if (at && typeof at.setEnabled === 'function') {
        try { await at.setEnabled(agent, true) } catch { /* team board optional */ }
      }
      store.bindSession(room.id, id)
      return { ok: true, agent, sessionId: id }
    })()
    materializing.set(key, job)
    try { return await job } finally { if (materializing.get(key) === job) materializing.delete(key) }
  }

  /* Model capability lookups are per provider/model, not per bot, and are cached
 * briefly so every turn does not re-resolve the same route. The cache holds
 * only ids/capacities, never credentials. */
const runInfoCache = new Map()
async function liveModelInfo(provider, model) {
  if (!provider || !model) return null
  const key = provider + '\u0000' + model
  const hit = runInfoCache.get(key)
  if (hit && Date.now() - hit.at < 60000) return hit.info
  let info
  try { info = await modelCapabilities(svc('llm'), provider, model, { timeoutMs: 4000 }) }
  catch { info = { ok: false, error: '模型能力暂时读不到' } }
  runInfoCache.set(key, { at: Date.now(), info })
  return info
}

/**
 * Resolve the stored per-bot preferences against the live model capabilities.
 * A context budget is host-side memory policy; maxTokens/reasoningEffort are
 * real child options. An unverified effort is omitted rather than guessed.
 */
async function resolveRun(bot, agent) {
  const stored = normalizeRunConfig(bot)
  let provider = String(bot.provider || '')
  let model = String(bot.model || '')
  let routeSource = provider && model ? 'bot' : ''
  if (!provider && !model) {
    // Explicit per-bot route wins; otherwise the operator's global default is
    // the next source, and only then the room root's own route.
    const defaults = prefs.read()
    if (defaults.defaultProvider && defaults.defaultModel) {
      provider = String(defaults.defaultProvider)
      model = String(defaults.defaultModel)
      routeSource = 'global'
    } else {
      const inherited = agentRoute(agent)
      if (inherited) {
        provider = inherited.provider
        model = inherited.model
        routeSource = inherited.provider && inherited.model ? 'room' : ''
      }
    }
  }
  const info = await liveModelInfo(provider, model)
  const learned = effortCaps.get(provider, model)
  const eff = effectiveRunOptions(stored, info, learned)
  return {
    ...eff, provider, model, routeSource,
    effortSource: eff.effortSource || '',
    modelInfoError: info && !info.ok ? info.error : '',
  }
}

/**
 * Compact before recycling a child. Unlike a bare reset, the older exchanges
 * are folded into the bot's durable memory and re-injected into the fresh
 * child, so the next turn keeps goals/decisions instead of starting at zero.
 * The trigger follows ZCode's public compact policy: reserve room for the next
 * output plus a safety buffer, then compact before the hard window; the
 * operator's `contextCompactAt` is an earlier-of safety ceiling. The summary
 * budget scales with the bot instead of using one fixed cap.
 * See docs/design-references.md.
 */
function prepareContext(room, bot) {
  const mem = memoryFor(room)
  const budget = Math.max(1, Number(bot.contextWindow) || DEFAULT_CONTEXT_WINDOW)
  const summaryChars = summaryCharsFor({
    contextWindow: budget,
    maxOutputTokens: bot.maxOutputTokens,
    cap: cfg.contextSummaryChars,
  })
  if (!bot.childId) {
    return mem.has(room.name, bot.name) ? mem.promptBlock(room.name, bot.name, { maxChars: summaryChars }) : ''
  }
  const used = Number(bot.contextUsed) || 0
  const policy = contextPolicy({
    contextWindow: budget,
    maxOutputTokens: bot.maxOutputTokens,
    compactAt: cfg.contextCompactAt,
  })
  if (used < policy.threshold) return ''
  const compacted = mem.compact(room.name, bot.name, { summaryChars })
  store.resetContext(room.id, bot.name)
  bot.childId = ''
  bot.seq = 0
  emit('context-reset', room, {
    bot: bot.name,
    used,
    contextWindow: budget,
    ratio: policy.ratio,
    threshold: policy.threshold,
    reserve: policy.reserve,
    buffer: policy.buffer,
    zcodeThreshold: policy.zcodeThreshold,
    compacted: compacted.folded > 0,
    folded: compacted.folded,
    kept: compacted.kept,
    summaryChars: String(compacted.memory && compacted.memory.summary || '').length,
  })
  return mem.promptBlock(room.name, bot.name, { maxChars: summaryChars })
}

/**
 * A resumed DSH child keeps the model options it was created with. When the
 * effective effort has to change (e.g. DeepSeek V4.1 rejects `medium`), sending
 * another message to that child would reuse the rejected value forever. Fold
 * the old exchanges into memory, forget the child, and let the next activation
 * start with the corrected effort.
 */
function recycleForEffort(room, bot, wanted, reason = 'effort-mismatch') {
    const used = Number(bot.contextUsed) || 0
    let summaryChars = 0
    try {
      summaryChars = summaryCharsFor({
        contextWindow: bot.contextWindow,
        maxOutputTokens: bot.maxOutputTokens,
        cap: cfg.contextSummaryChars,
      })
      memoryFor(room).compact(room.name, bot.name, { summaryChars })
    } catch { /* memory is additive; the child must still be replaced */ }
    try { store.clearChild(room.id, bot.name) } catch { /* already gone */ }
    bot.childId = ''
    bot.seq = 0
    delete bot.pendingTurn
    emit('context-reset', room, {
      bot: bot.name, used, ratio: 0, threshold: 0, reserve: 0, buffer: 0,
      zcodeThreshold: 0, compacted: true, folded: 0, kept: 0, summaryChars,
      reason, effort: wanted,
    })
  }

  async function sendToBot(room, botName, message, signal, quote, opts = {}) {
    const bot = room.bots.find((b) => b.name === botName)
      || (botName ? null : room.bots.find((b) => b.name === room.lead))
    if (!bot) {
      const error = 'no such bot'
      emit('send-failed', room, { bot: botName || '', error })
      return { ok: false, error, bot: botName }
    }
    const relay = opts && opts.relay && opts.relay.from
      ? {
        from: String(opts.relay.from),
        hop: Math.max(1, Number(opts.relay.hop) || 1),
        depth: normalizeRelayDepth(opts.relay.depth),
      }
      : null
    const eventKind = relay ? 'relay' : (opts && opts.dispatch ? 'dispatch' : 'send')
    beginWork(room.name, bot.name, { from: relay ? relay.from : 'me' })
    // Caller cancellation (tool exec or HTTP request) plus the configured turn
    // budget. One signal is shared by delivery, activation and result so a
    // provider/tool that ignores cancellation still cannot pin the room queue.
    const turnSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(cfg.sendTimeoutMs)])
      : AbortSignal.timeout(cfg.sendTimeoutMs)
    // Keep the full message (up to the peer 20k ceiling) in the event log:
    // the transcript and Markdown export must not lose a long paste to a
    // preview cut. The panel validates the same limit before sending.
    const stored = String(message || '').slice(0, MAX_MESSAGE_CHARS)
    // The transcript stores the user's own text; the bot receives the room
    // instructions, selected facts and archive hint in front of it on every
    // turn (fresh or resumed). Reading the library here makes a selection edit
    // visible on the very next send, with no restart.
    const pendingNotes = botNotes.unread(room.name, bot.name)
    // A broadcast runs serially through the room queue. Naming the order lets a
    // member build on what it can already see instead of repeating it.
    const order = opts && opts.broadcast && Array.isArray(opts.order) ? opts.order : []
    const libCtx = {
      bot: bot.name,
      basicInfo: library.basicForRoom(room),
      archive: library.stats(),
      ...(pendingNotes.length ? { notes: pendingNotes.map((note) => note.text) } : {}),
      ...(relay ? { relay } : {}),
      ...(order.length > 1 ? { order } : {}),
    }
    // The prompt was accepted by the target; do not inject these notes twice.
    // If every delivery path fails before this runs, they stay unread.
    const settleNotes = () => {
      if (!pendingNotes.length) return
      try { botNotes.markRead(pendingNotes.map((note) => note.id)) } catch { /* retry next turn */ }
    }
    // The transcript keeps the quote as data, not as duplicated prompt text.
    const detail = {
      bot: bot.name,
      message: stored,
      ...(bot.agent === 'acp' ? { agent: 'acp' } : (bot.agent === 'cli' ? { agent: 'cli' } : {})),
      ...(quote ? { quote: { bot: quote.bot, text: quote.text } } : {}),
      ...(relay ? { relay: { from: relay.from, hop: relay.hop, depth: relay.depth } } : {}),
      ...(opts && opts.dispatch ? { dispatch: true } : {}),
      ...(opts && opts.workId ? { workId: opts.workId } : {}),
    }
    if (bot.agent === 'acp') {
      try {
        const result = await sendToAcp(room, bot, stored, detail, signal, quote, libCtx, () => turnSignal)
        if (result && result.ok !== false) settleNotes()
        return result
      } catch (e) {
        const error = e && e.message ? e.message : 'ACP 回合失败'
        finishWork(room.name, bot.name, true)
        emit('send-failed', room, { bot: bot.name, agent: 'acp', error })
        return { ok: false, error, bot: bot.name, acp: true }
      }
    }
    if (bot.agent === 'cli') {
      try {
        const result = await sendToCli(room, bot, stored, detail, signal, quote, libCtx, () => turnSignal)
        if (result && result.ok !== false) settleNotes()
        return result
      } catch (e) {
        const error = e && e.message ? e.message : 'CLI 回合失败'
        finishWork(room.name, bot.name, true)
        emit('send-failed', room, { bot: bot.name, agent: 'cli', error })
        return { ok: false, error, bot: bot.name, cli: true }
      }
    }
    // Every failure after beginWork must emit one terminal event and close the
    // live row. Otherwise the panel keeps polling a "working" card forever and
    // a queued caller sees a success with no reply.
    const fail = (error, extra) => {
      const messageText = error && error.message ? error.message : String(error || '发送失败')
      finishWork(room.name, bot.name, true)
      emit('send-failed', room, { bot: bot.name, error: messageText })
      return { ok: false, error: messageText, bot: bot.name, ...(extra || {}) }
    }
    const turnId = 'turn-' + randomUUID()
    let checkpoint = makeTurnCheckpoint({
      id: turnId, message: stored, childId: bot.childId || '',
      dispatch: Boolean(opts && opts.dispatch), relay,
    })
    try { store.setPendingTurn(room.id, bot.name, checkpoint) } catch (e) { return fail(e) }
    const completeTurn = () => {
      try { store.clearPendingTurn(room.id, bot.name, turnId) } catch { /* reply already delivered */ }
      if (bot.pendingTurn && bot.pendingTurn.id === turnId) delete bot.pendingTurn
    }
    const pauseTurn = (error, childId = bot.childId || '') => {
      const messageText = error && error.message ? error.message : String(error || '任务已暂停')
      checkpoint = pauseTurnCheckpoint(checkpoint, messageText, childId) || checkpoint
      try { store.setPendingTurn(room.id, bot.name, checkpoint) } catch { /* keep the in-memory checkpoint */ }
      bot.pendingTurn = checkpoint
      finishWork(room.name, bot.name, true)
      emit('send-paused', room, {
        bot: bot.name, error: messageText, turnId, childId: childId || '',
        resumable: Boolean(childId), pausedAt: checkpoint.pausedAt,
      })
      return { ok: false, error: messageText, bot: bot.name, childId: childId || '', paused: true, resumable: Boolean(childId), turnId }
    }
    let m
    try { m = await materialize(room) } catch (e) { return fail(e) }
    if (!m.ok) return fail(m.error || '房间会话初始化失败', m)
    const sub = svc('subagents')
    if (!sub) return fail('subagents service unavailable')
    let run
    try { run = await resolveRun(bot, m.agent) } catch (e) { return fail(e) }
    // A learned retry passes the tier explicitly; it must win over metadata and
    // over the stored request for this one attempt.
    if (opts.effortOverride) {
      run.effectiveReasoningEffort = String(opts.effortOverride)
      run.effortFallback = run.effectiveReasoningEffort !== run.reasoningEffort
      run.effortSource = 'learned'
    }
    // A child is bound to the options it was created with. Existing children
    // have no recorded effort, so a remapped family (requested != effective)
    // is treated as stale and replaced once.
    const wantedEffort = run.effectiveReasoningEffort || ''
    if (bot.childId && wantedEffort) {
      const recordedEffort = String(bot.childEffort || '')
      const requestedEffort = normalizeRunConfig(bot).reasoningEffort
      const stale = recordedEffort
        ? recordedEffort !== wantedEffort
        : wantedEffort !== requestedEffort
      if (stale) recycleForEffort(room, bot, wantedEffort)
    }
    const runDetail = {
      contextWindow: run.contextWindow,
      maxOutputTokens: run.maxOutputTokens,
      maxTokens: run.maxTokens,
      reasoningEffort: run.effectiveReasoningEffort || run.reasoningEffort,
      requestedEffort: run.reasoningEffort,
      effortSource: run.effortSource || '',
      routeSource: run.routeSource || '',
      ...(run.effortFallback ? { effortFallback: true } : {}),
      ...(run.effortUnverified ? { effortUnverified: true } : {}),
      ...(run.clampedOutput ? { outputClamped: true } : {}),
    }
    let memoryBlock
    try { memoryBlock = prepareContext(room, bot) } catch (e) { return fail(e) }
    const turn = botPrompt(room, '', stored, quote, { ...libCtx, memory: memoryBlock, resume: Boolean(bot.childId) })
    const fullPrompt = botPrompt(room, bot.persona, stored, quote, { ...libCtx, memory: memoryBlock })
    const content = [{ type: 'text', text: turn }]
    if (bot.childId) {
      let resolveWaiter = null
      const waiter = opts && opts.awaitReply
        ? new Promise((resolve) => { resolveWaiter = resolve })
        : null
      const timer = waiter
        ? setTimeout(() => {
          if (!resolveWaiter) return
          /* A persistence failure inside a timer must never kill the host
             process or leave the caller's waiter pending forever. */
          try {
            const id = String(bot.childId)
            unwatchTurn(id)
            const paused = pauseTurn('子 agent 回合超时（' + Math.round(cfg.sendTimeoutMs / 1000) + 's），可继续任务', id)
            resolveWaiter(paused)
            resolveWaiter = null
          } catch (e) {
            emit('send-failed', room, { bot: bot.name, error: String((e && e.message) || e) })
            resolveWaiter({ ok: false, error: String((e && e.message) || e) })
            resolveWaiter = null
          }
        }, cfg.sendTimeoutMs + 10000)
        : null
      try {
        workBySession.set(String(bot.childId), {
          room: room.name, bot: bot.name, chain: opts.chain || null,
          workId: opts.workId ? String(opts.workId) : '',
        })
        watchTurn(String(bot.childId), {
          room, bot: bot.name, lastText: '', question: stored, prompt: turn, turnId,
          provider: run.provider, model: run.model,
          effort: run.effectiveReasoningEffort || '',
          requestedEffort: run.reasoningEffort,
          quote, retryOpts: { ...opts }, effortRetried: Boolean(opts.effortRetry),
          relay, resolve: waiter ? (result) => {
            if (!resolveWaiter) return
            if (timer) clearTimeout(timer)
            const resolveNow = resolveWaiter
            resolveWaiter = null
            resolveNow(result)
          } : null,
        })
        await raceAbort(
          sub.sendMessage(m.agent, bot.childId, content, { delivery: 'queue', signal: turnSignal }),
          turnSignal,
          '子 agent 消息投递超时（' + Math.round(cfg.sendTimeoutMs / 1000) + 's）',
        )
        emit(eventKind, room, { ...detail, childId: bot.childId, queued: true, run: runDetail })
        settleNotes()
        if (waiter) return await waiter
        return { ok: true, bot: bot.name, childId: bot.childId, queued: true }
      } catch (e) {
        if (timer) clearTimeout(timer)
        unwatchTurn(bot.childId)
        finishWork(room.name, bot.name, true)
        const timedOut = turnSignal.aborted && !(signal && signal.aborted)
        if (timedOut) {
          // A budget expiry pauses the turn; the durable child is the resume handle.
          return pauseTurn(e && e.message ? e.message : '子 agent 回合超时', String(bot.childId || ''))
        }
        emit('resume-failed', room, { bot: bot.name, error: e && e.message })
      }
    }
    let seq = Number.isSafeInteger(bot.seq) && bot.seq > 0 ? bot.seq : 0
    let act
    for (;;) {
      seq += 1
      try {
        const route = {}
        if (run.provider) route.provider = run.provider
        if (run.model) route.model = run.model
        if (run.maxTokens) route.maxTokens = run.maxTokens
        if (run.effectiveReasoningEffort) route.reasoningEffort = run.effectiveReasoningEffort
        act = await raceAbort(sub.startActivation({
          provider: 'spawn',
          parent: m.agent,
          name: activationName(bot.name, seq),
          label: bot.name,
          prompt: [{ type: 'text', text: fullPrompt }],
          delivery: 'caller',
          signal: turnSignal,
          ...(Object.keys(route).length ? { agentOptions: route } : {}),
        }), turnSignal, '子 agent 启动超时（' + Math.round(cfg.sendTimeoutMs / 1000) + 's）')
        break
      } catch (e) {
        const dup = e && (e.code === 'DUPLICATE_AGENT_NAME' || /already used by another subagent/.test(String(e.message)))
        if (dup && seq < 200) continue
        workBySession.delete(String(bot.childId || ''))
        completeTurn()
        finishWork(room.name, bot.name, true)
        const error = e && e.message ? e.message : '子 agent 启动失败'
        emit('send-failed', room, { bot: bot.name, error })
        return { ok: false, error, bot: bot.name }
      }
    }
    try {
      store.bindChild(room.id, bot.name, act.childId, seq, run.effectiveReasoningEffort || '')
    } catch (e) {
      // The child already started; observe its eventual rejection so a failed
      // disk write does not also become an unhandledRejection.
      void Promise.resolve(act.result).catch(() => {})
      return pauseTurn(e, act.childId)
    }
    bot.childId = act.childId
    bot.seq = seq
    bot.childEffort = run.effectiveReasoningEffort || ''
    // A fresh activation is awaited here, so its live-work row is settled by
    // this function or by the turn budget. `watchTurn` carries the expiry that
    // a detached resumed send lacks; here it only guarantees the row cannot
    // outlive the turn if a host seam never settles it.
    watchTurn(String(act.childId), { room, bot: bot.name, lastText: '', question: stored, prompt: turn, turnId, relay, resolve: null })
    workBySession.set(String(act.childId), {
      room: room.name, bot: bot.name, chain: opts.chain || null,
      workId: opts.workId ? String(opts.workId) : '',
    })
    emit(eventKind, room, { ...detail, childId: act.childId, seq, queued: false, run: runDetail })
    settleNotes()
    let result
    let failure = ''
    try {
      result = await raceAbort(
        act.result,
        turnSignal,
        '子 agent 回合超时（' + Math.round(cfg.sendTimeoutMs / 1000) + 's）',
      )
    } catch (e) {
      failure = '子 agent 运行失败 · ' + (e && e.message ? e.message : 'unknown error')
    }
    if (!failure) failure = resultFailure(result)
    const reply = resultText(result)
    if (failure) {
      // The raw provider rejection is the only reliable capability evidence.
      // Learn it, then retry once with the nearest accepted tier instead of
      // returning the generic "error" to the panel.
      const rawEffortError = recentEffortError(act.childId)
      const learned = rawEffortError ? effortCaps.learn(run.provider, run.model, rawEffortError) : null
      const nextEffort = learned ? nearestReasoningEffort(run.reasoningEffort, learned.efforts) : ''
      if (nextEffort && !opts.effortRetry && nextEffort !== (run.effectiveReasoningEffort || '')) {
        emit('effort-auto-switch', room, {
          bot: bot.name, from: run.effectiveReasoningEffort || run.reasoningEffort,
          to: nextEffort, allowed: learned.efforts, source: 'error', childId: act.childId,
        })
        try { store.clearChild(room.id, bot.name) } catch { /* already gone */ }
        bot.childId = ''
        bot.seq = 0
        delete bot.pendingTurn
        workBySession.delete(String(act.childId))
        effortErrors.delete(String(act.childId))
        return sendToBot(room, botName, message, signal, quote, {
          ...opts, effortOverride: nextEffort, effortRetry: true,
        })
      }
      const routeText = [bot.provider, bot.model].filter(Boolean).join('/')
      if (routeText && !failure.includes(routeText)) failure += ' · ' + routeText
      // A provider whose real window is smaller than its metadata says rejects
      // the turn with a context error. Compacting memory and restarting the
      // child is the fix; without classification this arrives as an opaque
      // "子 agent 未完成：error" and the operator has no idea what to do.
      const rawOverflow = recentOverflowError(act.childId) || (isTokenContextOverflow(failure) ? failure : '')
      if (rawOverflow && !opts.overflowRetry) {
        const ceiling = learnedWindow(rawOverflow, Number(bot.contextUsed) || 0)
        const nextWindow = ceiling ? Math.min(
          Math.max(1024, Number(bot.contextWindow) || DEFAULT_CONTEXT_WINDOW),
          ceiling.window,
        ) : 0
        emit('context-overflow', room, {
          bot: bot.name, childId: act.childId,
          from: Number(bot.contextWindow) || DEFAULT_CONTEXT_WINDOW,
          to: nextWindow || Number(bot.contextWindow) || DEFAULT_CONTEXT_WINDOW,
          source: ceiling ? ceiling.source : 'unclassified',
        })
        if (nextWindow) bot.contextWindow = nextWindow
        recycleForEffort(room, bot, run.effectiveReasoningEffort || '', 'context-overflow')
        workBySession.delete(String(act.childId))
        overflowErrors.delete(String(act.childId))
        return sendToBot(room, botName, message, signal, quote, { ...opts, overflowRetry: true })
      }
      workBySession.delete(String(act.childId))
      return pauseTurn(failure, act.childId)
    }
    if (reply) {
      // The turn may already have been settled by its `agent/turn-stopping`
      // event; only one seam may answer, archive and count usage.
      if (claimSettlement(act.childId, turnId)) {
        const posted = narration.last(String(act.childId) + '\u0000' + turnId)
        if (String(reply) !== posted) {
          emit('reply', room, { bot: bot.name, childId: act.childId, text: String(reply).slice(0, MAX_MESSAGE_CHARS) })
        }
        recordTurn({
          store, memory: memoryFor(room), room, bot,
          question: stored, reply, promptText: fullPrompt,
          archive: relay ? undefined : archiveTurn,
        })
      }
    }
    finishWork(room.name, bot.name, false)
    workBySession.delete(String(act.childId))
    completeTurn()
    return { ok: true, bot: bot.name, childId: act.childId, queued: false, text: reply }
  }

  /**
   * Deliver one turn to a bot bound to an external ACP agent. This path does
   * not need the room's DSH session or the subagent service; the ACP process is
   * owned by AcpManager and reused for the next turn. Persona and room facts
   * are rebuilt every turn, with the host-only tool hints removed.
   */
  async function sendToAcp(room, bot, stored, detail, signal, quote, libCtx, budget) {
    const normalized = normalizeAcpBinding(bot.acp)
    if (!normalized.ok) {
      finishWork(room.name, bot.name, true)
      return { ok: false, error: normalized.error, bot: bot.name, acp: true }
    }
    const binding = normalized.value
    const turn = botPrompt(room, bot.persona, stored, quote, { ...libCtx, external: true })
    const turnBudget = budget()
    emit(detail && detail.relay ? 'relay' : detail && detail.dispatch ? 'dispatch' : 'send', room, { ...detail, acpPreset: binding.preset, queued: false })
    touchWork(room.name, bot.name, { stage: 'thinking' })
    try {
      const result = await acp.send(room.name, bot.name, binding, turn, {
        signal: turnBudget,
        onUpdate: (e) => touchWork(room.name, bot.name, {
          stage: 'reply', replyChars: Number(e && e.total) || 0,
        }),
        onTool: (e) => addAcpToolStep(room.name, bot.name, e),
        onPermission: (e) => addAcpPermissionStep(room.name, bot.name, e),
      })
      const reply = String(result && result.text || '').trim()
      if (!reply) {
        const denied = result && result.permission && result.permission.denied
        const error = 'ACP agent 没有返回文本' + (denied ? '（工具权限被拒绝）' : '')
        finishWork(room.name, bot.name, true)
        emit('send-failed', room, { bot: bot.name, agent: 'acp', error })
        return { ok: false, error, bot: bot.name, acp: true, sessionId: result && result.sessionId }
      }
      finishWork(room.name, bot.name, false)
      emit('reply', room, {
        bot: bot.name,
        agent: 'acp',
        sessionId: result && result.sessionId,
        text: reply.slice(0, MAX_MESSAGE_CHARS),
        ...(result && result.truncated ? { truncated: true } : {}),
      })
      /* The reply is already durable; a memory write failure must not turn a
         delivered answer into send-failed or abort the rest of the chain. */
      try { memoryFor(room).remember(room.name, bot.name, stored, reply) } catch { /* bookkeeping is best-effort */ }
      if (!(detail && detail.relay)) archiveTurn(room, stored, reply, bot)
      return {
        ok: true,
        bot: bot.name,
        acp: true,
        text: reply,
        sessionId: result && result.sessionId,
        stopReason: result && result.stopReason,
        elapsedMs: result && result.elapsedMs,
      }
    } catch (e) {
      const detailText = [e && e.message, e && e.detail].filter(Boolean).join(' · ')
      const error = redactSecrets(detailText || 'ACP 回合失败').replace(/\s+/g, ' ').trim().slice(0, 500)
      const reason = turnBudget && turnBudget.reason
      const timedOut = Boolean(reason && reason.name === 'TimeoutError')
      const cancelled = Boolean(e && e.code === 'ACP_CANCELLED')
      finishWork(room.name, bot.name, true)
      // A caller disconnect is not a delivery failure the user needs to see; a
      // timeout is. Both close the ACP process so the next turn starts clean.
      if (!cancelled || timedOut) emit('send-failed', room, { bot: bot.name, agent: 'acp', error })
      return { ok: false, error, bot: bot.name, acp: true, cancelled: cancelled && !timedOut, timedOut }
    }
  }

  /**
   * Deliver one turn to a bot bound to a local CLI. The CLI receives the same
   * persona/room facts as an ACP agent but owns no DSH session: every turn is a
   * fresh process, so there is no child/context handle to resume or reset.
   */
  async function sendToCli(room, bot, stored, detail, signal, quote, libCtx, budget) {
    const normalized = normalizeCliBinding(bot.cli)
    if (!normalized.ok) {
      finishWork(room.name, bot.name, true)
      return { ok: false, error: normalized.error, bot: bot.name, cli: true }
    }
    const binding = normalized.value
    // A CLI is a fresh process every turn, unlike a persistent ACP session.
    // Re-inject the bot's compacted memory so continuity does not depend on a
    // transcript file the CLI never sees.
    let memoryBlock = ''
    try {
      memoryBlock = memoryFor(room).promptBlock(room.name, bot.name, {
        maxChars: summaryCharsFor({
          contextWindow: bot.contextWindow,
          maxOutputTokens: bot.maxOutputTokens,
          cap: cfg.contextSummaryChars,
        }),
      })
    } catch { /* memory is best-effort; the current turn still runs */ }
    const turn = botPrompt(room, bot.persona, stored, quote, {
      ...libCtx, external: true, memory: memoryBlock,
    })
    const turnBudget = budget()
    emit(detail && detail.relay ? 'relay' : detail && detail.dispatch ? 'dispatch' : 'send', room, {
      ...detail, cliPreset: binding.preset, queued: false,
    })
    touchWork(room.name, bot.name, { stage: 'thinking' })
    try {
      const result = await runCli(binding, turn, {
        signal: turnBudget,
        onUpdate: (e) => touchWork(room.name, bot.name, {
          stage: 'reply', replyChars: Number(e && e.total) || 0,
        }),
      })
      const reply = String(result && result.text || '').trim()
      if (!reply) {
        const error = 'CLI 没有返回文本'
        finishWork(room.name, bot.name, true)
        emit('send-failed', room, { bot: bot.name, agent: 'cli', error })
        return { ok: false, error, bot: bot.name, cli: true }
      }
      finishWork(room.name, bot.name, false)
      emit('reply', room, {
        bot: bot.name,
        agent: 'cli',
        text: reply.slice(0, MAX_MESSAGE_CHARS),
        ...(result && result.truncated ? { truncated: true } : {}),
      })
      /* The reply is already durable; a memory write failure must not turn a
         delivered answer into send-failed or abort the rest of the chain. */
      try { memoryFor(room).remember(room.name, bot.name, stored, reply) } catch { /* bookkeeping is best-effort */ }
      if (!(detail && detail.relay)) archiveTurn(room, stored, reply, bot)
      return {
        ok: true,
        bot: bot.name,
        cli: true,
        text: reply,
        elapsedMs: result && result.elapsedMs,
      }
    } catch (e) {
      const detailText = [e && e.message, e && e.detail].filter(Boolean).join(' · ')
      const error = redactSecrets(detailText || 'CLI 回合失败').replace(/\s+/g, ' ').trim().slice(0, 500)
      const reason = turnBudget && turnBudget.reason
      const timedOut = Boolean(e && e.code === 'CLI_TIMEOUT') || Boolean(reason && reason.name === 'TimeoutError')
      const cancelled = Boolean(e && e.code === 'CLI_CANCELLED') && !timedOut
      finishWork(room.name, bot.name, true)
      if (!cancelled || timedOut) emit('send-failed', room, { bot: bot.name, agent: 'cli', error })
      return { ok: false, error, bot: bot.name, cli: true, cancelled, timedOut }
    }
  }

  /**
   * Resolve the bots that answer one new message. Explicit @mentions and
   * @everyone always win; otherwise the room policy decides. `auto` needs the
   * model router and is the only asynchronous branch.
   */
  async function resolveRoomTargets(room, message, signal, routeText) {
    const bots = Array.isArray(room.bots) ? room.bots : []
    // Explicit @mentions are parsed from the user's message only. Quoted text
    // is context for the router, never an instruction that can redirect the
    // turn to whoever happened to be mentioned in the quote.
    const fixed = staticTargets(room, message)
    if (fixed !== null) {
      return { targets: fixed, route: null, responder: normalizeResponder(room.responder, bots) }
    }
    const decision = await routeMessage(room, routeText === undefined ? message : routeText, signal)
    emit('route', room, decision)
    if (decision && decision.all) return { targets: bots.map((b) => b.name), route: decision, responder: 'auto' }
    return { targets: [decision && decision.name ? decision.name : room.lead], route: decision, responder: 'auto' }
  }

  /**
   * Turn queue per room. A room's speakers serialize, matching the reference
   * product: a second answer waits for the current bot instead of writing over
   * the same child session. A bot reply that names a teammate is appended as a
   * relay turn, bounded by the room's depth and by who already spoke.
   */
  const fanouts = new Map()
  let chainSeq = 0

  function queueFanout(room, targets, message, quote, options = {}) {
    const bots = Array.isArray(room.bots) ? room.bots : []
    const byName = new Map(bots.map((b) => [String(b.name || ''), String(b.name || '')]))
    const byLabel = new Map()
    for (const b of bots) {
      const label = String((b && b.label) || '').trim()
      if (label && !byLabel.has(label)) byLabel.set(label, String(b.name || ''))
    }
    // Bots often know a teammate by its display label, not its internal slug;
    // accept either without letting an unknown target start an empty chain.
    const parentChain = options.parentChain || null
    const canonical = (name) => byName.get(String(name || '')) || byLabel.get(String(name || '')) || ''
    const names = [...new Set((Array.isArray(targets) ? targets : []).map(canonical).filter(Boolean))]
    if (!names.length) {
      emit('skip', room, { reason: 'mentions-only', message: String(message || '').slice(0, 120) })
      // A deferred handoff with no resolvable target must not report success.
      return Promise.resolve(parentChain
        ? { ok: false, bots: [], error: 'no resolvable target in this room' }
        : { ok: true, bots: [], skipped: 'mentions-only' })
    }
    let st = fanouts.get(room.name)
    if (!st) {
      st = { queue: [], running: false, chains: new Set() }
      fanouts.set(room.name, st)
    }
    let chain = parentChain
    let done = null
    if (chain) {
      /* A deferred bot-to-bot handoff continues the caller's chain: the relay
         depth, the spoken set and the turn budget all carry over. Creating a
         fresh chain here reset all three, which let two bots ping-pong forever
         even with relayDepth=0. */
      for (const n of names) {
        if (!chain.bots.includes(n)) chain.bots.push(n)
        chain.spoken.add(n)
      }
    } else {
      chain = {
        id: String(Date.now()) + '-' + (++chainSeq),
        depth: normalizeRelayDepth(room.relayDepth),
        maxTurns: Math.max(names.length, Number(options.maxTurns) || Math.max(8, names.length)),
        turns: names.length,
        spoken: new Set(names),
        bots: names,
        results: [],
        failures: [],
        pending: 0,
        resolve: null,
        hop: 0,
      }
      // Each send gets its own completion promise. Returning the shared drain
      // promise would hand a second caller the first chain's results.
      done = new Promise((resolve) => { chain.resolve = resolve })
      st.chains.add(chain)
    }
    const settleChain = (c) => {
      const target = c || chain
      target.pending -= 1
      if (target.pending > 0 || !target.resolve) return
      target.resolve({
        ok: target.failures.length === 0,
        bots: target.bots,
        results: target.results.slice(),
        ...(target.failures.length ? { failures: target.failures.slice() } : {}),
      })
      target.resolve = null
      st.chains.delete(target)
    }
    const enqueue = (task) => {
      task.chain.pending += 1
      insertQueuedTask(st.queue, task)
    }
    names.forEach((name, i) => {
      // The first recipient carries the user message bubble; additional
      // recipients emit `dispatch` so the same text is not painted N times.
      // A deferred bot-to-bot handoff marks every recipient as dispatch: it is
      // not a user message and must not be shown as one.
      enqueue({
        bot: name, message, quote, relay: null, hop: parentChain ? parentChain.hop : 0, chain, signal: options.signal,
        dispatch: options.dispatch === true || i > 0,
        supervisor: options.supervisor === true,
        workId: options.supervisorWorkId ? String(options.supervisorWorkId) : '',
        broadcast: options.broadcast === true,
      })
    })
    if (!parentChain) {
      emit('chain-start', room, {
        id: chain.id, bots: names, depth: chain.depth, maxTurns: chain.maxTurns,
        responder: normalizeResponder(room.responder, bots),
      })
    }
    const drain = () => {
      if (st.running) return
      st.running = true
      /* Completion callback: a dispatched member never leaves the coordinator
         idle. Its reply (or failure) is enqueued back to the fixed lead as a
         new turn in the same chain, so the lead can decide the next step.
         The lead is added to `spoken`, which also suppresses a duplicate
         relay to the lead from the same reply. */
      /* A chain is bounded by a turn count, and a count cannot tell progress
         from repetition: a bot that hands the same task back, or a lead that
         re-dispatches on an unchanged receipt, burns the whole budget while
         every event looks healthy. Each completed turn is fingerprinted per
         (chain, bot); a chain that repeats itself `stagnationLimit` times is
         stopped and reported instead of spending the remaining turns.
         The state lives on the chain because a deferred handoff re-enters
         `queueFanout` with the same chain through a new drain closure. */
      const noteProgress = (task, text, error) => {
        if (!task.chain.progress) task.chain.progress = new Map()
        const signature = progressSignature({ message: task.message, text, error })
        const key = task.bot
        const seen = recordProgress(task.chain.progress, key, signature, cfg.stagnationLimit)
        if (!seen.stagnant) return false
        if (!task.chain.stagnant) {
          task.chain.stagnant = true
          emit('chain-stagnant', room, {
            id: task.chain.id, bot: task.bot, repeats: seen.count,
            reason: 'the same request produced the same result again',
          })
        }
        return true
      }
      const leadCallback = (task, text, error) => {
        if (!task.dispatch || task.bot === room.lead) return
        /* A broadcast asks every member the same question. Each answer is the
           operator's to read; sending a receipt per member back to the chief
           made the chief dispatch again and burned the whole turn budget. */
        if (task.broadcast) return
        const lead = (room.bots || []).find((b) => b.name === room.lead)
        if (!lead || task.chain.cancelled) return
        if (task.chain.stagnant) return
        if (task.chain.turns >= task.chain.maxTurns) return
        task.chain.turns += 1
        task.chain.spoken.add(room.lead)
        const assignment = String(task.message || '').slice(0, 2000)
        const reply = String(text || error || '').slice(0, 4000)
        const message = '[任务回执] 成员 ' + task.bot + (error ? ' 未能完成你派发的任务。' : ' 已完成你派发的任务。')
          + '\n\n原任务：\n' + assignment
          + '\n\n' + (error ? '失败原因：' : '成员返回：') + reply
          + '\n\n请决定下一步：继续派发、向用户汇报，或向用户提问。不要重复已完成的工作。'
        enqueue({
          bot: room.lead, message, quote: null, relay: null, hop: task.hop,
          chain: task.chain, signal: task.signal, dispatch: true, receipt: true,
        })
        emit('callback', room, { from: task.bot, to: room.lead, ok: !error })
      }
      /* A supervisor-originated assignment answers back to the supervisor's
         own room, not to the chief (the chief is the one being answered). The
         callback is a fresh chain in the supervisor room, so the two room
         queues never wait on each other. */
      const superCallback = (task, text, error) => {
        if (!task.supervisor) return
        if (task.workId) {
          const current = superWorks.get(task.workId)
          if (!current) {
            emit('work-error', room, { workId: task.workId, error: 'work order missing' })
          } else if (current.status === 'cancelled') {
            // The operator cancelled while this turn was running: the late
            // reply is evidence for the transcript, never a completion.
            emit('work-cancel', room, { workId: task.workId, reason: current.cancelReason, late: true })
            return
          } else if (current.status === 'waiting_input') {
            // The bot used teamkit ask: keep the question open; its turn text
            // is context for the answer, not a report.
            if (error) superWorks.markFailed(task.workId, error)
            else superWorks.noteWaitReply(task.workId, text)
            return
          } else {
            const result = error
              ? superWorks.markFailed(task.workId, error)
              : superWorks.markReported(task.workId, text)
            if (!result) emit('work-error', room, { workId: task.workId, error: 'work order missing' })
          }
        }
        const sr = store.superRoom()
        if (!sr) return
        const body = '[房间回执] 房间 ' + room.name + ' 的主 Bot ' + (error ? '未能处理你的消息。' : '已回复。')
          + '\n\n你发出的内容：\n' + String(task.message || '').slice(0, 2000)
          + '\n\n' + (error ? '失败原因：' : '主 Bot 回复：') + String(text || error || '').slice(0, 4000)
        void queueFanout(sr, [SUPER_BOT_NAME], body, null, { dispatch: true })
        emit('supervisor-callback', room, { from: room.lead, to: SUPER_BOT_NAME, ok: !error })
      }
      void (async () => {
        while (st.queue.length) {
          const task = st.queue.shift()
          if (!task) continue
          if (task.chain.cancelled) { settleChain(task.chain); continue }
          if (task.chain.turns > task.chain.maxTurns) { settleChain(task.chain); continue }
          if (task.workId) {
            const work = superWorks.get(task.workId)
            if (work && work.status === 'cancelled') { settleChain(task.chain); continue }
            superWorks.markRunning(task.workId)
          }
          let r
          try {
            r = await sendToBot(room, task.bot, task.message, task.signal, task.quote, {
              awaitReply: true, chain: task.chain,
              ...(task.dispatch ? { dispatch: true } : {}),
              ...(task.relay ? { relay: task.relay } : {}),
              ...(task.workId ? { workId: task.workId } : {}),
              ...(task.broadcast ? { broadcast: true, order: task.chain.bots } : {}),
            })
          } catch (e) {
            const error = e && e.message ? e.message : 'relay failed'
            finishWork(room.name, task.bot, true)
            task.chain.failures.push({ bot: task.bot, error })
            emit('send-failed', room, { bot: task.bot, error })
            noteProgress(task, '', error)
            leadCallback(task, '', error)
            superCallback(task, '', error)
            settleChain(task.chain)
            continue
          }
          if (!r || r.ok === false || !r.text) {
            const error = (r && r.error) || '没有返回文本'
            task.chain.failures.push({ bot: task.bot, error })
            // sendToBot emits send-failed on its own failure paths. An empty
            // successful result has no such event; add one so a detached
            // caller does not stay in "processing" until its UI timeout.
            if (!r || r.ok !== false) emit('send-failed', room, { bot: task.bot, error })
            // A repeated identical failure is a loop, not a retry: record it so
            // the chain stops handing the same broken task back to the lead.
            noteProgress(task, '', error)
            leadCallback(task, '', error)
            superCallback(task, '', error)
            settleChain(task.chain)
            continue
          }
          task.chain.results.push({ bot: task.bot, text: r.text, relay: Boolean(task.relay) })
          const stagnant = noteProgress(task, r.text, null)
          // A receipt or a relay that repeats the previous turn verbatim is a
          // loop, not progress: neither the lead callback nor a relay is worth
          // the budget once the chain has been called stagnant.
          if (stagnant) { settleChain(task.chain); continue }
          leadCallback(task, r.text, null)
          superCallback(task, r.text, null)
          const next = relayTargets(r.text, room.bots, task.bot, task.chain.spoken, task.hop + 1, task.chain.depth)
          for (const name of next) {
            if (task.chain.turns >= task.chain.maxTurns) break
            task.chain.turns += 1
            task.chain.spoken.add(name)
            const relay = { from: task.bot, hop: task.hop + 1, depth: task.chain.depth }
            task.chain.hop = relay.hop
            enqueue({ bot: name, message: String(r.text), quote: null, relay, hop: task.hop + 1, chain: task.chain, signal: task.signal })
            emit('relay-queued', room, { from: task.bot, to: name, hop: relay.hop, depth: relay.depth })
          }
          settleChain(task.chain)
        }
      })().catch((e) => {
        const error = e && e.message ? e.message : 'chain failed'
        emit('chain-error', room, { error })
        // An unexpected host error must not leave a caller's completion
        // promise pending forever.
        for (const c of st.chains) {
          if (!c.resolve) continue
          c.pending = 0
          c.failures.push({ bot: '', error })
          c.resolve({
            ok: false,
            bots: c.bots,
            results: c.results.slice(),
            failures: c.failures.slice(),
          })
          c.resolve = null
        }
        st.chains.clear()
      }).finally(() => {
        st.running = false
        // A chain enqueued between the last loop check and this finally must
        // still run; otherwise its promise would wait forever.
        if (st.queue.length) drain()
        else if (fanouts.get(room.name) === st) fanouts.delete(room.name)
      })
    }
    drain()
    return done || Promise.resolve({ ok: true, bots: names, continued: true })
  }

  /** Persist one answered user turn; a library failure never fails delivery. */
  function archiveTurn(room, question, answer, bot) {
    try {
      const r = library.addQa(room, question, answer, bot)
      if (r && r.ok && r.item) {
        emit('archive', room, { id: r.item.id, question: safeWorkText(question, 80), updated: !!r.updated })
      }
    } catch { /* the transcript is already durable; archive is additive */ }
  }

  /** The room root's live model route, the same one its bots answer with. */
  function agentRoute(agent) {
    try {
      const header = agent && agent.session && agent.session.requestHeader ? agent.session.requestHeader() : undefined
      const c = header && header.config
      if (c && c.provider && c.model) return { provider: String(c.provider), model: String(c.model) }
    } catch { /* no header yet */ }
    try {
      const o = agent && agent.options
      if (o && o.provider && o.model) return { provider: String(o.provider), model: String(o.model) }
    } catch { /* no options */ }
    return null
  }

  let routeCache = null
  let staleRouteNoted = ''
  /**
   * The room root session can carry a model id the provider no longer lists
   * (for example a bare alias after a relay renamed its models). Sending the
   * router there fails every time and silently falls back to the lead, so a
   * route is only accepted when the provider catalogue still contains it.
   *
   * The catalogue is read at most once per provider per minute: a route call is
   * on the send path, and two live reads (room route, then the global default)
   * with a 4 s ceiling each is latency a chat message should not pay.
   */
  const catalogCache = new Map()
  const CATALOG_TTL_MS = 60000
  async function providerModels(llm, provider) {
    if (!llm || typeof llm.listModels !== 'function') return null
    const key = String(provider || '')
    const hit = catalogCache.get(key)
    if (hit && Date.now() - hit.at < CATALOG_TTL_MS) return hit.models
    let timer
    try {
      const models = await Promise.race([
        llm.listModels(key),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 4000) }),
      ])
      // A rejected read must not be cached as "unknown for a minute": only a
      // completed answer is remembered, so one flaky provider costs one read.
      if (Array.isArray(models)) catalogCache.set(key, { at: Date.now(), models })
      return models
    } catch { return null } finally { clearTimeout(timer) }
  }
  async function modelIsConfigured(llm, route) {
    if (!route || !route.provider || !route.model) return false
    const models = await providerModels(llm, route.provider)
    const known = modelListIncludes(models, route.model)
    // null = no catalogue to check against: do not block a route we cannot verify
    return known === null ? true : known
  }
  async function resolveRoute(llm, room) {
    if (cfg.routeProvider && cfg.routeModel) return { provider: cfg.routeProvider, model: cfg.routeModel }
    const m = await materialize(room)
    if (m.ok) {
      const t = agentRoute(m.agent)
      if (t && await modelIsConfigured(llm, t)) return t
      if (t) {
        const key = t.provider + '/' + t.model
        if (key !== staleRouteNoted) {
          staleRouteNoted = key
          emit('route-debug', room, { reason: 'stale-agent-route', route: t })
        }
      }
    }
    // The operator's global model is a valid fallback when the room root still
    // points at a retired alias.
    const defaults = prefs.read()
    if (defaults.defaultProvider && defaults.defaultModel) {
      const global = { provider: String(defaults.defaultProvider), model: String(defaults.defaultModel) }
      if (await modelIsConfigured(llm, global)) return global
    }
    if (routeCache) return routeCache
    try {
      if (typeof llm.listProviders !== 'function') return null
      const providers = llm.listProviders()
      if (!Array.isArray(providers)) return null
      for (const p of providers) {
        if (!p || !p.id) continue
        const models = await providerModels(llm, p.id)
        const first = Array.isArray(models) ? models.find((m) => m && (m.id || m.model)) : null
        if (!first) continue
        routeCache = { provider: String(p.id), model: String(first.id || first.model) }
        return routeCache
      }
    } catch { /* no registry */ }
    return null
  }

  async function routeMessage(room, message, signal) {
    const startedAt = Date.now()
    const llm = svc('llm')
    if (!llm || typeof llm.stream !== 'function') {
      return { name: room.lead, confidence: 0, fallback: true, reason: 'no-llm', floor: cfg.routeFloor, latencyMs: Date.now() - startedAt }
    }
    // A router that never returns must not pin /send or leave a live route row.
    // The caller's signal still wins (disconnect); this internal ceiling only
    // turns a hung classification into the normal lead fallback.
    const routeBudget = Math.max(5000, Math.min(
      Number(cfg.routeTimeoutMs) || 45000,
      Number(cfg.sendTimeoutMs) > 0 ? Number(cfg.sendTimeoutMs) : 300000,
    ))
    const routeSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(routeBudget)])
      : AbortSignal.timeout(routeBudget)
    let route
    try {
      route = await raceAbort(resolveRoute(llm, room), routeSignal, '路由模型解析超时')
    } catch (e) {
      if (signal && signal.aborted) throw e
      emit('route-debug', room, { reason: 'route-timeout', error: e && e.message })
      return { name: room.lead, confidence: 0, fallback: true, reason: 'route-timeout', floor: cfg.routeFloor, latencyMs: Date.now() - startedAt }
    }
    if (!route) return { name: room.lead, confidence: 0, fallback: true, reason: 'no-route', floor: cfg.routeFloor, latencyMs: Date.now() - startedAt }
    // Routing is a classification, not a reasoning task. `off` is the cheapest
    // tier, but a provider may reject it (DeepSeek V4.1 accepts only
    // low/high/xhigh/max). Use the learned set when present and retry once if
    // the provider tells us its set.
    const known = effortCaps.get(route.provider, route.model)
    let routeEffort = known ? nearestReasoningEffort('off', known.efforts) : 'off'
    const runStream = async (effort) => {
      const chunks = []
      let finishKind = ''
      let finishFailure = ''
      for await (const chunk of llm.stream({
        provider: route.provider,
        model: route.model,
        messages: [{ role: 'user', content: [{ type: 'text', text: buildRoutePrompt(room, message) }] }],
        reasoningEffort: effort,
        maxTokens: 600,
        temperature: 0,
        purpose: 'teamkit-routing',
        signal: routeSignal,
      })) {
        if (chunk && chunk.type === 'text-delta' && typeof chunk.text === 'string') chunks.push(chunk.text)
        else if (chunk && chunk.type === 'block-end' && chunk.block && chunk.block.type === 'text' && chunks.length === 0 && typeof chunk.block.text === 'string') chunks.push(chunk.block.text)
        else if (chunk && chunk.type === 'finish') {
          const reason = chunk.reason
          finishKind = reason && typeof reason === 'object' ? String(reason.kind || '') : String(reason || '')
          if (reason && typeof reason === 'object' && reason.failure) {
            finishFailure = String(reason.failure.message || reason.failure).slice(0, 200)
          }
        }
      }
      return { raw: chunks.join(''), finishKind, finishFailure }
    }
    const llmFailure = (e) => {
      // An aborted *caller* request is not a routing failure: falling back to
      // the lead would still start a turn after the caller disconnected.
      // An aborted *route budget* is the opposite case: the classification ran
      // out of time, so the safe answer is the normal lead fallback. Without
      // this split a slow router fails the whole send.
      if (signal && signal.aborted) return null
      if (e && (e.name === 'AbortError' || e.code === 'ABORT_ERR')) {
        if (routeSignal.aborted && !signal) return null
        emit('route-debug', room, { reason: 'route-timeout', route, error: e && e.message })
        return { name: room.lead, confidence: 0, fallback: true, reason: 'route-timeout', floor: cfg.routeFloor, latencyMs: Date.now() - startedAt }
      }
      emit('route-debug', room, { reason: 'llm-error', route, error: e && e.message })
      return { name: room.lead, confidence: 0, fallback: true, reason: 'llm-error', floor: cfg.routeFloor, latencyMs: Date.now() - startedAt }
    }
    let attempt
    try { attempt = await runStream(routeEffort) } catch (e) {
      const failed = llmFailure(e)
      if (!failed) throw e
      return failed
    }
    if (attempt.finishKind === 'error' && /reasoning[_ ]effort/i.test(attempt.finishFailure)) {
      const learned = effortCaps.learn(route.provider, route.model, attempt.finishFailure)
      const next = learned ? nearestReasoningEffort('off', learned.efforts) : ''
      if (next && next !== routeEffort) {
        emit('route-debug', room, {
          reason: 'effort-retry', route, from: routeEffort, to: next, allowed: learned.efforts,
        })
        routeEffort = next
        try { attempt = await runStream(routeEffort) } catch (e) {
          const failed = llmFailure(e)
          if (!failed) throw e
          return failed
        }
      }
    }
    const r = parseRoute(attempt.raw, room, cfg.routeFloor)
    r.floor = cfg.routeFloor
    r.latencyMs = Date.now() - startedAt
    if (r.fallback) {
      emit('route-debug', room, {
        reason: r.reason, route, effort: routeEffort,
        finish: attempt.finishKind, failure: attempt.finishFailure, raw: attempt.raw.slice(0, 1000),
      })
    }
    return r
  }

  /* ----------------------------- team board ----------------------------- */
  async function roomTasks(room) {
    const at = svc('agentTeams')
    const m = await materialize(room)
    if (!m.ok) return m
    if (!at || typeof at.listTasks !== 'function') return { ok: true, tasks: [], note: 'agentTeams listTasks unavailable' }
    try { return { ok: true, tasks: at.listTasks(m.agent) } } catch (e) { return { ok: false, error: e.message } }
  }

  async function addTask(room, subject, description, signal, blockedBy) {
    const title = String(subject || '').trim()
    if (!title) return { ok: false, error: 'subject required' }
    // The native board requires a non-empty description; a subject-only task
    // falls back to the subject so callers do not have to know that rule.
    const body = String(description || '').trim() || title
    const deps = Array.isArray(blockedBy) ? blockedBy.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 50) : []
    const at = svc('agentTeams')
    const m = await materialize(room)
    if (!m.ok) return m
    if (!at || typeof at.createTask !== 'function') return { ok: false, error: 'agentTeams createTask unavailable' }
    try {
      const task = await at.createTask(m.agent, {
        subject: title,
        description: body,
        ...(deps.length ? { blockedBy: deps } : {}),
      }, signal)
      emit('task-create', room, { id: task.id, subject: task.subject, blockedBy: deps })
      return { ok: true, task }
    } catch (e) { return { ok: false, error: e.message } }
  }

  const TASK_OPS = new Set(['claim', 'release', 'complete', 'reopen'])

  async function changeTask(room, taskId, revision, op, signal) {
    if (op === 'delete') {
      return { ok: false, error: 'teamkit does not expose task deletion; remove destructive work from the native team board' }
    }
    if (!TASK_OPS.has(op)) return { ok: false, error: 'unsupported op' }
    const at = svc('agentTeams')
    const m = await materialize(room)
    if (!m.ok) return m
    if (!at || typeof at.updateTask !== 'function') return { ok: false, error: 'agentTeams updateTask unavailable' }
    try {
      const task = await at.updateTask(m.agent, {
        taskId: String(taskId || ''),
        expectedRevision: Number(revision),
        action: op,
      }, signal)
      emit('task-update', room, { id: task.id, status: task.status, op })
      return { ok: true, task }
    } catch (e) { return { ok: false, error: e.message } }
  }

  /* ------------------------------- tools ------------------------------- */
  /** Resolve a catalog entry by slug or label; a custom member must carry a persona. */
  function resolveMembers(input) {
    const list = Array.isArray(input) ? input : [input]
    const out = []
    for (const raw of list) {
      const name = String(raw && (raw.name || raw.bot) || '').trim()
      const label = String(raw && raw.label || '').trim()
      const hit = BOT_CATALOG.find((b) => b.name === name)
        || BOT_CATALOG.find((b) => label && b.label === label)
      const finalName = name || (hit && hit.name) || ''
      if (!finalName) return { ok: false, error: '新增成员需要 slug 或 name' }
      const persona = String(raw && raw.persona || (hit && hit.persona) || '').trim()
      out.push({
        name: finalName,
        label: label || (hit && hit.label) || finalName,
        brief: String(raw && raw.brief || (hit && hit.brief) || '').trim().slice(0, 180) || roleBrief(persona),
        persona,
        provider: String(raw && raw.provider || '').trim(),
        model: String(raw && raw.model || '').trim(),
        contextWindow: raw && raw.contextWindow,
        maxOutputTokens: raw && raw.maxOutputTokens,
        reasoningEffort: raw && raw.reasoningEffort,
      })
    }
    return { ok: true, members: out }
  }

  function addMembers(room, input) {
    const r = resolveMembers(input)
    if (!r.ok) return r
    const res = store.addBots(room.id, r.members)
    if (!res.ok) return res
    for (const b of r.members) {
      emit('member-add', res.room, { name: b.name, label: b.label, model: b.model, provider: b.provider })
    }
    return { ok: true, room: res.room, added: r.members }
  }

  /** Hard ceiling for supervisor-created rooms; no deletion means this must stay bounded. */
  const SUPER_CREATE_MAX_ROOMS = 100
  const SUPER_MEMBER_ADD_MAX = 10

  /** Normalize one or many member specs from the supervisor tool. */
  function supervisorMemberInput(a) {
    const source = Array.isArray(a.bots) && a.bots.length
      ? a.bots
      : (a.bot ? [{
        bot: a.bot, label: a.label, persona: a.persona,
        provider: a.provider, model: a.model,
        contextWindow: a.contextWindow, maxOutputTokens: a.maxOutputTokens,
        reasoningEffort: a.reasoningEffort,
      }] : [])
    if (!source.length) return { ok: true, members: [] }
    if (source.length > SUPER_MEMBER_ADD_MAX) {
      return { ok: false, error: '单次最多添加 ' + SUPER_MEMBER_ADD_MAX + ' 位成员' }
    }
    const raw = source.map((item) => (typeof item === 'string' ? { bot: item } : item))
    const resolved = resolveMembers(raw)
    if (!resolved.ok) return resolved
    // The fixed chief is injected by normal room creation; when it is named
    // explicitly, its identity comes from the host, never from a blank or
    // custom persona/label supplied by the caller.
    for (const member of resolved.members) {
      if (member.name === MAIN_BOT.name) {
        member.persona = MAIN_BOT.persona
        member.label = MAIN_BOT.label
        member.brief = MAIN_BOT.brief
      }
    }
    return resolved
  }

  /** Create one Bot room on behalf of the operator; never overwrite an existing room. */
  function createRoomFromSupervisor(a) {
    const name = String(a.room || '').trim()
    if (!name) return { ok: false, error: 'room is required' }
    if (name === SUPER_ROOM_NAME) return { ok: false, error: '不能创建保留房 ' + SUPER_ROOM_NAME }
    if (store.byName(name)) return { ok: false, error: '房间已存在：' + name }
    if (store.list().length >= SUPER_CREATE_MAX_ROOMS) {
      return { ok: false, error: '房间数量已达上限 ' + SUPER_CREATE_MAX_ROOMS }
    }
    const members = supervisorMemberInput(a)
    if (!members.ok) return members
    const list = members.members.length
      ? members.members
      : [{ name: MAIN_BOT.name, label: MAIN_BOT.label, persona: MAIN_BOT.persona, brief: MAIN_BOT.brief }]
    const parsed = parseTemplate(JSON.stringify({
      name,
      title: String(a.title || '').trim(),
      goal: String(a.goal || '').trim(),
      instructions: String(a.instructions || '').trim(),
      bots: list,
    }))
    if (!parsed.ok) return { ok: false, error: parsed.error }
    const room = store.upsert(parsed.room)
    emit('supervisor-room-create', store.superRoom(), {
      room: room.name, title: room.title, roomId: room.id,
      bots: (room.bots || []).map((b) => b.name),
    })
    return {
      ok: true,
      room: room.name,
      title: room.title,
      bots: (room.bots || []).map((b) => ({ name: b.name, label: b.label })),
      note: '房间已创建，可继续用 supervisor message 给主 Bot 派工作单。',
    }
  }

  /** Create one standalone bot (no room) on behalf of the operator. */
  function createBotFromSupervisor(a) {
    const requestedName = String(a.bot || '').trim()
    const label = String(a.label || '').trim().slice(0, 24)
    const persona = String(a.persona || '').trim()
    const catalogHit = BOT_CATALOG.find((b) => b.name === requestedName)
      || (label ? BOT_CATALOG.find((b) => b.label === label) : null)
    const finalLabel = label || (catalogHit && catalogHit.label) || ''
    const finalPersona = persona || (catalogHit && catalogHit.persona) || ''
    if (!finalLabel || !finalPersona) {
      return { ok: false, error: '建独立 Bot 需要 label 和 persona（或用已知角色名）' }
    }
    let name = requestedName
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(name)) name = 'bot-' + Date.now().toString(36)
    if (name === MAIN_BOT.name) return { ok: false, error: '独立 Bot 不能用主 Bot 的内部名' }
    if (store.byName(name)) return { ok: false, error: '房间或 Bot 已存在：' + name }
    if (store.listStandalone().length >= SUPER_CREATE_MAX_ROOMS) {
      return { ok: false, error: '独立 Bot 数量已达上限 ' + SUPER_CREATE_MAX_ROOMS }
    }
    const parsed = parseTemplate(JSON.stringify({
      name,
      title: finalLabel,
      goal: '',
      instructions: '',
      lead: name,
      responder: 'lead',
      relayDepth: 0,
      bots: [{
        name,
        label: finalLabel,
        persona: finalPersona,
        provider: a.provider,
        model: a.model,
        contextWindow: a.contextWindow,
        maxOutputTokens: a.maxOutputTokens,
        reasoningEffort: a.reasoningEffort,
      }],
      standalone: true,
    }))
    if (!parsed.ok) return { ok: false, error: parsed.error }
    const room = store.upsert(parsed.room)
    emit('supervisor-bot-create', store.superRoom(), {
      bot: room.name, label: room.title, standalone: true,
    })
    return {
      ok: true,
      bot: room.name,
      label: room.title,
      note: '独立 Bot 已创建；可用 supervisor message 直接给它派工作单。',
    }
  }

  /** Add members only to an existing non-reserved room. */
  function addMembersFromSupervisor(a) {
    const room = store.byName(String(a.room || ''))
    if (!room) return { ok: false, error: 'no such room' }
    if (room.super === true) return { ok: false, error: '不能给总 Bot 的保留房添加成员' }
    const members = supervisorMemberInput(a)
    if (!members.ok) return members
    if (!members.members.length) return { ok: false, error: 'member-add needs bot or bots' }
    const result = addMembers(room, members.members)
    if (!result.ok) return result
    emit('supervisor-member-add', store.superRoom(), {
      room: room.name,
      bots: (result.added || []).map((b) => b.name),
    })
    return {
      ok: true,
      room: room.name,
      added: (result.added || []).map((b) => ({ name: b.name, label: b.label })),
      note: '成员已加入；需要派活时用 supervisor message 给该房主 Bot。',
    }
  }

  /** Only the room lead may tune another member's native run settings. */
  function leadCallerError(room, callerAgent) {
    const lead = (room.bots || []).find((b) => b.name === room.lead)
    const callerId = callerAgent && callerAgent.session && callerAgent.session.id
      ? String(callerAgent.session.id)
      : ''
    if (!lead || !callerId || String(lead.childId || '') !== callerId) {
      return '只有本房间的主 Bot 可以调整其他成员'
    }
    return ''
  }

  async function configureMember(room, botName, patch, callerAgent) {
    const target = (room.bots || []).find((b) => b.name === String(botName || ''))
    if (!target) return { ok: false, error: 'no such bot', bot: botName }
    if (target.name === MAIN_BOT.name) return { ok: false, error: '主 Bot 是固定协调者，运行参数由操作者在面板调整' }
    const denied = leadCallerError(room, callerAgent)
    if (denied) return { ok: false, error: denied }
    const next = {}
    for (const key of ['contextWindow', 'maxOutputTokens', 'reasoningEffort']) {
      if (patch && patch[key] !== undefined && patch[key] !== null) next[key] = patch[key]
    }
    if (!Object.keys(next).length) return { ok: false, error: '没有要调整的运行参数' }
    const r = store.updateBot(room.id, target.name, next)
    if (!r.ok) return r
    if (r.reset) await acp.close(room.name, target.name)
    const updated = (r.room.bots || []).find((b) => b.name === target.name)
    emit('member-config', r.room, {
      bot: target.name,
      contextWindow: updated && updated.contextWindow,
      maxOutputTokens: updated && updated.maxOutputTokens,
      reasoningEffort: updated && updated.reasoningEffort,
      reset: Boolean(r.reset),
    })
    return { ok: true, bot: updated, reset: Boolean(r.reset) }
  }

  /** The lead rewrites a member's instructions without touching its run settings. */
  async function promptMember(room, botName, persona, callerAgent) {
    const target = (room.bots || []).find((b) => b.name === String(botName || ''))
    if (!target) return { ok: false, error: 'no such bot', bot: botName }
    if (target.name === MAIN_BOT.name) return { ok: false, error: '主 Bot 的提示词固定，不能被改写' }
    const denied = leadCallerError(room, callerAgent)
    if (denied) return { ok: false, error: denied }
    const text = String(persona || '').trim()
    if (text.length < 8) return { ok: false, error: '提示词至少 8 个字符' }
    if (text.length > 20000) return { ok: false, error: '提示词最多 20000 个字符' }
    const r = store.updateBot(room.id, target.name, { persona: text })
    if (!r.ok) return r
    const updated = (r.room.bots || []).find((b) => b.name === target.name)
    emit('member-prompt', r.room, { bot: target.name, chars: text.length })
    return { ok: true, bot: updated }
  }

  /** Basic-information list plus this room's selection, for the panel and tools. */
  function basicSnapshot(room) {
    const selected = new Set(Array.isArray(room && room.basicInfoIds) ? room.basicInfoIds.map(Number) : [])
    return {
      items: library.listBasic().map((x) => ({ ...x, selected: selected.has(Number(x.id)) })),
      selected: Array.from(selected),
      stats: library.stats(),
    }
  }

  ctx.effect(() => ctx.tools.register({
    name: 'teamkit',
    description: 'Rooms of DSH subagent teammates over the native Agent Teams board; a bot may instead be paired with an external ACP agent by the operator in the panel, and send still delivers to it. import installs a Markdown+YAML or JSON team template (never credentials, never an executable); list shows rooms; catalog lists the built-in bot roster (135 personas) plus the main-bot coordinator; route picks a responder; send delivers work to a bot (message up to 20,000 characters). A send called from inside a live bot turn is a deferred handoff: it returns accepted immediately and the target runs after the caller\'s turn ends, so bot-to-bot messaging never waits on the room queue; the reply arrives as the target\'s own turn, not in this tool result. ask pauses the current supervisor work order with one blocking question and resumes the same order after the global supervisor answers. member-add adds a catalog or custom member; member-config (lead only) adjusts another member\'s contextWindow/maxOutputTokens/reasoningEffort; member-prompt (lead only) rewrites a member\'s instructions; after a dispatched member finishes, the lead receives a completion callback with the member\'s reply as a new turn and decides the next step; basic-info lists shared facts and this room\'s selection; basic-info-set selects facts; archive-search/archive-fetch read the user Q&A library; tasks reads the shared board; task-create adds a task; task-update moves one; remove deletes a room (confirm=true).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['import', 'list', 'catalog', 'route', 'send', 'ask', 'member-add', 'member-config', 'member-prompt', 'basic-info', 'basic-info-set', 'archive-search', 'archive-fetch', 'tasks', 'task-create', 'task-update', 'remove'] },
        template: { type: 'string', description: 'For import: the template text.' },
        room: { type: 'string', description: 'Room name.' },
        bot: { type: 'string', description: 'For send: teammate name; for member-add: catalog slug or custom slug.' },
        message: { type: 'string', description: 'For route/send: the incoming work; for ask: the blocking question to the global supervisor.' },
        label: { type: 'string', description: 'For member-add: display label.' },
        persona: { type: 'string', description: 'For member-add: custom persona when the slug is not in the catalog. For member-prompt (lead only): the member\'s new instructions.' },
        provider: { type: 'string', description: 'For member-add: optional model provider for the new member.' },
        model: { type: 'string', description: 'For member-add: optional model id for the new member.' },
        contextWindow: { type: 'number', description: 'For member-add/member-config: native context budget in tokens (default 1,000,000).' },
        maxOutputTokens: { type: 'number', description: 'For member-add/member-config: native output cap in tokens (default 110,000).' },
        reasoningEffort: { type: 'string', enum: REASONING_EFFORTS, description: 'For member-add/member-config: reasoning depth (default medium).' },
        bots: { type: 'array', items: { type: 'object' }, description: 'For member-add: multiple members.' },
        ids: { type: 'array', items: { type: 'number' }, description: 'For basic-info-set: selected basic-information ids.' },
        q: { type: 'string', description: 'For archive-search/archive-fetch: search text.' },
        offset: { type: 'number', description: 'For archive search: page offset.' },
        limit: { type: 'number', description: 'For archive search: page size (max 200).' },
        subject: { type: 'string', description: 'For task-create: the task subject.' },
        description: { type: 'string', description: 'For task-create: optional detail.' },
        blockedBy: { type: 'array', items: { type: 'string' }, description: 'For task-create: task ids that must finish first.' },
        taskId: { type: 'string', description: 'For task-update: the task id from tasks.' },
        revision: { type: 'number', description: 'For task-update: the revision returned by tasks.' },
        op: { type: 'string', enum: ['claim', 'release', 'complete', 'reopen'], description: 'For task-update: the transition.' },
        confirm: { type: 'boolean', description: 'For remove: must be true.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => text(value),
    },
    timeoutMs: Math.max(330000, normalizeTurnTimeout(cfg.sendTimeoutMs) + 60000),
    async execute(args, exec) {
      const a = args || {}
      // Tool calls are cancellable (turn abort / user interrupt): forward the
      // exec signal into routing, delivery and board writes.
      const signal = exec && exec.signal
      const callerTurn = activeCallerTurn(workBySession, exec && exec.agent)
      if (callerTurn) {
        const callerRoom = store.byName(callerTurn.room)
        if (callerRoom && callerRoom.standalone === true) {
          return { ok: false, error: '独立 Bot 只有一对一对话，不使用团队协作工具' }
        }
      }
      /* A bot is a room-scoped worker, even when it is the room's chief. The
         operator keeps the HTTP routes for imports/removals; neither is a bot
         capability. A supplied foreign room name fails before ANY action,
         including the read/list shortcuts below. */
      const actionDenied = botActionDenied(callerTurn, a.action, a.room)
      if (actionDenied) return { ok: false, crossRoom: Boolean(callerTurn), error: actionDenied }
      if (a.action === 'send' || a.action === 'route') {
        const invalid = messageError(a.message)
        if (invalid) return { ok: false, error: invalid }
      }
      if (a.action === 'import') {
        const parsed = parseTemplate(a.template)
        if (!parsed.ok) return { ok: false, error: parsed.error }
        const room = store.upsert(parsed.room)
        emit('import', room, { bots: room.bots.length })
        return { ok: true, room }
      }
      if (a.action === 'list') {
        const visible = callerTurn ? store.list().filter((r) => r.name === callerTurn.room) : store.list()
        return { ok: true, rooms: visible, stats: { rooms: visible.length, bots: visible.reduce((n, r) => n + (r.bots || []).length, 0) } }
      }
      if (a.action === 'catalog') {
        return { ok: true, count: BOT_CATALOG.length, categories: BOT_CATEGORIES, bots: BOT_CATALOG, mainBot: MAIN_BOT }
      }
      if (a.action === 'basic-info') {
        const room = callerTurn ? store.byName(callerTurn.room) : (a.room ? store.byName(String(a.room)) : null)
        return { ok: true, ...basicSnapshot(room) }
      }
      if (a.action === 'archive-search' || a.action === 'archive-fetch') {
        return library.searchQa({
          q: a.q,
          room: callerTurn ? callerTurn.room : (a.room ? String(a.room) : ''),
          offset: a.offset,
          limit: a.limit,
        })
      }
      const room = store.byName(callerTurn ? callerTurn.room : String(a.room || ''))
      if (!room) return { ok: false, error: 'no such room', room: a.room }
      if (room.super === true) return { ok: false, error: '该房间是总 Bot 的保留空间，请用 supervisor 工具' }
      if (a.action === 'ask') {
        if (!callerTurn || !callerTurn.workId) {
          return { ok: false, error: 'ask 只用于总 Bot 派发的工作单；普通对话请直接回复' }
        }
        const invalid = messageError(a.message)
        if (invalid) return { ok: false, error: invalid }
        const result = superWorks.ask(callerTurn.workId, a.message)
        if (!result.ok) return result
        const work = result.work
        emit('work-question', room, {
          workId: work.id, bot: callerTurn.bot, question: work.question.text,
        })
        const sr = store.superRoom()
        if (sr) {
          const body = '[工作单提问] 房间 ' + room.name + ' 的 Bot ' + callerTurn.bot
            + ' 暂停了工作单 ' + work.id + '，等待你的回答。\n\n问题：\n' + work.question.text
            + '\n\n请用 supervisor answer（id=' + work.id + '）回答；不要重新派单，也不要重复已完成的工作。'
          void queueFanout(sr, [SUPER_BOT_NAME], body, null, { dispatch: true })
        }
        return {
          ok: true, waiting: true, workId: work.id,
          note: '问题已交给总 Bot；结束本回合，等待回答后继续同一工作单。',
        }
      }
      if (a.action === 'basic-info-set') {
        if (!Array.isArray(a.ids)) return { ok: false, error: 'ids must be an array' }
        const known = new Set(library.listBasic().map((x) => Number(x.id)))
        const ids = a.ids.map(Number).filter((n) => known.has(n))
        const r = store.setBasicInfoIds(room.id, ids)
        if (!r.ok) return r
        emit('basic-info-set', r.room, { ids })
        return { ok: true, room: r.room, ...basicSnapshot(r.room) }
      }
      if (a.action === 'member-add') {
        const input = Array.isArray(a.bots) && a.bots.length
          ? a.bots
          : [{
            bot: a.bot, label: a.label, persona: a.persona, provider: a.provider, model: a.model,
            contextWindow: a.contextWindow, maxOutputTokens: a.maxOutputTokens, reasoningEffort: a.reasoningEffort,
          }]
        return addMembers(room, input)
      }
      if (a.action === 'member-config') {
        return configureMember(room, a.bot, {
          contextWindow: a.contextWindow,
          maxOutputTokens: a.maxOutputTokens,
          reasoningEffort: a.reasoningEffort,
        }, exec && exec.agent)
      }
      if (a.action === 'member-prompt') {
        return promptMember(room, a.bot, a.persona, exec && exec.agent)
      }
      if (a.action === 'route') {
        const r = await routeMessage(room, a.message, signal)
        emit('route', room, r)
        return { ok: true, ...r }
      }
      if (a.action === 'send') {
        // A bot-to-bot send from inside a live turn is a handoff, not a
        // request/response call. Enqueue it for the room queue and return
        // accepted immediately: awaiting the target here would recreate the
        // circular wait (the queue waits for this turn, this turn waits for
        // the target). The target runs as soon as the current turn ends.
        const mentioned = parseMentions(a.message, room.bots)
        const explicit = mentioned.names.length > 0 || mentioned.everyone
        let targets
        if (a.bot && !explicit) targets = [String(a.bot)]
        else {
          const r = await resolveRoomTargets(room, a.message, signal)
          targets = r.targets
        }
        if (!targets.length) return { ok: true, bots: [], skipped: 'mentions-only' }
        // A tool call is a single delegated turn. It returns accepted at once
        // for a bot caller; the queue runs the target after this turn, and the
        // bounded relay depth lets the two bots answer each other without
        // holding either turn open.
        if (callerTurn) {
          const names = targets.map((n) => String(n || '')).filter(Boolean)
          if (!names.length) return { ok: true, bots: [], skipped: 'mentions-only' }
          /* Validate the roster synchronously: a deferred handoff that names a
             nonexistent bot must fail now, not report accepted and drop it. */
          const known = new Set()
          for (const b of room.bots || []) {
            known.add(String(b.name || ''))
            if (b.label) known.add(String(b.label))
          }
          const unknown = names.filter((n) => !known.has(n))
          if (unknown.length) {
            return { ok: false, deferred: true, queued: false, bots: [], error: '目标成员不存在：' + unknown.join('、') }
          }
          void queueFanout(room, names, a.message, null, { dispatch: true, parentChain: callerTurn.chain || null })
            .then((r) => {
              if (r && Array.isArray(r.bots) && r.bots.length === 0) {
                emit('send-failed', room, { bot: names[0], error: 'deferred 交接没有找到目标成员' })
              }
            })
            .catch((e) => emit('send-failed', room, {
              bot: names[0], error: e && e.message ? e.message : 'deferred send failed',
            }))
          return {
            ok: true, deferred: true, queued: true, bots: names,
            note: '已排给队友，当前回合结束后送达；本回合不会等待队友回复。',
          }
        }
        const result = await queueFanout(room, targets, a.message, null, { signal, maxTurns: targets.length })
        const out = {
          ...result,
          bots: Array.isArray(result.bots)
            ? result.bots.map((n) => String(n || '')).filter(Boolean)
            : targets.map((n) => String(n || '')).filter(Boolean),
          ...(result.ok === false && result.failures && result.failures.length
            ? { error: result.failures.map((f) => f.bot + ': ' + f.error).join('；') }
            : {}),
        }
        // DSH snapshots every tool value as lossless JSON. A reply-less result
        // must not leak `text: undefined` (or an array with extra own keys)
        // into that snapshot: normalize once at this boundary.
        try {
          return JSON.parse(JSON.stringify(out))
        } catch {
          return { ok: false, error: 'send result was not JSON-serializable' }
        }
      }
      if (a.action === 'tasks') return roomTasks(room)
      if (a.action === 'task-create') return addTask(room, a.subject || a.message, a.description, signal, a.blockedBy)
      if (a.action === 'task-update') return changeTask(room, a.taskId, a.revision, a.op, signal)
      if (a.action === 'remove') {
        if (a.confirm !== true) return { ok: false, error: 'remove requires confirm=true' }
        const r = store.remove(room.id)
        if (r.ok) await acp.closeRoom(room.name)
        emit('remove', room, {})
        return r
      }
      return { ok: false, error: 'unknown action' }
    },
  }), 'dsh-teamkit: teamkit tool')

  /* The supervisor-only tool. It is registered globally (DSH has no per-child
     tool scoping), but every call is authorized against the supervisor's live
     child session id, so a room member or a normal conversation gets a clear
     refusal instead of cross-room access. */
  function superCallerError(exec) {
    const room = store.superRoom()
    const bot = room && (room.bots || []).find((b) => b.name === SUPER_BOT_NAME)
    const callerId = exec && exec.agent && exec.agent.session && exec.agent.session.id
      ? String(exec.agent.session.id)
      : ''
    if (!room || !bot || !callerId || String(bot.childId || '') !== callerId) {
      return '只有全局唯一的总 Bot 可以使用 supervisor 工具'
    }
    return ''
  }

  ctx.effect(() => ctx.tools.register({
    name: 'supervisor',
    description: 'Global supervisor only. brief: fresh evidence-bearing cross-room status plus durable work orders; work: inspect work-order lifecycle, evidence and open questions; message: create one work order for a room chief or a standalone bot (include objective/artifact/evidence acceptance); append: add a requirement to the SAME work order, serialized through the existing room queue; answer: answer a chief\'s blocking question and resume the same work order; cancel: stop an open work order and ignore its late reply; note: leave one silent one-way note in a Bot\'s next context without waking it; verify: record concrete evidence after the chief reports; deliver: emit the result into this supervisor room, which is the only completion boundary; rooms/transcript/tasks: read details; room-create: create a normal Bot room with an optional member list; bot-create: create a standalone one-to-one bot with no room; member-add: add up to ten members to an existing non-reserved room; remember/recall/forget: isolated long-term notes. Every mutation is audited in this supervisor room. Interrupted work means unknown outcome: investigate before any retry, never auto-replay. No delete, remove, shell, credential or raw HTTP action.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['brief', 'work', 'rooms', 'transcript', 'tasks', 'message', 'append', 'answer', 'cancel', 'note', 'verify', 'deliver', 'room-create', 'bot-create', 'member-add', 'remember', 'recall', 'forget'] },
        room: { type: 'string', description: 'For transcript/tasks/message/member-add: target room name; for room-create: new room name.' },
        title: { type: 'string', description: 'For room-create: display title (defaults to the room name).' },
        goal: { type: 'string', description: 'For room-create: one-sentence room goal.' },
        instructions: { type: 'string', description: 'For room-create: standing instructions for the room.' },
        message: { type: 'string', description: 'For message/append/deliver/answer/note: work, added requirement, answer, silent note or final delivery text; for cancel: the reason.' },
        artifact: { type: 'string', description: 'For message: expected concrete deliverable.' },
        evidence: { type: 'string', description: 'For message/verify: acceptance evidence required, or the evidence actually inspected.' },
        bot: { type: 'string', description: 'For room-create/member-add/bot-create: one member name, or a known bot id (chief, super, checker, repair, scheduler, librarian, assistant). For bot-create it becomes the standalone internal name when it is a valid slug.' },
        bots: { type: 'array', description: 'For room-create/member-add: member specs or names, at most ten.', items: { type: 'object', additionalProperties: true } },
        label: { type: 'string', description: 'For room-create/member-add/bot-create: display label.' },
        persona: { type: 'string', description: 'For a new custom bot: its role prompt (required unless a known catalog role supplies one).' },
        provider: { type: 'string', description: 'For a bot: provider id from the current model catalog.' },
        model: { type: 'string', description: 'For a bot: model id from the current catalog.' },
        contextWindow: { type: 'number', description: 'For a bot: optional context budget.' },
        maxOutputTokens: { type: 'number', description: 'For a bot: optional output budget.' },
        reasoningEffort: { type: 'string', description: 'For a bot: optional reasoning effort.' },
        text: { type: 'string', description: 'For remember: one durable fact, decision or preference (never a credential).' },
        source: { type: 'string', description: 'For remember: where this fact came from (message, document or inspected evidence).' },
        supersedes: { type: 'string', description: 'For remember: active note id this new conclusion replaces; history is preserved.' },
        includeHistory: { type: 'boolean', description: 'For recall: include superseded notes and their replacement links.' },
        id: { type: 'string', description: 'For work/append/answer/cancel/verify/deliver: work-order id; for forget: note id.' },
        limit: { type: 'number', description: 'For transcript: max records (default 40, max 100).' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => text(value),
    },
    timeoutMs: 120000,
    async execute(args, exec) {
      const a = args || {}
      const denied = superCallerError(exec)
      if (denied) return { ok: false, error: denied }
      if (a.action === 'remember') return superNotes.add(a.text, { source: a.source, supersedes: a.supersedes })
      if (a.action === 'recall') return { ok: true, notes: superNotes.read(), ...(a.includeHistory === true ? { history: superNotes.history() } : {}) }
      if (a.action === 'forget') return superNotes.remove(a.id)
      if (a.action === 'room-create') return createRoomFromSupervisor(a)
      if (a.action === 'bot-create') return createBotFromSupervisor(a)
      if (a.action === 'member-add') return addMembersFromSupervisor(a)
      if (a.action === 'answer') {
        const invalid = messageError(a.message)
        if (invalid) return { ok: false, error: invalid }
        const current = superWorks.get(a.id)
        if (!current) return { ok: false, error: 'no such work order' }
        if (current.status !== 'waiting_input') {
          return { ok: false, error: '工作单当前是 ' + current.status + '，没有待回答的问题', work: current }
        }
        const room = store.byName(current.room)
        if (!room || room.super === true) {
          return { ok: false, error: '工作单所属房间已不存在，结论需要人工核对', work: current }
        }
        const chief = (room.bots || []).find((b) => b.name === current.chief)
        if (!chief) return { ok: false, error: '工作单的主 Bot 已不存在，结论需要人工核对', work: current }
        const result = superWorks.answer(a.id, a.message)
        if (!result.ok) return result
        const work = result.work
        const answerText = String(a.message).slice(0, 2000)
        const prompt = '[来自全局总 Bot · 工作单 ' + work.id + ' · 回答]\n你提出的问题：\n'
          + String((work.question && work.question.text) || '').slice(0, 2000)
          + '\n\n总 Bot 的回答：\n' + answerText
          + '\n\n请继续这个工作单；完成后按正常回执返回，不要重开新工作。'
        void queueFanout(room, [work.chief], prompt, null, {
          dispatch: true, supervisor: true, supervisorWorkId: work.id,
        })
        emit('work-answer', room, { workId: work.id, by: SUPER_BOT_NAME, answer: answerText })
        emit('supervisor-answer', store.superRoom(), {
          workId: work.id, room: work.room, question: String((work.question && work.question.text) || ''),
        })
        return { ok: true, work, queued: true, note: '回答已排队给主 Bot，继续同一工作单。' }
      }
      if (a.action === 'cancel') {
        const current = superWorks.get(a.id)
        if (!current) return { ok: false, error: 'no such work order' }
        if (current.status === 'delivered') return { ok: false, error: '工作单已交付，不能取消' }
        const result = superWorks.cancel(a.id, a.message || '总 Bot 取消')
        if (!result.ok) return result
        const room = store.byName(current.room)
        if (room && room.super !== true) {
          emit('work-cancel', room, { workId: current.id, reason: result.work.cancelReason })
        }
        emit('supervisor-cancel', store.superRoom(), {
          workId: current.id, room: current.room, reason: result.work.cancelReason,
          duplicate: Boolean(result.duplicate),
        })
        return { ok: true, work: result.work, duplicate: Boolean(result.duplicate) }
      }
      if (a.action === 'work') {
        const id = String(a.id || '')
        return id
          ? { ok: Boolean(superWorks.get(id)), work: superWorks.get(id), ...(superWorks.get(id) ? {} : { error: 'no such work order' }) }
          : { ok: true, summary: superWorks.summary(), works: superWorks.list({ limit: 100 }) }
      }
      if (a.action === 'verify') {
        return superWorks.verify(a.id, a.evidence)
      }
      if (a.action === 'deliver') {
        const current = superWorks.get(a.id)
        if (!current) return { ok: false, error: 'no such work order' }
        if (current.status === 'delivered') return { ok: true, work: current, duplicate: true }
        const result = superWorks.deliver(a.id, a.message)
        if (result.ok) {
          const sr = store.superRoom()
          emit('supervisor-delivery', sr, {
            workId: current.id, room: current.room, status: result.work.status,
            text: result.work.delivery.text,
          })
        }
        return result
      }
      if (a.action === 'append') {
        const invalid = messageError(a.message)
        if (invalid) return { ok: false, error: invalid }
        const current = superWorks.get(a.id)
        if (!current) return { ok: false, error: 'no such work order' }
        const room = store.byName(current.room)
        if (!room || room.super === true) return { ok: false, error: '工作单所属房间已不存在，结果需要人工核对', work: current }
        const chief = (room.bots || []).find((b) => b.name === current.chief)
        if (!chief) return { ok: false, error: '工作单的主 Bot 已不存在，结果需要人工核对', work: current }
        const result = superWorks.append(a.id, a.message)
        if (!result.ok) return result
        const work = result.work
        const addition = String(a.message)
        const prompt = '[来自全局总 Bot · 工作单 ' + work.id + ']\n原任务：\n' + work.message + '\n追加要求：\n' + addition
        const st = fanouts.get(room.name)
        const queued = st && st.queue.find((task) => task.workId === work.id)
        if (queued) queued.message = prompt
        else void queueFanout(room, [work.chief], prompt, null, { dispatch: true, supervisor: true, supervisorWorkId: work.id })
        emit('work-append', room, { workId: work.id, revision: work.revision })
        return { ok: true, work, queued: true, sameWorkOrder: true }
      }
      if (a.action === 'brief') {
        const rows = []
        // Read every source anew. The brief is intentionally not cached: its
        // purpose is to prevent a stale orchestrator snapshot becoming fact.
        for (const room of store.list()) {
          const result = await roomTasks(room)
          const tail = readTail(eventsFile, room.name, 200)
          rows.push({
            room,
            events: tail.items,
            eventsTruncated: tail.truncated,
            work: workSnapshot(room.name),
            meta: workMeta(room.name),
            tasks: result.ok ? result.tasks : [],
            taskError: result.ok ? String(result.note || '') : String(result.error || 'task read failed'),
          })
        }
        return { ...buildSupervisorBrief({ rows }), workOrders: superWorks.summary() }
      }
      if (a.action === 'rooms') {
        return {
          ok: true,
          rooms: store.list().map((r) => ({
            name: r.name,
            title: r.title,
            goal: r.goal,
            lead: r.lead,
            members: (r.bots || []).map((b) => ({
              name: b.name, label: b.label, brief: b.brief,
              contextUsed: b.contextUsed || 0, agent: b.agent || 'native',
            })),
            tasks: Array.isArray(r.tasks) ? r.tasks.length : 0,
          })),
          standaloneBots: store.listStandalone().map((r) => {
            const b = (r.bots || [])[0] || {}
            return {
              name: r.name, label: r.title, lead: r.lead,
              model: b.model || '', provider: b.provider || '',
              contextUsed: b.contextUsed || 0,
            }
          }),
        }
      }
      const room = store.byName(String(a.room || ''))
      if (!room || room.super === true) return { ok: false, error: 'no such room' }
      if (a.action === 'transcript') {
        const limit = Math.min(100, Math.max(1, Number(a.limit) || 40))
        return { ok: true, room: room.name, events: tailEvents(eventsFile, room.name, limit) }
      }
      if (a.action === 'tasks') return roomTasks(room)
      if (a.action === 'note') {
        const invalid = messageError(a.message)
        if (invalid) return { ok: false, error: invalid }
        const targetName = String(a.bot || room.lead || '')
        const target = (room.bots || []).find((b) => b.name === targetName)
        if (!target) return { ok: false, error: '没有这个 Bot：' + (targetName || '(空)') }
        const added = botNotes.add({
          room: room.name, bot: target.name, text: a.message, from: SUPER_BOT_NAME,
        })
        if (!added.ok) return added
        emit('supervisor-note', store.superRoom(), {
          room: room.name, bot: target.name, label: target.label || target.name, noteId: added.note.id,
        })
        return {
          ok: true, note: added.note, silent: true,
          noteText: '便签已放进该 Bot 下一轮上下文，不会唤醒它，也不需要回复。',
        }
      }
      if (a.action === 'message') {
        const invalid = messageError(a.message)
        if (invalid) return { ok: false, error: invalid }
        const chief = (room.bots || []).find((b) => b.name === room.lead)
        if (!chief) return { ok: false, error: 'room has no coordinator' }
        const created = superWorks.create({
          room: room.name, chief: room.lead, message: a.message,
          objective: a.objective, artifact: a.artifact,
          evidence: String(a.evidence || '').split('\n').map((line) => line.trim()).filter(Boolean),
        })
        if (!created.ok) return created
        const work = created.work
        const prompt = '[来自全局总 Bot · 工作单 ' + work.id + ']\n' + work.message
          + (work.artifact ? '\n期望交付物：' + work.artifact : '')
          + (work.evidenceRequired.length ? '\n验收证据：' + work.evidenceRequired.join('；') : '')
        void queueFanout(room, [room.lead], prompt, null, { dispatch: true, supervisor: true, supervisorWorkId: work.id })
        emit('supervisor-message', room, { from: SUPER_BOT_NAME, to: room.lead, workId: work.id })
        return { ok: true, queued: true, work, room: room.name, to: room.lead, note: '工作单已排队；主 Bot 回复后还要核验并交付，才算完成。' }
      }
      return { ok: false, error: 'unknown action' }
    },
  }), 'dsh-teamkit: supervisor tool')

  // DSH-wide shared knowledge. Registered separately from the room tool so a
  // normal conversation or the Super Agent can use it without knowing what a
  // Team Room is. Team Rooms still inject their selected facts automatically;
  // every other agent can call `facts` / `search` / `archive` on demand.
  ctx.effect(() => ctx.tools.register({
    name: 'context_bank',
    description: 'Shared DSH knowledge bank for every agent: normal conversations, the Super Agent and Team Rooms all read the same store. `facts` lists durable operator-owned facts (no room needed); `fact-add`/`fact-update` maintain them; fact-delete is operator-HTTP only (a model cannot self-authorize with confirm=true); `search`/`fetch` read the user Q&A archive (historical, never current truth); `archive` saves one verified question/answer; `stats` shows counts. Never store credentials; obvious key-shaped values are redacted.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['stats', 'facts', 'fact-add', 'fact-update', 'fact-delete', 'search', 'fetch', 'archive'] },
        id: { type: 'number', description: 'For fact-update/fact-delete/fetch.' },
        title: { type: 'string', description: 'For fact-add/fact-update.' },
        content: { type: 'string', description: 'For fact-add/fact-update: the fact itself.' },
        category: { type: 'string', description: 'Optional fact category.' },
        q: { type: 'string', description: 'For facts/search: filter text.' },
        room: { type: 'string', description: 'For search: optional room filter; for archive: optional scope (default dsh).' },
        roomTitle: { type: 'string', description: 'For archive: human label for the scope.' },
        question: { type: 'string', description: 'For archive: the user question.' },
        answer: { type: 'string', description: 'For archive: the verified answer.' },
        bot: { type: 'string', description: 'For archive: optional answering agent name.' },
        botLabel: { type: 'string', description: 'For archive: optional answering agent label.' },
        limit: { type: 'number', description: 'Page size (facts default 100 / max 200; search max 200).' },
        offset: { type: 'number', description: 'Page offset.' },
        confirm: { type: 'boolean', description: 'Required for fact-delete.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => text(value),
    },
    timeoutMs: 30000,
    async execute(args) {
      return contextBankAction(library, args || {})
    },
  }), 'dsh-teamkit: context_bank tool')

  /* ------------------------------- routes ------------------------------- */
  const json = (body, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
  const superWriteDenied = (room) => room && room.super === true
    ? json({ ok: false, error: '总 Bot 的保留房间只支持对话与只读查询' }, 400)
    : null
  const standaloneWriteDenied = (room) => room && room.standalone === true
    ? json({ ok: false, error: '独立 Bot 没有房间或成员设置' }, 400)
    : null
  const register = (route) => {
    ctx.effect(() => {
      const pending = ctx.connection.fetch.register(route)
      return () => { void Promise.resolve(pending).then((d) => d()).catch(() => {}) }
    }, 'dsh-teamkit: route ' + route.path)
  }
  const readJson = async (request) => {
    const raw = await request.text()
    return raw ? JSON.parse(raw) : {}
  }

  register({
    path: '/api/teamkit/rooms', methods: ['GET'], requestBody: 'buffered',
    fetch: async (request) => {
      const url = new URL(request.url)
      // The operator panel opts in to the supervisor row; every other caller
      // keeps the historical "no hidden room" contract.
      const rooms = url.searchParams.get('includeSuper') === '1' ? store.listWithSuper() : store.list()
      return json({ ok: true, rooms, stats: store.stats() })
    },
  })
  register({
    path: '/api/teamkit/standalone', methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: async (request) => {
      if (request.method === 'GET') {
        return json({ ok: true, bots: store.listStandalone() })
      }
      try {
        const body = await readJson(request)
        const label = String(body.label || '').trim().slice(0, 24)
        const persona = String(body.persona || '').trim()
        if (!label || !persona) return json({ ok: false, error: '独立 Bot 需要名称和人设' }, 400)
        const name = String(body.name || '').trim()
          || ('bot-' + Date.now().toString(36))
        if (name === MAIN_BOT.name) return json({ ok: false, error: '独立 Bot 不能用主 Bot 的内部名' }, 400)
        if (store.byName(name)) return json({ ok: false, error: '房间或 Bot 已存在：' + name }, 409)
        const bot = {
          name, label, persona,
          provider: body.provider ? String(body.provider).trim() : '',
          model: body.model ? String(body.model).trim() : '',
          contextWindow: body.contextWindow,
          maxOutputTokens: body.maxOutputTokens,
          reasoningEffort: body.reasoningEffort,
        }
        const parsed = parseTemplate(JSON.stringify({
          name, title: label, goal: '', instructions: '',
          lead: name, responder: 'lead', relayDepth: 0,
          bots: [bot], standalone: true,
        }))
        if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400)
        const room = store.upsert(parsed.room)
        return json({ ok: true, room })
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/superbot', methods: ['GET'], requestBody: 'buffered',
    fetch: async () => {
      const room = store.superRoom()
      if (!room) return json({ ok: false, error: 'supervisor unavailable' }, 503)
      const bot = (room.bots || []).find((b) => b.name === SUPER_BOT_NAME) || null
      return json({
        ok: true,
        room: { name: room.name, title: room.title },
        bot: bot && {
          name: bot.name, label: bot.label, title: SUPER_BOT.title, brief: bot.brief,
          contextUsed: bot.contextUsed || 0, contextWindow: bot.contextWindow,
        },
        notes: superNotes.read(),
        workOrders: superWorks.summary(),
      })
    },
  })
  register({
    path: '/api/teamkit/catalog', methods: ['GET'], requestBody: 'buffered',
    fetch: async () => json({ ok: true, count: BOT_CATALOG.length, categories: BOT_CATEGORIES, bots: BOT_CATALOG, mainBot: MAIN_BOT }),
  })
  register({
    path: '/api/teamkit/models', methods: ['GET'], requestBody: 'buffered',
    fetch: async () => json(await listModelCatalog(svc('llm'))),
  })
  register({
    path: '/api/teamkit/agents', methods: ['GET'], requestBody: 'buffered',
    fetch: async () => {
      const scan = quickAgents()
      return json({
        ok: true,
        presets: ACP_PRESETS.map((p) => ({
          id: p.id, label: p.label, command: p.command, args: p.args,
          env: p.env, permission: p.permission, note: p.note,
        })),
        discovered: scan.agents,
        scannedAt: scan.at,
        dirs: scan.dirs || [],
        errors: scan.errors || [],
        truncated: Boolean(scan.truncated),
        scope: scan.scope || 'dsh-service-user',
        sessions: acp.stats(),
      })
    },
  })
  register({
    path: '/api/teamkit/agents/scan', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const r = await discoverAgents({ extraDirs: cfg.agentDirs })
        agentScan = { at: Date.now(), agents: r.agents, dirs: r.dirs, errors: r.errors, truncated: r.truncated, scope: r.scope }
        return json({
          ok: true, discovered: r.agents, dirs: r.dirs, scannedAt: r.scannedAt,
          errors: r.errors, truncated: r.truncated, scope: r.scope,
        })
      } catch (e) {
        return json({ ok: false, error: e.message }, 400)
      }
    },
  })
  register({
    path: '/api/teamkit/model', methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: async (request) => {
      let provider = ''
      let model = ''
      if (request.method === 'GET') {
        const url = new URL(request.url)
        provider = url.searchParams.get('provider') || ''
        model = url.searchParams.get('model') || ''
      } else {
        try {
          const body = await readJson(request)
          provider = String(body.provider || '')
          model = String(body.model || '')
        } catch (e) { return json({ ok: false, error: e.message }, 400) }
      }
      const route = normalizeModelRoute({ provider, model })
      if (!route.ok) return json({ ok: false, error: route.error }, 400)
      const r = await modelCapabilities(svc('llm'), route.provider, route.model)
      return json(r)
    },
  })
  register({
    path: '/api/teamkit/prefs', methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: async (request) => {
      if (request.method === 'POST') {
        try {
          const body = await readJson(request)
          if ('defaultProvider' in body || 'defaultModel' in body) {
            const route = normalizeModelRoute({
              provider: body.defaultProvider,
              model: body.defaultModel,
            })
            if (!route.ok) return json({ ok: false, error: route.error }, 400)
            body.defaultProvider = route.provider
            body.defaultModel = route.model
          }
          const before = prefs.read()
          const next = prefs.write(body)
          let resetBots = 0
          if (String(before.defaultProvider || '') !== String(next.defaultProvider || '')
            || String(before.defaultModel || '') !== String(next.defaultModel || '')) {
            resetBots = store.clearInheritedChildren().bots || 0
            // The router's last-resort probe pinned the first provider that
            // happened to enumerate a model. A new global default must be able
            // to win over it, so drop both caches.
            routeCache = null
            catalogCache.clear()
          }
          return json({ ok: true, prefs: next, resetBots })
        } catch (e) { return json({ ok: false, error: e.message }, 400) }
      }
      return json({ ok: true, prefs: prefs.read() })
    },
  })
  register({
    path: '/api/teamkit/status', methods: ['GET'], requestBody: 'buffered',
    fetch: async () => json({
      ok: true,
      version: VERSION,
      services: {
        llm: !!svc('llm'), subagents: !!svc('subagents'), agentTeams: !!svc('agentTeams'),
        sessionController: !!svc('sessionController'), workspaceRegistry: !!svc('workspaceRegistry'),
        acp: true,
      },
      stats: { ...store.stats(), library: library.stats(), memory: memory.stats(), acp: acp.stats() },
      live: {
        rooms: workRooms.size,
        active: (() => {
          let n = 0
          for (const m of workRooms.values()) for (const w of m.values()) if (!w.endedAt) n += 1
          return n
        })(),
      },
      responderModes: RESPONDER_MODES,
      defaultRelayDepth: DEFAULT_RELAY_DEPTH,
      runDefaults: {
        sendTimeoutMs: cfg.sendTimeoutMs,
        contextWindow: DEFAULT_CONTEXT_WINDOW,
        maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
        reasoningEffort: DEFAULT_REASONING_EFFORT,
        efforts: REASONING_EFFORTS,
        effortLabels: REASONING_LABELS,
        contextResetRatio: CONTEXT_RESET_RATIO,
        contextCompactAt: Math.max(0.5, Math.min(0.98, Number(cfg.contextCompactAt) || 0.9)),
        contextPolicy: contextPolicy({
          contextWindow: DEFAULT_CONTEXT_WINDOW,
          maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
          compactAt: cfg.contextCompactAt,
        }),
      },
    }),
  })
  register({
    path: '/api/teamkit/work', methods: ['GET'], requestBody: 'buffered',
    fetch: async (request) => {
      const url = new URL(request.url)
      const room = url.searchParams.get('room') || ''
      if (!room) return json({ ok: false, error: 'room required' }, 400)
      return json({ ok: true, room, work: workSnapshot(room), meta: workMeta(room), now: Date.now() })
    },
  })
  register({
    path: '/api/teamkit/import', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const parsed = parseTemplate(body.template)
        if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400)
        if (body.createOnly === true && store.byName(parsed.room.name)) {
          return json({ ok: false, error: '房间名已存在，请换一个名字' }, 409)
        }
        const room = store.upsert(parsed.room)
        emit('import', room, { bots: room.bots.length })
        return json({ ok: true, room })
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/bot', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const room = store.byName(String(body.room || ''))
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        // The reserved supervisor is host-owned, but its model and run budget
        // are operator-tunable. Identity/persona/external bindings and room
        // policy remain immutable so this exception cannot turn the supervisor
        // into an arbitrary executor or a second room.
        if (room.super === true) {
          const forbidden = ['label', 'persona', 'agent', 'acp', 'cli']
            .filter((key) => Object.prototype.hasOwnProperty.call(body, key))
          if (forbidden.length) {
            return json({ ok: false, error: '总 Bot 只允许修改模型与运行参数：' + forbidden.join(', ') }, 400)
          }
        }
        const bot = (room.bots || []).find((b) => b.name === String(body.bot || ''))
        if (!bot) return json({ ok: false, error: 'no such bot' }, 404)
        const patch = {}
        for (const key of ['label', 'persona']) {
          if (typeof body[key] !== 'string') continue
          if (looksForbidden(body[key])) {
            return json({ ok: false, error: key + ' 不能包含凭据或内网地址' }, 400)
          }
          patch[key] = body[key]
        }
        if ('provider' in body || 'model' in body) {
          const route = normalizeModelRoute({
            provider: body.provider !== undefined ? body.provider : bot.provider,
            model: body.model !== undefined ? body.model : bot.model,
          })
          if (!route.ok) return json({ ok: false, error: route.error }, 400)
          patch.provider = route.provider
          patch.model = route.model
        }
        for (const key of ['contextWindow', 'maxOutputTokens', 'reasoningEffort']) {
          if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key]
        }
        if (typeof body.agent === 'string') {
          if (body.agent !== 'native' && body.agent !== 'acp' && body.agent !== 'cli') {
            return json({ ok: false, error: 'agent must be native, acp or cli' }, 400)
          }
          patch.agent = body.agent
        }
        const targetAgent = patch.agent || (bot.agent === 'acp' ? 'acp' : (bot.agent === 'cli' ? 'cli' : 'native'))
        if ('acp' in body) {
          const binding = normalizeAcpBinding(body.acp, { requireCommand: targetAgent === 'acp' })
          if (!binding.ok) return json({ ok: false, error: binding.error }, 400)
          patch.acp = binding.value
        } else if (targetAgent === 'acp') {
          // Selecting ACP without editing the fields must still have a usable
          // saved command; a blank draft cannot silently start nothing.
          const binding = normalizeAcpBinding(bot.acp)
          if (!binding.ok) return json({ ok: false, error: binding.error }, 400)
        }
        if ('cli' in body) {
          const binding = normalizeCliBinding(body.cli, { requireCommand: targetAgent === 'cli' })
          if (!binding.ok) return json({ ok: false, error: binding.error }, 400)
          patch.cli = binding.value
        } else if (targetAgent === 'cli') {
          const binding = normalizeCliBinding(bot.cli)
          if (!binding.ok) return json({ ok: false, error: binding.error }, 400)
        }
        const r = store.updateBot(room.id, bot.name, patch)
        if (!r.ok) return json(r, 400)
        const forceReset = body.reset === true
        const after = forceReset ? store.clearChild(room.id, bot.name) : r
        if (!after.ok) return json(after, 400)
        const updated = (after.room.bots || []).find((b) => b.name === bot.name) || null
        const reset = r.reset || forceReset
        // A changed binding (or an explicit reset) must not leave the old
        // process/session answering with the previous command or prompt.
        if (reset) await acp.close(room.name, bot.name)
        emit('bot-update', after.room, {
          bot: bot.name, label: updated && updated.label, provider: updated && updated.provider,
          model: updated && updated.model, agent: updated && updated.agent,
          contextWindow: updated && updated.contextWindow,
          maxOutputTokens: updated && updated.maxOutputTokens,
          reasoningEffort: updated && updated.reasoningEffort,
          acpPreset: updated && updated.acp ? updated.acp.preset : '',
          cliPreset: updated && updated.cli ? updated.cli.preset : '',
          reset,
        })
        return json({ ok: true, room: after.room, bot: updated, reset })
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/acp/test', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        let binding = body.acp
        if (!binding && body.room && body.bot) {
          const room = store.byName(String(body.room))
          const bot = room && (room.bots || []).find((b) => b.name === String(body.bot))
          if (!bot) return json({ ok: false, error: 'no such bot' }, 404)
          binding = bot.acp
        }
        const normalized = normalizeAcpBinding(binding)
        if (!normalized.ok) return json({ ok: false, error: normalized.error }, 400)
        const requested = Number(body.timeoutMs)
        const timeoutMs = Number.isFinite(requested)
          ? Math.min(30000, Math.max(3000, Math.floor(requested)))
          : 15000
        const r = await acp.test(normalized.value, { timeoutMs })
        return json({ ok: true, ...r })
      } catch (e) {
        const detail = [e && e.message, e && e.detail].filter(Boolean).join(' · ')
        const error = redactSecrets(detail || String(e)).replace(/\s+/g, ' ').slice(0, 500)
        return json({ ok: false, error, code: e && e.code ? String(e.code) : '' }, 400)
      }
    },
  })
  register({
    path: '/api/teamkit/member', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const room = store.byName(String(body.room || ''))
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        const denied = superWriteDenied(room) || standaloneWriteDenied(room)
        if (denied) return denied
        const op = String(body.op || 'add')
        if (op === 'lead') {
          const r = store.setLead(room.id, body.bot)
          if (!r.ok) return json(r, 400)
          emit('member-lead', r.room, { bot: r.lead, previous: r.previous })
          return json(r)
        }
        if (op === 'remove') {
          const r = store.removeBot(room.id, body.bot)
          if (!r.ok) return json(r, 400)
          emit('member-remove', r.room, { bot: r.removed.name, label: r.removed.label, lead: r.lead })
          return json(r)
        }
        if (op === 'duplicate') {
          const r = store.duplicateBot(room.id, body.bot)
          if (!r.ok) return json(r, 400)
          emit('member-duplicate', r.room, {
            source: r.source, bot: r.bot.name, label: r.bot.label,
          })
          return json(r)
        }
        if (op !== 'add') return json({ ok: false, error: 'unsupported op' }, 400)
        const input = Array.isArray(body.bots) && body.bots.length
          ? body.bots
          : [{
            bot: body.bot, name: body.name, label: body.label, persona: body.persona,
            provider: body.provider, model: body.model,
            contextWindow: body.contextWindow, maxOutputTokens: body.maxOutputTokens,
            reasoningEffort: body.reasoningEffort,
          }]
        const r = addMembers(room, input)
        return json(r, r.ok ? 200 : 400)
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/prompt', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const room = store.byName(String(body.room || ''))
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        const denied = superWriteDenied(room)
        if (denied) return denied
        const bot = (room.bots || []).find((b) => b.name === String(body.bot || ''))
        if (!bot) return json({ ok: false, error: 'no such bot' }, 404)
        const message = typeof body.message === 'string' ? body.message.slice(0, MAX_MESSAGE_CHARS) : ''
        const snap = basicSnapshot(room)
        const selected = new Set(snap.selected)
        const basicInfo = snap.items.filter((x) => selected.has(Number(x.id)))
        const prompt = botPrompt(room, bot.persona || '', message, null, {
          bot: bot.name,
          basicInfo,
          archive: library.stats(),
          external: bot.agent === 'acp' || bot.agent === 'cli',
        })
        return json({
          ok: true,
          bot: bot.name,
          label: bot.label || bot.name,
          chars: prompt.length,
          personaChars: String(bot.persona || '').length,
          basicCount: basicInfo.length,
          prompt,
        })
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/memory', methods: ['GET'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const url = new URL(request.url)
        const roomName = String(url.searchParams.get('room') || '')
        const botName = String(url.searchParams.get('bot') || '')
        const room = store.byName(roomName)
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        if (!(room.bots || []).some((b) => b.name === botName)) {
          return json({ ok: false, error: 'no such bot' }, 404)
        }
        const m = memory.get(room.name, botName)
        return json({
          ok: true,
          room: room.name,
          bot: botName,
          label: (room.bots.find((b) => b.name === botName) || {}).label || botName,
          summary: String(m.summary || '').slice(0, 12000),
          recent: (Array.isArray(m.recent) ? m.recent : []).slice(-10),
          folded: Number(m.folded) || 0,
          compactions: Number(m.compactions) || 0,
          updatedAt: Number(m.updatedAt) || 0,
        })
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  // Neutral shared endpoint for other DSH plugins/agents. Team Rooms keep
  // their older /api/teamkit/* routes for compatibility.
  register({
    path: '/api/context-bank', methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        let args
        if (request.method === 'GET') {
          const url = new URL(request.url)
          args = {
            action: url.searchParams.get('action') || 'stats',
            q: url.searchParams.get('q') || '',
            category: url.searchParams.get('category') || '',
            room: url.searchParams.get('room') || '',
            id: Number(url.searchParams.get('id')) || 0,
            limit: Number(url.searchParams.get('limit')) || undefined,
            offset: Number(url.searchParams.get('offset')) || 0,
          }
        } else {
          args = await readJson(request)
        }
        const r = contextBankAction(library, args, { allowDelete: true })
        return json(r, r.ok ? 200 : 400)
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/basic-info', methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        if (request.method === 'GET') {
          const url = new URL(request.url)
          const name = url.searchParams.get('room') || ''
          const room = name ? store.byName(name) : null
          if (name && !room) return json({ ok: false, error: 'no such room' }, 404)
          return json({ ok: true, ...basicSnapshot(room) })
        }
        const body = await readJson(request)
        const room = body.room ? store.byName(String(body.room)) : null
        if (body.room && !room) return json({ ok: false, error: 'no such room' }, 404)
        const denied = superWriteDenied(room)
        if (denied) return denied
        if (body.op === 'add' || body.op === 'update') {
          const r = body.op === 'add'
            ? library.addBasic({ title: body.title, content: body.content, category: body.category, sortOrder: body.sortOrder })
            : library.updateBasic(body.id, { title: body.title, content: body.content, category: body.category, sortOrder: body.sortOrder })
          if (!r.ok) return json(r, 400)
          emit('basic-info', room || { name: '' }, { op: body.op, id: r.item.id, title: r.item.title })
          return json({ ok: true, item: r.item, ...basicSnapshot(room) })
        }
        if (body.op === 'delete') {
          if (body.confirm !== true) return json({ ok: false, error: 'confirm=true required' }, 400)
          const r = library.removeBasic(body.id)
          if (!r.ok) return json(r, 400)
          if (room) {
            const remaining = (room.basicInfoIds || []).filter((id) => Number(id) !== Number(body.id))
            store.setBasicInfoIds(room.id, remaining)
          }
          emit('basic-info', room || { name: '' }, { op: 'delete', id: Number(body.id) })
          return json({ ok: true, ...basicSnapshot(room) })
        }
        if (body.op === 'select') {
          if (!room) return json({ ok: false, error: 'room required' }, 400)
          if (!Array.isArray(body.ids)) return json({ ok: false, error: 'ids must be an array' }, 400)
          const known = new Set(library.listBasic().map((x) => Number(x.id)))
          const ids = body.ids.map(Number).filter((n) => known.has(n))
          const r = store.setBasicInfoIds(room.id, ids)
          if (!r.ok) return json(r, 400)
          emit('basic-info-set', r.room, { ids })
          return json({ ok: true, ...basicSnapshot(r.room) })
        }
        return json({ ok: false, error: 'unsupported op' }, 400)
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/archive', methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: async (request) => {
      if (request.method === 'POST') {
        try {
          const body = await readJson(request)
          if (body.op !== 'delete' || body.confirm !== true) {
            return json({ ok: false, error: 'delete requires confirm=true' }, 400)
          }
          const r = library.removeQa(body.id)
          if (!r.ok) return json(r, 404)
          emit('archive-delete', { name: r.item.room }, { id: r.item.id })
          return json({ ok: true, item: r.item })
        } catch (e) { return json({ ok: false, error: e.message }, 400) }
      }
      const url = new URL(request.url)
      return json(library.searchQa({
        q: url.searchParams.get('q') || '',
        room: url.searchParams.get('room') || '',
        offset: url.searchParams.get('offset') || 0,
        limit: url.searchParams.get('limit') || 0,
      }))
    },
  })
  register({
    path: '/api/teamkit/send', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const room = store.byName(String(body.room || ''))
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        const invalid = messageError(body.message)
        if (invalid) return json({ ok: false, error: invalid }, 400)
        const quote = normalizeQuote(room, body.replyTo)
        // A dropped panel request aborts routing/spawn instead of leaving a
        // detached turn running in the room.
        const signal = request.signal
        const mentioned = parseMentions(body.message, room.bots)
        const explicit = mentioned.names.length > 0 || mentioned.everyone
        let targets
        let routed = null
        if (body.all === true) {
          // Explicit "global" target from the composer: every member of this
          // room receives the message and answers it. Mentions still win over
          // the picker, matching the existing target semantics.
          targets = mentioned.names.length
            ? mentioned.names
            : (room.bots || []).map((b) => String(b.name || '')).filter(Boolean)
        } else if (body.bot && !explicit) {
          targets = [String(body.bot)]
        } else {
          // A static policy (explicit mention, @everyone, lead/mentions/everyone)
          // must not create a fake route work row; only `auto` calls the router.
          const fixed = staticTargets(room, body.message)
          if (fixed !== null) {
            targets = fixed
          } else {
            beginRoute(room)
            let resolved
            try {
              // The quoted message is router context; mention ownership is
              // decided from body.message alone inside resolveRoomTargets.
              const routeText = quote ? quote.text + '\n' + body.message : body.message
              resolved = await resolveRoomTargets(room, body.message, signal, routeText)
            } catch (e) {
              settleRoute(room, null, true)
              throw e
            }
            const cancelled = Boolean(signal && signal.aborted)
            settleRoute(room, resolved.route, cancelled)
            targets = resolved.targets
            routed = resolved.route
          }
        }
        if (!targets.length) {
          return json({ ok: true, bots: [], skipped: 'mentions-only', route: routed })
        }
        // A client that disconnected during routing must not leave a detached
        // turn behind (and a retry must not duplicate it).
        if (signal && signal.aborted) {
          return json({ ok: false, error: 'request aborted', aborted: true }, 400)
        }
        if (body.detached === true) {
          // The panel must stay usable while a turn runs. The request signal is
          // aborted when this HTTP response closes, so the background chain gets
          // its own per-turn budgets.
          void queueFanout(room, targets, body.message, quote, { broadcast: body.all === true })
          return json({
            ok: true, bot: targets[0], bots: targets, queued: true,
            accepted: true, detached: true, ...(routed ? { route: routed } : {}),
          })
        }
        const result = await queueFanout(room, targets, body.message, quote, { signal, broadcast: body.all === true })
        return json({ ...result, route: routed })
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/resume', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const room = store.byName(String(body.room || ''))
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        const bot = (room.bots || []).find((b) => b.name === String(body.bot || ''))
        if (!bot) return json({ ok: false, error: 'no such bot' }, 404)
        const pending = bot.pendingTurn
        if (!pending || pending.status !== 'paused') {
          return json({ ok: false, error: '没有可继续的暂停任务' }, 400)
        }
        // An explicit operator action, never an automatic replay on startup.
        if (pending.childId && bot.childId !== pending.childId) {
          store.bindChild(room.id, bot.name, pending.childId, Number(bot.seq) || 1)
          bot.childId = pending.childId
        }
        const prompt = continuationPrompt(pending)
        store.clearPendingTurn(room.id, bot.name, pending.id)
        delete bot.pendingTurn
        const result = await queueFanout(room, [bot.name], prompt, null, { dispatch: true })
        emit('resume-started', room, { bot: bot.name, turnId: pending.id, childId: bot.childId || '' })
        return json({ ok: true, ...result, resumedTurnId: pending.id, childId: bot.childId || '' })
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/remove', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        if (body.confirm !== true) return json({ ok: false, error: 'confirm=true required' }, 400)
        const room = store.byName(String(body.room || ''))
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        if (room.super === true) return json({ ok: false, error: '总 Bot 全局唯一，不能删除' }, 400)
        const r = store.remove(room.id)
        if (r.ok) {
          /* Deleting a room cancels its queue. Otherwise a deleted room keeps
             spawning turns, spending model calls and writing replies into a
             room the operator no longer has. */
          const st = fanouts.get(room.name)
          if (st) {
            st.queue.length = 0
            for (const c of st.chains) {
              c.cancelled = true
              if (c.resolve) {
                c.resolve({
                  ok: false, bots: c.bots, results: c.results.slice(),
                  failures: [...c.failures, { bot: '', error: 'room deleted' }],
                })
                c.resolve = null
              }
            }
            st.chains.clear()
            fanouts.delete(room.name)
          }
          await acp.closeRoom(room.name)
        }
        return json(r)
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/events', methods: ['GET'], requestBody: 'buffered',
    fetch: async (request) => {
      const url = new URL(request.url)
      const room = url.searchParams.get('room') || ''
      const limit = url.searchParams.get('limit')
      // `offset` pages back from the newest record; `before` is a cursor index
      // from a previous page. Without either the response keeps the latest-tail
      // shape for existing callers.
      const offset = url.searchParams.get('offset')
      const before = url.searchParams.get('before')
      if (offset !== null || before !== null) {
        const page = pageEvents(eventsFile, room, limit, offset, before)
        return json({ ok: true, events: page.items, total: page.total, hasMore: page.hasMore, start: page.start })
      }
      return json({ ok: true, events: tailEvents(eventsFile, room, limit) })
    },
  })
  register({
    path: '/api/teamkit/metrics', methods: ['GET'], requestBody: 'buffered',
    fetch: async (request) => {
      const url = new URL(request.url)
      const room = store.byName(url.searchParams.get('room') || '')
      if (!room) return json({ ok: false, error: 'no such room' }, 404)
      return json({ ok: true, room: room.name, ...summarizeRuns(allEvents(eventsFile, room.name, true)), now: Date.now() })
    },
  })
  register({
    path: '/api/teamkit/routines', methods: ['GET'], requestBody: 'buffered',
    fetch: async (request) => {
      const url = new URL(request.url)
      const room = store.byName(url.searchParams.get('room') || '')
      if (!room) return json({ ok: false, error: 'no such room' }, 404)
      const now = Date.now()
      const routines = (room.routines || []).map((r, index) => {
        const cron = String((r && r.cron) || '')
        const next = cron ? nextCronRun(cron, now) : null
        return {
          index,
          cron,
          prompt: String((r && r.prompt) || '').slice(0, 300),
          valid: !!next,
          nextRun: next,
        }
      })
      return json({ ok: true, room: room.name, now, routines })
    },
  })
  register({
    path: '/api/teamkit/health', methods: ['GET'], requestBody: 'buffered',
    fetch: async () => {
      const rooms = store.list()
      const bots = []
      for (const room of rooms) {
        for (const bot of room.bots || []) {
          const used = Math.max(0, Number(bot.contextUsed) || 0)
          const budget = Math.max(1, Number(bot.contextWindow) || DEFAULT_CONTEXT_WINDOW)
          bots.push({
            room: room.name, name: bot.name, label: bot.label || bot.name,
            agent: bot.agent === 'acp' ? 'acp' : (bot.agent === 'cli' ? 'cli' : 'native'),
            contextUsed: used, contextWindow: budget,
            contextRatio: Math.min(1, Math.round((used / budget) * 1000) / 1000),
          })
        }
      }
      let eventBytes = 0
      try { eventBytes = fs.statSync(eventsFile).size } catch { /* first turn */ }
      const activity = summarizeRuns(allEvents(eventsFile, '', true))
      return json({
        ok: true,
        at: Date.now(),
        version: VERSION,
        services: {
          llm: !!svc('llm'), subagents: !!svc('subagents'), agentTeams: !!svc('agentTeams'),
          sessionController: !!svc('sessionController'), workspaceRegistry: !!svc('workspaceRegistry'),
          acp: true,
        },
        stats: store.stats(),
        acp: acp.stats(),
        library: library.stats(),
        memory: memory.stats(),
        eventBytes,
        lastEventAt: activity.totals.lastEventAt,
        contextResets: activity.totals.resets,
        bots,
      })
    },
  })
  register({
    path: '/api/teamkit/search', methods: ['GET'], requestBody: 'buffered',
    fetch: async (request) => {
      const url = new URL(request.url)
      const room = url.searchParams.get('room') || ''
      const q = String(url.searchParams.get('q') || '').trim()
      if (q.length < 1) return json({ ok: false, error: 'q required' }, 400)
      if (q.length > 200) return json({ ok: false, error: 'q too long' }, 400)
      const limit = url.searchParams.get('limit')
      const result = searchEvents(allEvents(eventsFile, room, true), q, limit)
      return json({ ok: true, room, q, ...result })
    },
  })
  register({
    path: '/api/teamkit/pin', methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const url = new URL(request.url)
        if (request.method === 'GET') {
          const room = store.byName(url.searchParams.get('room') || '')
          if (!room) return json({ ok: false, error: 'no such room' }, 404)
          return json({ ok: true, room: room.name, pins: room.pins || [] })
        }
        const body = await readJson(request)
        const room = store.byName(String(body.room || ''))
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        const denied = superWriteDenied(room)
        if (denied) return denied
        const r = body.op === 'unpin'
          ? store.unpinMessage(room.id, body.key)
          : store.pinMessage(room.id, body)
        if (!r.ok) return json(r, 400)
        emit(body.op === 'unpin' ? 'unpin' : 'pin', r.room, {
          key: String(body.key || ''), bot: String(body.bot || ''), who: String(body.who || ''),
        })
        return json({ ok: true, room: r.room, pins: r.room.pins || [] })
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/export', methods: ['GET'], requestBody: 'buffered',
    fetch: async (request) => {
      const url = new URL(request.url)
      const room = store.byName(url.searchParams.get('room') || '')
      if (!room) return json({ ok: false, error: 'no such room' }, 404)
      const format = String(url.searchParams.get('format') || 'md').toLowerCase()
      const events = allEvents(eventsFile, room.name, true)
      const base = exportFileName(room.name, Date.now(), format)
      if (format === 'json') {
        return new Response(JSON.stringify(transcriptJson(room, events), null, 2), {
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'content-disposition': 'attachment; filename="' + base + '"',
            'cache-control': 'no-store',
          },
        })
      }
      if (format === 'html') {
        return new Response(transcriptHtml(room, events), {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'content-disposition': 'attachment; filename="' + base + '"',
            'cache-control': 'no-store',
          },
        })
      }
      const md = transcriptMarkdown(room, events)
      return new Response(md, {
        headers: {
          'content-type': 'text/markdown; charset=utf-8',
          'content-disposition': 'attachment; filename="' + base + '"',
          'cache-control': 'no-store',
        },
      })
    },
  })
  register({
    path: '/api/teamkit/tasks', methods: ['GET'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const url = new URL(request.url)
        const room = store.byName(url.searchParams.get('room') || '')
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        return json(await roomTasks(room))
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/task', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const room = store.byName(String(body.room || ''))
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        const denied = superWriteDenied(room)
        if (denied) return denied
        return json(await addTask(room, body.subject, body.description, request.signal, body.blockedBy))
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/room', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const room = store.byName(String(body.room || ''))
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        const denied = superWriteDenied(room) || standaloneWriteDenied(room)
        if (denied) return denied
        if (body.op === 'duplicate') {
          const r = store.duplicateRoom(room.id)
          if (!r.ok) return json(r, 400)
          emit('room-duplicate', r.room, { source: r.source, name: r.room.name, title: r.room.title })
          return json(r)
        }
        const patch = {}
        for (const [key, max] of [['instructions', null], ['title', MAX_ROOM_TITLE], ['goal', MAX_ROOM_GOAL]]) {
          if (typeof body[key] !== 'string') continue
          // The import path refuses credentials and operator addresses; the
          // edit path must not become the way around that rule.
          if (looksForbidden(body[key])) {
            return json({ ok: false, error: key + ' 不能包含凭据或内网地址' }, 400)
          }
          patch[key] = max ? body[key].slice(0, max) : body[key]
        }
        if (body.responder !== undefined) {
          if (!RESPONDER_MODES.includes(String(body.responder))) {
            return json({ ok: false, error: 'responder must be one of ' + RESPONDER_MODES.join('/') }, 400)
          }
          patch.responder = String(body.responder)
        }
        if (body.relayDepth !== undefined) {
          const depth = Number(body.relayDepth)
          if (!Number.isInteger(depth) || depth < 0 || depth > 6) {
            return json({ ok: false, error: 'relayDepth must be an integer 0-6' }, 400)
          }
          patch.relayDepth = depth
        }
        if (!Object.keys(patch).length) return json({ ok: false, error: 'nothing to update' }, 400)
        const r = store.updateRoom(room.id, patch)
        if (!r.ok) return json(r, 400)
        emit('room-update', r.room, {
          instructions: patch.instructions ? String(patch.instructions).slice(0, 200) : undefined,
          title: patch.title,
          goal: patch.goal,
          responder: patch.responder,
          relayDepth: patch.relayDepth,
        })
        return json(r)
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/preview', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const parsed = parseTemplate(body.template)
        if (!parsed.ok) return json({ ok: true, valid: false, error: parsed.error })
        const r = parsed.room
        return json({
          ok: true,
          valid: true,
          room: {
            name: r.name,
            title: r.title || r.name,
            goal: r.goal || '',
            lead: r.lead,
            bots: (r.bots || []).map((b) => ({ name: b.name, label: b.label || b.name, provider: b.provider || '', model: b.model || '' })),
            routines: (r.routines || []).length,
            playbooks: (r.playbooks || []).length,
            instructions: String(r.instructions || '').slice(0, 500),
          },
        })
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  register({
    path: '/api/teamkit/task/update', methods: ['POST'], requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = await readJson(request)
        const room = store.byName(String(body.room || ''))
        if (!room) return json({ ok: false, error: 'no such room' }, 404)
        const denied = superWriteDenied(room)
        if (denied) return denied
        if (body.op === 'delete') return json({ ok: false, error: 'task deletion is not exposed by teamkit' }, 400)
        return json(await changeTask(room, body.taskId, body.revision, String(body.op || ''), request.signal))
      } catch (e) { return json({ ok: false, error: e.message }, 400) }
    },
  })
  if (cfg.hookSecret) {
    register({
      path: '/api/teamkit/hook/' + cfg.hookSecret, methods: ['POST'], requestBody: 'buffered',
      fetch: async (request) => {
        const host = String(request.headers.get('host') || '')
        if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return json({ ok: false, error: 'loopback only' }, 403)
        /* Host is client-supplied and forgeable. When the transport exposes the
           peer address it wins over the header; the local gate and nginx both
           connect from loopback, so this does not change legitimate use. */
        const peer = String((request.socket && request.socket.remoteAddress) || request.remoteAddress || '')
        if (peer && !/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(peer)) {
          return json({ ok: false, error: 'loopback only' }, 403)
        }
        try {
          const body = await readJson(request)
          const room = store.byName(String(body.room || ''))
          if (!room) return json({ ok: false, error: 'no such room' }, 404)
          const resolved = await resolveRoomTargets(room, body.message, request.signal)
          if (!resolved.targets.length) return json({ ok: true, skipped: 'mentions-only', route: resolved.route })
          // Use the room queue: a hook that lands during a bot turn must wait
          // for the same serialized speaker instead of overwriting its watcher.
          const sent = await queueFanout(room, [resolved.targets[0]], body.message, null, {
            signal: request.signal,
            maxTurns: 1,
          })
          emit('hook', room, { route: resolved.route, bots: resolved.targets })
          return json({ ok: sent.ok !== false, route: resolved.route, sent })
        } catch (e) { return json({ ok: false, error: e.message }, 400) }
      },
    })
  }

  /* ---------------------------- ACP lifecycle ---------------------------- */
  ctx.effect(() => () => {
    // Plugin unload is not a turn cancellation: close every child so an idle
    // Hermes/ACP process does not outlive the panel.
    void acp.dispose()
  }, 'dsh-teamkit: ACP child sessions')

  /* ------------------------------ routines ------------------------------ */
  if (cfg.routinesEnabled) {
    const timer = setInterval(async () => {
      const now = new Date()
      for (const room of store.list()) {
        for (let i = 0; i < (room.routines || []).length; i++) {
          const r = room.routines[i]
          if (!cronMatches(r.cron, now)) continue
          const key = room.id + ':' + i
          const interval = 60000
          const d = gate.shouldRun(key, now.getTime(), interval)
          if (!d.run) continue
          gate.begin(key, now.getTime())
          try {
            // Routines share the room queue with panel sends; a direct
            // sendToBot call could overwrite an in-flight child's watcher.
            const result = await queueFanout(room, [room.lead], r.prompt, null, { maxTurns: 1 })
            if (result.ok === false || !Array.isArray(result.results) || !result.results.length) {
              throw new Error((result.failures && result.failures[0] && result.failures[0].error) || 'routine turn failed')
            }
            emit('routine', room, { index: i })
          } catch (e) {
            emit('routine-error', room, { index: i, error: e.message })
          } finally {
            gate.end(key)
          }
        }
      }
    }, cfg.tickMs)
    ctx.effect(() => () => clearInterval(timer), 'dsh-teamkit: routine loop')
  }
}