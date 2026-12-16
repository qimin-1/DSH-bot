/**
 * Pure analytics over the room event log. Keeping this out of the HTTP layer
 * makes the numbers testable without a live DSH host: the panel asks for
 * metrics and search hits, the plugin computes them from the same NDJSON the
 * transcript already uses.
 */
import { normalizeUsage, usageSummary } from './usage.js'

/** Nearest-rank percentile for an unsorted numeric list. */
export function percentile(values, p) {
  const nums = (Array.isArray(values) ? values : [])
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b)
  if (!nums.length) return 0
  const rank = Math.min(1, Math.max(0, Number(p) || 0))
  const idx = Math.min(nums.length - 1, Math.max(0, Math.ceil(rank * nums.length) - 1))
  return nums[idx]
}

function emptyBucket(bot) {
  return { bot, runs: 0, ok: 0, failed: 0, totalMs: 0, steps: 0, lastAt: 0, times: [], usage: null }
}

function addBucketUsage(bucket, raw) {
  const delta = normalizeUsage(raw)
  if (!delta.totalTokens && !delta.calls) return
  const prev = normalizeUsage(bucket.usage)
  bucket.usage = {
    inputTokens: prev.inputTokens + delta.inputTokens,
    outputTokens: prev.outputTokens + delta.outputTokens,
    cacheReadTokens: prev.cacheReadTokens + delta.cacheReadTokens,
    cacheWriteTokens: prev.cacheWriteTokens + delta.cacheWriteTokens,
    totalTokens: prev.totalTokens + delta.totalTokens,
    calls: prev.calls + delta.calls,
    updatedAt: Math.max(prev.updatedAt, delta.updatedAt),
  }
}

/** Aggregate `work-run` rows per bot plus room-wide totals and resets. */
export function summarizeRuns(events) {
  const list = Array.isArray(events) ? events : []
  const buckets = new Map()
  let resets = 0
  let compactions = 0
  let sends = 0
  let replies = 0
  let routes = 0
  let routeFallbacks = 0
  let routeLowConfidence = 0
  let routeMs = 0
  let lastAt = 0
  for (const ev of list) {
    if (!ev || typeof ev !== 'object') continue
    const ts = Number(ev.ts) || 0
    if (ts > lastAt) lastAt = ts
    if (ev.kind === 'context-reset') {
      resets += 1
      if (ev.detail && ev.detail.compacted) compactions += 1
    }
    if (ev.kind === 'send') sends += 1
    if (ev.kind === 'reply' && !(ev.detail && ev.detail.interim)) replies += 1
    if (ev.kind === 'route') {
      routes += 1
      const d = ev.detail || {}
      if (d.fallback) routeFallbacks += 1
      if (d.reason === 'low-confidence') routeLowConfidence += 1
      routeMs += Math.max(0, Number(d.latencyMs) || 0)
    }
    if (ev.kind !== 'work-run') continue
    const d = ev.detail || {}
    const bot = String(d.bot || '')
    if (!bot || bot === '__route__') continue
    const b = buckets.get(bot) || emptyBucket(bot)
    const ms = Math.max(0, Number(d.elapsedMs) || 0)
    const steps = Array.isArray(d.steps) ? d.steps.length : 0
    b.runs += 1
    if (d.status === 'error') b.failed += 1
    else b.ok += 1
    b.totalMs += ms
    b.times.push(ms)
    b.steps += steps
    addBucketUsage(b, d.usage)
    if (ts > b.lastAt) b.lastAt = ts
    buckets.set(bot, b)
  }
  const bots = [...buckets.values()].map((b) => {
    const usage = usageSummary(b.usage)
    return {
      bot: b.bot,
      runs: b.runs,
      ok: b.ok,
      failed: b.failed,
      successRate: b.runs ? Math.round((b.ok / b.runs) * 100) : 0,
      avgMs: b.runs ? Math.round(b.totalMs / b.runs) : 0,
      p50Ms: percentile(b.times, 0.5),
      p95Ms: percentile(b.times, 0.95),
      steps: b.steps,
      lastAt: b.lastAt,
      totalTokens: usage.totalTokens,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
      cacheHitRate: usage.cacheHitRate,
      usageCalls: usage.calls,
    }
  }).sort((a, b) => b.runs - a.runs || a.bot.localeCompare(b.bot))
  const runs = bots.reduce((n, b) => n + b.runs, 0)
  const ok = bots.reduce((n, b) => n + b.ok, 0)
  const failed = bots.reduce((n, b) => n + b.failed, 0)
  const steps = bots.reduce((n, b) => n + b.steps, 0)
  const allTimes = [...buckets.values()].flatMap((b) => b.times)
  const tokenInput = bots.reduce((n, b) => n + b.inputTokens, 0)
  const tokenOutput = bots.reduce((n, b) => n + b.outputTokens, 0)
  const tokenCacheRead = bots.reduce((n, b) => n + b.cacheReadTokens, 0)
  const tokenCacheWrite = bots.reduce((n, b) => n + b.cacheWriteTokens, 0)
  const tokenTotal = bots.reduce((n, b) => n + b.totalTokens, 0)
  const promptTokens = tokenInput + tokenCacheRead + tokenCacheWrite
  return {
    totals: {
      runs,
      ok,
      failed,
      successRate: runs ? Math.round((ok / runs) * 100) : 0,
      avgMs: runs ? Math.round(allTimes.reduce((n, x) => n + x, 0) / runs) : 0,
      p50Ms: percentile(allTimes, 0.5),
      p95Ms: percentile(allTimes, 0.95),
      steps,
      totalTokens: tokenTotal,
      inputTokens: tokenInput,
      outputTokens: tokenOutput,
      cacheReadTokens: tokenCacheRead,
      cacheWriteTokens: tokenCacheWrite,
      cacheHitRate: promptTokens > 0 ? Math.round((tokenCacheRead / promptTokens) * 1000) / 10 : 0,
      resets,
      compactions,
      sends,
      replies,
      routes,
      routeFallbacks,
      routeLowConfidence,
      routeAvgMs: routes ? Math.round(routeMs / routes) : 0,
      lastEventAt: lastAt,
    },
    bots,
  }
}

/** A bounded, single-line excerpt around the first case-insensitive match. */
export function snippetOf(text, query, max = 180) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim()
  const q = String(query || '').trim()
  if (!q) return { text: raw.slice(0, max), start: 0, end: 0 }
  const at = raw.toLowerCase().indexOf(q.toLowerCase())
  if (at < 0) return { text: raw.slice(0, max), start: 0, end: 0 }
  const half = Math.max(20, Math.floor((max - q.length) / 2))
  const from = Math.max(0, at - half)
  const to = Math.min(raw.length, from + max)
  const prefix = from > 0 ? '…' : ''
  const suffix = to < raw.length ? '…' : ''
  return {
    text: prefix + raw.slice(from, to) + suffix,
    start: at - from + prefix.length,
    end: at - from + prefix.length + q.length,
  }
}

/**
 * Search transcript-bearing events (user sends and bot replies). Returns the
 * same key shape the panel uses for a conversation row, so a hit can be
 * scrolled to and pinned without a second lookup.
 */
export function searchEvents(events, query, limit = 50) {
  const q = String(query || '').trim()
  const want = Math.min(100, Math.max(1, Number(limit) || 50))
  if (q.length < 1) return { total: 0, hits: [] }
  const needle = q.toLowerCase()
  const hits = []
  for (const ev of Array.isArray(events) ? events : []) {
    if (!ev || typeof ev !== 'object') continue
    let text = ''
    if (ev.kind === 'send') text = String((ev.detail || {}).message || '')
    else if (ev.kind === 'reply') text = String((ev.detail || {}).text || '')
    else continue
    if (!text || !text.toLowerCase().includes(needle)) continue
    const d = ev.detail || {}
    const snippet = snippetOf(text, q)
    hits.push({
      key: String(ev.ts) + ':' + ev.kind + ':' + (d.id || d.bot || d.childId || ''),
      ts: Number(ev.ts) || 0,
      kind: ev.kind,
      bot: String(d.bot || ''),
      text: snippet.text,
      matchStart: snippet.start,
      matchEnd: snippet.end,
    })
  }
  hits.sort((a, b) => b.ts - a.ts)
  return { total: hits.length, hits: hits.slice(0, want) }
}