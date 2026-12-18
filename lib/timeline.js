/** Weekly summaries and a chronological view over the existing event log. */

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000

function localDayStart(value) {
  const date = new Date(value)
  date.setHours(0, 0, 0, 0)
  return date
}

export function weekStartAt(value = Date.now(), now = Date.now()) {
  const raw = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(value + 'T00:00:00')
    : new Date(Number(value) || Number(now) || Date.now())
  const date = localDayStart(Number.isNaN(raw.getTime()) ? new Date(now) : raw)
  // Monday is the first day of the week in the panel.
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  return date.getTime()
}

export function dayKey(ts) {
  const d = new Date(Number(ts) || 0)
  const pad = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

function emptySummary() {
  return {
    events: 0, sends: 0, replies: 0, dispatches: 0, callbacks: 0,
    tasksCreated: 0, tasksCompleted: 0, failed: 0,
  }
}

function summarizeInto(summary, event) {
  const kind = event.kind
  summary.events += 1
  if (kind === 'send') summary.sends += 1
  if (kind === 'reply') summary.replies += 1
  if (kind === 'dispatch') summary.dispatches += 1
  if (kind === 'callback' || kind === 'supervisor-callback') summary.callbacks += 1
  if (kind === 'task-create') summary.tasksCreated += 1
  if (kind === 'task-update' && event.detail?.status === 'completed') summary.tasksCompleted += 1
  if (['send-failed', 'work-error', 'routine-error', 'work-cancel'].includes(kind)) summary.failed += 1
}

export function buildTimeline(events, { week = '', now = Date.now(), limit = 600 } = {}) {
  const currentWeek = weekStartAt(now, now)
  const weekStart = week ? weekStartAt(week, now) : currentWeek
  const weekEnd = weekStart + WEEK_MS
  const selected = (Array.isArray(events) ? events : [])
    .filter((event) => Number(event.ts) >= weekStart && Number(event.ts) < weekEnd)
    .sort((a, b) => (Number(a.ts) - Number(b.ts)) || (Number(a.seq) - Number(b.seq)))
  const cap = Math.max(50, Math.min(1000, Number(limit) || 600))
  const omitted = Math.max(0, selected.length - cap)
  const visible = omitted ? selected.slice(omitted) : selected
  const summary = emptySummary()
  const days = new Map()
  for (const event of visible) {
    summarizeInto(summary, event)
    const key = dayKey(event.ts)
    let day = days.get(key)
    if (!day) {
      day = { date: key, summary: emptySummary(), events: [] }
      days.set(key, day)
    }
    summarizeInto(day.summary, event)
    day.events.push(event)
  }
  return {
    weekStart,
    weekEnd,
    currentWeek,
    previousWeek: weekStart - WEEK_MS,
    nextWeek: weekStart + WEEK_MS,
    summary,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    omitted,
  }
}
