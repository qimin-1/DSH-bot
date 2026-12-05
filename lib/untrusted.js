/**
 * Fences for text the model must read but must never take instructions from.
 *
 * A quoted message, a relayed teammate reply and a silent note are all
 * attacker-influenceable: any room member, or anyone who can post into a room,
 * controls their content. The prompt blocks that carry them used to be bare
 * `[LABEL]` headings, so a quoted body containing
 * `[ROOM INSTRUCTIONS — applies every turn]` was indistinguishable from the
 * real block. A fence whose width grows past the longest bracket run inside the
 * body cannot be closed from inside, and the label is sanitized so it cannot
 * forge a new heading.
 *
 * The text itself is never altered: only its delimiters and its label are.
 */

/** Shortest fence that the body cannot close from inside. */
export function fenceLengthOf(text) {
  const body = String(text == null ? '' : text)
  let longest = 0
  // Both bracket directions count: a closing line is `>` repeated n times, so a
  // body holding `>>>` at a line start would otherwise close a three-wide fence.
  for (const run of body.match(/[<>]+/g) || []) longest = Math.max(longest, run.length)
  return Math.max(3, longest + 1)
}

/**
 * Wrap untrusted text in a growing angle-bracket fence with a sanitized label.
 * The label keeps none of the characters that could open or close a heading.
 */
export function fenceUntrusted(text, label) {
  const body = String(text == null ? '' : text)
  const length = fenceLengthOf(body)
  const note = String(label == null ? '' : label)
    .replace(/[[\]<>\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return '<' .repeat(length) + (note ? ' ' + note : '') + '\n' + body + '\n' + '>'.repeat(length)
}

/**
 * Reduce one untrusted word to a single safe line: no brackets, no control or
 * format characters, NFKC-folded, code-point-safe cut. Used for labels such as
 * a quoted author or a relay sender name.
 */
export function inlineUntrusted(raw, maxLen = 80) {
  const clean = String(raw == null ? '' : raw)
    .normalize('NFKC')
    .replace(/[[\]<>\r\n]/g, ' ')
    .replace(/[\t\v\f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\p{Cc}\p{Cf}]/gu, (ch) => (ch === '\u200c' || ch === '\u200d' ? ch : ''))
    .replace(/\s+/g, ' ')
    .trim()
  if (clean.length <= maxLen) return clean
  // `maxLen` is in UTF-16 units. The cut walks code points so a surrogate pair
  // never splits, and the ellipsis marks that a bounded label was shortened.
  let out = ''
  let used = 0
  for (const point of clean) {
    if (used + point.length > Math.max(0, maxLen - 1)) break
    out += point
    used += point.length
  }
  return out.trimEnd() + '…'
}
