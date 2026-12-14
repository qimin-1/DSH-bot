/**
 * Keep the poll window bounded across all three retained JSONL generations.
 * History, export, search and startup share an index of complete records.
 * The index contains byte ranges, so a caller may edit a returned record
 * without changing a later read. No index files or additional copies on disk.
 */
import fs from 'node:fs'

const TAIL_BYTES = 512 * 1024
export const EVENTS_MAX_BYTES = 5 * 1024 * 1024
const generations = (file) => [file + '.2', file + '.1', file]

export function clampLimit(value, fallback = 50) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(200, Math.max(1, Math.floor(n)))
}

function parse(line) {
  let rec
  try { rec = JSON.parse(line) } catch { return null }
  return rec && typeof rec === 'object' && !Array.isArray(rec) ? rec : null
}

export function tailEvents(file, room, limit = 50, maxBytes = TAIL_BYTES) {
  return readTail(file, room, limit, maxBytes).items
}

/**
 * One combined byte budget, newest file first. Read one look-behind byte
 * per file so a window starting exactly after LF keeps its first full row.
 * A bounded or unavailable window is never reported as a complete history.
 */
export function readTail(file, room, limit = 50, maxBytes = TAIL_BYTES) {
  let remaining = Math.max(1, Math.floor(Number(maxBytes) || TAIL_BYTES))
  const want = clampLimit(limit)
  const picked = []
  let truncated = false
  for (const f of generations(file).reverse()) {
    let fd
    try {
      fd = fs.openSync(f, 'r')
      const size = fs.fstatSync(fd).size
      if (!size) continue
      if (!remaining) { truncated = true; break }
      const start = Math.max(0, size - remaining)
      const position = Math.max(0, start - 1)
      const buffer = Buffer.alloc(size - position)
      const count = fs.readSync(fd, buffer, 0, buffer.length, position)
      remaining -= size - start
      if (start > 0 || count < buffer.length) truncated = true
      const data = buffer.subarray(0, count)
      const nl = start > 0 ? data.indexOf(10) : -1
      if (start > 0 && nl < 0) break
      const lines = data.toString('utf8', nl + 1).split('\n')
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i]) continue
        const rec = parse(lines[i])
        if (!rec || (room && rec.room !== room)) continue
        // A new room may reuse a retired room's slug. Its chat starts after
        // the most recent removal, even when that boundary is in an archive.
        if (room && rec.kind === 'room-removed') return { items: picked.reverse(), truncated: false }
        if (picked.length === want) return { items: picked.reverse(), truncated: true }
        picked.push(rec)
      }
    } catch (e) {
      if (e.code !== 'ENOENT') truncated = true
    } finally {
      if (fd !== undefined) fs.closeSync(fd)
    }
  }
  return { items: picked.reverse(), truncated }
}

// One active deployment plus its two archives. The bounded cache also makes
// paging through hundreds of pages linear instead of re-parsing 15 MiB per click.
const cache = new Map()
function indexFor(file) {
  let stat
  try { stat = fs.statSync(file) } catch (e) {
    cache.delete(file)
    if (e.code === 'ENOENT') return null
    throw e
  }
  const stamp = [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':')
  const found = cache.get(file)
  if (found && found.stamp === stamp) return found
  const bytes = fs.readFileSync(file)
  // Most updates are appends. Reuse the parsed spans only after verifying
  // the entire old prefix, so external rewrites cannot contaminate the index.
  const append = found && bytes.length > found.bytes.length && found.bytes.at(-1) === 10
    && bytes.subarray(0, found.bytes.length).equals(found.bytes)
  const rows = append ? found.rows : []
  const rooms = append ? found.rooms : new Map()
  const retired = append ? found.retired : new Set()
  let maxSeq = append ? found.maxSeq : 0
  let from = append ? found.bytes.length : 0
  while (from < bytes.length) {
    const nl = bytes.indexOf(10, from)
    const end = nl < 0 ? bytes.length : nl
    const rec = end > from && parse(bytes.toString('utf8', from, end))
    if (rec) {
      const span = [from, end]
      rows.push(span)
      if (rec.kind === 'room-removed') {
        retired.add(rec.room)
        rooms.delete(rec.room)
      } else {
        if (!rooms.has(rec.room)) rooms.set(rec.room, [])
        rooms.get(rec.room).push(span)
      }
      if (Number.isSafeInteger(rec.seq) && rec.seq > maxSeq) maxSeq = rec.seq
    }
    from = end + 1
  }
  const entry = { stamp, bytes, rows, rooms, retired, maxSeq }
  cache.delete(file)
  // Do not pin an oversized externally supplied file in memory.
  if (bytes.length <= EVENTS_MAX_BYTES + TAIL_BYTES) {
    cache.set(file, entry)
    while (cache.size > 3) cache.delete(cache.keys().next().value)
  }
  return entry
}

/**
 * Ignore nested tool sequence numbers and malformed fragments. Separate an
 * unterminated final record (even a partial write) from the first new append
 * without truncating any original bytes. Never replay a chat or tool call.
 */
export function recoverEventSequence(file) {
  let seq = 0
  for (const f of generations(file)) {
    const index = indexFor(f)
    if (!index) continue
    seq = Math.max(seq, index.maxSeq)
    if (f === file && index.bytes.length && index.bytes.at(-1) !== 10) {
      fs.appendFileSync(file, '\n')
      cache.delete(file)
    }
  }
  return seq
}

function windows(file, room, includePrevious) {
  const out = []
  for (const f of includePrevious ? generations(file) : [file]) {
    const index = indexFor(f)
    if (!index) continue
    if (room && index.retired.has(room)) out.length = 0
    const rows = room ? index.rooms.get(room) : index.rows
    if (rows && rows.length) out.push({ bytes: index.bytes, rows })
  }
  return out
}

function sliceWindows(parts, start, end) {
  const out = []
  let base = 0
  for (const { bytes, rows } of parts) {
    if (base >= end) break
    const stop = Math.min(rows.length, end - base)
    for (let i = Math.max(0, start - base); i < stop; i++) {
      const [a, b] = rows[i]
      out.push(JSON.parse(bytes.toString('utf8', a, b)))
    }
    base += rows.length
  }
  return out
}

export function allEvents(file, room = '', includePrevious = false) {
  return sliceWindows(windows(file, room, includePrevious), 0, Infinity)
}

export function clampOffset(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.min(1000000, Math.floor(n))
}

/** An exclusive cursor counts matching records across all retained files. */
export function pageEvents(file, room, limit = 50, offset = 0, before = null) {
  const parts = windows(file, room, true)
  const total = parts.reduce((sum, p) => sum + p.rows.length, 0)
  const end = before != null
    ? Math.min(total, clampOffset(before))
    : Math.max(0, total - clampOffset(offset))
  const start = Math.max(0, end - clampLimit(limit))
  return { items: sliceWindows(parts, start, end), total, hasMore: start > 0, start, end }
}

/**
 * Rename atomically onto the old generation. If .1 cannot be moved, stop
 * instead of erasing .2 first and then overwriting the only remaining backup.
 */
export function rotateIfLarge(file, maxBytes = EVENTS_MAX_BYTES) {
  try {
    if (fs.statSync(file).size < maxBytes) return false
    try { fs.renameSync(file + '.1', file + '.2') } catch (e) {
      if (e.code !== 'ENOENT') return false
    }
    fs.renameSync(file, file + '.1')
    for (const f of generations(file)) cache.delete(f)
    return true
  } catch { return false }
}
