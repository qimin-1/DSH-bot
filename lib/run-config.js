/**
 * Per-bot native run configuration.
 *
 * DSH's in-process subagent API accepts four run overrides per child:
 * `provider`, `model`, `reasoningEffort`, and `maxTokens`. The model's context
 * window is catalog metadata rather than a child option, so `contextWindow`
 * here is a per-bot memory budget used by the teamkit host (when an independent
 * child session should be recycled), not a claim that it changes the model's
 * hard capacity.
 *
 * Defaults follow the user's requested baseline: one million context tokens,
 * 110k output tokens, medium reasoning.
 */

export const DEFAULT_CONTEXT_WINDOW = 1_000_000
export const DEFAULT_MAX_OUTPUT_TOKENS = 110_000
export const DEFAULT_REASONING_EFFORT = 'medium'

export const MIN_CONTEXT_WINDOW = 1_000
export const MAX_CONTEXT_WINDOW = 10_000_000
export const MIN_MAX_OUTPUT_TOKENS = 256
export const MAX_MAX_OUTPUT_TOKENS = 1_000_000

/** Least to greatest selectable effort, matching DSH's model-facing ids. */
export const REASONING_EFFORTS = ['off', 'minimal', 'low', 'medium', 'high', 'max']
/** Full provider order, including tiers the panel does not offer directly.
 *  `xhigh` is a real upstream tier; a requested value can map onto it. */
export const EFFORT_ORDER = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const REASONING_LABELS = {
  off: '关闭',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  max: '最高',
}

/** Fractions of a context budget that trigger compaction + a fresh child.
 *  The live check is `contextPolicy()` in context-policy.js; this constant is
 *  the operator-visible ceiling and the fallback for callers that only pass a
 *  window. ZCode's own runtime compacts around 90% of the usable window. */
export const CONTEXT_RESET_RATIO = 0.9

function clampInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) return fallback
  return Math.min(max, Math.max(min, n))
}

export function normalizeContextWindow(value, fallback = DEFAULT_CONTEXT_WINDOW) {
  return clampInt(value, fallback, MIN_CONTEXT_WINDOW, MAX_CONTEXT_WINDOW)
}

export function normalizeMaxOutputTokens(value, fallback = DEFAULT_MAX_OUTPUT_TOKENS) {
  return clampInt(value, fallback, MIN_MAX_OUTPUT_TOKENS, MAX_MAX_OUTPUT_TOKENS)
}

export function normalizeReasoningEffort(value, fallback = DEFAULT_REASONING_EFFORT) {
  const s = String(value == null ? '' : value).trim().toLowerCase()
  return REASONING_EFFORTS.includes(s) ? s : fallback
}

/** Normalize the three run fields as one record. */
export function normalizeRunConfig(raw, fallback = {}) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  return {
    contextWindow: normalizeContextWindow(r.contextWindow, fallback.contextWindow || DEFAULT_CONTEXT_WINDOW),
    maxOutputTokens: normalizeMaxOutputTokens(r.maxOutputTokens, fallback.maxOutputTokens || DEFAULT_MAX_OUTPUT_TOKENS),
    reasoningEffort: normalizeReasoningEffort(r.reasoningEffort, fallback.reasoningEffort || DEFAULT_REASONING_EFFORT),
  }
}

/** Conservative token estimate for the memory budget; Chinese-heavy text. */
export function estimateTokens(text) {
  const s = String(text || '')
  if (!s) return 0
  let ascii = 0
  let wide = 0
  for (const ch of s) {
    if (ch.charCodeAt(0) < 128) ascii += 1
    else wide += 1
  }
  // Roughly 4 ASCII chars or 1.5 non-ASCII chars per token, with a small
  // per-message overhead so many tiny turns are not undercounted.
  return Math.ceil(ascii / 4 + wide / 1.5) + 8
}

export function shouldResetContext(used, contextWindow) {
  const budget = normalizeContextWindow(contextWindow)
  const n = Math.max(0, Number(used) || 0)
  return n >= Math.floor(budget * CONTEXT_RESET_RATIO)
}

/**
 * Pick the nearest tier the provider actually accepts. Both directions are
 * valid: a request for `medium` on a provider with `low/high` may resolve down
 * to low or up to high. On an exact tie the lower tier wins, keeping latency
 * and cost down; the caller does not need to know the model family.
 */
export function nearestReasoningEffort(requested, supported) {
  const want = normalizeReasoningEffort(requested)
  const list = (Array.isArray(supported) ? supported : [])
    .map((x) => String(x && x.id !== undefined ? x.id : x).trim().toLowerCase())
    .filter((x) => EFFORT_ORDER.includes(x))
  if (!list.length) return ''
  if (list.includes(want)) return want
  const wi = EFFORT_ORDER.indexOf(want)
  let best = ''
  let bestDistance = Infinity
  for (const id of list) {
    const distance = Math.abs(EFFORT_ORDER.indexOf(id) - wi)
    if (distance < bestDistance || (distance === bestDistance && EFFORT_ORDER.indexOf(id) < EFFORT_ORDER.indexOf(best))) {
      best = id
      bestDistance = distance
    }
  }
  return best
}

/**
 * Turn stored preferences plus live model metadata into the exact child
 * options. Missing metadata never invents a capability: an unverified effort
 * is omitted so the model's own default applies.
 */
export function effectiveRunOptions(prefs, info, learned) {
  const base = normalizeRunConfig(prefs)
  const meta = info && info.ok ? info : null
  const modelMax = meta && Number(meta.maxOutputTokens) > 0 ? Number(meta.maxOutputTokens) : 0
  const maxTokens = modelMax ? Math.min(base.maxOutputTokens, modelMax) : base.maxOutputTokens
  const live = meta && Array.isArray(meta.reasoningEfforts) ? meta.reasoningEfforts : []
  // A provider rejection is stronger evidence than advertised metadata. Until
  // one is learned, trust the live list; if neither exists, omit the effort and
  // let the model's own default apply.
  const known = learned && Array.isArray(learned.efforts) ? learned.efforts : []
  const supported = known.length ? known : live
  const effort = supported.length ? nearestReasoningEffort(base.reasoningEffort, supported) : ''
  return {
    contextWindow: base.contextWindow,
    maxOutputTokens: base.maxOutputTokens,
    reasoningEffort: base.reasoningEffort,
    maxTokens,
    effectiveReasoningEffort: effort,
    effortSource: known.length ? String(learned.source || 'learned') : (live.length ? 'metadata' : ''),
    modelContextWindow: meta && Number(meta.contextWindow) > 0 ? Number(meta.contextWindow) : 0,
    modelMaxTokens: modelMax,
    clampedOutput: maxTokens !== base.maxOutputTokens,
    effortFallback: Boolean(supported.length && effort && effort !== base.reasoningEffort),
    effortUnverified: !supported.length,
  }
}