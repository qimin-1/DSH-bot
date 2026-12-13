/**
 * Book-keeping for one answered native turn.
 *
 * Both delivery paths must record the same three things:
 *   - context usage for the host-side budget (full prompt, not just the user text)
 *   - the exchange in the bot's durable memory
 *   - the Q&A archive
 *
 * The resumed-child path used to estimate only question+reply, which made the
 * budget grow roughly 15× too slowly and skipped `memory.remember` entirely;
 * every later turn therefore never compacted. Keeping the calculation in one
 * place makes both paths use the full prompt and the same memory write.
 */

import { estimateTokens } from './run-config.js'
import { summaryCharsFor } from './context-policy.js'

/**
 * @param {object} input
 * @param {object} input.store       RoomStore (addContextUsage)
 * @param {object} input.memory      ContextMemory (remember)
 * @param {object} input.room        room record with id/name
 * @param {object} input.bot         bot record with name
 * @param {string} input.question    user text as sent
 * @param {string} input.reply       assistant text
 * @param {string} input.promptText  exact prompt delivered to the agent
 * @param {Function} [input.archive] archiveTurn(room, question, reply, bot)
 * @param {boolean} [input.usage]    record context usage (default true)
 */
export function recordTurn({ store, memory, room, bot, question, reply, promptText, archive, usage = true }) {
  const answer = String(reply == null ? '' : reply)
  if (!bot || !room || !answer) return { ok: false, reason: 'empty' }
  let tokens = 0
  if (usage !== false) {
    const prompt = String(promptText == null ? question : promptText)
    tokens = estimateTokens(prompt + '\n' + answer)
    /* The estimate is only a floor for a host that reports no usage. When the
       provider's own reading already arrived for this turn (`usage.measured`),
       adding the estimate double-counts: it is teamkit's own short prompt, not
       the real 150k-token context, and it would make the number drift upward
       by a few thousand that no provider ever charged. */
    if (usage.measured === true) {
      tokens = 0
    } else {
      try { store.addContextUsage(room.id, bot.name, tokens) } catch { /* usage is advisory */ }
    }
  }
  try {
    memory.remember(room.name, bot.name, String(question == null ? '' : question), answer, {
      summaryChars: summaryCharsFor({
        contextWindow: bot.contextWindow,
        maxOutputTokens: bot.maxOutputTokens,
      }),
    })
  } catch { /* memory is additive */ }
  if (typeof archive === 'function') archive(room, question, answer, bot)
  return { ok: true, tokens }
}