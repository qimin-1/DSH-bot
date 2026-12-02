/**
 * Actions over the DSH-wide context bank.
 *
 * Kept free of DSH plugin APIs so the same implementation serves the
 * `context_bank` tool, the `/api/context-bank` route and the `dsh-context-bank`
 * CLI that agents with only a shell (the Super Agent main Session) can call.
 */

export function contextBankAction(library, args = {}, options = {}) {
  if (!library) return { ok: false, error: 'context bank unavailable' }
  const a = args && typeof args === 'object' ? args : {}
  const action = String(a.action || 'stats')
  if (action === 'stats') return { ok: true, ...library.stats() }
  if (action === 'facts') {
    const q = String(a.q || '').trim().toLowerCase()
    const category = String(a.category || '').trim().toLowerCase()
    const limit = Math.max(1, Math.min(200, Number(a.limit) || 100))
    const offset = Math.max(0, Number(a.offset) || 0)
    const matched = library.listBasic().filter((item) => {
      if (category && String(item.category || '').toLowerCase() !== category) return false
      if (!q) return true
      return [item.title, item.content, item.category].some((v) => String(v || '').toLowerCase().includes(q))
    })
    return { ok: true, total: matched.length, items: matched.slice(offset, offset + limit), offset, limit, stats: library.stats() }
  }
  if (action === 'fact-add') {
    const r = library.addBasic({ title: a.title, content: a.content, category: a.category })
    return r.ok ? { ok: true, item: r.item, stats: library.stats() } : r
  }
  if (action === 'fact-update') {
    const r = library.updateBasic(a.id, { title: a.title, content: a.content, category: a.category })
    return r.ok ? { ok: true, item: r.item, stats: library.stats() } : r
  }
  if (action === 'fact-delete') {
    // Tools and the CLI are model-callable: a model can always type
    // confirm=true. Only the authenticated operator HTTP route opts in.
    if (!options.allowDelete) return { ok: false, error: '共享事实只能由操作者删除' }
    if (a.confirm !== true) return { ok: false, error: 'fact-delete requires confirm=true' }
    const r = library.removeBasic(a.id)
    return r.ok ? { ok: true, item: r.item, stats: library.stats() } : r
  }
  if (action === 'search') {
    return library.searchQa({ q: a.q, room: a.room, offset: a.offset, limit: a.limit })
  }
  if (action === 'fetch') {
    const item = library.getQa(a.id)
    return item ? { ok: true, item } : { ok: false, error: 'no such archive entry' }
  }
  if (action === 'archive') {
    const question = String(a.question || '').trim()
    const answer = String(a.answer || '').trim()
    if (!question || !answer) return { ok: false, error: 'question and answer are required' }
    const name = String(a.room || 'dsh').trim().slice(0, 64) || 'dsh'
    const room = {
      name,
      title: String(a.roomTitle || (name === 'dsh' ? 'DSH 全局对话' : name)).slice(0, 120),
      goal: '',
    }
    const bot = a.bot ? { name: String(a.bot).slice(0, 64), label: String(a.botLabel || a.bot).slice(0, 120) } : null
    const r = library.addQa(room, question, answer, bot)
    return r.ok ? { ok: true, item: r.item, updated: !!r.updated, stats: library.stats() } : r
  }
  return { ok: false, error: 'unknown action' }
}