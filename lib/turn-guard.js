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
 * Whether a tool caller is a member of a subagent tree rather than a root
 * agent. A room bot is always a member and never a root, so this is how a bot
 * is still recognised after its live turn registration is gone. The host names
 * a root `lead` and answers for a descendant with its own name and its
 * creator's; a descendant whose runtime owner is gone refuses the question.
 * Either answer says "not a root". A host without that service method is read
 * through the session header it uses for the same decision.
 */
export function treeMemberOf(subagents, agent) {
  if (!agent || typeof agent !== 'object') return false
  if (subagents && typeof subagents.namesOf === 'function') {
    try {
      const names = subagents.namesOf(agent)
      if (names && typeof names === 'object') return Object.prototype.hasOwnProperty.call(names, 'parent')
    } catch { /* no live runtime owner: the session header decides */ }
  }
  const session = agent.session
  return Boolean(session && session.header && session.header.origin === 'subagent')
}

/**
 * Bind one resumed child to the caller that resumed it.
 *
 * A fresh activation is started with `delivery: 'caller'`, so nothing is sent
 * anywhere when it settles. A child woken from disk is materialised by the
 * host without that option and takes the default route: its settlement goes
 * to its parent session as a "Background subagent … finished" message, and
 * that parent then runs a turn of its own. The host reads the route when the
 * child settles, which is after this delivery was accepted, so it can still
 * be set here.
 *
 * Returns false, changing nothing, when the host keeps its activations
 * somewhere other than where this looks.
 */
export function bindDeliveryToCaller(subagents, childId) {
  try {
    if (!subagents || typeof subagents.requireManager !== 'function') return false
    const resident = subagents.requireManager().resident
    if (!resident || typeof resident.get !== 'function') return false
    const activation = resident.get(String(childId || ''))
    if (!activation || typeof activation !== 'object') return false
    if (activation.kind !== undefined && activation.kind !== 'local') return false
    activation.delivery = 'caller'
    return true
  } catch {
    return false
  }
}

/**
 * The teammates a bot's `send` hands to. Only the `bot` argument routes; the
 * handed-over text is content. A lead that forwarded an operator's
 * "@everyone …" to two members made every member, itself included, answer it
 * again, because the mention in the text overrode the teammate it had named.
 * Without `bot`, teammates named in the text still count; `@everyone` never
 * does.
 */
export function handoffTargets({ bot, mentioned, self } = {}) {
  const own = String(self || '')
  const named = String(bot || '').split(/[,，;；\s]+/).map((name) => name.trim()).filter(Boolean)
  const picked = named.length ? named : (Array.isArray(mentioned) ? mentioned : [])
  return [...new Set(picked.map((name) => String(name || '').trim()).filter(Boolean))]
    .filter((name) => name !== own)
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