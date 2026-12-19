/**
 * Credential detection for text that is about to become durable runtime data.
 *
 * The library, the event feed, the work orders and the bot notes all persist
 * text that a user or a model produced. A flat list of string replacements
 * catches the shapes it happens to list and misses the rest, and it cannot see
 * a multi-line block such as a PEM private key. This module finds spans
 * instead, and overlapping matches merge into one region so a token inside a
 * larger credential is never left half-visible.
 *
 * Nothing here reveals a value: a redaction is a placeholder, and there is no
 * reveal mechanism, because the only consumer is "write this to disk safely".
 */

const WORD_CHAR = /[A-Za-z0-9_]/
// PKCS#8/PKCS#1 keys end in "PRIVATE KEY-----"; an OpenPGP key is
// "PGP PRIVATE KEY BLOCK-----" and used to pass through unmasked.
const PEM_BLOCK = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----|$)/g
const URL_PASSWORD = /([a-z][a-z0-9+.-]{1,15}:\/\/[^\s/:@?#]{0,256}:)([^\s/@?#]+)@/g
// A Cookie / Set-Cookie header carries a session; the value is the credential.
const COOKIE_HEADER = /\b(?:set-cookie|cookie)[ \t]*:[ \t]*([^\r\n]{8,})/gi
// `session=…`, `sid=…` and the like as they appear in a pasted URL or log line.
const SESSION_ASSIGN = /(?:^|[^A-Za-z0-9_])((?:session(?:id)?|sid|csrf(?:_token)?|access_token|refresh_token|id_token|connect\.sid)=[A-Za-z0-9._~+/=-]{24,})/gi

/** Prefixed provider keys, cloud access keys, webhook secrets and JWTs. */
const TOKEN_PATTERNS = [
  // OpenAI / DeepSeek / Anthropic style keys. A digit is required so a prose
  // word such as "sk-learn-more" is not treated as a credential.
  { kind: 'token', re: /sk-[A-Za-z0-9_-]{20,}/g, check: (raw) => /\d/.test(raw.slice(0, 256)) },
  { kind: 'token', re: /AGE-SECRET-KEY-1[A-Z0-9]{40,}/g },
  { kind: 'token', re: /AIza[A-Za-z0-9_-]{35}/g },
  { kind: 'token', re: /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}/g },
  { kind: 'token', re: /github_pat_[A-Za-z0-9_]{22,}/g },
  { kind: 'token', re: /glpat-[A-Za-z0-9_-]{20,}/g },
  { kind: 'token', re: /npm_[A-Za-z0-9]{36,}/g },
  { kind: 'token', re: /hf_[A-Za-z0-9]{30,}/g },
  { kind: 'token', re: /(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Za-z0-9_])/g },
  { kind: 'token', re: /LTAI[A-Za-z0-9]{12,20}(?![A-Za-z0-9_])/g },
  { kind: 'token', re: /AKID[A-Za-z0-9]{28,36}(?![A-Za-z0-9_])/g },
  { kind: 'token', re: /xox[abprs]-[A-Za-z0-9-]{10,}/g },
  { kind: 'token', re: /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g },
  { kind: 'token', re: /whsec_[A-Za-z0-9]{24,}/g },
  { kind: 'jwt', re: /eyJ[A-Za-z0-9_-]{8,2048}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
]

function stars(value) {
  return value.replace(/[^\n\r]/g, '*')
}

function maskSpan(raw, kind) {
  if (kind === 'private-key') {
    // Keep the BEGIN/END markers so a reader can see what was removed; the
    // key material between them is replaced entirely.
    const begin = raw.match(/^-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/)
    if (!begin) return stars(raw)
    const end = raw.match(/-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----$/)
    const body = raw.slice(begin[0].length, end ? raw.length - end[0].length : raw.length)
    return begin[0] + stars(body) + (end ? end[0] : '')
  }
  return stars(raw)
}

/**
 * Every credential-like span in `text`, sorted and non-overlapping.
 * A span is `{ start, end, kind, raw }`.
 */
export function detectSecrets(text) {
  const value = String(text == null ? '' : text)
  if (value.length < 10) return []
  const found = []

  for (const match of value.matchAll(PEM_BLOCK)) {
    found.push({ start: match.index, end: match.index + match[0].length, kind: 'private-key' })
  }

  for (const match of value.matchAll(COOKIE_HEADER)) {
    const start = match.index + match[0].length - match[1].length
    found.push({ start, end: start + match[1].length, kind: 'cookie' })
  }

  for (const match of value.matchAll(SESSION_ASSIGN)) {
    const start = match.index + match[0].length - match[1].length
    found.push({ start, end: start + match[1].length, kind: 'session' })
  }

  for (const match of value.matchAll(URL_PASSWORD)) {
    // A word character before the scheme means this is part of a longer token,
    // not a URL: skip it rather than masking half of an identifier.
    if (match.index > 0 && WORD_CHAR.test(value[match.index - 1])) continue
    const pwStart = match.index + match[1].length
    const pwEnd = pwStart + match[2].length
    if (pwEnd > pwStart) found.push({ start: pwStart, end: pwEnd, kind: 'url-password' })
  }

  for (const { kind, re, check } of TOKEN_PATTERNS) {
    for (const match of value.matchAll(re)) {
      if (match.index > 0 && WORD_CHAR.test(value[match.index - 1])) continue
      if (check && !check(match[0])) continue
      found.push({ start: match.index, end: match.index + match[0].length, kind })
    }
  }

  if (!found.length) return []
  found.sort((a, b) => (a.start - b.start) || (b.end - a.end))
  const merged = []
  for (const span of found) {
    const prev = merged[merged.length - 1]
    if (prev && span.start < prev.end) {
      if (span.end > prev.end) prev.end = span.end
      continue
    }
    merged.push({ ...span })
  }
  return merged.map((span) => ({ ...span, raw: value.slice(span.start, span.end) }))
}

/** `text` with every detected credential replaced by its masked form. */
export function maskSecrets(text) {
  const value = String(text == null ? '' : text)
  const spans = detectSecrets(value)
  if (!spans.length) return value
  let out = ''
  let cursor = 0
  for (const span of spans) {
    if (span.start > cursor) out += value.slice(cursor, span.start)
    out += maskSpan(span.raw, span.kind)
    cursor = span.end
  }
  if (cursor < value.length) out += value.slice(cursor)
  return out
}

/** True when the text contains any credential shape this module knows. */
export function hasSecret(text) {
  return detectSecrets(text).length > 0
}
