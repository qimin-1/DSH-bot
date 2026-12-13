/**
 * Human work enters ahead of relay turns that have not started, while direct
 * sends retain FIFO order. The running turn is never preempted; activation is
 * the next queue task. This prevents a bot relay from burying a new operator
 * instruction without changing the bounded relay contract.
 */
export function insertQueuedTask(queue, task) {
  if (!Array.isArray(queue) || !task || typeof task !== 'object') throw new TypeError('queue task required')
  if (!task.relay) {
    const firstRelay = queue.findIndex((item) => item && item.relay)
    if (firstRelay >= 0) queue.splice(firstRelay, 0, task)
    else queue.push(task)
  } else queue.push(task)
  return queue
}

const RECEIPT_CLOSING = '请决定下一步：继续派发、向用户汇报，或向用户提问。不要重复已完成的工作。'

/**
 * The message that wakes a coordinator when the work it dispatched has come
 * back. One member is the receipt a dispatched turn always produced. Several
 * members are merged into one `[并行任务回执]`: a coordinator that dispatched
 * three specialists is woken once, when all of them are in, instead of three
 * times, once per arrival. Each member's task and reply get an equal share of
 * the budget, so a long first reply cannot crowd the others out.
 */
export function receiptMessage(items, maxChars = 16000) {
  const list = (Array.isArray(items) ? items : []).filter((item) => item && typeof item === 'object')
  if (!list.length) return ''
  const cap = Math.max(400, Number(maxChars) || 16000)
  if (list.length === 1) {
    const item = list[0]
    return '[任务回执] 成员 ' + item.bot + (item.error ? ' 未能完成你派发的任务。' : ' 已完成你派发的任务。')
      + '\n\n原任务：\n' + String(item.task || '').slice(0, 2000)
      + '\n\n' + (item.error ? '失败原因：' : '成员返回：') + String((item.error || item.text) || '').slice(0, 4000)
      + '\n\n' + RECEIPT_CLOSING
  }
  const failed = list.filter((item) => item.error).length
  const head = '[并行任务回执] 你派出的 ' + list.length + ' 个子任务已全部返回（完成 '
    + (list.length - failed) + '，未完成 ' + failed + '）。'
  // Head, closing and the per-member headings take their share first.
  const share = Math.max(160, Math.floor((cap - head.length - RECEIPT_CLOSING.length - 40 * list.length) / list.length / 2))
  const body = list.map((item, i) => (i + 1) + '. 成员 ' + item.bot + (item.error ? ' — 未完成' : ' — 已完成')
    + '\n原任务：' + String(item.task || '').slice(0, share)
    + '\n' + (item.error ? '失败原因：' : '成员返回：') + String((item.error || item.text) || '').slice(0, share))
    .join('\n\n')
  return (head + '\n\n' + body + '\n\n' + RECEIPT_CLOSING).slice(0, cap)
}
