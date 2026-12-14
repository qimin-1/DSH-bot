/** Shared durability primitives for Bot's local JSON files. */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

// A same-size replacement within one mtime tick is still a new document.
export function fileStamp(file) {
  const st = fs.statSync(file, { bigint: true, throwIfNoEntry: false })
  if (!st) return null
  if (!st.isFile()) throw new Error(path.basename(file) + ' 不是普通文件，已停止写入')
  return [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(':')
}

function corruptPath(file) {
  return file + '.corrupt-' + Date.now() + '-' + randomUUID()
}

function checkStamp(file, expected) {
  if (expected !== undefined && fileStamp(file) !== expected) {
    throw new Error(path.basename(file) + ' 已被其他进程更新，请刷新后重试')
  }
}

/** Never treat a permission error or transient I/O failure as empty JSON. */
export function readJsonOrQuarantine(file, normalize, empty) {
  const stamp = fileStamp(file)
  if (stamp === null) return empty()
  const source = fs.readFileSync(file, 'utf8')
  try { return normalize(JSON.parse(source)) } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    checkStamp(file, stamp)
    fs.renameSync(file, corruptPath(file))
    return empty()
  }
}

export function validateRows(rows, label, predicate = () => true) {
  if (!Array.isArray(rows) || rows.some((row) =>
    !row || typeof row !== 'object' || Array.isArray(row) || !predicate(row))) {
    throw new SyntaxError(label + ' 格式异常')
  }
  return rows
}

/** An external edit or old snapshot can leave a missing or stale counter. */
export function nextRecordId(rows, counter) {
  let next = Number.isSafeInteger(counter) && counter > 0 ? counter : 1
  for (const row of rows) {
    const id = Number(row.id)
    if (Number.isSafeInteger(id) && id >= next) next = id + 1
  }
  if (!Number.isSafeInteger(next)) throw new RangeError('记录编号已超出安全范围')
  return next
}

/** Commit via an exclusively created file on the same filesystem. */
export function writeJsonAtomic(file, value, expected, preserveInvalid = false) {
  const dir = path.dirname(file)
  const source = JSON.stringify(value, null, 2)
  fs.mkdirSync(dir, { recursive: true })
  const tmp = file + '.tmp-' + randomUUID()
  const fd = fs.openSync(tmp, 'wx', 0o600)
  let committed = false
  try {
    try {
      fs.writeFileSync(fd, source, 'utf8')
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    checkStamp(file, expected)
    if (preserveInvalid) fs.copyFileSync(file, corruptPath(file), fs.constants.COPYFILE_EXCL)
    fs.renameSync(tmp, file)
    committed = true
    // Directory fsync makes the rename durable on POSIX. A filesystem that
    // does not support it must not make a completed commit look uncommitted.
    if (process.platform !== 'win32') {
      try {
        const directory = fs.openSync(dir, 'r')
        try { fs.fsyncSync(directory) } finally { fs.closeSync(directory) }
      } catch { /* some networked/virtual filesystems do not support this */ }
    }
    return source
  } finally {
    if (!committed) {
      try { fs.unlinkSync(tmp) } catch { /* retain the original write error */ }
    }
  }
}

/**
 * RoomStore and LibraryStore expose live objects to the host. Keep a rollback
 * image of their last committed document so an unsuccessful write cannot
 * silently reappear in the next successful edit.
 */
export class JsonSnapshot {
  constructor(file, normalize, empty) {
    this.file = file
    this.normalize = normalize
    this.empty = empty
    this.stamp = undefined
    this.source = null
    this.invalid = false
    this.state = empty()
    this.refresh()
  }

  refresh() {
    const stamp = fileStamp(this.file)
    if (stamp === this.stamp) return this.state
    if (stamp === null) {
      this.stamp = null
      this.invalid = false
      return this.state
    }
    const source = fs.readFileSync(this.file, 'utf8')
    try {
      this.state = this.normalize(JSON.parse(source))
      this.source = source
      this.invalid = false
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
      if (this.stamp === undefined) {
        checkStamp(this.file, stamp)
        fs.renameSync(this.file, corruptPath(this.file))
        this.stamp = null
        return this.state
      }
      // Do not relocate a live editor's half-written file. If a later write
      // repairs it, first retain the original bytes next to the good version.
      this.invalid = true
    }
    this.stamp = stamp
    return this.state
  }

  commit() {
    try {
      this.source = writeJsonAtomic(this.file, this.state, this.stamp, this.invalid)
    } catch (error) {
      this.state = this.source === null ? this.empty() : this.normalize(JSON.parse(this.source))
      throw error
    }
    this.invalid = false
    this.stamp = fileStamp(this.file)
  }
}
