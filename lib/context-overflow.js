/**
 * Classification of a context-window overflow.
 *
 * A provider whose real window is smaller than the metadata says rejects the
 * turn with a context error. Without classification that arrives as a generic
 * "子 agent 未完成：error", so the operator cannot tell that the fix is to
 * compact. Two things must be separated first: a rate limit or an output-token
 * ceiling looks similar in prose but has a different fix, and a byte-sized
 * payload rejection (HTTP 413) is not a token window at all.
 *
 * Pure, so the host and its tests share one definition.
 */

/** A limit expressed per time unit or as a quota is never a context window. */
const RATE_LIMIT_TEXT = /\b(?:rate[\s_-]*limit|tokens?\s+per\s+(?:minute|second|hour|day)|tpm|rpm|tpd|rpd|quota)\b/i
const OUTPUT_LIMIT_TEXT = /\b(?:output|completion|max[_\s-]?output|max[_\s-]?completion|max_tokens)\b/i
const PROMPT_TOKEN_OVERFLOW = /\b(?:prompt|input)\s+(?:is\s+)?too\s+long\b|\btoo\s+many\s+(?:input|prompt|context)\s+tokens\b|\b(?:context|prompt|input)\s+token\s+limit\s+exceeded\b|\bcontext[_\s-]?(?:window|length)[_\s-]?exceeded\b|\bcontext\s+overflow\b/i
/** The same overflow in a Chinese provider message. */
const PROMPT_TOKEN_OVERFLOW_ZH = /上下文(?:长度|窗口|大小)?[^，。；\n]{0,12}(?:超过|超出|超限|上限|不足|溢出)|(?:超过|超出)了?上下文(?:长度|窗口)?(?:上限|限制)/
const BYTE_PAYLOAD_OVERFLOW = /(?:^|\b)413(?:\s|:|$|\))|\brequest_too_large\b|\b(?:payload|request\s+entity|entity|request\s+body|body|content|upload)\s+(?:is\s+)?too\s+large\b/i
const NON_TOKEN_UNIT = /\b(?:bytes?|octets?|kib|mib|gib|kb|mb|gb|tb|characters?|chars?)\b/i
const MIN_LEARNED_WINDOW = 1024

const WINDOW_LIMIT_PATTERNS = [
  { re: /(?:max(?:imum)?\s+)?context\s+(?:length|window|size)\s*(?:limit)?\s*(?:is|of|:|=|\()\s*([\d,]+)/gi, contextAnchored: true },
  { re: /\bcontext(?:\s+tokens?)?\s+limit\s*(?:is|of|:|=|\()\s*([\d,]+)/gi, contextAnchored: true },
  { re: /maximum\s+(?:number\s+of\s+)?(?:input\s+|prompt\s+|context\s+)?tokens?\s*(?:allowed|supported|permitted)?\s*(?:is|of|:|=|\()\s*([\d,]+)/gi, contextAnchored: false },
  { re: /\btokens?\s*>\s*([\d,]+)\s*(?:max(?:imum)?|limit|tokens?)/gi, contextAnchored: false },
  { re: /\b(?:(?:input|prompt)\s+)?tokens?\s+limit\s*(?:is|of|:|=|\()\s*([\d,]+)/gi, contextAnchored: false },
]

function parseTokens(raw) {
  const value = Number(String(raw == null ? '' : raw).replace(/,/g, ''))
  return Number.isInteger(value) && value >= MIN_LEARNED_WINDOW ? value : undefined
}

function clauseBefore(text, index) {
  const raw = text.slice(Math.max(0, index - 40), index)
  const breakAt = Math.max(raw.lastIndexOf('.'), raw.lastIndexOf(';'), raw.lastIndexOf('\n'))
  return breakAt >= 0 ? raw.slice(breakAt + 1) : raw
}

/**
 * The maximum context window a provider states in its own error text, if any.
 * Returns `undefined` when the message states no token limit, when the number
 * is a rate/quota limit, an output ceiling, or a byte/character size.
 */
export function parseContextWindowLimit(message) {
  const text = String(message == null ? '' : message)
  if (!text) return undefined
  for (const { re, contextAnchored } of WINDOW_LIMIT_PATTERNS) {
    for (const match of text.matchAll(re)) {
      const parsed = parseTokens(match[1])
      if (parsed === undefined) continue
      if (NON_TOKEN_UNIT.test(match[0])) continue
      const span = clauseBefore(text, match.index) + match[0]
      if (RATE_LIMIT_TEXT.test(span)) continue
      if (!contextAnchored && OUTPUT_LIMIT_TEXT.test(span)) continue
      return parsed
    }
  }
  return undefined
}

/**
 * True when the failure text is a genuine token/context-window overflow.
 * A rate limit, a quota, an output-token ceiling and a byte-sized payload
 * rejection are all excluded: compacting memory would not fix any of them.
 */
export function isTokenContextOverflow(message) {
  const text = String(message == null ? '' : message)
  if (!text) return false
  const overflowText = PROMPT_TOKEN_OVERFLOW.test(text) || PROMPT_TOKEN_OVERFLOW_ZH.test(text)
  // An explicit token window wins over the prose heuristics below.
  if (parseContextWindowLimit(text) !== undefined) return true
  const tokenWords = /\btokens?\b/i.test(text) || /上下文/.test(text)
  // A 413 is a payload size, not a window, unless the text also says tokens.
  if (BYTE_PAYLOAD_OVERFLOW.test(text)) return tokenWords && overflowText
  if (RATE_LIMIT_TEXT.test(text) || OUTPUT_LIMIT_TEXT.test(text)) return false
  return overflowText
}

/**
 * The window to remember for a route. A stated limit is authoritative; without
 * one, an overflow at a known input size means the real window is below it, so
 * a conservative fraction is learned instead of retrying the same size.
 */
export function learnedWindow(message, lastInputTokens) {
  const parsed = parseContextWindowLimit(message)
  if (parsed !== undefined) return { window: parsed, source: 'learned-limit' }
  if (!isTokenContextOverflow(message)) return undefined
  const tokens = Number(lastInputTokens)
  if (!Number.isFinite(tokens) || tokens <= 0) return undefined
  return {
    window: Math.max(MIN_LEARNED_WINDOW, Math.floor(tokens * 0.9)),
    source: 'learned-overflow',
  }
}
