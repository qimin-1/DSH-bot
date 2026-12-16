/**
 * Operator preferences that must survive switching between the LAN address and
 * the public hostname. localStorage is scoped to an origin, so a phone that
 * opens the panel through a different URL silently "loses" 减少动效/回复通知.
 * This file is the shared store: one JSON document per installation, replaced
 * atomically so a crash cannot truncate it.
 */
import fs from 'node:fs'
import path from 'node:path'

const BOOLEAN_KEYS = new Set(['reduceMotion', 'notifyOn'])
// sendKey: 'enter' sends on Enter (Shift+Enter newline) — the historical
// behaviour; 'mod' sends on Ctrl/Cmd+Enter (Enter newline). The composer hint
// is generated from this value so the label can never contradict the key.
const ENUM_KEYS = { density: ['cozy', 'compact'], timeMode: ['rel', 'abs'], sendKey: ['enter', 'mod'] }
const MODEL_TOKEN_MAX = 128

export function normalizePrefs(input) {
  const out = {}
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  for (const key of BOOLEAN_KEYS) if (typeof src[key] === 'boolean') out[key] = src[key]
  for (const [key, values] of Object.entries(ENUM_KEYS)) {
    if (values.includes(src[key])) out[key] = src[key]
  }
  if (Array.isArray(src.favRooms)) {
    out.favRooms = src.favRooms.filter((x) => typeof x === 'string' && x.trim()).slice(0, 200)
  }
  // Global model defaults are one durable route for every bot that does not
  // pin its own provider/model. Empty strings explicitly clear the default.
  if (typeof src.defaultProvider === 'string') out.defaultProvider = src.defaultProvider.trim().slice(0, MODEL_TOKEN_MAX)
  if (typeof src.defaultModel === 'string') out.defaultModel = src.defaultModel.trim().slice(0, MODEL_TOKEN_MAX)
  // One shared working tree for every bot. Empty means each room keeps its
  // own data directory. The route layer validates that a non-empty value is an
  // existing absolute directory before it reaches here.
  if (typeof src.workspaceDir === 'string') out.workspaceDir = src.workspaceDir.trim().slice(0, 500)
  return out
}

export class PrefsStore {
  constructor(file) {
    this.file = file
    this.cache = null
  }

  read() {
    if (this.cache) return this.cache
    let parsed = {}
    try {
      parsed = normalizePrefs(JSON.parse(fs.readFileSync(this.file, 'utf8')))
    } catch (err) {
      // A corrupt file must not be rewritten from an empty state: keep it aside
      // so the operator can recover their preferences by hand.
      if (err && err.code !== 'ENOENT') {
        try { fs.renameSync(this.file, this.file + '.corrupt-' + Date.now()) } catch { /* best effort */ }
      }
      parsed = {}
    }
    this.cache = parsed
    return parsed
  }

  write(patch) {
    const next = { ...this.read(), ...normalizePrefs(patch) }
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = this.file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2))
    fs.renameSync(tmp, this.file)
    this.cache = next
    return next
  }
}
