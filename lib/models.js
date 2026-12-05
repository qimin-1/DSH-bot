/**
 * Model-directory helpers for the team builder.
 *
 * DSH owns the provider registry; this module only projects it into a bounded
 * UI payload and validates an operator-entered route. No adapter credential or
 * endpoint metadata leaves this layer: only provider id/name and the model
 * catalog entries the adapter advertises are returned.
 */

export const MODEL_TIMEOUT_MS = 5000
export const MAX_MODEL_TOKEN = 128

const ROUTE_RE = /^[A-Za-z0-9][^\s\x00-\x1f]{0,127}$/

/** Normalize one provider or model id; empty means "inherit". */
export function cleanModelToken(value) {
  const s = String(value == null ? '' : value).trim()
  if (!s) return ''
  if (s.length > MAX_MODEL_TOKEN || !ROUTE_RE.test(s)) return null
  return s
}

/**
 * A bot may inherit the room route (both empty), name a model under the
 * inherited provider (legacy model-only), or pin both. A provider without a
 * model is ambiguous and is rejected instead of silently picking one.
 */
export function normalizeModelRoute(raw) {
  const provider = cleanModelToken(raw && raw.provider)
  const model = cleanModelToken(raw && raw.model)
  if (provider === null || model === null) return { ok: false, error: '模型或提供方名称格式不正确' }
  if (provider && !model) return { ok: false, error: '选择提供方时也要选择模型' }
  return { ok: true, provider, model }
}

function timeout(ms) {
  return new Promise((_, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms)
    if (t && typeof t.unref === 'function') t.unref()
  })
}

function cleanModel(m, provider) {
  if (!m || typeof m !== 'object') return null
  const id = String(m.id || m.model || '').trim()
  if (!id || id.length > MAX_MODEL_TOKEN) return null
  return {
    provider,
    id,
    name: String(m.name || id).trim().slice(0, 120),
    description: String(m.description || '').trim().slice(0, 300),
    inputModalities: Array.isArray(m.inputModalities) ? m.inputModalities.map(String).slice(0, 8) : undefined,
    ...(Number(m.contextWindow) > 0 ? { contextWindow: Math.floor(Number(m.contextWindow)) } : {}),
    ...(Number(m.maxTokens) > 0 ? { maxTokens: Math.floor(Number(m.maxTokens)) } : {}),
  }
}

/**
 * Does a provider catalogue still contain this exact model id?
 *
 * `null` means "cannot verify" (empty or unreadable catalogue): callers must
 * keep the route rather than reject a model the adapter simply did not list.
 */
export function modelListIncludes(models, model) {
  if (!Array.isArray(models) || !models.length) return null
  const id = String(model || '').trim()
  if (!id) return false
  return models.some((m) => String(m && (m.id || m.model) || '').trim() === id)
}

/**
 * Read the live provider registry. Listing one provider is independent of the
 * others, so one slow/broken adapter does not hide a usable catalog. The error
 * string is deliberately generic: adapter failures can embed an endpoint.
 */
export async function listModelCatalog(llm, options = {}) {
  if (!llm || typeof llm.listProviders !== 'function') {
    return { ok: false, error: '模型服务不可用', providers: [] }
  }
  let providers
  try { providers = llm.listProviders() } catch { providers = [] }
  if (!Array.isArray(providers)) return { ok: false, error: '模型目录格式异常', providers: [] }

  const limit = Math.max(1, Math.min(Number(options.maxProviders) || 32, 64))
  const rows = await Promise.all(providers.slice(0, limit).map(async (p) => {
    if (!p || !p.id) return null
    const id = String(p.id)
    const row = { id, name: String(p.name || id), models: [] }
    if (typeof llm.listModels === 'function') {
      try {
        const models = await Promise.race([
          llm.listModels(id),
          timeout(Number(options.timeoutMs) || MODEL_TIMEOUT_MS),
        ])
        if (Array.isArray(models)) {
          row.models = models.map((m) => cleanModel(m, id)).filter(Boolean).slice(0, 500)
        }
      } catch {
        row.error = '模型列表暂时读不到；仍可手填模型 ID'
      }
    } else {
      row.error = '该提供方不支持列出模型；仍可手填模型 ID'
    }
    return row
  }))
  return { ok: true, providers: rows.filter(Boolean) }
}

/**
 * Exact route capabilities for one provider/model pair. This is the only place
 * that can answer "does this model support medium reasoning, and what is its
 * real output cap" — the listing above does not disclose those fields for
 * every adapter. Only ids and capacities leave this layer, never credentials.
 */
export async function modelCapabilities(llm, provider, model, options = {}) {
  const p = String(provider || '').trim()
  const m = String(model || '').trim()
  if (!p || !m) return { ok: false, error: 'provider and model required', provider: p, model: m }
  if (!llm || typeof llm.resolveModelInfo !== 'function') {
    return { ok: false, error: '模型能力服务不可用', provider: p, model: m }
  }
  try {
    const info = await Promise.race([
      llm.resolveModelInfo(p, m),
      timeout(Number(options.timeoutMs) || MODEL_TIMEOUT_MS),
    ])
    const efforts = info && info.reasoning && Array.isArray(info.reasoning.efforts)
      ? info.reasoning.efforts.map((e) => ({
        id: String(e && e.id || ''),
        name: String(e && e.name || e && e.id || ''),
      })).filter((e) => e.id)
      : []
    return {
      ok: true,
      provider: p,
      model: m,
      contextWindow: Number(info && info.context && info.context.contextWindow) || 0,
      maxOutputTokens: Number(info && info.defaultMaxTokens) || 0,
      reasoningEfforts: efforts,
      defaultReasoningEffort: info && info.reasoning && info.reasoning.defaultEffort
        ? String(info.reasoning.defaultEffort)
        : '',
    }
  } catch (e) {
    return { ok: false, error: '模型能力暂时读不到', provider: p, model: m }
  }
}