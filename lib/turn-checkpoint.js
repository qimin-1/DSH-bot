/** Long-turn budget and durable pause/resume payloads. */
export const DEFAULT_TURN_TIMEOUT_MS = 3_600_000
export const MIN_TURN_TIMEOUT_MS = 60_000
export const MAX_TURN_TIMEOUT_MS = 14_400_000

/** One source of truth for every fresh/resumed/ACP turn and the panel. */
export function normalizeTurnTimeout(value, fallback = DEFAULT_TURN_TIMEOUT_MS) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(MAX_TURN_TIMEOUT_MS, Math.max(MIN_TURN_TIMEOUT_MS, Math.round(n)))
}

/** Only operator-readable task data is persisted; model/provider internals are not. */
export function makeTurnCheckpoint({ id, message, childId = '', dispatch = false, relay = null, startedAt = Date.now() }) {
  return {
    id: String(id || '').slice(0, 100),
    status: 'running',
    message: String(message || '').slice(0, 20000),
    childId: String(childId || ''),
    dispatch: dispatch === true,
    relay: relay && typeof relay === 'object' ? {
      from: String(relay.from || '').slice(0, 100),
      hop: Math.max(1, Number(relay.hop) || 1),
      depth: Math.max(1, Number(relay.depth) || 1),
    } : null,
    startedAt: Number(startedAt) || Date.now(),
    pausedAt: 0,
    error: '',
  }
}

export function pauseTurnCheckpoint(checkpoint, error, childId = '') {
  if (!checkpoint || !checkpoint.id) return null
  return {
    ...checkpoint,
    status: 'paused',
    childId: String(childId || checkpoint.childId || ''),
    pausedAt: Date.now(),
    error: String(error || '任务已暂停').slice(0, 500),
  }
}

/** Resume is explicit: never replay a side-effecting turn automatically at startup. */
export function continuationPrompt(checkpoint) {
  const original = String(checkpoint && checkpoint.message || '').slice(0, 20000)
  return [
    '继续你之前暂停的任务。先检查当前会话中已经完成的工具调用、搜索证据和产物，保留已有进度，不要重复已完成步骤，也不要声称未验证的结果。',
    checkpoint && checkpoint.error ? '上次暂停原因：' + String(checkpoint.error).slice(0, 300) : '',
    '原任务如下：',
    original,
  ].filter(Boolean).join('\n\n')
}
