/**
 * Schedule gate with overlap-skip: a room routine fires at most once per
 * interval, and a tick that arrives while the previous run is still in flight
 * is skipped rather than queued (OpenMausBot's "skipping overlapping runs").
 * Pure and clock-injected so it is testable without timers.
 */
export class OverlapGate {
  constructor() {
    this.last = new Map()
    this.running = new Set()
  }

  /** Decide whether a tick at `now` may start. Does not mark running. */
  shouldRun(key, now, intervalMs) {
    if (this.running.has(key)) return { run: false, reason: 'overlap' }
    const last = this.last.get(key)
    if (last !== undefined && now - last < intervalMs) return { run: false, reason: 'interval' }
    return { run: true, reason: 'due' }
  }

  begin(key, now) {
    this.running.add(key)
    this.last.set(key, now)
  }

  end(key) {
    this.running.delete(key)
  }
}

/** Minimal 5-field cron matcher (minute hour dom month dow), supports * , - / and lists. */
export function cronMatches(expr, date) {
  const parts = String(expr || '').trim().split(/\s+/)
  if (parts.length !== 5) return false
  const vals = [date.getMinutes(), date.getHours(), date.getDate(), date.getMonth() + 1, date.getDay()]
  const ranges = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]]
  for (let i = 0; i < 5; i++) {
    if (!fieldMatches(parts[i], vals[i], ranges[i])) return false
  }
  return true
}

/**
 * Next matching minute after `from`. Minute stepping keeps the search cheap and
 * matches the scheduler's tick granularity; a schedule that never matches in a
 * year (e.g. 31 February) returns null instead of an invented date.
 */
export function nextCronRun(expr, from = Date.now(), maxDays = 366) {
  const start = new Date(Number(from) || Date.now())
  if (Number.isNaN(start.getTime())) return null
  const d = new Date(start.getTime())
  d.setSeconds(0, 0)
  d.setMinutes(d.getMinutes() + 1)
  const end = start.getTime() + Math.max(1, Number(maxDays) || 366) * 24 * 60 * 60 * 1000
  while (d.getTime() <= end) {
    if (cronMatches(expr, d)) return d.getTime()
    d.setMinutes(d.getMinutes() + 1)
  }
  return null
}

function fieldMatches(field, value, [lo, hi]) {
  for (const piece of field.split(',')) {
    const stepMatch = piece.match(/^(.+)\/(\d+)$/)
    const step = stepMatch ? Number(stepMatch[2]) : 1
    const base = stepMatch ? stepMatch[1] : piece
    if (!Number.isFinite(step) || step < 1) return false
    let start = lo
    let end = hi
    if (base !== '*') {
      const range = base.match(/^(\d+)-(\d+)$/)
      if (range) { start = Number(range[1]); end = Number(range[2]) }
      else if (/^\d+$/.test(base)) { start = Number(base); end = stepMatch ? hi : Number(base) }
      else return false
    }
    if (start < lo || end > hi || start > end) return false
    for (let v = start; v <= end; v += step) if (v === value) return true
  }
  return false
}