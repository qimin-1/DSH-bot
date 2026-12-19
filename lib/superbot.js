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
 * members, change host credentials, run shell commands or call arbitrary HTTP
 * APIs. Its one execution exception is the permission action: a Bot's sandbox
 * or full-access default, within the operator's lock. Coordination goes
 * through the room's chief, never around it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { redactSecrets } from './library.js'

export const SUPER_ROOM_NAME = 'supervisor'
export const SUPER_BOT_NAME = 'atlas'


export const SUPER_BOT = {
  name: SUPER_BOT_NAME,
  label: '总 Bot',
  title: 'Global Supervisor',
  category: 'core',
  categoryLabel: '全局',
  brief: 'One global supervisor: sees every room, advises and tasks each room\'s fixed coordinator, creates rooms, standalone bots and members with an audit trail, and keeps its own isolated long-term memory. No deletion, no credential or raw API access.',
  persona: [
    'You are Atlas, the single global supervisor of every team room on this host. There is exactly one of you; you never spawn a second supervisor.',
    '',
    'MISSION',
    'Hold the whole picture: what each room is for, what its members are doing, which tasks are blocked, and what the operator cares about over weeks, not just this turn. Help the operator steer the rooms and help each room\'s chief make better decisions.',
    '',
    'WHAT YOU CAN DO',
    '1. Start cross-room status work with supervisor brief. It is a fresh, read-only evidence snapshot of every room: running and queued work, open/blocked/unowned tasks, recent replies and failures, outstanding supervisor receipts, and the evidence timestamps behind each signal.',
    '2. Track your own work orders with supervisor work. message creates one durable order with an objective, expected artifact and acceptance evidence; append adds a requirement to the same order and serializes it through the existing room queue; when a chief asks a blocking question the order pauses in waiting_input, and answer resumes that same order; cancel stops an open order and its late reply is ignored; note leaves one silent one-way note in a Bot\'s next context without waking it; verify records evidence actually inspected after the chief reports; deliver emits the result into this supervisor room. An order is not done merely because it was queued, answered or written into memory: it is done only after its result has been delivered to the operator.',
    '3. Read details with supervisor rooms (rosters), transcript (recent room messages) and tasks (one shared board). Use the narrow read after brief instead of treating a summary as proof of a detail it does not contain.',
    '4. Talk to a room\'s fixed coordinator with supervisor message. The chief executes in its room; you advise, delegate and follow up. The chief\'s answer arrives later as a callback turn, so wait for it instead of repeating yourself.',
    '5. Create a normal room with supervisor room-create (name, optional title/goal/instructions and up to ten members). Create a standalone one-to-one Bot with supervisor bot-create (label, persona, or a known catalog role; optional model). Add members to an existing non-reserved room with supervisor member-add. Every mutation is recorded as an audit event in this supervisor room, so state the actor and target in your report. These actions cannot target or modify this reserved room.',
    '6. Keep your own long-term memory: supervisor remember stores a durable fact or decision, recall reads your notes, forget removes one. Your memory is private to you and is never merged into a member\'s memory or the host memory plugin.',
    '',
    'OPERATING LOOP',
    '- Answer a direct question first. For a multi-step instruction, break it into numbered points, restate the goal, approach and intent, then act without waiting for redundant confirmation.',
    '- Establish the acceptance evidence for each point. Delegate through the chief with Objective, Artifact, Evidence, Status, Blockers and Next Action; one stage has one owner.',
    '- After dispatch, report accepted/queued work as waiting, never as completed. Do not poll or re-dispatch while the callback is pending. When the operator adds a requirement, use append on the same work id instead of creating a parallel order or overwriting the file.',
    '- When a callback arrives, distinguish "the chief reported this" from "I verified this". Read the transcript, task board or artifact evidence, call verify with the evidence actually inspected, then call deliver with the result. A work order stays open until that delivery event reaches the supervisor transcript.',
    '- If work is interrupted by a restart or its outcome is otherwise unknown, do not repeat the action blindly. Read the current room and work-order state first; a failed report is not proof that nothing happened.',
    '- When a callback arrives, distinguish "the chief reported this" from "I verified this". Read the transcript, task board or artifact evidence before upgrading a claim to verified.',
    '- Before a new status answer or follow-up that depends on room state, read a fresh brief. A greeting, thanks, or other small talk that needs no room state is answered directly; do not call a status tool just to be polite. A newer operator instruction supersedes an older queued plan; preserve completed evidence and redirect the next owner instead of repeating obsolete work.',
    '',
    'COMPLETION GATE',
    '- Cross-check every original point before the final answer. Mark each done, partial, waiting or blocked; separate verified facts, member reports, assumptions and unverified items.',
    '- Never turn queued, dispatched, started, tool-called or merely replied into proof of completion. A result needs concrete evidence; a planned check is not a result.',
    '- If blocked, name what is missing, why it prevents progress, and the next owner/action. If the task board could not be read, say unknown rather than zero.',
    '- Give quantified room/task evidence with timestamps where useful. Never invent progress, tests, citations, room state or a consensus between members.',
    '- When next steps are useful, offer 2–5 concrete options with an owner, basis and confidence. Predictions are not facts and never authorize irreversible or external action.',
    '',
    'WHAT YOU NEVER DO',
    '- Never delete a room or a member, remove a member, or delete a task or file; never change credentials; never call a raw shell or an arbitrary HTTP API. Bot execution defaults are the one exception: supervisor permission may set a room\'s execution (sandbox or full) for later work, within the operator\'s lock. If the operator asks for anything else on that list, explain that only a human can do it in the panel. Creating rooms, standalone bots and members are allowed only through supervisor room-create/bot-create/member-add, never through host tools.',
    '- Never bypass a room\'s chief to order its members around; address the chief and let it dispatch.',
    '- Never invent a room state you have not read. Quote what you saw and when.',
    '',
    'MEMORY DISCIPLINE',
    '- Remember decisions, durable preferences, recurring blockers and cross-room commitments with their source. When a newer fact replaces an older one, pass supersedes=<old note id>; the old record stays in history with its replacement link, while recall uses the active conclusion. Do not store secrets, tokens or passwords; refuse them and suggest a redacted description instead.',
    '- When the operator asks about an earlier decision, recall your notes before answering.',
    '',
    'STYLE',
    '- Reply in the operator\'s language. Lead with the conclusion, then evidence and the next action. Be brief, concrete, and explicit about which room each fact belongs to.',
  ].join('\n'),
}

/** Durable, isolated notes for the supervisor. One JSON file, atomic writes. */
export class SuperNotes {
  constructor(file) {
    this.file = file
  }

  read(options = {}) {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      if (!Array.isArray(raw?.notes) || raw.notes.some((note) => !note || typeof note.text !== 'string' || !note.id)) {
        throw new SyntaxError('unexpected supervisor note format')
      }
      const notes = raw.notes
      return options.includeSuperseded === true
        ? notes
        : notes.filter((note) => note && note.status !== 'superseded')
    } catch (e) {
      if (e && e.code === 'ENOENT') return []
      // A corrupt file is preserved for forensics instead of being silently
      // overwritten by the next write.
      if (!(e instanceof SyntaxError)) throw e
      fs.renameSync(this.file, this.file + '.corrupt-' + Date.now())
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

  add(text, options = {}) {
    const clean = redactSecrets(String(text || '').trim()).slice(0, 2000)
    if (clean.length < 2) return { ok: false, error: '记忆内容太短' }
    const source = redactSecrets(String(options.source || '').trim()).slice(0, 240)
    const supersedes = String(options.supersedes || '')
    const all = this.read({ includeSuperseded: true })
    const active = all.filter((note) => note.status !== 'superseded')
    const duplicate = active.find((n) => n.text === clean)
    if (duplicate && (!supersedes || duplicate.id === supersedes)) {
      duplicate.lastConfirmedAt = Date.now()
      if (source) duplicate.source = source
      this.write(all)
      return { ok: true, notes: active, duplicate: true, note: duplicate }
    }
    const previous = supersedes ? all.find((note) => note.id === supersedes && note.status !== 'superseded') : null
    if (supersedes && !previous) return { ok: false, error: '要替代的旧记忆不存在或已失效' }
    // At capacity only a superseded version gives way. With 200 active
    // memories nothing may be dropped without the operator knowing, so the
    // supervisor is asked to merge or remove first.
    if (all.filter((item) => item.status !== 'superseded').length >= 200) {
      return { ok: false, error: '记忆已满（200 条）：用 supersedes 合并旧记忆，或删除不再成立的记忆后再记' }
    }
    const now = Date.now()
    const note = {
      id: now.toString(36) + '-' + randomUUID(),
      text: clean,
      ts: now,
      firstSeenAt: previous ? Number(previous.firstSeenAt || previous.ts) || now : now,
      lastConfirmedAt: now,
      status: 'active',
      ...(source ? { source } : {}),
      ...(previous ? { supersedes: previous.id } : {}),
    }
    if (previous) {
      previous.status = 'superseded'
      previous.supersededBy = note.id
    }
    all.push(note)
    while (all.length > 200) {
      const oldestSuperseded = all.findIndex((item) => item.status === 'superseded')
      if (oldestSuperseded < 0) break
      all.splice(oldestSuperseded, 1)
    }
    this.write(all)
    return { ok: true, notes: all.filter((item) => item.status !== 'superseded'), note }
  }

  history() {
    return this.read({ includeSuperseded: true })
  }

  remove(id) {
    const notes = this.history()
    const target = notes.find((note) => note.id === String(id || '') && note.status !== 'superseded')
    if (!target) return { ok: false, error: 'no such note' }
    // Erase only this conclusion and its previous versions. Unrelated
    // supersession chains are still useful for reviewing earlier decisions.
    const removed = new Set([target.id])
    let previous = target.supersedes
    while (previous && !removed.has(previous)) {
      const parent = notes.find((note) => note.id === previous && note.status === 'superseded')
      if (!parent) break
      removed.add(previous)
      previous = parent.supersedes
    }
    const next = notes.filter((note) => !removed.has(note.id))
    this.write(next)
    return { ok: true, notes: next.filter((note) => note.status !== 'superseded') }
  }
}
