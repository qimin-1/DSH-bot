/**
 * Team template parsing and validation.
 *
 * Templates are Markdown with a YAML frontmatter block (the OpenMausBot team
 * shape) or plain JSON. Only the subset of YAML the schema needs is accepted:
 * scalar maps, lists of scalars, and lists of maps. Anchors, tags, flow
 * collections and block scalars are rejected with a clear error rather than
 * silently mis-parsed.
 *
 * A template never carries credentials or operator addresses: anything that
 * looks like a key, a password assignment, or a private/loopback IP is refused
 * at import, matching the upstream "teams install bots and playbooks, never
 * credentials" rule and the host's credential ban.
 *
 * Templates also never bind a third-party ACP command. An imported file is
 * untrusted content; letting it choose an executable would turn "install a
 * playbook" into code execution. ACP bindings are set only through the
 * authenticated panel/API after the operator types the command.
 */
import { normalizeAcpBinding } from './acp.js'
import { normalizeCliBinding } from './cli.js'
import { normalizeResponder, normalizeRelayDepth } from './room-chat.js'
import {
  DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_OUTPUT_TOKENS, DEFAULT_REASONING_EFFORT,
  REASONING_EFFORTS, MIN_CONTEXT_WINDOW, MAX_CONTEXT_WINDOW,
  MIN_MAX_OUTPUT_TOKENS, MAX_MAX_OUTPUT_TOKENS,
} from './run-config.js'

const NAME_RE = /^[a-z][a-z0-9-]{0,31}$/

/**
 * Peer ceiling: OpenMausBot's bot library and team-catalog templates both cap
 * at 200 (BOT_LIBRARY_MAX=200; team-library.ts rejects members >200), so a room
 * accepts the same bound. The router prompt keeps full personas for the first
 * 20 and names only beyond that, which keeps routing usable at this size.
 */
export const MAX_ROOM_BOTS = 200

/** Peer instruction cap: ABOUT_ME_MAX and ACTIVE_ROUTINES_MAX_CHARS are 4,000. */
export const MAX_INSTRUCTIONS_CHARS = 4000

/** Room display metadata is a label, not a second instructions field. */
export const MAX_ROOM_TITLE = 80
export const MAX_ROOM_GOAL = 300

/**
 * A persona is repeated in every prompt of the bot, so it is the one field
 * that can quietly consume a context window. The supervisor's built-in
 * persona is 6,600 characters; 8,000 leaves room for a detailed one and
 * stops a pasted document from becoming a bot's identity.
 */
export const MAX_PERSONA_CHARS = 8000

/** Scheduled work and playbooks: the same bounds the routines route applies. */
export const MAX_ROUTINES = 50
export const MAX_ROUTINE_PROMPT_CHARS = 4000
export const MAX_PLAYBOOKS = 50
export const MAX_PLAYBOOK_STEPS = 40
export const MAX_PLAYBOOK_STEP_CHARS = 1000
export const MAX_PLAYBOOK_NAME = 60

const SECRET_RE = /\b(?:sk-[A-Za-z0-9_-]{8,}|ck_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9_-]{8,}|AKIA[A-Z0-9]{12,}|xoxb-[A-Za-z0-9-]{8,})\b/i
const ASSIGN_RE = /\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S+/i
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._-]{8,}/i
const PRIVATE_IP_RE = /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/

/** True when the text carries something a template must never carry. */
export function looksForbidden(text) {
  const s = String(text || '')
  return SECRET_RE.test(s) || ASSIGN_RE.test(s) || BEARER_RE.test(s) || PRIVATE_IP_RE.test(s)
}

function forbiddenWhere(room) {
  const fields = [room.name, room.title, room.goal, room.lead, room.instructions]
  for (const b of room.bots || []) fields.push(b.name, b.label, b.persona, b.model, b.provider)
  for (const r of room.routines || []) fields.push(r.cron, r.prompt)
  for (const p of room.playbooks || []) fields.push(p.name, ...(p.steps || []))
  for (const f of fields) if (looksForbidden(f)) return true
  return false
}

/* ------------------------- constrained YAML subset ------------------------- */

function parseScalar(raw) {
  const s = raw.trim()
  if (s === '' || s === '~' || s === 'null') return null
  if (s === 'true') return true
  if (s === 'false') return false
  if (/^-?\d+$/.test(s)) return Number(s)
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1)
  if (/^[&*!{[]/.test(s)) throw new Error('unsupported YAML construct: ' + s)
  // `key: |` with the text on the following lines looked like a stray
  // indentation error a few lines later; name the construct instead.
  if (/^[|>][+-]?$/.test(s)) {
    throw new Error('unsupported YAML construct: block scalar ' + s + '; write the value on one line')
  }
  return s
}

/**
 * Parse the frontmatter subset into a plain object.
 * Lines are `key: value`, `key:` (nested map or list), `- scalar`, `- key: value`
 * (list of maps). Indentation must be consistent two-space steps.
 */
export function parseYamlSubset(text) {
  const lines = String(text).split(/\r?\n/)
  let i = 0
  function skipBlank() {
    while (i < lines.length && /^\s*(#|$)/.test(lines[i])) i++
  }
  function indentOf(line) {
    const m = line.match(/^ */)
    return m[0].length
  }
  function parseMap(indent) {
    const out = {}
    for (;;) {
      skipBlank()
      if (i >= lines.length) break
      const line = lines[i]
      const ind = indentOf(line)
      if (ind < indent) break
      if (ind > indent) throw new Error('unexpected indentation at line ' + (i + 1))
      const m = line.match(/^ *([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/)
      if (!m) throw new Error('expected key: value at line ' + (i + 1))
      const key = m[1]
      const rest = m[2]
      i++
      if (rest !== '') {
        out[key] = parseScalar(rest)
        continue
      }
      skipBlank()
      if (i < lines.length && indentOf(lines[i]) > indent && /^ *- /.test(lines[i])) {
        out[key] = parseList(indentOf(lines[i]))
      } else if (i < lines.length && indentOf(lines[i]) > indent) {
        out[key] = parseMap(indentOf(lines[i]))
      } else {
        out[key] = null
      }
    }
    return out
  }
  function parseList(indent) {
    const out = []
    for (;;) {
      skipBlank()
      if (i >= lines.length) break
      const line = lines[i]
      const ind = indentOf(line)
      if (ind !== indent || !/^ *- /.test(line)) break
      const rest = line.slice(ind + 2)
      const km = rest.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/)
      if (km) {
        // list of maps: first key on the dash line, remaining keys deeper
        const item = {}
        const itemIndent = indent + 2
        if (km[2] !== '') item[km[1]] = parseScalar(km[2])
        else {
          i++
          skipBlank()
          if (i < lines.length && indentOf(lines[i]) > itemIndent) item[km[1]] = parseValueAt(indentOf(lines[i]))
          else item[km[1]] = null
          // parseMap below consumes following keys; handle by re-entry
          const more = parseMap(itemIndent)
          Object.assign(item, more)
          out.push(item)
          continue
        }
        i++
        const more = parseMap(itemIndent)
        Object.assign(item, more)
        out.push(item)
      } else {
        out.push(parseScalar(rest))
        i++
      }
    }
    return out
  }
  function parseValueAt(indent) {
    skipBlank()
    if (i < lines.length && /^ *- /.test(lines[i]) && indentOf(lines[i]) === indent) return parseList(indent)
    return parseMap(indent)
  }
  skipBlank()
  if (i >= lines.length) return {}
  return parseMap(indentOf(lines[i]))
}

/* ------------------------------ template entry ------------------------------ */

function normalizeRoom(raw, instructions) {
  const room = {
    name: String(raw.name || '').trim(),
    title: String(raw.title || '').trim().slice(0, MAX_ROOM_TITLE),
    goal: String(raw.goal || '').trim().slice(0, MAX_ROOM_GOAL),
    // A standalone bot is a private one-to-one surface, not a team room. It
    // still lives in the same store so session, memory, queue and model
    // handling remain identical; the flag only removes room semantics.
    standalone: raw.standalone === true,
    lead: String(raw.lead || '').trim(),
    // The responder policy is room data, not a persona. Accept the mode name
    // in YAML/JSON; the store keeps the same string shape.
    // Leave an omitted policy undefined so a re-import preserves the room's
    // operator-chosen values instead of silently resetting it to defaults.
    responder: raw.responder === undefined ? undefined : String(raw.responder || '').trim().toLowerCase(),
    relayDepth: raw.relayDepth === undefined ? undefined : normalizeRelayDepth(raw.relayDepth),
    instructions: String(instructions || raw.instructions || '').trim().slice(0, MAX_INSTRUCTIONS_CHARS),
    basicInfoIds: [],
    bots: [],
    routines: [],
    playbooks: [],
  }
  for (const b of Array.isArray(raw.bots) ? raw.bots : []) {
    if (!b || typeof b !== 'object') throw new Error('bots entries must be maps')
    room.bots.push({
      name: String(b.name || '').trim(),
      label: b.label ? String(b.label).trim().slice(0, 24) : '',
      // The panel's Chinese one-liner. Untrusted template text: bounded, and
      // only ever displayed, never read as an instruction.
      summaryZh: b.summaryZh ? String(b.summaryZh).trim().slice(0, 80) : '',
      persona: String(b.persona || '').trim(),
      provider: b.provider ? String(b.provider).trim() : '',
      model: b.model ? String(b.model).trim() : '',
      // Run preferences are data, not an executable; a template may carry them.
      contextWindow: b.contextWindow === undefined ? DEFAULT_CONTEXT_WINDOW : Number(b.contextWindow),
      maxOutputTokens: b.maxOutputTokens === undefined ? DEFAULT_MAX_OUTPUT_TOKENS : Number(b.maxOutputTokens),
      reasoningEffort: b.reasoningEffort === undefined
        ? DEFAULT_REASONING_EFFORT
        : String(b.reasoningEffort).trim().toLowerCase(),
      contextUsed: 0,
      // Imported templates are native by construction. `agent`/`acp`/`cli` keys
      // in the file are ignored rather than passed through to the store.
      agent: 'native',
      acp: null,
      cli: null,
    })
  }
  // A list is cut to its bound instead of refused: one extra entry in an
  // untrusted file is not a reason to reject the other forty-nine.
  for (const r of (Array.isArray(raw.routines) ? raw.routines : []).slice(0, MAX_ROUTINES)) {
    if (!r || typeof r !== 'object') throw new Error('routines entries must be maps')
    room.routines.push({
      cron: String(r.cron || '').trim().slice(0, 120),
      prompt: String(r.prompt || '').trim().slice(0, MAX_ROUTINE_PROMPT_CHARS),
    })
  }
  for (const p of (Array.isArray(raw.playbooks) ? raw.playbooks : []).slice(0, MAX_PLAYBOOKS)) {
    if (!p || typeof p !== 'object') throw new Error('playbooks entries must be maps')
    room.playbooks.push({
      name: String(p.name || '').trim().slice(0, MAX_PLAYBOOK_NAME),
      steps: (Array.isArray(p.steps) ? p.steps : []).slice(0, MAX_PLAYBOOK_STEPS)
        .map((s) => String(s == null ? '' : s).slice(0, MAX_PLAYBOOK_STEP_CHARS)),
    })
  }
  return room
}

export function validateRoom(room) {
  if (!NAME_RE.test(room.name)) return 'room name must be 1-32 lower-case letters/digits/hyphens starting with a letter'
  if (!room.bots.length) return 'a room needs at least one bot'
  if (room.standalone === true && room.bots.length !== 1) {
    return 'a standalone bot has exactly one bot'
  }
  if (room.standalone === true && room.bots[0].name === 'chief') {
    return 'a standalone bot cannot use the chief slug'
  }
  if (room.bots.length > MAX_ROOM_BOTS) return 'a room holds at most ' + MAX_ROOM_BOTS + ' bots'
  const seen = new Set()
  for (const b of room.bots) {
    if (!NAME_RE.test(b.name) || b.name === 'lead') return 'bot name invalid or reserved: ' + b.name
    if (seen.has(b.name)) return 'duplicate bot name: ' + b.name
    seen.add(b.name)
    if (!b.persona) return 'bot ' + b.name + ' needs a persona'
    if (String(b.persona).length > MAX_PERSONA_CHARS) {
      return 'bot ' + b.name + ' persona is too long: at most ' + MAX_PERSONA_CHARS + ' characters'
    }
    if (String(b.provider || '').length > 128 || String(b.model || '').length > 128) {
      return 'bot ' + b.name + ' model/provider is too long'
    }
    if (b.provider && !b.model) return 'bot ' + b.name + ' needs a model when a provider is set'
    if (b.contextWindow !== undefined
      && (!Number.isInteger(b.contextWindow) || b.contextWindow < MIN_CONTEXT_WINDOW || b.contextWindow > MAX_CONTEXT_WINDOW)) {
      return 'bot ' + b.name + ' contextWindow must be an integer between ' + MIN_CONTEXT_WINDOW + ' and ' + MAX_CONTEXT_WINDOW
    }
    if (b.maxOutputTokens !== undefined
      && (!Number.isInteger(b.maxOutputTokens) || b.maxOutputTokens < MIN_MAX_OUTPUT_TOKENS || b.maxOutputTokens > MAX_MAX_OUTPUT_TOKENS)) {
      return 'bot ' + b.name + ' maxOutputTokens must be an integer between ' + MIN_MAX_OUTPUT_TOKENS + ' and ' + MAX_MAX_OUTPUT_TOKENS
    }
    if (b.reasoningEffort !== undefined && !REASONING_EFFORTS.includes(String(b.reasoningEffort))) {
      return 'bot ' + b.name + ' reasoningEffort must be one of ' + REASONING_EFFORTS.join('/')
    }
    if (b.agent !== undefined && b.agent !== 'native' && b.agent !== 'acp' && b.agent !== 'cli') {
      return 'bot ' + b.name + ' has an unknown agent mode'
    }
    if (b.agent === 'acp') {
      const acp = normalizeAcpBinding(b.acp)
      if (!acp.ok) return 'bot ' + b.name + ' ACP: ' + acp.error
    }
    if (b.agent === 'cli') {
      const cli = normalizeCliBinding(b.cli)
      if (!cli.ok) return 'bot ' + b.name + ' CLI: ' + cli.error
    }
  }
  if (room.standalone === true) room.lead = room.bots[0].name
  if (!room.lead) room.lead = room.bots[0].name
  if (!seen.has(room.lead)) return 'lead must be one of the bots: ' + room.lead
  if (room.responder !== undefined) room.responder = normalizeResponder(room.responder, room.bots)
  if (room.relayDepth !== undefined) room.relayDepth = normalizeRelayDepth(room.relayDepth)
  if (!room.title) room.title = room.standalone === true
    ? (room.bots[0].label || room.bots[0].name)
    : room.name
  if (!Array.isArray(room.basicInfoIds)) room.basicInfoIds = []
  for (const r of room.routines) {
    if (!r.cron || !r.prompt) return 'routines need cron and prompt'
  }
  if (forbiddenWhere(room)) return 'template carries a credential or operator address; teams install playbooks, never secrets'
  return null
}

/** Parse a Markdown+YAML or JSON team template into a validated room. */
export function parseTemplate(text) {
  const s = String(text || '').trim()
  if (!s) return { ok: false, error: 'empty template' }
  let raw
  let instructions = ''
  try {
    if (s.startsWith('{')) {
      raw = JSON.parse(s)
      instructions = raw.instructions || ''
    } else {
      const m = s.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
      if (!m) return { ok: false, error: 'expected YAML frontmatter between --- lines, or JSON' }
      raw = parseYamlSubset(m[1])
      instructions = m[2].trim()
    }
  } catch (e) {
    return { ok: false, error: 'parse: ' + e.message }
  }
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'template must be a map' }
  let room
  try {
    room = normalizeRoom(raw, instructions)
  } catch (e) {
    return { ok: false, error: e.message }
  }
  const err = validateRoom(room)
  if (err) return { ok: false, error: err }
  return { ok: true, room }
}