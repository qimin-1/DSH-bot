/**
 * Guards for a bot calling the host `teamkit` tool from inside its own turn.
 *
 * A bot-to-bot send must not be awaited inside the caller's turn: the room
 * queue waits for that turn, and the turn would wait for the target. The host
 * therefore defers the send and returns accepted immediately; `activeCallerTurn`
 * is how it recognises a live bot caller. The tool remains available to normal
 * conversations, hooks, routines and the operator.
 */

/** Resolve the caller Session id from the DSH tool execution context. */
export function callerSessionId(agent) {
  if (!agent || typeof agent !== 'object') return ''
  const session = agent.session
  if (session && session.id) return String(session.id)
  if (agent.id) return String(agent.id)
  return ''
}

/**
 * Return the live room/bot reference for a tool caller, if any.
 * `workBySession` intentionally only holds sessions while a turn is active.
 */
export function activeCallerTurn(workBySession, agent) {
  const id = callerSessionId(agent)
  if (!id || !workBySession || typeof workBySession.get !== 'function') return null
  return workBySession.get(id) || null
}

/**
 * Reject when the turn budget aborts, even if the wrapped promise never
 * settles. A provider/tool call that ignores its abort signal must not pin a
 * room's serialized queue forever.
 */
export function raceAbort(promise, signal, message) {
  if (!signal) return promise
  // Promise.resolve() normalises a thenable and, more importantly, lets us
  // observe a later rejection even when the signal was already aborted. Without
  // that handler the abandoned provider call becomes an unhandledRejection.
  const settled = Promise.resolve(promise)
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new Error(message))
    if (signal.aborted) {
      settled.catch(() => {})
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    settled.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value) },
      (error) => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}