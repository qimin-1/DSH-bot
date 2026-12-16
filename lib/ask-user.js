/**
 * Supervisor → operator questions.
 *
 * The supervisor asks one or more questions; each may offer a fixed option
 * list (single or multi select) and an optional free-text reply. Validation
 * lives here so the HTTP boundary and the model tool share one contract.
 */
export const ASK_QUESTIONS_MAX = 8
export const ASK_OPTIONS_MAX = 12

function cleanLine(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max)
}

function cleanBody(value, max) {
  return String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim().slice(0, max)
}

/**
 * Accept either `{questions:[...]}`, a single `{question, options, multi,
 * allowCustom}` or an array of question objects. Every option becomes
 * `{label, value}`; option strings are accepted as a convenience.
 */
export function normalizeAskQuestions(input) {
  let raw
  if (Array.isArray(input)) raw = input
  else if (input && typeof input === 'object' && Array.isArray(input.questions)) raw = input.questions
  else if (input && typeof input === 'object' && (typeof input.question === 'string' || typeof input.title === 'string')) raw = [input]
  else raw = []
  if (!raw.length) return { ok: false, error: '至少需要一个问题' }
  if (raw.length > ASK_QUESTIONS_MAX) return { ok: false, error: '最多 ' + ASK_QUESTIONS_MAX + ' 个问题' }
  const used = new Set()
  const questions = []
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i] && typeof raw[i] === 'object' && !Array.isArray(raw[i]) ? raw[i] : {}
    const title = cleanLine(item.title ?? item.question ?? item.text ?? '', 240)
    const detail = cleanBody(item.detail ?? item.description ?? item.note ?? '', 1200)
    if (!title) return { ok: false, error: '第 ' + (i + 1) + ' 个问题缺少标题' }
    let id = cleanLine(item.id ?? '', 48).replace(/[^\w:-]/g, '')
    if (!id) id = 'q' + (i + 1)
    if (used.has(id)) {
      let n = 2
      const base = id
      while (used.has(base + '-' + n)) n += 1
      id = base + '-' + n
    }
    used.add(id)
    const rawOptions = Array.isArray(item.options) ? item.options
      : (Array.isArray(item.choices) ? item.choices : [])
    const options = []
    for (const opt of rawOptions.slice(0, ASK_OPTIONS_MAX)) {
      const label = cleanLine(
        typeof opt === 'string' ? opt : (opt && (opt.label ?? opt.text ?? opt.title ?? opt.value) || ''),
        120,
      )
      if (!label) continue
      const value = cleanLine(opt && typeof opt === 'object' && opt.value != null ? opt.value : label, 120) || label
      if (options.some((o) => o.value === value)) continue
      options.push({ label, value })
    }
    const allowCustom = item.allowCustom !== false && item.custom !== false
    if (!options.length && !allowCustom) return { ok: false, error: '第 ' + (i + 1) + ' 个问题至少需要一个选项或允许自定义回复' }
    questions.push({
      id,
      title,
      ...(detail ? { detail } : {}),
      options,
      multi: item.multi === true || item.multiple === true,
      allowCustom,
      required: item.required !== false,
    })
  }
  return { ok: true, questions }
}

/** Validate and normalize the operator's reply against the ask's questions. */
export function normalizeAskAnswers(questions, rawAnswers) {
  const qs = Array.isArray(questions) ? questions : []
  if (!qs.length) return { ok: false, error: '问题不存在' }
  const byId = new Map()
  if (Array.isArray(rawAnswers)) {
    rawAnswers.forEach((row, index) => {
      if (!row || typeof row !== 'object') return
      const id = cleanLine(row.id ?? row.questionId ?? '', 48) || (qs[index] && qs[index].id) || ''
      if (id) byId.set(id, row)
    })
  } else if (rawAnswers && typeof rawAnswers === 'object') {
    for (const [id, row] of Object.entries(rawAnswers)) {
      if (row && typeof row === 'object') byId.set(String(id), row)
    }
  }
  const answers = []
  for (const q of qs) {
    const row = byId.get(q.id) || {}
    const rawSelected = Array.isArray(row.selected) ? row.selected
      : (row.value != null ? [row.value] : (row.selected != null ? [row.selected] : []))
    const selected = []
    for (const raw of rawSelected) {
      const needle = String(raw == null ? '' : raw).trim()
      if (!needle) continue
      const hit = (q.options || []).find((o) => o.value === needle || o.label === needle)
      if (!hit) continue
      if (!selected.some((o) => o.value === hit.value)) selected.push({ label: hit.label, value: hit.value })
      if (!q.multi) break
    }
    if (!q.multi && selected.length > 1) selected.splice(1)
    const custom = q.allowCustom === false ? '' : cleanBody(row.custom ?? row.text ?? row.other ?? '', 2000)
    const labelText = selected.map((o) => o.label).join('、')
    const text = [labelText, custom].filter(Boolean).join(custom && labelText ? '；' : '')
    if (q.required !== false && !selected.length && !custom) {
      return { ok: false, error: '请回答：' + q.title }
    }
    answers.push({
      id: q.id,
      title: q.title,
      multi: Boolean(q.multi),
      selected,
      custom,
      text,
    })
  }
  return { ok: true, answers }
}
