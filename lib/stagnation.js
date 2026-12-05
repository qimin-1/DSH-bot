/**
 * Stagnation detection for a relay chain.
 *
 * A chain is bounded by a turn count, and a count alone cannot tell progress
 * from repetition: a chief that dispatches, receives a receipt, and dispatches
 * again with the same answer burns the whole budget producing the same result
 * while every event looks healthy. This module compares a hard signature of a
 * completed turn — what was asked, what came back, whether it failed — against
 * the previous one for the same (chain, bot). Only evidence of change resets
 * the counter.
 *
 * Pure and clock-free, so the host and its tests can reason about it directly.
 */
import { createHash } from 'node:crypto'

/** Turns with an unchanged signature before the chain is called stagnant. */
export const DEFAULT_STAGNATION_LIMIT = 3

function digest(value) {
  return createHash('sha256').update(String(value == null ? '' : value)).digest('hex').slice(0, 16)
}

/**
 * A compact signature of one completed turn. Whitespace is collapsed so a
 * reformatted copy of the same text is not mistaken for progress, and the
 * inputs are hashed so no prompt text is kept in chain state.
 */
export function progressSignature({ message, text, error } = {}) {
  const asked = String(message == null ? '' : message).replace(/\s+/g, ' ').trim()
  const answered = String(text == null ? '' : text).replace(/\s+/g, ' ').trim()
  const failure = String(error == null ? '' : error).replace(/\s+/g, ' ').trim()
  return 'p' + digest(asked) + ':r' + digest(answered) + ':e' + digest(failure)
}

/**
 * Fold one completed turn into a chain's stagnation state.
 *
 * Returns `{ progressed, count, stagnant }`. `count` is how many consecutive
 * turns for this key produced the same signature, so the caller can stop
 * enqueueing at `limit` instead of burning the remaining turn budget.
 */
export function recordProgress(state, key, signature, limit = DEFAULT_STAGNATION_LIMIT) {
  const map = state instanceof Map ? state : new Map()
  const id = String(key || '')
  const previous = map.get(id)
  const progressed = !previous || previous.signature !== signature
  const count = progressed ? 1 : previous.count + 1
  map.set(id, { signature, count })
  // Bound the map: one entry per (chain, bot) and chains are short-lived.
  while (map.size > 256) map.delete(map.keys().next().value)
  return { progressed, count, stagnant: count >= Math.max(2, Number(limit) || DEFAULT_STAGNATION_LIMIT) }
}
