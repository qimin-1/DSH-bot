/**
 * Per-bot artifact attribution inside a workspace.
 *
 * A bot can create files through any tool (bash, write tools, save-artifact),
 * so the host cannot rely on one tool call to learn what it produced. Each
 * turn snapshots the workspace's small metadata map at start and diffs it at
 * settle; files whose size/mtime changed belong to that turn. The scan is
 * bounded (depth/files) because an operator may point a workspace at a large
 * directory tree.
 */
import fs from 'node:fs'
import path from 'node:path'

export const ARTIFACT_LIMIT = 100
const SCAN_MAX_FILES = 1600
const SCAN_MAX_DEPTH = 5
const SKIP_DIRS = new Set(['node_modules', '__pycache__', '.git', '.hg', '.svn'])
const CLOCK_SLACK_MS = 1500

export function artifactExt(rel) {
  const ext = path.extname(String(rel || '')).toLowerCase().replace(/^\./, '')
  return ext.slice(0, 12)
}

function cleanRelative(value) {
  const raw = String(value || '').replace(/\\/g, '/').trim()
  if (!raw) return ''
  const out = []
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') return ''
    out.push(part)
  }
  const rel = out.join('/')
  return rel.length <= 500 ? rel : ''
}

export function normalizeArtifactEntry(raw) {
  if (!raw || typeof raw !== 'object') return null
  const rel = cleanRelative(raw.path)
  if (!rel) return null
  const rootRaw = typeof raw.root === 'string' ? raw.root.trim() : ''
  const root = rootRaw && path.isAbsolute(rootRaw) ? path.resolve(rootRaw) : ''
  const size = Math.max(0, Math.round(Number(raw.size) || 0))
  const mtime = Number.isFinite(Number(raw.mtime)) ? Number(raw.mtime) : 0
  const updatedAtRaw = Number(raw.updatedAt)
  const firstAtRaw = Number(raw.firstAt)
  const updatedAt = Number.isFinite(updatedAtRaw) && updatedAtRaw > 0 ? Math.round(updatedAtRaw) : Math.round(mtime) || 0
  const firstAt = Number.isFinite(firstAtRaw) && firstAtRaw > 0 ? Math.round(firstAtRaw) : updatedAt
  return {
    path: rel,
    root,
    size,
    mtime: Math.round(mtime),
    ext: artifactExt(rel),
    firstAt: firstAt || updatedAt,
    updatedAt: updatedAt || firstAt,
  }
}

export function normalizeArtifacts(raw) {
  const map = new Map()
  for (const item of Array.isArray(raw) ? raw : []) {
    const e = normalizeArtifactEntry(item)
    if (!e) continue
    // A workspace switch may legitimately produce the same relative path in a
    // new root. Those are two different deliverables: keep both records so
    // the older file remains addressable by its recorded root.
    const key = artifactKey(e)
    const old = map.get(key)
    if (!old || (Number(e.updatedAt) || 0) >= (Number(old.updatedAt) || 0)) map.set(key, e)
  }
  return [...map.values()]
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
    .slice(0, ARTIFACT_LIMIT)
}

function artifactKey(entry) {
  return String(entry && entry.root || '') + '\0' + String(entry && entry.path || '')
}

export function mergeArtifactRecords(previous, entries, now = Date.now()) {
  const map = new Map(normalizeArtifacts(previous).map((e) => [artifactKey(e), e]))
  let changed = 0
  const touched = []
  for (const raw of Array.isArray(entries) ? entries : []) {
    const e = normalizeArtifactEntry(raw)
    if (!e) continue
    const key = artifactKey(e)
    const old = map.get(key)
    const same = old && old.root === e.root && old.size === e.size && old.mtime === e.mtime
    if (same) continue
    const next = {
      ...e,
      firstAt: old && old.firstAt ? old.firstAt : now,
      updatedAt: now,
    }
    map.set(key, next)
    touched.push(e.path)
    changed += 1
  }
  const artifacts = [...map.values()]
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
    .slice(0, ARTIFACT_LIMIT)
  return { artifacts, changed, touched }
}

/**
 * Metadata snapshot of a workspace, bounded by depth and file count. Inputs
 * uploaded by the operator (`uploads/`) and hidden internals are skipped: they
 * are not bot output and would otherwise be attributed to every turn.
 */
export function snapshotWorkspace(base, { maxFiles = SCAN_MAX_FILES, maxDepth = SCAN_MAX_DEPTH } = {}) {
  const files = new Map()
  let truncated = false
  const root = String(base || '')
  if (!root) return { files, truncated }
  try {
    if (!fs.statSync(root).isDirectory()) return { files, truncated }
  } catch { return { files, truncated } }
  let visited = 0
  const walk = (dir, prefix, depth) => {
    if (depth > maxDepth || truncated) return
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    entries.sort((a, b) => String(a.name).localeCompare(String(b.name)))
    for (const ent of entries) {
      if (truncated) return
      const name = String(ent.name || '')
      if (!name || name.startsWith('.')) continue
      if (ent.isSymbolicLink()) continue
      const full = path.join(dir, name)
      const rel = prefix ? prefix + '/' + name : name
      if (ent.isDirectory()) {
        if (SKIP_DIRS.has(name)) continue
        if (!prefix && name === 'uploads') continue
        walk(full, rel, depth + 1)
        continue
      }
      if (!ent.isFile()) continue
      if (visited >= maxFiles) { truncated = true; return }
      try {
        const st = fs.statSync(full)
        files.set(rel, { size: st.size, mtime: st.mtimeMs })
        visited += 1
      } catch { /* disappeared while scanning */ }
    }
  }
  walk(root, '', 0)
  return { files, truncated }
}

/** Files added or changed since the turn's baseline snapshot. */
export function diffWorkspaceArtifacts(base, baseline, opts = {}) {
  if (!baseline || !(baseline.files instanceof Map)) return []
  const root = path.resolve(String(base || ''))
  const current = snapshotWorkspace(root, opts)
  const out = []
  for (const [rel, meta] of current.files) {
    const old = baseline.files.get(rel)
    if (!old || old.size !== meta.size || Math.abs(Number(old.mtime) - Number(meta.mtime)) > 1) {
      out.push({ path: rel, root, size: meta.size, mtime: meta.mtime, ext: artifactExt(rel) })
    }
  }
  return out
}

/** Fallback when no baseline existed (ACP/CLI turns): recent mtime window. */
export function scanWorkspaceSince(base, sinceMs, opts = {}) {
  const root = path.resolve(String(base || ''))
  const since = Number(sinceMs) || 0
  if (!since) return []
  const current = snapshotWorkspace(root, opts)
  const out = []
  for (const [rel, meta] of current.files) {
    if (Number(meta.mtime) >= since - CLOCK_SLACK_MS) {
      out.push({ path: rel, root, size: meta.size, mtime: meta.mtime, ext: artifactExt(rel) })
    }
  }
  return out
}
