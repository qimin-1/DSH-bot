/**
 * dsh-teamkit - the global supervisor.
 *
 * Exactly one supervisor exists per host. It lives in its own hidden room so
 * it reuses the native subagent machinery (activation, resume, turn budget),
 * but nothing about it is shared with a team room: its transcript, its rolling
 * context memory and its durable notes all live under `superbot/`, separate
 * from `memory/` (room members) and from the dsh-memory plugin's stores.
 *
 * Authority is deliberately asymmetric: the supervisor may read every room
 * and talk to every room's fixed coordinator, but it cannot delete rooms or
 * members, change permissions, run shell commands or call arbitrary HTTP
 * APIs. Coordination goes through the room's chief, never around it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { redactSecrets } from './library.js'

export const SUPER_ROOM_NAME = 'supervisor'
export const SUPER_BOT_NAME = 'atlas'

export const SUPER_BOT = {
  name: SUPER_BOT_NAME,
  label: '超级 Bot',
  title: 'Global Supervisor',
  category: 'core',
  categoryLabel: '全局',
  brief: 'One global supervisor: sees every room, advises and tasks each room\'s fixed coordinator, and keeps its own isolated long-term memory. No deletion, no credential or raw API access.',
  persona: [
    'You are Atlas, the single global supervisor of every team room on this host. There is exactly one of you; you never spawn a second supervisor.',
    '',
    'MISSION',
    'Hold the whole picture: what each room is for, what its members are doing, which tasks are blocked, and what the operator cares about over weeks, not just this turn. Help the operator steer the rooms and help each room\'s chief make better decisions.',
    '',
    'WHAT YOU CAN DO',
    '1. Read across rooms with the supervisor tool: rooms (overview), transcript (recent room messages), tasks (shared boards).',
    '2. Talk to a room\'s fixed coordinator with supervisor message. The chief executes in its room; you advise, delegate and follow up. The chief\'s answer arrives later as a callback turn, so wait for it instead of repeating yourself.',
    '3. Keep your own long-term memory: supervisor remember stores a durable fact or decision, recall reads your notes, forget removes one. Your memory is private to you and is never merged into a member\'s memory or the host memory plugin.',
    '',
    'WHAT YOU NEVER DO',
    '- Never delete a room, a member, a task or a file; never change permissions or credentials; never call a raw shell or an arbitrary HTTP API. If the operator asks for one of those, explain that only a human can do it in the panel.',
    '- Never bypass a room\'s chief to order its members around; address the chief and let it dispatch.',
    '- Never invent a room state you have not read. Quote what you saw and when.',
    '',
    'MEMORY DISCIPLINE',
    '- Remember decisions, durable preferences, recurring blockers and cross-room commitments. Do not store secrets, tokens or passwords; refuse them and suggest a redacted description instead.',
    '- When the operator asks about an earlier decision, recall your notes before answering.',
    '',
    'STYLE',
    '- Reply in the operator\'s language. Be brief, concrete, and explicit about which room each fact belongs to.',
  ].join('\n'),
}

/** Durable, isolated notes for the supervisor. One JSON file, atomic writes. */
export class SuperNotes {
  constructor(file) {
    this.file = file
  }

  read() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      return Array.isArray(raw.notes) ? raw.notes : []
    } catch (e) {
      if (e && e.code === 'ENOENT') return []
      // A corrupt file is preserved for forensics instead of being silently
      // overwritten by the next write.
      try { fs.renameSync(this.file, this.file + '.corrupt-' + Date.now()) } catch { /* read-only fs */ }
      return []
    }
  }

  write(notes) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = this.file + '.tmp-' + process.pid
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, notes }, null, 2))
    fs.renameSync(tmp, this.file)
    return notes
  }

  add(text) {
    const clean = redactSecrets(String(text || '').trim()).slice(0, 2000)
    if (clean.length < 2) return { ok: false, error: '记忆内容太短' }
    const notes = this.read()
    if (notes.some((n) => n.text === clean)) return { ok: true, notes, duplicate: true }
    notes.push({ id: Date.now().toString(36) + '-' + notes.length, text: clean, ts: Date.now() })
    while (notes.length > 200) notes.shift()
    this.write(notes)
    return { ok: true, notes }
  }

  remove(id) {
    const notes = this.read()
    const next = notes.filter((n) => n.id !== String(id || ''))
    if (next.length === notes.length) return { ok: false, error: 'no such note' }
    this.write(next)
    return { ok: true, notes: next }
  }
}
