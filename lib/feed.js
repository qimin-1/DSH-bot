/**
 * NDJSON event feed reader. The panel shows the same records the orchestrator
 * consumes, so a delivery that happened yesterday is still visible today.
 *
 * Reads are bounded to the tail of the file (a plugin event log can grow for
 * months), and malformed or partial lines are skipped rather than failing the
 * whole feed. An append that crosses the 5 MiB cap rotates to `events.jsonl.1`
 * so the file the panel reads stays small without losing the previous
 * generation.
 */
import fs from 'node:fs'

/** Default tail window for one feed read. */
const TAIL_BYTES = 512 * 1024

/** Rotation threshold for the append side. */
export const EVENTS_MAX_BYTES = 5 * 1024 * 1024

/** Clamp a requested limit into a safe range. The default page and the hard
 *  max mirror the peer (OpenMausBot DEFAULT_PAGE=50, MESSAGE_PAGE_MAX=200). */
export function clampLimit(value, fallback = 50) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(200, Math.max(1, Math.floor(n)))
}

/**
 * Read the last `limit` events for one room, oldest first.
 * An empty room means every room is included.
 */
export function tailEvents(file, room, limit = 50, maxBytes = TAIL_BYTES) {
  return readTail(file, room, limit, maxBytes).items
}

/**
 * Same read as `tailEvents`, but also reports whether the window was short.
 *
 * A caller that classifies a room from this window must know when the window
 * does not contain the whole recent history: the read is bounded by both a
 * record count and a byte window, and with large events the bytes bind first.
 * Without the flag, "no failure in the window" silently means "no failure in
 * the part of the window that fit".
 */
export function readTail(file, room, limit = 50, maxBytes = TAIL_BYTES) {
  let fd
  let raw = ''
  let start = 0
  try {
    fd = fs.openSync(file, 'r')
    const size = fs.fstatSync(fd).size
    const window = Math.max(1, Math.min(Number(maxBytes) || TAIL_BYTES, size))
    start = Math.max(0, size - window)
    const buf = Buffer.alloc(window)
    fs.readSync(fd, buf, 0, window, start)
    raw = buf.toString('utf8')
    // A mid-line window starts with the tail of an older record; drop it.
    if (start > 0) {
      const nl = raw.indexOf('\n')
      raw = nl >= 0 ? raw.slice(nl + 1) : ''
    }
  } catch {
    return { items: [], truncated: false }
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd) } catch { /* closed */ } }
  }
  const want = clampLimit(limit)
  const lines = raw.split('\n')
  const picked = []
  let hitLimit = false
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim()
    if (!line) continue
    let rec
    try { rec = JSON.parse(line) } catch { continue }
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue
    if (room && rec.room !== room) continue
    if (picked.length >= want) { hitLimit = true; break }
    picked.push(rec)
  }
  return { items: picked.reverse(), truncated: start > 0 || hitLimit }
}

/**
 * Read every readable record of the current log file. The append side rotates
 * at 5 MiB, so this is bounded in practice; malformed lines are skipped the
 * same way as the poll path. Used by history pages (current file) and export
 * (`includePrevious` adds the rotated `.1` generation, oldest first).
 */
export function allEvents(file, room = '', includePrevious = false) {
  const files = includePrevious ? [file + '.2', file + '.1', file] : [file]
  const out = []
  for (const f of files) {
    let raw = ''
    try { raw = fs.readFileSync(f, 'utf8') } catch { continue }
    for (const line of raw.split('\n')) {
      const t = line.trim()
      if (!t) continue
      let rec
      try { rec = JSON.parse(t) } catch { continue }
      if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue
      if (room && rec.room !== room) continue
      out.push(rec)
    }
  }
  return out
}

/** Clamp a history offset; invalid values start at the newest page. */
export function clampOffset(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.min(1000000, Math.floor(n))
}

/**
 * Page the transcript backwards. `offset` counts matching events from the
 * newest end; `before` is an absolute index (exclusive) for callers that keep
 * a cursor, so new appends cannot shift a page and open a gap. Returns the
 * slice plus its `start` index for the next older request.
 */
export function pageEvents(file, room, limit = 50, offset = 0, before = null) {
  const all = allEvents(file, room)
  const want = clampLimit(limit)
  const end = before != null
    ? Math.min(all.length, clampOffset(before))
    : Math.max(0, all.length - clampOffset(offset))
  const start = Math.max(0, end - want)
  const items = all.slice(start, end)
  return { items, total: all.length, hasMore: start > 0, start, end }
}

/**
 * Rotate the log once it passes the cap. Two previous generations are kept and
 * the oldest is dropped last, so a room that logs more than the cap between two
 * operator visits still has its transcript when export, search and metrics read
 * it. Rotation is a data loss event: the caller is told when one happened.
 */
export function rotateIfLarge(file, maxBytes = EVENTS_MAX_BYTES) {
  let size = 0
  try { size = fs.statSync(file).size } catch { return false }
  if (size < maxBytes) return false
  try {
    const prev2 = file + '.2'
    const prev1 = file + '.1'
    try { fs.unlinkSync(prev2) } catch { /* fewer than two generations yet */ }
    try { fs.renameSync(prev1, prev2) } catch { /* first rotation */ }
    fs.renameSync(file, prev1)
    return true
  } catch {
    return false
  }
}