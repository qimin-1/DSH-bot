/**
 * Room conversation policy and @-mention parsing.
 *
 * The policy mirrors the documented Grok Bot / OpenMausBot room model:
 *
 * - `auto`     an un-mentioned message is routed to one fitting bot;
 * - `lead`     an un-mentioned message always goes to the room lead;
 * - `mentions` nothing answers unless a member (or @everyone) is named;
 * - `everyone` every member answers an un-mentioned message.
 *
 * Explicit mentions always override the policy. `@everyone` / `@all` expands
 * to the whole roster. A bot reply can mention a teammate to hand the turn on;
 * `relayTargets` bounds that chain by hop count and by who already spoke, so
 * two bots cannot ping-pong forever.
 *
 * This module is pure: no filesystem, no model calls, no timers.
 */

export const RESPONDER_MODES = Object.freeze(['auto', 'lead', 'mentions', 'everyone'])

export const RESPONDER_LABELS = Object.freeze({
  auto: '智能路由（无 @ 自动选人）',
  lead: '仅主 Bot（无 @ 给主 Bot）',
  mentions: '仅被 @ 的成员',
  everyone: '全员回复',
})

export const DEFAULT_RELAY_DEPTH = 4
export const MAX_RELAY_DEPTH = 6

/** Normalize the room-level responder policy, defaulting by roster size. */
export function normalizeResponder(value, bots) {
  const list = Array.isArray(bots) ? bots : []
  const fallback = list.length > 1 ? 'auto' : 'lead'
  if (typeof value === 'string' && RESPONDER_MODES.includes(value)) return value
  if (value && typeof value === 'object') {
    const mode = String(value.mode || value.kind || '')
    if (RESPONDER_MODES.includes(mode)) return mode
  }
  return fallback
}

/** 0 disables bot-to-bot relay; otherwise an integer in 1..MAX_RELAY_DEPTH. */
export function normalizeRelayDepth(value, fallback = DEFAULT_RELAY_DEPTH) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(MAX_RELAY_DEPTH, Math.floor(n)))
}

export function responderLabel(value) {
  return RESPONDER_LABELS[normalizeResponder(value, [])] || RESPONDER_LABELS.auto
}

/** Boundary rules: no word character on either side. The "ok before" set used
 * to be a punctuation allowlist, so prose touching the @ (中文@scout看下,
 * call@scout) never counted as a mention while @scout's sibling did — an
 * English-only habit in a Chinese panel. Any letter, digit or mark on either
 * side means the @ is part of something else. */
const WORD_CHAR = /[\p{L}\p{N}\p{M}_]/u

function boundaryBefore(text, index) {
  if (index <= 0) return true
  return !WORD_CHAR.test(text.charAt(index - 1))
}

function boundaryAfter(text, index) {
  if (index >= text.length) return true
  return !WORD_CHAR.test(text.charAt(index))
}

function tokensFor(bot) {
  const out = []
  for (const raw of [bot && bot.label, bot && bot.name]) {
    const token = String(raw || '').trim()
    if (token) out.push(token)
  }
  return [...new Set(out)]
}

/**
 * Mark the character ranges that are code, not prose: fenced blocks, inline
 * code and Markdown link targets. A mention inside them is an example or a
 * snippet, never a handoff — a bot that quotes `@scout` in a code block must
 * not start a relay turn.
 */
function literalRanges(text) {
  const ranges = []
  for (const match of text.matchAll(/```[\s\S]*?(?:```|$)/g)) ranges.push([match.index, match.index + match[0].length])
  for (const match of text.matchAll(/`[^`\n]*`/g)) ranges.push([match.index, match.index + match[0].length])
  for (const match of text.matchAll(/\]\([^)\s]*\)/g)) ranges.push([match.index + 1, match.index + match[0].length])
  return ranges
}

function insideRanges(ranges, index) {
  for (const [start, end] of ranges) if (index >= start && index < end) return true
  return false
}

/**
 * Parse every recognized mention in one text.
 *
 * Returns names in textual order, de-duplicated. An ambiguous token shared by
 * two bots is ignored rather than guessed. `everyone` is true only when an
 * `@everyone` / `@all` token is not itself the exact name of a member.
 */
export function parseMentions(text, bots) {
  const s = String(text || '')
  if (!s) return { names: [], everyone: false }
  const literal = literalRanges(s)
  const list = Array.isArray(bots) ? bots.filter(Boolean) : []
  const byToken = new Map()
  for (const bot of list) {
    for (const token of tokensFor(bot)) {
      const key = token.toLowerCase()
      if (!byToken.has(key)) byToken.set(key, new Set())
      byToken.get(key).add(String(bot.name || token))
    }
  }

  const hits = []
  const lower = s.toLowerCase()
  for (const [token, owners] of byToken) {
    if (owners.size !== 1) continue
    const needle = '@' + token
    let at = lower.indexOf(needle)
    while (at >= 0) {
      const end = at + needle.length
      if (boundaryBefore(s, at) && boundaryAfter(s, end) && !insideRanges(literal, at)) {
        hits.push({ start: at, end, names: [...owners] })
      }
      at = lower.indexOf(needle, at + 1)
    }
  }

  // `@everyone` / `@all` only count when no member owns that exact token at
  // the same position (a member called "All Hands" still wins by length).
  for (const token of ['everyone', 'all']) {
    if (byToken.has(token)) continue
    const needle = '@' + token
    let at = lower.indexOf(needle)
    while (at >= 0) {
      const end = at + needle.length
      if (boundaryBefore(s, at) && boundaryAfter(s, end) && !insideRanges(literal, at)) {
        hits.push({ start: at, end, names: [], everyone: true })
      }
      at = lower.indexOf(needle, at + 1)
    }
  }

  hits.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start))
  const names = []
  let everyone = false
  let lastEnd = -1
  for (const hit of hits) {
    if (hit.start < lastEnd) continue
    lastEnd = hit.end
    if (hit.everyone) everyone = true
    for (const name of hit.names) if (!names.includes(name)) names.push(name)
  }
  return { names, everyone }
}

/** Every active member name, in roster order. */
export function allNames(bots) {
  return (Array.isArray(bots) ? bots : []).map((b) => String(b && b.name || '')).filter(Boolean)
}

/**
 * Static target selection for a new message. Returns `null` when the room is on
 * `auto` and no explicit mention exists, because that case needs the router.
 */
export function staticTargets(room, text) {
  const bots = Array.isArray(room && room.bots) ? room.bots : []
  const parsed = parseMentions(text, bots)
  if (parsed.everyone) return allNames(bots)
  if (parsed.names.length) return parsed.names
  const mode = normalizeResponder(room && room.responder, bots)
  if (mode === 'everyone') return allNames(bots)
  if (mode === 'mentions') return []
  if (mode === 'lead') {
    const lead = String(room && room.lead || '')
    return lead && bots.some((b) => b.name === lead) ? [lead] : (bots[0] ? [bots[0].name] : [])
  }
  return null
}

/**
 * Teammates a bot reply hands the turn to. Explicit `@everyone` from a bot is
 * ignored: one bot must not fan out the whole room and create a stampede.
 *
 * A bot that already spoke MAY be mentioned again. Excluding every earlier
 * speaker ended the useful loops outright: a QA bot that found a defect could
 * not hand it back to the engineer (`frontend` had spoken), and a member could
 * not report to the chief (`chief` had spoken) — both were silently dropped.
 * What still has to be excluded is self-mention and a repeat inside the same
 * reply; runaway loops are bounded by `hop < depth`, `turns < maxTurns` and
 * the stagnation fingerprint, which measure repetition instead of forbidding
 * a second pass.
 */
export function relayTargets(reply, bots, from, spoken, hop, depth) {
  const max = normalizeRelayDepth(depth)
  if (max <= 0 || Number(hop) >= max) return []
  const parsed = parseMentions(reply, bots)
  if (!parsed.names.length) return []
  const out = []
  for (const name of parsed.names) {
    if (name === from || out.includes(name)) continue
    out.push(name)
  }
  void spoken
  return out.slice(0, 3)
}