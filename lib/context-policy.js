/**
 * Context compaction policy, adapted from ZCode's public agent runtime
 * (`zai-org/ZCode`, v4.0.0, `apps/zcode-cli/packages/core/src/compact/policy.ts`).
 *
 * ZCode does not compact at a fixed percentage. It reserves room for the next
 * model output plus a small safety buffer, then compacts when the active token
 * count reaches:
 *
 *   reserve   = min(maxOutputTokens, max(21_000, floor(contextWindow * 0.08)))
 *   effective = contextWindow - reserve
 *   threshold = max(0, effective - 13_000)
 *
 * The exact 21K/13K constants are tuned for a coding agent with 32K–128K output
 * budgets. A team bot can have a 1,600-token budget, so this module scales the
 * floor and buffer with the window and never lets them exceed the window. The
 * operator's `contextCompactAt` remains a safety ceiling: the effective
 * threshold is the earlier of the ZCode-style threshold and the ratio ceiling.
 */
export const RESERVE_RATIO = 0.08
export const RESERVE_FLOOR = 512
export const BUFFER_RATIO = 0.013
export const BUFFER_FLOOR = 128
export const BUFFER_MAX = 13000
export const COMPACT_RATIO_DEFAULT = 0.9
export const COMPACT_RATIO_MIN = 0.5
export const COMPACT_RATIO_MAX = 0.98

function positiveInt(value, fallback) {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/**
 * @param {{contextWindow?:number, maxOutputTokens?:number, compactAt?:number}} input
 * @returns {{contextWindow:number,maxOutputTokens:number,reserve:number,buffer:number,ratio:number,threshold:number,zcodeThreshold:number,ratioThreshold:number}}
 */
export function contextPolicy(input = {}) {
  const window = positiveInt(input.contextWindow, 1_000_000)
  const maxOutput = positiveInt(input.maxOutputTokens, 110_000)
  // ZCode reserves the model's output budget, but at least an 8% slice of the
  // window. The floor is 21K for normal windows and scales down for tiny rooms.
  const reserveFloor = window >= 100_000 ? 21_000 : Math.min(RESERVE_FLOOR, Math.floor(window * 0.2))
  const reserve = Math.min(maxOutput, Math.max(reserveFloor, Math.floor(window * RESERVE_RATIO)))
  // ZCode's 13K buffer is right for 128K+ windows; shrink it for tiny budgets.
  const bufferFloor = window >= 100_000 ? BUFFER_MAX : Math.min(BUFFER_FLOOR, Math.floor(window * 0.08))
  const buffer = Math.min(BUFFER_MAX, Math.max(bufferFloor, Math.floor(window * BUFFER_RATIO)))
  const zcodeThreshold = Math.max(1, window - reserve - buffer)
  const ratio = Math.max(COMPACT_RATIO_MIN, Math.min(COMPACT_RATIO_MAX, Number(input.compactAt) || COMPACT_RATIO_DEFAULT))
  const ratioThreshold = Math.max(1, Math.floor(window * ratio))
  return {
    contextWindow: window,
    maxOutputTokens: maxOutput,
    reserve,
    buffer,
    ratio,
    threshold: Math.min(zcodeThreshold, ratioThreshold),
    zcodeThreshold,
    ratioThreshold,
  }
}

/** Summary budget scaled to the bot, not one fixed 6,000-char cap. */
export function summaryCharsFor(input = {}) {
  const window = positiveInt(input.contextWindow, 1_000_000)
  const maxOutput = positiveInt(input.maxOutputTokens, 110_000)
  const cap = positiveInt(input.cap, 6000)
  return Math.max(400, Math.min(cap, Math.floor(window * 0.25), Math.floor(maxOutput * 0.5)))
}