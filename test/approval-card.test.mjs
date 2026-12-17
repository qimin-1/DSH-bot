import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productClient, deployedClient } from './_client-build.mjs'

/**
 * An approval is answered where it was asked for: the card sits in the
 * transcript at the request, says what the bot is about to do, and holds the
 * three answers until one is given or the request lapses.
 *
 * The functions under test are the client's own source, read out of the
 * build and run here: the folding of events into entries, and the card
 * component under a hooks runtime small enough to read.
 */

const client = productClient().replace(/\r\n/g, '\n')

/** Source of one top-level client function: it opens and closes at the same indent. */
function sourceOf(name) {
  const lines = client.split('\n')
  const at = lines.findIndex((line) => line.startsWith('    function ' + name + '('))
  assert.ok(at >= 0, 'the client defines ' + name)
  const end = lines.findIndex((line, i) => i > at && line === '    }')
  assert.ok(end > at, name + ' closes at its own indent')
  return lines.slice(at, end + 1).join('\n')
}

/** One `const` of the client: a single line, or a block closed at the same indent. */
function constOf(name) {
  const lines = client.split('\n')
  const at = lines.findIndex((line) => line.startsWith('    const ' + name + ' = '))
  assert.ok(at >= 0, 'the client defines ' + name)
  if (!lines[at].trimEnd().endsWith('{')) return lines[at]
  const end = lines.findIndex((line, i) => i > at && line === '    }')
  return lines.slice(at, end + 1).join('\n')
}

const folder = new Function('fmtElapsed', [
  constOf('APPROVAL_KIND'), sourceOf('reviewStates'), sourceOf('systemText'), sourceOf('approvalEntry'), sourceOf('conversationOf'),
  'return { systemText, approvalEntry, conversationOf }',
].join('\n'))((ms) => ms + 'ms')
const L = (x) => String(x || '')

const request = (id, extra = {}) => ({
  ts: 1000, kind: 'approval-requested', room: 'ops',
  detail: {
    id, bot: 'ops-bot', kind: 'write', title: '创建 artifacts/note.txt',
    detail: '新建一个文件；回滚方式：删除该文件。', command: '', path: 'artifacts/note.txt', ...extra,
  },
})
const decision = (id, what, status) => ({
  ts: 1500, kind: 'approval-decided', room: 'ops',
  detail: { id, bot: 'ops-bot', kind: 'bot-request', decision: what, status },
})

test('a request folds into one card that carries the question and its answer', () => {
  const { conversationOf } = folder
  const alone = conversationOf([request('ap-1')], L)
  assert.equal(alone.length, 1)
  assert.deepEqual(
    (({ type, status, id, bot, kind, title, path }) => ({ type, status, id, bot, kind, title, path }))(alone[0]),
    { type: 'approval', status: 'pending', id: 'ap-1', bot: 'ops-bot', kind: 'write', title: '创建 artifacts/note.txt', path: 'artifacts/note.txt' },
  )
  assert.match(alone[0].detail, /回滚方式/)
  assert.equal(alone[0].key, '1000:approval:ap-1')
  const cases = [
    ['approve', 'approved', 'approve'],
    ['allow-session', 'approved', 'allow-session'],
    ['deny', 'denied', 'deny'],
  ]
  for (const [what, status, decided] of cases) {
    const card = conversationOf([request('ap-1'), decision('ap-1', what, status)], L)
    assert.equal(card.length, 1, what + ': the decision adds no row of its own')
    assert.equal(card[0].type, 'approval')
    assert.equal(card[0].status, status, what)
    assert.equal(card[0].decision, decided, what)
  }
})

test('each request keeps its own answer, in the order the requests were made', () => {
  const { conversationOf } = folder
  const before = { ts: 900, kind: 'send', detail: { bot: 'ops-bot', message: 'do the thing' } }
  const between = { ts: 1200, kind: 'reply', detail: { bot: 'ops-bot', text: 'waiting' } }
  const rows = conversationOf([
    before, request('ap-1'), between, request('ap-2', { kind: 'delete', title: '删除旧文件' }), decision('ap-2', 'deny', 'denied'),
  ], L)
  assert.deepEqual(rows.map((r) => r.type), ['user', 'approval', 'bot', 'approval'])
  assert.deepEqual(rows.filter((r) => r.type === 'approval').map((r) => [r.id, r.status]), [['ap-1', 'pending'], ['ap-2', 'denied']])
  assert.equal(rows[3].kind, 'delete')
})

test('automatic passes and failed hand-backs stay visible as system rows', () => {
  const { conversationOf, systemText } = folder
  const auto = { ts: 1, kind: 'approval-auto', detail: { bot: 'ops-bot', kind: 'read', title: '读取报告' } }
  const failed = { ts: 2, kind: 'approval-error', detail: { id: 'ap-9', bot: 'ops-bot', error: 'client gone' } }
  const rows = conversationOf([auto, failed], L)
  assert.deepEqual(rows.map((r) => r.type), ['system', 'system'])
  assert.equal(rows[0].text, '自动放行 · ops-bot · read · 读取报告')
  assert.equal(rows[0].error, false)
  assert.equal(rows[1].text, '审批回传失败 · ops-bot · client gone')
  assert.equal(systemText({ kind: 'send-failed', detail: { bot: 'x', error: 'no route' } }, L), '投递失败 · x · no route')
})

/** A hooks runtime: state survives a re-render, keyed by call order. */
function runtime(source, scope) {
  let hooks = []
  let index = 0
  let dirty = false
  scope.useState = (init) => {
    const i = index++
    if (!(i in hooks)) hooks[i] = typeof init === 'function' ? init() : init
    return [hooks[i], (next) => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; dirty = true }]
  }
  scope.h = (type, props, ...children) => ({ type, props: { ...(props || {}), children } })
  const names = ['props', ...Object.keys(scope)]
  const call = new Function(...names, 'return (function () {\n' + source + '\n;return ApprovalCard(props)})(props)')
  return {
    render: (props) => { index = 0; dirty = false; return call(...names.map((n) => (n === 'props' ? props : scope[n]))) },
    get dirty() { return dirty },
  }
}

const walk = (node, hit, out = []) => {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const item of node) walk(item, hit, out); return out }
  if (hit(node)) out.push(node)
  walk(node.props && node.props.children, hit, out)
  return out
}
const classes = (node) => String((node.props && node.props.className) || '').split(/\s+/)
const text = (node) => {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(text).join('')
  return text(node.props && node.props.children)
}
const buttons = (tree) => walk(tree, (n) => typeof n.type === 'string' && n.type === 'button')
const stateOf = (tree) => text(walk(tree, (n) => classes(n).includes('tk-approvalState'))[0])

const card = () => runtime(
  [constOf('APPROVAL_WAIT_MS'), constOf('APPROVAL_KIND'), sourceOf('ApprovalCard')].join('\n'),
  { React: { Fragment: 'Fragment' }, avatarStyle: () => ({}), initial: (n) => String(n || '?').slice(0, 1), absTime: () => 'abs' },
)
const entry = (extra = {}) => ({
  type: 'approval', key: '1000:approval:ap-1', ts: 1000, id: 'ap-1', bot: 'ops-bot', who: '运维',
  kind: 'write', title: '创建 artifacts/note.txt', command: '', path: 'artifacts/note.txt',
  detail: '新建一个文件；回滚方式：删除该文件。', status: 'pending', decision: '', ...extra,
})
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const view = (m, onDecide, now = 2000) => ({ m, onDecide, now, timeText: () => 'now', fresh: false })

test('a waiting request offers the three answers and hands the chosen one back', async () => {
  const rt = await card()
  const asked = []
  let tree = rt.render(view(entry(), (id, what) => { asked.push([id, what]); return new Promise(() => {}) }))
  assert.ok(classes(tree).includes('tk-approval') && classes(tree).includes('is-pending'))
  assert.equal(tree.props['data-approval'], 'ap-1')
  assert.equal(tree.props['data-state'], 'pending')
  assert.equal(stateOf(tree), '待审批')
  assert.deepEqual(buttons(tree).map(text), ['批准', '本会话允许', '拒绝'])
  assert.ok(buttons(tree).every((b) => !b.props.disabled))
  assert.match(text(tree), /创建 artifacts\/note\.txt/)
  assert.match(text(tree), /artifacts\/note\.txt/)
  assert.match(text(tree), /回滚方式/)
  buttons(tree)[1].props.onClick()
  // The answer leaves on a microtask, after the press itself has returned.
  await flush()
  assert.deepEqual(asked, [['ap-1', 'allow-session']])
  // While that answer is on its way nothing can be pressed twice.
  assert.ok(rt.dirty)
  tree = rt.render(view(entry(), (id, what) => { asked.push([id, what]); return new Promise(() => {}) }))
  assert.equal(stateOf(tree), '提交中')
  assert.ok(buttons(tree).every((b) => b.props.disabled))
  buttons(tree)[0].props.onClick()
  await flush()
  assert.deepEqual(asked, [['ap-1', 'allow-session']], 'a second press is ignored while one is on its way')
})

test('the host\u2019s answer to the decision decides what the card says next', async () => {
  // Accepted: the card updates at once, without waiting for the event stream.
  {
    const rt = await card()
    let tree = rt.render(view(entry(), () => Promise.resolve(true)))
    buttons(tree)[0].props.onClick()
    await flush()
    assert.ok(rt.dirty)
    tree = rt.render(view(entry(), () => Promise.resolve(true)))
    assert.equal(stateOf(tree), '已批准')
    assert.equal(buttons(tree).length, 0)
    assert.equal(stateOf(rt.render(view(entry({ status: 'approved', decision: 'approve' }), () => Promise.resolve(true)))), '已批准')
  }
  // Refused by the host: the request was decided elsewhere, or is gone.
  for (const answer of [() => Promise.resolve(false), () => Promise.reject(new Error('no such approval'))]) {
    const rt = await card()
    let tree = rt.render(view(entry(), answer))
    buttons(tree)[2].props.onClick()
    await flush()
    tree = rt.render(view(entry(), answer))
    assert.equal(stateOf(tree), '已失效')
    assert.equal(buttons(tree).length, 0)
  }
  // A transient failure keeps the card pending and retryable, with the error.
  {
    const rt = await card()
    let calls = 0
    const answer = () => { calls += 1; return calls === 1 ? Promise.reject(new Error('网络中断')) : Promise.resolve(true) }
    let tree = rt.render(view(entry(), answer))
    buttons(tree)[0].props.onClick()
    await flush()
    tree = rt.render(view(entry(), answer))
    assert.equal(stateOf(tree), '待审批')
    assert.equal(buttons(tree).length, 3)
    assert.ok(buttons(tree).every((b) => !b.props.disabled))
    assert.match(text(tree), /网络中断/)
    buttons(tree)[0].props.onClick()
    await flush()
    tree = rt.render(view(entry(), answer))
    assert.equal(stateOf(tree), '已批准')
    assert.equal(calls, 2)
  }
})

test('a decided or lapsed request shows its outcome and no answers', async () => {
  const never = () => { throw new Error('must not be asked') }
  const rt = await card()
  const minute = 60 * 1000
  const cases = [
    [entry({ status: 'approved', decision: 'approve' }), 2000, '已批准', 'is-approved'],
    [entry({ status: 'approved', decision: 'allow-session' }), 2000, '本会话允许', 'is-approved'],
    [entry({ status: 'denied', decision: 'deny' }), 2000, '已拒绝', 'is-denied'],
    // Still unanswered just inside the bot's wait, and just past it.
    [entry(), 1000 + 10 * minute - 1, '待审批', 'is-pending'],
    [entry(), 1000 + 10 * minute + 1, '已过期', 'is-expired'],
  ]
  for (const [m, now, label, cls] of cases) {
    const tree = rt.render(view(m, never, now))
    assert.equal(stateOf(tree), label, JSON.stringify([m.status, m.decision, now]))
    assert.ok(classes(tree).includes(cls), cls)
    assert.equal(buttons(tree).length, label === '待审批' ? 3 : 0, label)
  }
  // A card with no one to answer to shows its state and offers nothing.
  assert.equal(buttons(rt.render(view(entry(), null))).length, 0)
})

test('the card shows what would run and where, and names its kind', async () => {
  const rt = await card()
  const tree = rt.render(view(entry({ kind: 'command', command: 'git push origin master', path: '', detail: '' }), () => Promise.resolve(true)))
  assert.match(text(tree), /命令/)
  assert.match(text(tree), /git push origin master/)
  assert.equal(walk(tree, (n) => classes(n).includes('tk-approvalPath')).length, 0)
  assert.equal(walk(tree, (n) => classes(n).includes('tk-approvalDetail')).length, 0)
  const code = walk(tree, (n) => classes(n).includes('tk-approvalCode'))
  assert.equal(code.length, 1)
  // A kind the card has no name for is shown as the bot gave it.
  assert.match(text(rt.render(view(entry({ kind: 'deploy' }), null))), /deploy/)
  assert.match(text(rt.render(view(entry({ kind: 'acp-permission' }), null))), /外部 Agent/)
  // A request without a title still has a heading to read.
  assert.match(text(rt.render(view(entry({ title: '' }), null))), /（无标题）/)
})

test('the panel wires the card to the approval route and marks rooms that wait', () => {
  // The card is rendered where the request happened, not in a layer above.
  assert.match(client, /if \(m\.type === 'approval'\) \{\n\s*body\.push\(h\(ApprovalCard, \{ key: m\.key, m, now, timeText, fresh: freshKeys\.has\(m\.key\), onDecide: onApproval \}\)\)/)
  assert.match(client, /roomKey,[^)]*\bonApproval\b[^)]*\}\) \{/)
  assert.match(client, /onApproval: decideApproval,/)
  // One route, the three decisions.
  assert.match(client, /const decideApproval = useCallback\(async \(id, decision\) => \{/)
  assert.match(client, /await postJSON\(API \+ '\/approval', \{ id, decision \}\)/)
  // The rail learns of other rooms by polling, the open room over the stream.
  assert.match(client, /const \[approvals, setApprovals\] = useState\(\[\]\)/)
  assert.match(client, /getJSON\(API \+ '\/approvals'\)/)
  assert.match(client, /event\.kind === 'approval-requested' && event\.detail && event\.detail\.id/)
  assert.match(client, /event\.kind === 'approval-decided' && event\.detail && event\.detail\.id/)
  assert.match(client, /\? h\('span', \{ className: 'tk-approvalBadge' \}, '待审批'/)
  // The request lapses when the bot's wait does.
  assert.match(client, /const APPROVAL_WAIT_MS = 10 \* 60 \* 1000/)
  // The three answers, and nothing that explains them.
  for (const label of ["'批准'", "'本会话允许'", "'拒绝'"]) assert.ok(client.includes(label), label)
  assert.doesNotMatch(client, /title: '[^']*(批准|本会话允许|拒绝)[^']*'/)
  // Both builds carry it: the product build, and the one the browser gets.
  assert.match(deployedClient(), /function ApprovalCard\(/)
})
