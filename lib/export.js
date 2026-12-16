/**
 * Transcript export. The panel offers a Markdown copy of one room so a
 * conversation can leave the browser without screenshots: messages are quoted
 * so user text cannot turn into document headings, route decisions stay as
 * italic annotations, and every other event becomes one bullet.
 */

function pad(n) {
  return String(n).padStart(2, '0')
}

/** Stable local timestamps; the room log has no timezone field. */
export function stamp(ts) {
  const d = new Date(Number(ts) || Date.now())
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function quote(text) {
  const body = String(text == null ? '' : text).replace(/\r\n/g, '\n')
  return body.split('\n').map((line) => (line ? '> ' + line : '>')).join('\n')
}

function statusLabel(status) {
  if (status === 'completed') return '已完成'
  if (status === 'in_progress') return '进行中'
  if (status === 'pending') return '待认领'
  return String(status || '')
}

/** A system line for the event kinds the panel already renders as chips. */
export function systemLine(ev, labelOf) {
  const L = labelOf || ((x) => String(x || ''))
  const d = ev.detail || {}
  if (ev.kind === 'import') return '导入模板 · ' + (d.bots || 0) + ' 位成员'
  if (ev.kind === 'remove') return '房间已移除'
  if (ev.kind === 'task-create') return '新建任务 · ' + (d.subject || d.id || '')
  if (ev.kind === 'task-update') return '任务 ' + (d.id || '') + ' · ' + statusLabel(d.status)
  if (ev.kind === 'routine') return '定时触发第 ' + ((Number(d.index) || 0) + 1) + ' 条例程'
  if (ev.kind === 'routine-error') return '例程失败 · ' + (d.error || '')
  if (ev.kind === 'resume-failed') return '续聊失败，已重建子 agent · ' + (d.error || '')
  if (ev.kind === 'hook') return 'Webhook 投递' + (d.route && d.route.name ? ' · ' + L(d.route.name) : '')
  if (ev.kind === 'room-update') return '房间信息已更新'
  if (ev.kind === 'bot-update') return '成员配置已更新 · ' + L(d.bot || '?') + (d.model ? ' · ' + d.model : '')
  if (ev.kind === 'member-add') return '新增成员 · ' + (d.label || L(d.name || '?'))
  if (ev.kind === 'basic-info') return (d.op === 'delete' ? '删除基础信息' : '更新基础信息') + (d.title ? ' · ' + d.title : '')
  if (ev.kind === 'basic-info-set') return '基础信息注入已更新 · ' + (Array.isArray(d.ids) ? d.ids.length : 0) + ' 条'
  if (ev.kind === 'archive-delete') return '删除用户信息库问答 · #' + (d.id || '')
  return String(ev.kind || 'event')
}

/**
 * Render one room transcript. `events` is oldest first; entries that never
 * carried renderable text (legacy spawn, route-debug) are skipped exactly like
 * the panel does.
 */
export function transcriptMarkdown(room, events, now = Date.now()) {
  const r = room || {}
  const bots = Array.isArray(r.bots) ? r.bots : []
  const labelOf = (slug) => {
    const b = bots.find((x) => x.name === slug)
    return (b && b.label) ? b.label : String(slug || '')
  }
  const rows = Array.isArray(events) ? events : []
  const lines = []
  lines.push('# ' + (r.title || r.name || 'Bot') + ' · DSH-Bot 对话')
  lines.push('')
  lines.push('- 导出时间：' + stamp(now))
  lines.push('- 负责人：' + (r.lead ? labelOf(r.lead) : '—'))
  lines.push('- 成员：' + (bots.map((b) => b.label || b.name).join('、') || '—'))
  if (r.goal) lines.push('- 目标：' + String(r.goal))
  lines.push('- 记录：' + rows.length + ' 条')
  lines.push('')
  if (r.instructions && String(r.instructions).trim()) {
    lines.push('## 房间说明')
    lines.push('')
    lines.push(quote(String(r.instructions).trim()))
    lines.push('')
  }
  lines.push('## 对话')
  lines.push('')
  let rendered = 0
  for (const ev of rows) {
    const d = ev.detail || {}
    if (ev.kind === 'route-debug' || ev.kind === 'spawn' || ev.kind === 'work-run' || ev.kind === 'archive') continue
    if (ev.kind === 'send' && !d.message) continue
    const at = stamp(ev.ts)
    if (ev.kind === 'route') {
      const decision = d.fallback
        ? '兜底到 ' + labelOf(d.name || 'lead') + ' · ' + (d.reason || 'low-confidence')
        : '路由到 ' + labelOf(d.name) + ' · ' + Math.round((Number(d.confidence) || 0) * 100) + '%'
      lines.push('*' + at + ' · ' + decision + '*')
      lines.push('')
      continue
    }
    if (ev.kind === 'send') {
      lines.push('### 我 · ' + at)
      lines.push('')
      if (d.quote && d.quote.text) {
        lines.push('> 引用 ' + (d.quote.bot ? labelOf(d.quote.bot) : '我') + '：' + String(d.quote.text).replace(/\s+/g, ' ').trim())
        lines.push('>')
      }
      lines.push(quote(d.message))
      lines.push('')
      rendered += 1
      continue
    }
    if (ev.kind === 'reply') {
      lines.push('### ' + labelOf(d.bot || '成员') + ' · ' + at)
      lines.push('')
      lines.push(quote(d.text))
      lines.push('')
      rendered += 1
      continue
    }
    lines.push('- ' + at + ' · ' + systemLine(ev, labelOf))
  }
  if (!rendered) {
    lines.push('_没有可导出的对话内容。_')
    lines.push('')
  }
  return lines.join('\n')
}

/** Attachment name; room names are already validated but keep this safe. */
export function exportFileName(roomName, now = Date.now(), ext = 'md') {
  const base = String(roomName || 'room').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'room'
  const d = new Date(Number(now) || Date.now())
  const tail = String(ext || 'md').toLowerCase().replace(/[^a-z0-9]+/g, '') || 'md'
  return 'teamkit-' + base + '-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.' + tail
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** A self-contained, printable transcript with no remote assets. */
export function transcriptHtml(room, events, now = Date.now()) {
  const r = room || {}
  const bots = Array.isArray(r.bots) ? r.bots : []
  const labelOf = (slug) => {
    const b = bots.find((x) => x.name === slug)
    return (b && b.label) ? b.label : String(slug || '')
  }
  const rows = Array.isArray(events) ? events : []
  const body = []
  let rendered = 0
  for (const ev of rows) {
    const d = ev.detail || {}
    if (ev.kind === 'route-debug' || ev.kind === 'spawn' || ev.kind === 'work-run' || ev.kind === 'archive') continue
    if (ev.kind === 'send' && !d.message) continue
    const at = stamp(ev.ts)
    if (ev.kind === 'route') {
      const decision = d.fallback
        ? '兜底到 ' + labelOf(d.name || 'lead') + ' · ' + (d.reason || 'low-confidence')
        : '路由到 ' + labelOf(d.name) + ' · ' + Math.round((Number(d.confidence) || 0) * 100) + '%'
      body.push('<p class="route">' + esc(at + ' · ' + decision) + '</p>')
      continue
    }
    if (ev.kind === 'send') {
      body.push('<article class="msg me"><header>我 · ' + esc(at) + '</header>'
        + (d.quote && d.quote.text ? '<blockquote>引用 ' + esc(d.quote.bot ? labelOf(d.quote.bot) : '我') + '：' + esc(d.quote.text) + '</blockquote>' : '')
        + '<div class="bubble">' + esc(d.message) + '</div></article>')
      rendered += 1
      continue
    }
    if (ev.kind === 'reply') {
      body.push('<article class="msg bot"><header>' + esc(labelOf(d.bot || '成员') + ' · ' + at) + '</header>'
        + '<div class="bubble">' + esc(d.text) + '</div></article>')
      rendered += 1
      continue
    }
    body.push('<p class="sys">' + esc(at + ' · ' + systemLine(ev, labelOf)) + '</p>')
  }
  if (!rendered) body.push('<p class="sys">没有可导出的对话内容。</p>')
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>' + esc(r.title || r.name || 'Bot') + ' · DSH-Bot 对话</title><style>'
    + 'body{margin:0;background:#f6f7fb;color:#1c2230;font:15px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC",sans-serif}'
    + 'main{max-width:860px;margin:32px auto;padding:0 20px 48px}h1{font-size:26px;margin:0 0 6px}'
    + '.meta{color:#6b7280;font-size:13px;margin-bottom:26px}.meta span{margin-right:14px}'
    + '.msg{margin:18px 0;display:flex;flex-direction:column;gap:6px}.msg.me{align-items:flex-end}'
    + '.msg header{font-size:12px;color:#6b7280}.bubble{max-width:78%;white-space:pre-wrap;overflow-wrap:anywhere;'
    + 'padding:11px 14px;border-radius:14px;background:#fff;border:1px solid #e5e7eb;box-shadow:0 2px 8px rgba(15,23,42,.05)}'
    + '.me .bubble{background:#e8f0ff;border-color:#c9dbff}.bot .bubble{background:#fff}'
    + 'blockquote{margin:0 0 6px;padding:6px 10px;border-left:3px solid #9db8e8;background:#eef4ff;color:#475569;font-size:13px;border-radius:0 8px 8px 0}'
    + '.route{text-align:center;color:#64748b;font-size:12px;font-style:italic;margin:10px 0}'
    + '.sys{color:#64748b;font-size:12px;border-top:1px dashed #e2e8f0;padding-top:6px;margin:10px 0}'
    + 'footer{margin-top:28px;color:#94a3b8;font-size:12px}'
    + '@media print{body{background:#fff}.bubble{box-shadow:none}main{margin:0}}'
    + '</style></head><body><main><h1>' + esc(r.title || r.name || 'Bot') + '</h1>'
    + '<p class="meta"><span>导出 ' + esc(stamp(now)) + '</span><span>负责人 ' + esc(r.lead ? labelOf(r.lead) : '—')
    + '</span><span>' + rows.length + ' 条记录</span></p>'
    + (r.goal ? '<p class="meta">目标：' + esc(r.goal) + '</p>' : '')
    + body.join('\n') + '<footer>由 dsh-teamkit 导出 · 本地生成，无外部资源</footer></main></body></html>'
}

/** Structured export for downstream tooling; credentials never enter events. */
export function transcriptJson(room, events, now = Date.now()) {
  const r = room || {}
  return {
    format: 'dsh-teamkit/transcript@1',
    exportedAt: Number(now) || Date.now(),
    room: {
      name: r.name || '',
      title: r.title || r.name || '',
      goal: r.goal || '',
      lead: r.lead || '',
      instructions: r.instructions || '',
      bots: (Array.isArray(r.bots) ? r.bots : []).map((b) => ({
        name: b.name, label: b.label || b.name, agent: b.agent || 'native',
        provider: b.provider || '', model: b.model || '',
      })),
      pins: Array.isArray(r.pins) ? r.pins : [],
    },
    events: Array.isArray(events) ? events : [],
  }
}