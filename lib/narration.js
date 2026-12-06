/**
 * Interim room lines.
 *
 * A native child may think for minutes before it produces its final answer.
 * Reference group-chat bots (OpenMausBot's narration messages, DS-Bot's step
 * lines) publish each assistant text as it arrives; the last text is the
 * reply. Without that, a room shows a silent spinner until the whole agent
 * turn ends, which reads as "slow" even when the work is progressing.
 *
 * This tracker decides which texts are worth posting: the first one always,
 * later ones at most every `minGapMs` and at most `maxLines` per turn, never
 * the same text twice, and never a pass marker. The host emits each accepted
 * text as an `interim` reply and later deduplicates the final answer against
 * the last posted line.
 */

export const DEFAULT_NARRATION_GAP_MS = 4000
export const DEFAULT_NARRATION_LINES = 3
/** An interim line is a note, not the deliverable; keep the event log small. */
export const DEFAULT_NARRATION_CHARS = 4000

/** `pass`, `(pass)`, `（静默。）` and an empty text mean "nothing to say". */
export function isPassText(raw) {
  const text = String(raw == null ? '' : raw).trim()
  return !text || /^\(?\s*pass\s*\)?\.?$/i.test(text)
}

export function createNarration(options = {}) {
  const gap = Math.max(0, Number(options.minGapMs) || DEFAULT_NARRATION_GAP_MS)
  const cap = Math.max(1, Number(options.maxLines) || DEFAULT_NARRATION_LINES)
  const limit = Math.max(200, Number(options.maxChars) || DEFAULT_NARRATION_CHARS)
  const now = typeof options.now === 'function' ? options.now : Date.now
  const state = new Map()

  function offer(id, raw) {
    const key = String(id || '')
    const full = String(raw == null ? '' : raw).trim()
    if (!key || isPassText(full)) return ''
    // A longer text is still eligible as the final answer, so clip before the
    // duplicate check rather than after it: the room sees the note's head now
    // and the complete text at settlement.
    const text = full.length > limit ? full.slice(0, limit - 1) + '…' : full
    const entry = state.get(key) || { lines: 0, at: 0, last: '' }
    if (entry.lines >= cap) return ''
    if (entry.lines > 0 && now() - entry.at < gap) return ''
    if (text === entry.last) return ''
    entry.lines += 1
    entry.at = now()
    entry.last = text
    state.set(key, entry)
    // Bound the map: a long-lived host sees thousands of child ids.
    if (state.size > 256) state.delete(state.keys().next().value)
    return text
  }

  function last(id) {
    const entry = state.get(String(id || ''))
    return entry ? entry.last : ''
  }

  function forget(id) {
    state.delete(String(id || ''))
  }

  return { offer, last, forget }
}