import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApprovalStore, autoApprovable } from '../lib/approvals.js'

/**
 * The gate must be safe by default: only a recognised read-only command or a
 * path inside the room's own workspace skips a human.
 */

test('read-only inspection inside the workspace needs no human', () => {
  assert.equal(autoApprovable({ kind: 'read', path: '/w/room/artifacts/a.md' }, { workspaceDir: '/w/room' }), true)
  assert.equal(autoApprovable({ kind: 'read', path: '/w/room' }, { workspaceDir: '/w/room' }), true)
  assert.equal(autoApprovable({ kind: 'command', command: 'git status' }, { workspaceDir: '/w/room' }), true)
  assert.equal(autoApprovable({ kind: 'command', command: 'ls -la artifacts' }, { workspaceDir: '/w/room' }), true)
})

test('anything that can write, escape or is unrecognised still asks', () => {
  const ws = '/w/room'
  // Outside the workspace, including traversal that only looks inside.
  assert.equal(autoApprovable({ kind: 'read', path: '/etc/passwd' }, { workspaceDir: ws }), false)
  assert.equal(autoApprovable({ kind: 'read', path: '/w/room/../../etc/passwd' }, { workspaceDir: ws }), false)
  assert.equal(autoApprovable({ kind: 'read', path: '/w/room2/x' }, { workspaceDir: ws }), false)
  // Shell operators turn a read into anything.
  assert.equal(autoApprovable({ kind: 'command', command: 'ls; rm -rf /' }, { workspaceDir: ws }), false)
  assert.equal(autoApprovable({ kind: 'command', command: 'cat x > y' }, { workspaceDir: ws }), false)
  assert.equal(autoApprovable({ kind: 'command', command: 'ls $(whoami)' }, { workspaceDir: ws }), false)
  // Unknown verbs and unknown kinds always ask.
  assert.equal(autoApprovable({ kind: 'command', command: 'rm -rf artifacts' }, { workspaceDir: ws }), false)
  assert.equal(autoApprovable({ kind: 'network', command: 'curl x' }, { workspaceDir: ws }), false)
  assert.equal(autoApprovable({ kind: 'read', path: '/w/room/a' }, {}), false, 'no workspace means no shortcut')
})

test('a decision is final and allow-session covers identical requests', () => {
  const store = new ApprovalStore()
  const first = store.create({ room: 'ops', bot: 'chief', kind: 'command', command: 'rm -rf build', title: 'delete build' })
  assert.equal(first.status, 'pending')
  assert.deepEqual(store.decide(first.id, 'approve').approval.status, 'approved')
  // A second decision does not flip it.
  assert.equal(store.decide(first.id, 'deny').ok, false)
  assert.equal(store.get(first.id).status, 'approved')

  const tool = store.create({ room: 'ops', bot: 'chief', kind: 'command', command: 'deploy.sh', title: 'deploy' })
  assert.equal(store.decide(tool.id, 'allow-session').approval.status, 'approved')
  const same = store.create({ room: 'ops', bot: 'chief', kind: 'command', command: 'deploy.sh', title: 'deploy again' })
  assert.equal(same.status, 'approved', 'the session allow answered it')
  assert.equal(same.decidedBy, 'session')
  // A different bot is not covered.
  const other = store.create({ room: 'ops', bot: 'scout', kind: 'command', command: 'deploy.sh', title: 'deploy' })
  assert.equal(other.status, 'pending')
})

test('an unanswered request expires instead of pinning a bot forever', () => {
  let at = 0
  const store = new ApprovalStore({ ttlMs: 1000, now: () => at, limit: 10 })
  const record = store.create({ room: 'ops', bot: 'chief', kind: 'command', command: 'x', title: 'x' })
  at += 500
  assert.equal(store.pending('ops').length, 1)
  at += 600
  assert.equal(store.pending('ops').length, 0)
  assert.equal(store.get(record.id).status, 'expired')
  // A decided record is swept after five minutes.
  at += 6 * 60 * 1000
  assert.equal(store.get(record.id), null)
})

test('the ledger is bounded and reports counts', () => {
  const store = new ApprovalStore({ limit: 3, now: () => 1 })
  for (let i = 0; i < 6; i += 1) store.create({ room: 'ops', bot: 'b' + i, kind: 'command', command: 'c' + i, title: 't' })
  assert.ok(store.items.size <= 3)
  const pending = store.pending('ops')
  assert.ok(pending.length >= 1)
  const stats = store.stats()
  assert.equal(stats.pending, pending.length)
})