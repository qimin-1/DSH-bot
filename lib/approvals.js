import path from 'node:path'
import fs from 'node:fs'

/**
 * Human-in-the-loop approvals.
 *
 * Two kinds of bot can do real work, and both used to be all-or-nothing:
 *
 *   - A native DSH bot has the host's `bash`/`write`/`edit` tools and the only
 *     brake was an English prompt asking it to stop for dangerous actions.
 *   - An ACP bot (`lib/acp.js`) had a static `permission: 'allow' | 'reject'`.
 *     `reject` blocks every legitimate request, `allow` is no gate at all, and
 *     neither ever reaches the operator.
 *
 * This module is the shared ledger. A request is created by a bot, surfaces in
 * the room as a pending card, and resolves to exactly one decision. The
 * decision is either taken by the operator (`/api/teamkit/approval`) or by an
 * optional policy that is deliberately narrow: read-only commands and writes
 * inside the room's own workspace need no human, everything else waits.
 *
 * It is storage-free: the caller owns the file.
 */

export const APPROVAL_DECISIONS = ['approve', 'deny', 'allow-session']

/** Command prefixes a read-only policy accepts without asking. */
const READ_ONLY_COMMANDS = [
  'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'rg', 'find', 'stat', 'df', 'du',
  'pwd', 'whoami', 'date', 'uname', 'uptime', 'free', 'ps', 'ss', 'systemctl status',
  'git status', 'git log', 'git diff', 'git show', 'node --version', 'npm ls',
]

/** Shell metacharacters that can turn a "read-only" command into a writer. */
const SHELL_RISK = /[;&|><`$(){}[\]\\\n]/

/** Options that turn an otherwise read-only command into a writer or into a
 * program launcher. `rg --pre` runs an arbitrary command for every file it
 * searches, so it is a writer no less than `find -exec`. */
const WRITING_FLAGS = [
  { prefix: 'find', re: /(?:^|\s)-(?:delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)(?:\s|$|=)/i },
  { prefix: 'date', re: /(?:^|\s)(?:-s|--set)(?:\s|$|=)/i },
  { prefix: 'git ', re: /(?:^|\s)--(?:output|ext-diff|textconv|upload-pack|config(?:-env)?|exec-path|open-files-in-pager)(?:\s|$|=)|^git\s+-(?:c|C)\s/i },
  { prefix: 'rg', re: /(?:^|\s)--?pre(?:-glob)?(?:\s|$|=)/i },
]

const norm = (value) => String(value == null ? '' : value).trim()

/** The path with every link resolved; a path that does not exist yet resolves
 * its nearest existing ancestor, so a new file inside a real directory is fine
 * while a link out of the workspace is not. Null when nothing can be resolved. */
function canonical(target) {
  try { return fs.realpathSync(target) } catch (e) {
    if (!e || e.code !== 'ENOENT') return null
    const parent = path.dirname(target)
    if (parent === target) return null
    const real = canonical(parent)
    return real ? path.join(real, path.basename(target)) : null
  }
}

/**
 * Whether one request may be auto-approved for this bot.
 *
 * Deliberately conservative: an unrecognised command, any shell operator, or a
 * path outside the workspace always needs a human. The policy exists so that
 * routine inspection does not spam the operator, not to replace the gate.
 */
export function autoApprovable(request, options = {}) {
  const kind = norm(request && request.kind)
  const workspace = norm(options.workspaceDir)
  if (kind === 'read') {
    const raw = norm(request.path)
    if (!raw || !workspace) return false
    // Normalize before comparing. A lexical `startsWith` accepts
    // `/w/room/../etc/passwd`, and a shared prefix accepts `/w/room2`, so both
    // the traversal and the sibling-directory escape would pass a naive check.
    // A relative path is the workspace's, not the host process's working directory.
    const base = path.resolve(workspace)
    const target = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(base, raw)
    if (target !== base && !target.startsWith(base + path.sep)) return false
    // A "read" of the plugin's own state is never routine, even if a
    // workspace were misconfigured to contain it.
    if (/(^|[\\/])\.dsh([\\/]|$)/.test(target)) return false
    // Lexically inside is not enough: a link planted in the workspace pointed
    // at `~/.dsh` or `/etc` and passed both checks above. Compare the real paths.
    const realBase = canonical(base)
    const realTarget = canonical(target)
    if (!realBase || !realTarget) return false
    if (realTarget !== realBase && !realTarget.startsWith(realBase + path.sep)) return false
    return !/(^|[\\/])\.dsh([\\/]|$)/.test(realTarget)
  }
  if (kind === 'command') {
    const command = norm(request.command)
    if (!command || SHELL_RISK.test(command)) return false
    const lower = command.toLowerCase()
    if (WRITING_FLAGS.some(({ prefix, re }) => lower.startsWith(prefix) && re.test(command))) return false
    return READ_ONLY_COMMANDS.some((prefix) => lower === prefix || lower.startsWith(prefix + ' '))
  }
  return false
}

/**
 * The ledger. Bounded: an unanswered request expires instead of pinning a
 * bot's turn forever, and the map cannot grow without limit.
 */
export class ApprovalStore {
  constructor(options = {}) {
    // A caller may set any positive TTL (tests use a short one to prove expiry);
    // only a missing or nonsensical value falls back to the 30-minute default.
    const ttl = Number(options.ttlMs)
    this.ttlMs = Number.isFinite(ttl) && ttl > 0 ? ttl : 30 * 60 * 1000
    this.limit = Math.max(1, Math.min(500, Number(options.limit) || 100))
    this.now = typeof options.now === 'function' ? options.now : Date.now
    this.items = new Map()
    this.seq = 0
    /** Requests already allowed for a session: `room:bot:kind:target`. */
    this.sessionAllows = new Set()
  }

  #key(room, bot, kind, target) {
    return [norm(room), norm(bot), norm(kind), norm(target)].join(':')
  }

  /** Register one request; returns the pending record. */
  create({ room, bot, kind, title, detail, command, path, sessionId } = {}) {
    this.sweep()
    this.seq += 1
    // A session-wide "always allow" covers one action, not one path: a request
    // carrying both a path and a command must match on both, otherwise a second
    // command aimed at the same path was waved through without a card.
    const key = this.#key(room, bot, kind, [norm(command), norm(path)].filter(Boolean).join(' ') || norm(title))
    const record = {
      id: 'ap-' + this.now().toString(36) + '-' + this.seq,
      room: norm(room),
      bot: norm(bot),
      kind: norm(kind) || 'command',
      title: norm(title).slice(0, 200),
      detail: norm(detail).slice(0, 1200),
      command: norm(command).slice(0, 2000),
      path: norm(path).slice(0, 500),
      sessionId: norm(sessionId),
      status: 'pending',
      createdAt: this.now(),
      key,
    }
    // A session-wide "always allow" answers identical requests immediately.
    if (this.sessionAllows.has(key)) {
      record.status = 'approved'
      record.decidedBy = 'session'
      record.decidedAt = this.now()
    }
    // At capacity only a decided or expired record gives way. Evicting the
    // oldest entry regardless of its status dropped a request still waiting
    // for the operator: its card vanished while the bot stayed blocked. When
    // every record is pending nothing may go, so the newcomer is refused at
    // once, with the reason, rather than queued behind a card nobody can see.
    // A request a session allowance already answered needs no card and is kept.
    if (this.items.size >= this.limit) {
      const victim = [...this.items.values()].find((item) => item.status !== 'pending')
      if (victim) this.items.delete(victim.id)
      else if (record.status !== 'approved') {
        record.status = 'expired'
        record.decidedBy = 'capacity'
        record.decidedAt = this.now()
        record.note = '待审批请求已达上限（' + this.limit + '），先处理已有的请求'
        return record
      }
    }
    this.items.set(record.id, record)
    return record
  }

  get(id) {
    this.sweep()
    return this.items.get(String(id || '')) || null
  }

  /** Pending requests for one room, oldest first. */
  pending(room) {
    this.sweep()
    const name = norm(room)
    return [...this.items.values()]
      .filter((item) => item.status === 'pending' && (!name || item.room === name))
      .sort((a, b) => a.createdAt - b.createdAt)
  }

  /** Resolve one request. A second decision never changes the first. */
  decide(id, decision, options = {}) {
    const record = this.get(id)
    if (!record) return { ok: false, error: 'no such approval' }
    if (!APPROVAL_DECISIONS.includes(decision)) return { ok: false, error: 'unknown decision' }
    if (record.status !== 'pending') return { ok: false, error: 'already decided', status: record.status }
    record.status = decision === 'deny' ? 'denied' : 'approved'
    record.decidedBy = 'operator'
    record.decidedAt = this.now()
    record.note = norm(options.note).slice(0, 300)
    if (decision === 'allow-session') this.sessionAllows.add(record.key)
    return { ok: true, approval: record }
  }

  /** Drop expired pending requests; called on every access so it is bounded. */
  sweep() {
    const at = this.now()
    for (const [id, record] of this.items) {
      if (record.status !== 'pending') {
        // Keep a decided record long enough for the panel to render it once.
        if (at - record.decidedAt > 5 * 60 * 1000) this.items.delete(id)
        continue
      }
      if (at - record.createdAt >= this.ttlMs) {
        record.status = 'expired'
        record.decidedAt = at
      }
    }
    return this
  }

  stats() {
    this.sweep()
    let pending = 0
    let decided = 0
    for (const record of this.items.values()) {
      if (record.status === 'pending') pending += 1
      else decided += 1
    }
    return { pending, decided, sessionAllows: this.sessionAllows.size }
  }
}