/**
 * Responder routing. The model is asked to pick one roster name and report a
 * confidence; a pick below the floor, an unknown name, or an unparsable answer
 * all fall back to the room lead. Routing never invents a member and never
 * flip-flops on a weak opinion (the same stability rule the dependency gate
 * uses for laya hints).
 *
 * Confidence is calibrated, not universal: semantic-router v1 explicitly ships
 * calibrated confidence instead of one fixed similarity cut-off. 0.6 is the
 * plugin's configurable starting floor; a below-floor pick falls back to the
 * lead, which is the safe direction for a weak opinion.
 */
export const ROUTE_FLOOR = 0.6

/**
 * Peer roster budgeting (OpenMausBot server/peer-roster.ts):
 * ROSTER_ABOUT_MAX = 200 characters per bot, ROSTER_FULL_MAX = 20 bots carry a
 * full line. Every bot still gets its name, so a room of up to 200 can route;
 * only the persona detail is dropped after the first 20.
 */
const ROSTER_ABOUT_MAX = 200
const ROSTER_FULL_MAX = 20

/**
 * The router is a classification call, not a summarizer. The peer message
 * ceiling is 20,000 characters (BOT_API_MAX_MESSAGE_CHARS); reading both ends
 * keeps the opening context and the actual ask while bounding prompt cost.
 */
const MESSAGE_HEAD = 4000
const MESSAGE_TAIL = 4000

/** The message as the router sees it: whole when short, head+tail when long. */
export function routeMessageText(message) {
  const s = String(message || '')
  if (s.length <= MESSAGE_HEAD + MESSAGE_TAIL) return s
  return s.slice(0, MESSAGE_HEAD) + '\n…\n' + s.slice(-MESSAGE_TAIL)
}

export function buildRoutePrompt(room, message) {
  const bots = Array.isArray(room.bots) ? room.bots : []
  const roster = bots.map((b, i) => {
    // `brief` is the responsibility sentence; a structured persona starts with
    // role framing, which tells the router nothing about who should answer.
    const about = String(b.brief || b.persona || '').replace(/\s+/g, ' ').trim().slice(0, ROSTER_ABOUT_MAX)
    return `- ${b.name}${i < ROSTER_FULL_MAX && about ? ': ' + about : ''}`
  }).join('\n')
  return [
    'You route one incoming message to exactly one teammate in a room.',
    'Roster:',
    roster,
    'Lead (fallback): ' + room.lead,
    'Reply with ONLY a JSON object: {"name":"<roster name>","confidence":<0..1>}.',
    'If the message clearly needs the whole team at once, use {"name":"__all__","confidence":<0..1>}.',
    'Choose the lead when no specialist clearly fits. Do not invent names.',
    'Message:',
    routeMessageText(message),
  ].join('\n')
}

/** Pure decision: parse a model answer into {name, confidence, fallback, reason}. */
export function parseRoute(text, room, floor = ROUTE_FLOOR) {
  const names = new Set(room.bots.map((b) => b.name))
  const lead = room.lead
  const s = String(text || '')
  const m = s.match(/\{[\s\S]*\}/)
  if (!m) return { name: lead, confidence: 0, fallback: true, reason: 'unparsable' }
  let obj
  try { obj = JSON.parse(m[0]) } catch { return { name: lead, confidence: 0, fallback: true, reason: 'unparsable' } }
  const name = typeof obj?.name === 'string' ? obj.name.trim() : ''
  const confidence = obj?.confidence
  const threshold = Number.isFinite(floor) && floor >= 0 && floor <= 1 ? floor : ROUTE_FLOOR
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    return { name: lead, confidence: 0, fallback: true, reason: 'invalid-confidence' }
  }
  if (confidence < threshold) {
    return { name: lead, confidence: Number.isFinite(confidence) ? confidence : 0, fallback: true, reason: 'low-confidence' }
  }
  // The router may ask for the whole room, the same "several members" branch
  // the reference product exposes. It is still confidence-gated, and an
  // unknown value never expands the audience.
  if (name === '__all__') return { name: '__all__', all: true, confidence, fallback: false, reason: 'all' }
  if (!names.has(name)) return { name: lead, confidence: 0, fallback: true, reason: 'unknown-name' }
  return { name, confidence, fallback: false, reason: 'routed' }
}
