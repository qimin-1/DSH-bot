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
