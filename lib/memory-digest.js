/**
 * Structured memory summarization.
 *
 * `context-memory.js` folds old exchanges into one bounded string. Its fallback
 * keeps the head and the tail, which physically drops every conclusion, file
 * path and decision in the middle — on a long engineering room that is the only
 * part worth keeping.
 *
 * This module asks a model for a fixed-section digest instead, and always falls
 * back to the deterministic text when no model is reachable. It is deliberately
 * pure with respect to storage: the caller passes exchanges in and writes the
 * result out, so compaction stays synchronous and a slow model can never block
 * a turn.
 */

/** The sections a digest must contain, in order. */
export const SUMMARY_SECTIONS = ['Goal', 'Decisions', 'Artifacts', 'Open Issues']

export const SUMMARY_PROMPT = [
  'Summarize the conversation below for a teammate who will continue the work.',
  'Answer with exactly these four sections and nothing else:',
  ...SUMMARY_SECTIONS.map((name, i) => `${i + 1}. ${name}:`),
  'Rules:',
  '- Keep file paths, commands, identifiers and numbers verbatim.',
  '- One line per decision or artifact; no prose preamble.',
  '- Under Decisions, state what was chosen and why in six words or fewer.',
  '- Under Open Issues, list anything unverified or blocked.',
  '- Total length at most {maxChars} characters.',
].join('\n')

/** Deterministic digest used when no model is available. */
export function fallbackDigest(text, maxChars) {
  const body = String(text || '').trim()
  if (!body) return ''
  const cap = Math.max(256, Math.floor(Number(maxChars) || 2000))
  if (body.length <= cap) return body
  const head = Math.floor(cap * 0.55)
  const tail = cap - head - 1
  return body.slice(0, head) + '…' + body.slice(body.length - tail)
}

/** Join exchanges into the transcript the model is asked to digest. */
export function digestTranscript(exchanges, { perAnswer = 1200 } = {}) {
  const lines = []
  for (const item of Array.isArray(exchanges) ? exchanges : []) {
    const q = String((item && item.question) || '').replace(/\s+/g, ' ').trim()
    const a = String((item && item.answer) || '').replace(/\s+/g, ' ').trim()
    if (q) lines.push('User: ' + q.slice(0, 600))
    if (a) lines.push('Assistant: ' + a.slice(0, perAnswer))
  }
  return lines.join('\n')
}

/** Normalize a model answer into the four sections, or return '' if unusable. */
export function parseDigest(raw, maxChars) {
  const text = String(raw || '').trim()
  if (!text) return ''
  const cap = Math.max(256, Math.floor(Number(maxChars) || 2000))
  const found = SUMMARY_SECTIONS.filter((name) => new RegExp('(^|\\n)\\s*\\d?\\.?\\s*' + name + '\\s*:', 'i').test(text))
  // A digest that lost two or more sections is not a structured summary; the
  // caller's deterministic text is more honest than half a template.
  if (found.length < SUMMARY_SECTIONS.length - 1) return ''
  return text.slice(0, cap)
}

/**
 * Ask a model for a digest. Returns '' on any problem (no llm, timeout, a
 * provider error, an unusable answer); the caller then keeps its own text. The
 * call is bounded by `timeoutMs` so a hung provider cannot hold a room.
 */
export async function llmDigest({ llm, provider, model, exchanges, maxChars, timeoutMs = 20000, signal }) {
  if (!llm || typeof llm.stream !== 'function' || !provider || !model) return ''
  const transcript = digestTranscript(exchanges)
  if (!transcript.trim()) return ''
  const cap = Math.max(256, Math.floor(Number(maxChars) || 2000))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 20000))
  const local = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
  try {
    // A provider that ignores the abort signal would otherwise pin this call
    // forever. Race the whole read against the budget so the timeout always
    // wins, and drop the signal into the stream for well-behaved providers.
    const read = (async () => {
      const chunks = []
      for await (const chunk of llm.stream({
        provider,
        model,
        messages: [{
          role: 'user',
          content: [{ type: 'text', text: SUMMARY_PROMPT.replace('{maxChars}', String(cap)) + '\n\n---\n' + transcript }],
        }],
        maxTokens: Math.min(2000, Math.ceil(cap / 2)),
        temperature: 0,
        purpose: 'teamkit-memory-summary',
        signal: local,
      })) {
        if (chunk && chunk.type === 'text-delta' && typeof chunk.text === 'string') chunks.push(chunk.text)
        else if (chunk && chunk.type === 'block-end' && chunk.block && chunk.block.type === 'text' && !chunks.length) {
          chunks.push(String(chunk.block.text || ''))
        }
      }
      return chunks.join('')
    })()
    const deadline = new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), Math.max(1000, Number(timeoutMs) || 20000))
      if (typeof t.unref === 'function') t.unref()
    })
    const raw = await Promise.race([read, deadline])
    return raw === null ? '' : parseDigest(raw, cap)
  } catch {
    return ''
  } finally {
    clearTimeout(timer)
  }
}