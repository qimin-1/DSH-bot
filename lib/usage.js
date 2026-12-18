/**
 * Per-bot provider usage accounting.
 *
 * Providers report one request's usage at a time (uncached input, cached
 * input, cache writes, output). A bot's durable record is the sum of those
 * requests; context depth is a separate monotonic reading in RoomStore.
 * Keeping the arithmetic pure makes cache-hit and total-token numbers
 * testable without a live host.
 */
const MAX_COUNT = 9_000_000_000_000

function count(value) {
  const raw = Number(value)
  if (!Number.isFinite(raw) || raw <= 0) return 0
  return Math.min(MAX_COUNT, Math.round(raw))
}

function stamp(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

function components(raw) {
  const input = count(raw.inputTokens)
  const output = count(raw.outputTokens)
  const cacheRead = count(raw.cacheReadTokens)
  const cacheWrite = count(raw.cacheWriteTokens)
  const sum = input + output + cacheRead + cacheWrite
  const reported = count(raw.totalTokens)
  return { input, output, cacheRead, cacheWrite, total: sum || reported }
}

function hasOwn(raw, key) {
  return Object.prototype.hasOwnProperty.call(raw, key)
}

export function normalizeUsage(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const c = components(r)
  // Older persisted rows have zero-valued cache fields even when the provider
  // omitted them. Only an explicit marker (or a non-zero counter) proves that
  // cache accounting was actually reported.
  const cacheReported = r.cacheReported === true || c.cacheRead > 0 || c.cacheWrite > 0
  const cachePromptTokens = cacheReported
    ? (count(r.cachePromptTokens) || c.input + c.cacheRead + c.cacheWrite)
    : 0
  return {
    inputTokens: c.input,
    outputTokens: c.output,
    cacheReadTokens: c.cacheRead,
    cacheWriteTokens: c.cacheWrite,
    totalTokens: c.total || count(r.totalTokens),
    calls: count(r.calls),
    updatedAt: stamp(r.updatedAt),
    cacheReported,
    cachePromptTokens,
  }
}

export function emptyUsage() {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0, calls: 0, updatedAt: 0, cacheReported: false, cachePromptTokens: 0 }
}

export function addUsage(base, delta) {
  const a = normalizeUsage(base)
  const b = normalizeUsage(delta)
  const next = {
    inputTokens: Math.min(MAX_COUNT, a.inputTokens + b.inputTokens),
    outputTokens: Math.min(MAX_COUNT, a.outputTokens + b.outputTokens),
    cacheReadTokens: Math.min(MAX_COUNT, a.cacheReadTokens + b.cacheReadTokens),
    cacheWriteTokens: Math.min(MAX_COUNT, a.cacheWriteTokens + b.cacheWriteTokens),
    calls: Math.min(MAX_COUNT, a.calls + b.calls),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    cacheReported: a.cacheReported || b.cacheReported,
    cachePromptTokens: Math.min(MAX_COUNT, a.cachePromptTokens + b.cachePromptTokens),
  }
  next.totalTokens = Math.min(MAX_COUNT, next.inputTokens + next.outputTokens + next.cacheReadTokens + next.cacheWriteTokens)
  return next
}

/** One provider usage object → additive delta; null when there is nothing to count. */
export function usageFromProvider(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null
  const c = components(raw)
  if (!c.total && !c.input && !c.output && !c.cacheRead && !c.cacheWrite) return null
  const cacheReported = hasOwn(raw, 'cacheReadTokens') || hasOwn(raw, 'cacheWriteTokens')
  return {
    inputTokens: c.input,
    outputTokens: c.output,
    cacheReadTokens: c.cacheRead,
    cacheWriteTokens: c.cacheWrite,
    totalTokens: c.total,
    calls: 1,
    updatedAt: Math.round(now),
    cacheReported,
    cachePromptTokens: cacheReported ? c.input + c.cacheRead + c.cacheWrite : 0,
  }
}

/** Raw counters plus a cache-hit percentage only when the provider supplied it. */
export function usageSummary(raw) {
  const u = normalizeUsage(raw)
  const promptTokens = u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens
  const cacheHitRate = u.cacheReported && u.cachePromptTokens > 0
    ? Math.round((u.cacheReadTokens / u.cachePromptTokens) * 1000) / 10
    : null
  return { ...u, promptTokens, cacheHitRate }
}
