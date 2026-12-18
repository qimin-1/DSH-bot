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
    cacheReported: prev.cacheReported || delta.cacheReported,
    cachePromptTokens: prev.cachePromptTokens + delta.cachePromptTokens,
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
      cacheReported: usage.cacheReported,
      cachePromptTokens: usage.cachePromptTokens,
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
  const cachePromptTokens = bots.reduce((n, b) => n + b.cachePromptTokens, 0)
  const cacheReported = bots.some((b) => b.cacheReported)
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
      cacheHitRate: cacheReported && cachePromptTokens > 0 ? Math.round((tokenCacheRead / cachePromptTokens) * 1000) / 10 : null,
      cacheReported,
      cachePromptTokens,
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

/** Chinese event labels are searchable as well as the English event ids. */
export const EVENT_SEARCH_LABELS = {
  send: '你发出的消息',
  reply: 'Bot 回复',
  dispatch: '派工',
  relay: '接力转发',
  callback: '任务回调',
  'supervisor-callback': '总 Bot 房间回调',
  'task-create': '新建任务',
  'task-update': '任务状态更新',
  'work-run': '运行记录',
  'work-error': '工作单失败',
  'work-cancel': '工作单取消',
  'work-interrupted': '工作单中断',
  'work-append': '工作单追加',
  'work-question': '工作单提问',
  'work-answer': '工作单回答',
  'send-failed': '投递失败',
  'send-paused': '任务暂停',
  'resume-started': '继续任务',
  'ask-requested': '询问',
  'ask-answered': '已回复询问',
  'ask-cancelled': '取消询问',
  'approval-requested': '请求审批',
  'approval-decided': '审批结果',
  'artifact-produced': '产出文件',
  'chain-start': '开始协作',
  'chain-stagnant': '协作重复停止',
  'stop-requested': '请求停止',
  'turn-stopped': '回合停止',
  'supervisor-delivery': '工作单交付',
}

const STATUS_SEARCH_LABELS = {
  pending: '待认领', in_progress: '进行中', completed: '已完成',
  failed: '失败', cancelled: '已取消', running: '运行中', queued: '排队中',
  waiting_input: '等待回答', reported: '已回报', verified: '已核验', delivered: '已交付',
  interrupted: '已中断', approved: '已批准', denied: '已拒绝', expired: '已过期',
}

function searchParts(event, labels) {
  const d = event.detail || {}
  const parts = []
  const add = (value) => {
    const text = String(value == null ? '' : value).trim()
    if (text) parts.push(text)
  }
  // Content first: a snippet should prefer what was said over metadata.
  if (event.kind === 'send') add(d.message)
  else if (event.kind === 'reply') add(d.text)
  else {
    add(d.subject)
    add(d.title)
    add(d.message)
    add(d.text)
    add(d.objective)
    add(d.question)
    add(d.error)
    add(d.detail)
    add(d.path)
    add(d.evidence)
  }
  add(d.bot)
  add(labels[d.bot])
  add(d.ownerName)
  add(labels[d.ownerName])
  add(d.from)
  add(d.to)
  add(d.workId)
  add(d.id)
  add(d.taskId)
  add(d.threadId)
  add(d.status)
  add(STATUS_SEARCH_LABELS[d.status])
  add(event.kind)
  add(EVENT_SEARCH_LABELS[event.kind])
  return parts
}

/**
 * Search every collaboration event. Whitespace-separated terms are ANDed, so
 * `任务 完成`, a Chinese member label, a work id and a Chinese event type all
 * work against the same event log instead of only message bodies.
 */
export function searchEvents(events, query, limit = 50, options = {}) {
  const q = String(query || '').trim()
  const want = Math.min(100, Math.max(1, Number(limit) || 50))
  if (q.length < 1) return { total: 0, hits: [] }
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
  const labels = options.labels || {}
  const hits = []
  for (const ev of Array.isArray(events) ? events : []) {
    if (!ev || typeof ev !== 'object') continue
    const parts = searchParts(ev, labels)
    const haystack = parts.join('\n').toLowerCase()
    if (!haystack || !terms.every((term) => haystack.includes(term))) continue
    const matchedTerm = terms.find((term) => haystack.includes(term)) || terms[0]
    const source = parts.find((part) => part.toLowerCase().includes(matchedTerm)) || parts[0]
    const snippet = snippetOf(source, matchedTerm)
    const d = ev.detail || {}
    hits.push({
      key: String(ev.ts) + ':' + ev.kind + ':' + (d.id || d.bot || d.childId || ''),
      ...(ev.seq !== undefined ? { seq: ev.seq } : {}),
      ts: Number(ev.ts) || 0,
      kind: ev.kind,
      kindLabel: EVENT_SEARCH_LABELS[ev.kind] || ev.kind,
      bot: String(d.bot || ''),
      botLabel: String(labels[d.bot] || d.bot || ''),
      text: snippet.text,
      matchStart: snippet.start,
      matchEnd: snippet.end,
    })
  }
  hits.sort((a, b) => b.ts - a.ts)
  return { total: hits.length, hits: hits.slice(0, want) }
}
