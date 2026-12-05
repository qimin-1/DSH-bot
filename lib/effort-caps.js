/**
 * Learned reasoning-effort capabilities per provider/model.
 *
 * DSH model metadata is the first source, but an adapter may advertise the
 * generic `off/minimal/low/medium/high/max` ids while the upstream rejects one
 * of them (DeepSeek V4.1 rejects `medium`). The only authoritative answer is the
 * provider's own error text. When a turn fails for that reason we parse the
 * allowed ids, persist them here, and the next attempt uses the nearest allowed
 * tier. This is runtime learning, not a hardcoded model-family table: a model
 * that later accepts `medium` again is re-learned from its next successful
 * metadata/evidence instead of being permanently pinned.
 */
import fs from 'node:fs'
import path from 'node:path'
import { EFFORT_ORDER } from './run-config.js'

const MAX_ENTRIES = 200
/** Re-probe a route after a month; a provider may change what it accepts. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

function ordered(list) {
  const seen = new Set((Array.isArray(list) ? list : []).map((x) => String(x || '').toLowerCase()))
  return EFFORT_ORDER.filter((id) => seen.has(id))
}

/**
 * Read the permitted tiers out of a provider rejection. Two or more tier words
 * are required so a prose sentence that merely mentions "high" cannot narrow a
 * model's capabilities by accident.
 */
export function parseAllowedEfforts(message) {
  const s = String(message || '')
  if (!/reasoning[_ ]effort/i.test(s)) return []
  const at = s.search(/reasoning[_ ]effort/i)
  const window = s.slice(at, at + 400)
  const found = []
  for (const match of window.matchAll(/\b(off|minimal|low|medium|high|xhigh|max)\b/gi)) {
    const id = match[1].toLowerCase()
    if (!found.includes(id)) found.push(id)
  }
  return found.length >= 2 ? ordered(found) : []
}

function keyOf(provider, model) {
  return String(provider || '').trim() + '/' + String(model || '').trim()
}

export class EffortCaps {
  constructor(file) {
    this.file = file
    this.entries = this.#read()
  }

  #read() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      const entries = raw && typeof raw.entries === 'object' && !Array.isArray(raw.entries)
        ? raw.entries
        : {}
      const clean = {}
      for (const [key, value] of Object.entries(entries)) {
        const efforts = ordered(value && value.efforts)
        if (!efforts.length) continue
        clean[key] = {
          efforts,
          source: String((value && value.source) || 'error').slice(0, 32),
          at: Number(value && value.at) || 0,
        }
      }
      return clean
    } catch (e) {
      if (e && e.code === 'ENOENT') return {}
      // Preserve a corrupt cache for inspection; the next write replaces it.
      try { fs.renameSync(this.file, this.file + '.corrupt-' + Date.now()) } catch { /* read-only fs */ }
      return {}
    }
  }

  #persist() {
    const keys = Object.keys(this.entries)
    while (keys.length > MAX_ENTRIES) {
      const oldest = keys.sort((a, b) => (this.entries[a].at || 0) - (this.entries[b].at || 0))[0]
      delete this.entries[oldest]
      keys.splice(keys.indexOf(oldest), 1)
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = this.file + '.tmp-' + process.pid
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, entries: this.entries }, null, 2))
    fs.renameSync(tmp, this.file)
  }

  get(provider, model) {
    const key = keyOf(provider, model)
    const entry = this.entries[key]
    if (!entry || !entry.efforts.length) return null
    if (entry.at && Date.now() - entry.at > MAX_AGE_MS) {
      delete this.entries[key]
      return null
    }
    return entry
  }

  set(provider, model, efforts, source = 'error') {
    const orderedEfforts = ordered(efforts)
    if (!orderedEfforts.length) return null
    const key = keyOf(provider, model)
    const entry = { efforts: orderedEfforts, source, at: Date.now() }
    this.entries[key] = entry
    try { this.#persist() } catch { /* the in-memory value still applies this turn */ }
    return entry
  }

  /**
   * Parse one provider rejection and persist the result. Returns the entry plus
   * whether the allowed set changed from what this host knew before.
   */
  learn(provider, model, message) {
    const efforts = parseAllowedEfforts(message)
    if (!efforts.length) return null
    const previous = this.get(provider, model)
    const entry = this.set(provider, model, efforts, 'error')
    return {
      ...entry,
      changed: !previous || previous.efforts.join(',') !== efforts.join(','),
      previous: previous ? previous.efforts : [],
    }
  }
}