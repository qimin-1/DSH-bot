/**
 * Silent one-way notes between agents.
 *
 * A note is context, not a message: it never starts a turn, never wakes the
 * target and expects no reply. Unread notes are injected once into the target
 * bot's next prompt and marked read after that prompt is accepted, so a failed
 * send keeps them for the next attempt instead of losing them.
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { redactSecrets } from './library.js'

const MAX_NOTES = 300
const MAX_TEXT = 2000

function clean(value, cap = MAX_TEXT) {
  return redactSecrets(String(value == null ? '' : value)).replace(/\r\n/g, '\n').trim().slice(0, cap)
}

export class BotNotes {
  constructor(file) {
    this.file = file
  }

  #read() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      return Array.isArray(raw.notes) ? raw.notes.filter((n) => n && typeof n === 'object') : []
    } catch (e) {
      if (e && e.code === 'ENOENT') return []
      try { fs.renameSync(this.file, this.file + '.corrupt-' + Date.now()) } catch { /* read-only fs */ }
      return []
    }
  }

  #write(notes) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = this.file + '.tmp-' + process.pid
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, notes }, null, 2))
    fs.renameSync(tmp, this.file)
    return notes
  }

  add({ room, bot, text, from = '' } = {}) {
    const body = clean(text)
    const targetRoom = String(room || '').slice(0, 80)
    const targetBot = String(bot || '').slice(0, 64)
    if (!targetRoom || !targetBot) return { ok: false, error: '便签需要 room 和 bot' }
    if (body.length < 2) return { ok: false, error: '便签内容太短' }
    const notes = this.#read()
    const note = {
      id: 'note-' + randomUUID(),
      room: targetRoom,
      bot: targetBot,
      text: body,
      from: clean(from, 64),
      createdAt: Date.now(),
      readAt: 0,
    }
    notes.push(note)
    while (notes.length > MAX_NOTES) {
      const oldestRead = notes.findIndex((n) => Number(n.readAt) > 0)
      if (oldestRead < 0) break
      notes.splice(oldestRead, 1)
    }
    this.#write(notes)
    return { ok: true, note }
  }

  /** Unread notes for one bot, oldest first; does not mark them read. */
  unread(room, bot) {
    const targetRoom = String(room || '')
    const targetBot = String(bot || '')
    return this.#read()
      .filter((n) => n.room === targetRoom && n.bot === targetBot && !Number(n.readAt))
      .sort((a, b) => Number(a.createdAt) - Number(b.createdAt))
  }

  /** Mark delivered notes read. Ids that no longer exist are ignored. */
  markRead(ids) {
    const wanted = new Set((Array.isArray(ids) ? ids : []).map(String))
    if (!wanted.size) return { ok: true, changed: 0 }
    const notes = this.#read()
    let changed = 0
    const now = Date.now()
    for (const note of notes) {
      if (!wanted.has(note.id) || Number(note.readAt)) continue
      note.readAt = now
      changed += 1
    }
    if (changed) this.#write(notes)
    return { ok: true, changed }
  }

  list({ room = '', bot = '', limit = 50 } = {}) {
    return this.#read()
      .filter((n) => (!room || n.room === room) && (!bot || n.bot === bot))
      .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
      .slice(0, Math.max(1, Math.min(200, Number(limit) || 50)))
  }

  /** Drop every silent note addressed to a room that no longer exists. */
  removeRoom(room) {
    const name = String(room || '')
    if (!name) return { ok: true, removed: 0 }
    const notes = this.#read()
    const kept = notes.filter((n) => n.room !== name)
    const removed = notes.length - kept.length
    if (removed) this.#write(kept)
    return { ok: true, removed }
  }
}