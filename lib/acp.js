/**
 * Per-bot ACP (Agent Client Protocol) bridge.
 *
 * A bot may run natively as a DSH subagent, or bind to an external agent that
 * speaks ACP over stdio. The protocol is the same one Hermes Agent exposes as
 * `hermes acp`, OpenMausBot documents as `customAcp`, and the host's own
 * `@deepseek-ai/dsh-subagent-acp` provider implements. We keep a process and a
 * session per room+bot here instead of registering one provider per command:
 * the panel edits bindings at runtime, and a bot's conversation should survive
 * more than one turn.
 *
 * Security boundaries:
 * - no shell: `spawn(command, args)` receives an argv array; message text is
 *   only ever written to stdin, never interpolated into a command line;
 * - environment variables are inherited by name from an allowlist plus the
 *   names the user explicitly lists; values are never stored in rooms.json;
 * - permission requests are denied unless the binding explicitly says allow;
 * - diagnostics and tool titles are redacted before they can become events.
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { redactSecrets, looksSecretLike } from './library.js'

export const ACP_PROTOCOL_VERSION = 1
export const ACP_MAX_COMMAND_CHARS = 500
export const ACP_MAX_CWD_CHARS = 500
export const ACP_MAX_ARGS = 32
export const ACP_MAX_ARG_CHARS = 1000
export const ACP_MAX_ENV_NAMES = 16
export const ACP_MAX_LINE_BYTES = 8 * 1024 * 1024
export const ACP_MAX_OUTPUT_CHARS = 200000
export const ACP_STDERR_BYTES = 4096
export const ACP_DEFAULT_TIMEOUT_MS = 3600000
export const ACP_DEFAULT_IDLE_MS = 1800000
export const ACP_MAX_SESSIONS = 8

/** Consumer-facing presets; the command is always editable afterwards. */
export const ACP_PRESETS = [
  {
    id: 'hermes',
    label: 'Hermes Agent',
    command: 'hermes',
    args: ['acp'],
    env: ['HERMES_HOME'],
    permission: 'reject',
    note: 'NousResearch/hermes-agent：hermes acp 的 ACP stdio 入口；先在该机器上完成 Hermes 登录。',
  },
  {
    id: 'zcode',
    label: 'ZCode ACP',
    command: 'zcode-acp',
    args: ['server'],
    env: ['ZCODE_BIN', 'ZCODE_NODE'],
    permission: 'reject',
    note: 'zcode-acp server：桥接本机 ZCode 的 headless 会话；先安装 zcode-acp-server，并让 zcode CLI 可见（或在环境变量名里继承 ZCODE_BIN/ZCODE_NODE）。',
  },
  {
    id: 'deepagents',
    label: 'Deep Agents ACP',
    command: 'deepagents-acp',
    args: [],
    env: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'],
    permission: 'reject',
    note: 'deepagents-acp：需要在其进程环境里有模型密钥；这里只传变量名，不存值。',
  },
  {
    id: 'custom',
    label: '自定义 ACP',
    command: '',
    args: [],
    env: [],
    permission: 'reject',
    note: '任何实现 ACP stdio 的命令；直接填 argv，不经过 shell。',
  },
]

/**
 * Variables an agent normally needs to start. Provider keys and other
 * credentials are deliberately absent; a binding must name them explicitly.
 */
const BASE_ENV = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE',
  'TERM', 'TMPDIR', 'TMP', 'TEMP', 'PWD',
  'SYSTEMROOT', 'SYSTEMDRIVE', 'COMSPEC', 'PATHEXT', 'WINDIR', 'USERPROFILE',
  'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)',
  'HOMEDRIVE', 'HOMEPATH', 'OS', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE',
])

/** Variables that turn an agent launch into code execution in the host. */
const DENY_ENV = new Set([
  'NODE_OPTIONS', 'NODE_PATH', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'DYLD_INSERT_LIBRARIES',
  'DYLD_LIBRARY_PATH', 'PYTHONSTARTUP', 'PYTHONPATH', 'BASH_ENV', 'ENV', 'SHELLOPTS', 'PS4',
])

export class AcpError extends Error {
  constructor(code, message, detail) {
    super(message)
    this.name = 'AcpError'
    this.code = code
    if (detail) this.detail = detail
  }
}

function str(value, max) {
  return String(value == null ? '' : value).trim().slice(0, max)
}

function hasControl(value) {
  return /[\u0000\r\n]/.test(String(value || ''))
}

/**
 * Validate and normalize one persisted binding. Only environment variable
 * NAMES are accepted; passing a map of values is rejected rather than stored.
 */
export function normalizeAcpBinding(raw, options = {}) {
  const requireCommand = options.requireCommand !== false
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const command = str(r.command, ACP_MAX_COMMAND_CHARS)
  if (!command && requireCommand) return { ok: false, error: 'ACP 命令不能为空' }
  if (hasControl(command)) return { ok: false, error: 'ACP 命令不能包含换行或空字符' }
  if (looksSecretLike(command)) return { ok: false, error: 'ACP 命令不能包含凭据；请用环境变量名传递' }
  const args = []
  if (r.args !== undefined) {
    if (!Array.isArray(r.args)) return { ok: false, error: 'ACP 参数必须是字符串数组' }
    for (const rawArg of r.args) {
      if (typeof rawArg !== 'string') return { ok: false, error: 'ACP 参数必须是字符串数组' }
      const arg = rawArg.slice(0, ACP_MAX_ARG_CHARS)
      if (hasControl(arg)) return { ok: false, error: 'ACP 参数不能包含换行或空字符' }
      if (looksSecretLike(arg)) return { ok: false, error: 'ACP 参数不能包含凭据；请用环境变量名传递' }
      // A blank line in the arguments editor is not an argument; a line of
      // spaces was passed to the agent as one.
      if (arg.trim()) args.push(arg)
      if (args.length > ACP_MAX_ARGS) return { ok: false, error: 'ACP 参数最多 ' + ACP_MAX_ARGS + ' 个' }
    }
  }
  let cwd = str(r.cwd, ACP_MAX_CWD_CHARS)
  if (cwd) {
    if (hasControl(cwd)) return { ok: false, error: 'ACP 工作目录不能包含换行或空字符' }
    if (!path.isAbsolute(cwd)) return { ok: false, error: 'ACP 工作目录必须是绝对路径' }
  }
  const env = []
  if (r.env !== undefined) {
    if (!Array.isArray(r.env)) return { ok: false, error: 'ACP 环境变量必须是名称数组' }
    for (const rawName of r.env) {
      if (typeof rawName !== 'string') return { ok: false, error: 'ACP 环境变量必须是名称数组' }
      const name = rawName.trim()
      if (!name) continue
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name)) return { ok: false, error: 'ACP 环境变量名不合法：' + name.slice(0, 64) }
      if (DENY_ENV.has(name.toUpperCase())) return { ok: false, error: 'ACP 不允许继承 ' + name + '（会改变进程加载行为）' }
      if (!env.includes(name)) env.push(name)
      if (env.length > ACP_MAX_ENV_NAMES) return { ok: false, error: 'ACP 环境变量最多 ' + ACP_MAX_ENV_NAMES + ' 个' }
    }
  }
  const permission = r.permission === 'allow' ? 'allow' : (r.permission === 'ask' ? 'ask' : 'reject')
  const preset = str(r.preset, 32)
  if (preset && !/^[a-z][a-z0-9-]{0,31}$/.test(preset)) return { ok: false, error: 'ACP 预设标识不合法' }
  return { ok: true, value: { preset, command, args, cwd, env, permission } }
}

/** Stable value used to decide whether a running session must be replaced. */
export function acpSignature(binding) {
  const r = normalizeAcpBinding(binding, { requireCommand: false })
  return r.ok ? JSON.stringify(r.value) : ''
}

function readEnv(name) {
  if (Object.prototype.hasOwnProperty.call(process.env, name)) return process.env[name]
  if (process.platform === 'win32') {
    const hit = Object.keys(process.env).find((k) => k.toUpperCase() === name.toUpperCase())
    if (hit) return process.env[hit]
  }
  return undefined
}

/** Build the child environment without ever materializing stored secret values. */
export function acpEnvironment(names) {
  const wanted = new Set(Array.isArray(names) ? names : [])
  const out = {}
  for (const key of Object.keys(process.env)) {
    if (BASE_ENV.has(key.toUpperCase()) || wanted.has(key)) out[key] = process.env[key]
  }
  // On Windows Node may expose `Path` while the allowlist is upper-case; copy
  // any explicitly named variable that a case-insensitive lookup finds.
  for (const name of wanted) {
    if (Object.prototype.hasOwnProperty.call(out, name)) continue
    const value = readEnv(name)
    if (value !== undefined) out[name] = value
  }
  return out
}

function contentText(content) {
  if (content == null) return ''
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map(contentText).join('')
  if (typeof content === 'object' && content.type === 'text' && typeof content.text === 'string') return content.text
  return ''
}

function stopReasonOf(reason) {
  switch (reason) {
    case 'end_turn': return 'completed'
    case 'max_tokens': return 'max-tokens'
    case 'refusal': return 'refusal'
    case 'cancelled': return 'aborted'
    case 'max_turn_requests': return 'error'
    default: return 'error'
  }
}

function permissionDecision(policy, params) {
  const options = params && Array.isArray(params.options) ? params.options : []
  const allow = options.find((o) => o && (o.kind === 'allow_once' || o.kind === 'allow_always'))
  if (policy === 'allow' && allow) {
    return { allowed: true, response: { outcome: { outcome: 'selected', optionId: allow.optionId } } }
  }
  // `ask` is the third policy: the request is neither granted nor refused here.
  // The caller turns it into an operator approval card and answers later; a
  // static reject made every ACP bot useless, and a static allow was no gate.
  if (policy === 'ask') return { allowed: false, pending: true, allowOptionId: allow ? allow.optionId : '' }
  return { allowed: false, response: { outcome: { outcome: 'cancelled' } } }
}

/** The response an ACP agent gets once the operator decided. */
export function permissionResponse(decision, allowOptionId) {
  if (decision === 'approve' || decision === 'allow-session') {
    return { outcome: { outcome: 'selected', optionId: allowOptionId || 'allow_once' } }
  }
  return { outcome: { outcome: 'cancelled' } }
}

/** A redacted one-line reason for a spawn/exit failure. */
function diagnosticFrom(client, error) {
  const parts = []
  if (error) parts.push(String(error.message || error))
  if (client && client.stderr) {
    // Keep the useful error line, not the Node stack frames: a failed command
    // should read as "Cannot find module X", not 500 characters of loader
    // internals repeated in every transcript and event.
    const lines = String(client.stderr).split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^at\s/.test(l) && !/^node:internal\//.test(l)
        && !/^\^+$/.test(l) && !/^throw err/.test(l) && !/^Node\.js v/.test(l))
    const errors = lines.filter((l) => /\berror\b/i.test(l))
    if (errors.length) parts.push(errors[errors.length - 1])
    else if (lines.length) parts.push(lines.slice(-2).join(' · '))
  }
  return redactSecrets(parts.join(' · ')).replace(/\s+/g, ' ').trim().slice(0, 500)
}

/**
 * One ACP child process and one session. The manager owns restart/eviction;
 * this class only owns the protocol, the session, and cancellation.
 */
export class AcpClient {
  constructor(binding, options = {}) {
    const normalized = normalizeAcpBinding(binding)
    if (!normalized.ok) throw new AcpError('ACP_BINDING', normalized.error)
    this.binding = normalized.value
    this.options = options
    this.spawnImpl = options.spawnImpl || spawn
    this.baseCwd = options.baseCwd || process.cwd()
    this.timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.floor(options.timeoutMs)
      : ACP_DEFAULT_TIMEOUT_MS
    this.cancelGraceMs = Number.isFinite(options.cancelGraceMs) && options.cancelGraceMs >= 0
      ? Math.floor(options.cancelGraceMs)
      : 1200
    this.child = null
    this.sessionId = ''
    this.agentInfo = null
    this.protocolVersion = 0
    this.nextId = 1
    this.pending = new Map()
    this.buffer = ''
    this.stderr = ''
    this.closed = false
    this.exited = false
    this.exitCode = null
    this.exitSignal = ''
    this.exitError = null
    this.active = null
    this.startPromise = null
    this.permission = { allowed: 0, denied: 0 }
  }

  get alive() {
    return Boolean(this.child) && !this.closed && !this.exited
  }

  /** True until this client is explicitly closed or its process exits. */
  get usable() {
    return !this.closed && !this.exited
  }

  /** Start the child, initialize ACP, and create one session. */
  async start() {
    if (this.sessionId) return this.info()
    if (this.closed) throw new AcpError('ACP_CLOSED', 'ACP 会话已关闭')
    if (this.startPromise) return this.startPromise
    this.startPromise = (async () => {
      if (this.exited) throw new AcpError('ACP_EXIT', 'ACP 进程已退出', diagnosticFrom(this, this.exitError))
      const cwd = this.binding.cwd || this.baseCwd
      let child
      try {
        child = this.spawnImpl(this.binding.command, this.binding.args, {
          cwd,
          env: acpEnvironment(this.binding.env),
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',
          windowsHide: true,
        })
      } catch (e) {
        this.closed = true
        throw new AcpError('ACP_SPAWN', '无法启动 ACP agent：' + (e && e.message), diagnosticFrom(this, e))
      }
      this.child = child
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      child.stdout.on('data', (chunk) => this.#onStdout(chunk))
      child.stderr.on('data', (chunk) => {
        this.stderr = (this.stderr + String(chunk)).slice(-ACP_STDERR_BYTES)
      })
      // A write after the child closed its stdin emits an async stream error;
      // without a listener Node would crash the host on an unhandled 'error'.
      child.stdin.on('error', (e) => {
        this.exitError = e
        this.exited = true
        this.#failAll(new AcpError(
          'ACP_EXIT',
          'ACP stdin 已关闭：' + (e && e.message),
          diagnosticFrom(this, e),
        ))
      })
      child.on('error', (e) => {
        this.exitError = e
        this.exited = true
        this.#failAll(new AcpError('ACP_SPAWN', 'ACP 进程启动失败：' + (e && e.message), diagnosticFrom(this, e)))
      })
      child.on('exit', (code, signal) => {
        this.exitCode = code
        this.exitSignal = signal || ''
        this.exited = true
      })
      // `close` fires after stderr has been drained; failing on `exit` alone can
      // lose the one line that explains why the agent died.
      child.on('close', () => {
        if (this.closed) return
        this.#failAll(new AcpError(
          'ACP_EXIT',
          'ACP 进程已退出（' + (this.exitSignal ? 'signal ' + this.exitSignal : 'code ' + this.exitCode) + '）',
          diagnosticFrom(this, this.exitError),
        ))
      })
      try {
        // protocolVersion/clientCapabilities match the host's official ACP
        // provider and OpenMausBot's customAcp client: no client-side fs or
        // terminal tools, so the external agent uses its own runtime.
        const init = await this.request('initialize', {
          protocolVersion: ACP_PROTOCOL_VERSION,
          clientInfo: { name: 'dsh-teamkit', version: '0.21.0' },
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
        }, { timeoutMs: Math.min(this.timeoutMs, 30000) })
        this.agentInfo = init && init.agentInfo ? init.agentInfo : null
        this.protocolVersion = Number(init && init.protocolVersion) || ACP_PROTOCOL_VERSION
        const session = await this.request('session/new', { cwd, mcpServers: [] }, {
          timeoutMs: Math.min(this.timeoutMs, 30000),
        })
        const id = session && (session.sessionId || session.id)
        if (typeof id !== 'string' || !id) {
          throw new AcpError('ACP_PROTOCOL', 'ACP agent 没有返回 session id')
        }
        this.sessionId = id
        return this.info()
      } catch (e) {
        await this.close()
        if (e instanceof AcpError) throw e
        throw new AcpError('ACP_START', 'ACP 启动失败：' + (e && e.message), diagnosticFrom(this, e))
      }
    })()
    try {
      return await this.startPromise
    } finally {
      // A failed start is terminal for this client; the manager will create a
      // fresh one on the next send. Keeping the rejected promise would hide a
      // corrected command behind a stale failure.
      if (!this.sessionId && this.closed) this.startPromise = null
    }
  }

  info() {
    return {
      sessionId: this.sessionId,
      protocolVersion: this.protocolVersion,
      agentInfo: this.agentInfo,
    }
  }

  /**
   * Send one prompt. Only one prompt runs at a time; the manager queues calls.
   * Cancellation sends `session/cancel`, waits briefly for the agent to settle,
   * then closes the process so a late response cannot poison the next turn.
   */
  async prompt(text, options = {}) {
    const body = String(text == null ? '' : text)
    if (!body.trim()) throw new AcpError('ACP_PROMPT', 'ACP 提示不能为空')
    const signal = options.signal
    const abortStartup = signal ? () => { void this.close() } : null
    if (abortStartup) signal.addEventListener('abort', abortStartup, { once: true })
    try {
      await this.start()
    } catch (e) {
      if (signal && signal.aborted) {
        await this.close()
        throw new AcpError('ACP_CANCELLED', 'ACP 回合已取消')
      }
      throw e
    } finally {
      if (abortStartup) signal.removeEventListener('abort', abortStartup)
    }
    if (signal && signal.aborted) {
      // A cancel during the handshake must not leave a freshly-started child
      // running with no prompt attached.
      await this.close()
      throw new AcpError('ACP_CANCELLED', 'ACP 回合已取消')
    }
    if (this.active) throw new AcpError('ACP_BUSY', '该 ACP 会话已有回合在运行')
    this.permission = { allowed: 0, denied: 0 }
    const startedAt = Date.now()
    const active = {
      text: '',
      truncated: false,
      onUpdate: typeof options.onUpdate === 'function' ? options.onUpdate : null,
      onTool: typeof options.onTool === 'function' ? options.onTool : null,
      onPermission: typeof options.onPermission === 'function' ? options.onPermission : null,
    }
    this.active = active
    let aborted = false
    let cancelTimer = null
    let cancelReject = null
    const cancelWait = new Promise((resolve, reject) => {
      cancelReject = reject
    })
    const onAbort = () => {
      if (aborted) return
      aborted = true
      if (this.sessionId) this.notify('session/cancel', { sessionId: this.sessionId })
      cancelTimer = setTimeout(() => {
        cancelReject(new AcpError('ACP_CANCELLED', 'ACP 回合已取消'))
      }, this.cancelGraceMs)
      cancelTimer.unref?.()
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    try {
      const response = await Promise.race([
        this.request('session/prompt', {
          sessionId: this.sessionId,
          prompt: [{ type: 'text', text: body }],
        }, { timeoutMs: this.timeoutMs }),
        cancelWait,
      ])
      const stopReason = stopReasonOf(response && response.stopReason)
      if (stopReason === 'aborted') throw new AcpError('ACP_CANCELLED', 'ACP 回合已取消')
      if (stopReason !== 'completed') {
        throw new AcpError(
          'ACP_STOP',
          'ACP 回合未完成：' + stopReason,
          this.permission.denied ? '工具权限被拒绝（permission=reject）' : '',
        )
      }
      return {
        text: active.text,
        truncated: active.truncated,
        stopReason,
        sessionId: this.sessionId,
        elapsedMs: Date.now() - startedAt,
        permission: { ...this.permission },
      }
    } catch (e) {
      if (aborted && !(e instanceof AcpError && e.code === 'ACP_CANCELLED')) {
        throw new AcpError('ACP_CANCELLED', 'ACP 回合已取消')
      }
      throw e
    } finally {
      if (signal) signal.removeEventListener('abort', onAbort)
      if (cancelTimer) clearTimeout(cancelTimer)
      this.active = null
      // A permission request cannot outlive the turn that asked for it.
      this.pendingPermissions?.clear()
      if (aborted) await this.close()
    }
  }

  /**
   * Answer a held permission request. The ACP agent is blocked on this id, so
   * exactly one decision reaches it; a second call is a no-op. The decision is
   * also reported to the live listener, so a panel row that waited for it can
   * stop waiting.
   */
  resolvePermission(requestId, decision) {
    const key = String(requestId)
    const held = this.pendingPermissions && this.pendingPermissions.get(key)
    if (!held) return { ok: false, error: 'no pending permission ' + key }
    this.pendingPermissions.delete(key)
    this.#respond(held.id, permissionResponse(decision, held.allowOptionId))
    const allowed = decision === 'approve' || decision === 'allow-session'
    if (allowed) this.permission.allowed += 1
    else this.permission.denied += 1
    try {
      const original = held.event && held.event.requestId
      this.active?.onPermission?.({
        ...(held.event || {}), requestId: original === undefined ? key : original,
        decision: allowed ? 'allowed' : 'denied',
      })
    } catch { /* a listener must not break the protocol */ }
    return { ok: true, requestId: key }
  }

  /** Send a JSON-RPC notification; write failures are non-fatal. */
  notify(method, params) {
    try { this.#write({ jsonrpc: '2.0', method, params }) } catch { /* process already gone */ }
  }

  async close() {
    if (this.closed && !this.child) return
    const wasClosed = this.closed
    this.closed = true
    this.#failAll(new AcpError('ACP_CLOSED', 'ACP 会话已关闭'))
    const child = this.child
    if (!child) return
    if (wasClosed && this.exited) return
    try { child.stdin.end() } catch { /* already closed */ }
    const exited = new Promise((resolve) => {
      if (this.exited) resolve()
      else child.once('exit', resolve)
    })
    const wait = (ms) => new Promise((resolve) => {
      const t = setTimeout(resolve, ms)
      t.unref?.()
    })
    await Promise.race([exited, wait(800)])
    if (!this.exited) {
      this.#signal('SIGTERM')
      await Promise.race([exited, wait(1200)])
    }
    if (!this.exited) this.#signal('SIGKILL')
  }

  #signal(name) {
    const child = this.child
    if (!child || !child.pid) return
    try {
      if (process.platform !== 'win32') process.kill(-child.pid, name)
      else child.kill(name)
    } catch {
      try { child.kill(name) } catch { /* already gone */ }
    }
  }

  #write(message) {
    const child = this.child
    if (!child || !child.stdin || !child.stdin.writable) {
      throw new AcpError('ACP_CLOSED', 'ACP 进程 stdin 已关闭')
    }
    child.stdin.write(JSON.stringify(message) + '\n')
  }

  #request(method, params, timeoutMs, signal) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      let timer = null
      const cleanup = () => {
        if (timer) clearTimeout(timer)
        if (signal) signal.removeEventListener('abort', onAbort)
        this.pending.delete(id)
      }
      const settleResolve = (value) => { cleanup(); resolve(value) }
      const settleReject = (error) => { cleanup(); reject(error) }
      const onAbort = () => settleReject(new AcpError('ACP_CANCELLED', 'ACP 请求已取消'))
      if (signal) signal.addEventListener('abort', onAbort, { once: true })
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          settleReject(new AcpError('ACP_TIMEOUT', 'ACP 请求超时：' + method))
        }, timeoutMs)
        timer.unref?.()
      }
      this.pending.set(id, { resolve: settleResolve, reject: settleReject, method })
      try {
        this.#write({ jsonrpc: '2.0', id, method, params })
      } catch (e) {
        settleReject(e instanceof AcpError ? e : new AcpError('ACP_CLOSED', String(e && e.message || e)))
      }
    })
  }

  request(method, params, options = {}) {
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : this.timeoutMs
    return this.#request(method, params, timeoutMs, options.signal)
  }

  #failAll(error) {
    for (const entry of this.pending.values()) {
      try { entry.reject(error) } catch { /* already settled */ }
    }
    this.pending.clear()
  }

  #onStdout(chunk) {
    this.buffer += String(chunk)
    if (this.buffer.length > ACP_MAX_LINE_BYTES) {
      this.buffer = ''
      this.#failAll(new AcpError('ACP_PROTOCOL', 'ACP 输出行过大（超过 ' + ACP_MAX_LINE_BYTES + ' 字节）'))
      void this.close()
      return
    }
    let idx
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '')
      this.buffer = this.buffer.slice(idx + 1)
      if (!line.trim()) continue
      let message
      try { message = JSON.parse(line) } catch { continue }
      this.#onMessage(message)
    }
  }

  #onMessage(message) {
    if (!message || typeof message !== 'object') return
    if (Array.isArray(message)) {
      for (const item of message) this.#onMessage(item)
      return
    }
    // A request from the agent needs a response, even when we do not support it.
    if (message.method && message.id !== undefined) {
      this.#onAgentRequest(message)
      return
    }
    if (message.method) {
      this.#onNotification(message)
      return
    }
    if (message.id === undefined) return
    const pending = this.pending.get(message.id)
    if (!pending) return
    if (message.error) {
      const error = new AcpError(
        'ACP_RPC',
        'ACP agent 返回错误：' + redactSecrets(String(message.error.message || 'unknown')).slice(0, 300),
        diagnosticFrom(this, null),
      )
      pending.reject(error)
      return
    }
    pending.resolve(message.result)
  }

  #onAgentRequest(message) {
    if (message.method === 'session/request_permission') {
      const params = message.params || {}
      const decision = permissionDecision(this.binding.permission, params)
      const tool = params.toolCall || {}
      const event = {
        decision: decision.pending ? 'pending' : (decision.allowed ? 'allowed' : 'denied'),
        toolKind: String(tool.kind || tool.title || 'other').slice(0, 32),
        title: redactSecrets(String(tool.title || '')).replace(/\s+/g, ' ').trim().slice(0, 120),
        ...(decision.pending ? { requestId: message.id, allowOptionId: decision.allowOptionId } : {}),
      }
      if (!decision.pending) {
        if (decision.allowed) this.permission.allowed += 1
        else this.permission.denied += 1
      }
      this.active?.onPermission?.(event)
      // A pending request is answered by the operator later; hold the JSON-RPC
      // id so the same request can be resolved once and only once.
      if (decision.pending) {
        const key = String(message.id)
        this.pendingPermissions ??= new Map()
        this.pendingPermissions.set(key, { id: message.id, allowOptionId: decision.allowOptionId, event })
        return
      }
      this.#respond(message.id, decision.response)
      return
    }
    // Guarded like every other write: a request that arrives while stdin is
    // already closed must not throw out of the stream handler.
    try {
      this.#write({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32601, message: 'Method not found: ' + String(message.method) },
      })
    } catch { /* process already gone */ }
  }

  #respond(id, result) {
    try { this.#write({ jsonrpc: '2.0', id, result }) } catch { /* process already gone */ }
  }

  #onNotification(message) {
    if (message.method !== 'session/update') return
    const update = message.params && message.params.update
    if (!update || typeof update !== 'object') return
    const kind = String(update.sessionUpdate || '')
    if (kind === 'agent_message_chunk') {
      const text = contentText(update.content)
      if (!text || !this.active) return
      if (this.active.text.length + text.length > ACP_MAX_OUTPUT_CHARS) {
        const room = Math.max(0, ACP_MAX_OUTPUT_CHARS - this.active.text.length)
        this.active.text += text.slice(0, room)
        this.active.truncated = true
      } else {
        this.active.text += text
      }
      this.active.onUpdate?.({ text, total: this.active.text.length })
      return
    }
    if (kind === 'tool_call' || kind === 'tool_call_update') {
      const call = update.toolCall || update
      const event = {
        id: String(call.toolCallId || update.toolCallId || '').slice(0, 80),
        kind: String(call.kind || 'other').slice(0, 32),
        title: redactSecrets(String(call.title || '')).replace(/\s+/g, ' ').trim().slice(0, 120),
        status: String(call.status || (kind === 'tool_call' ? 'pending' : 'in_progress')).slice(0, 24),
      }
      this.active?.onTool?.(event)
    }
  }
}

/**
 * Process/session cache. A room+bot maps to one client; changing the binding
 * closes the old process, and idle sessions are evicted so a forgotten bot
 * does not pin an agent process forever.
 */
export class AcpManager {
  constructor(options = {}) {
    this.timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.floor(options.timeoutMs)
      : ACP_DEFAULT_TIMEOUT_MS
    this.idleMs = Number.isFinite(options.idleMs) && options.idleMs > 0
      ? Math.floor(options.idleMs)
      : ACP_DEFAULT_IDLE_MS
    this.maxSessions = Number.isFinite(options.maxSessions) && options.maxSessions > 0
      ? Math.floor(options.maxSessions)
      : ACP_MAX_SESSIONS
    this.baseCwd = options.baseCwd || process.cwd()
    this.spawnImpl = options.spawnImpl || spawn
    this.cancelGraceMs = options.cancelGraceMs
    this.entries = new Map()
    this.timer = setInterval(() => { void this.sweep() }, Math.min(60000, this.idleMs))
    this.timer.unref?.()
  }

  #key(room, bot) {
    return String(room || '') + '\u0000' + String(bot || '')
  }

  #newEntry(key, binding, baseCwd = this.baseCwd) {
    return {
      key,
      binding,
      baseCwd,
      signature: acpSignature(binding),
      client: new AcpClient(binding, {
        timeoutMs: this.timeoutMs,
        baseCwd,
        spawnImpl: this.spawnImpl,
        cancelGraceMs: this.cancelGraceMs,
      }),
      tail: Promise.resolve(),
      active: false,
      lastUsed: Date.now(),
    }
  }

  async #discard(entry) {
    // A binding change can replace the map entry while the old turn is still
    // unwinding; only the entry that is still current may be removed.
    if (this.entries.get(entry.key) === entry) this.entries.delete(entry.key)
    try { await entry.client.close() } catch { /* already gone */ }
  }

  async send(room, bot, binding, text, options = {}) {
    const normalized = normalizeAcpBinding(binding)
    if (!normalized.ok) throw new AcpError('ACP_BINDING', normalized.error)
    const key = this.#key(room, bot)
    let entry = this.entries.get(key)
    const signature = acpSignature(normalized.value)
    const baseCwd = options.baseCwd ? path.resolve(String(options.baseCwd)) : this.baseCwd
    if (entry && (entry.signature !== signature || !entry.client.usable || entry.baseCwd !== baseCwd)) {
      await this.#discard(entry)
      entry = null
    }
    if (!entry) {
      entry = this.#newEntry(key, normalized.value, baseCwd)
      this.entries.set(key, entry)
    }
    entry.lastUsed = Date.now()
    const run = entry.tail.then(async () => {
      entry.active = true
      entry.lastUsed = Date.now()
      try {
        return await entry.client.prompt(text, options)
      } finally {
        entry.active = false
        entry.lastUsed = Date.now()
        if (!entry.client.usable) await this.#discard(entry)
      }
    })
    entry.tail = run.then(() => undefined, () => undefined)
    try {
      return await run
    } finally {
      void this.trim()
    }
  }

  async test(binding, options = {}) {
    const normalized = normalizeAcpBinding(binding)
    if (!normalized.ok) throw new AcpError('ACP_BINDING', normalized.error)
    const client = new AcpClient(normalized.value, {
      timeoutMs: Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 15000,
      baseCwd: this.baseCwd,
      spawnImpl: this.spawnImpl,
    })
    const startedAt = Date.now()
    try {
      const info = await client.start()
      return { ...info, elapsedMs: Date.now() - startedAt }
    } finally {
      await client.close()
    }
  }

  async close(room, bot) {
    const key = this.#key(room, bot)
    const entry = this.entries.get(key)
    if (!entry) return false
    await this.#discard(entry)
    return true
  }

  /** Answer a held permission on the client that owns (room, bot). */
  resolvePermission(room, bot, requestId, decision) {
    const entry = this.entries.get(this.#key(room, bot))
    if (!entry) return { ok: false, error: 'no ACP session for ' + room + '/' + bot }
    return entry.client.resolvePermission(requestId, decision)
  }

  async closeRoom(room) {
    const prefix = String(room || '') + '\u0000'
    const found = []
    for (const [key, entry] of this.entries) if (key.startsWith(prefix)) found.push(entry)
    await Promise.all(found.map((entry) => this.#discard(entry)))
  }

  async closeAll() {
    const found = Array.from(this.entries.values())
    this.entries.clear()
    await Promise.all(found.map((entry) => entry.client.close().catch(() => {})))
  }

  /** Close the least-recently-used idle sessions above the cap. */
  async trim() {
    if (this.entries.size <= this.maxSessions) return
    const idle = Array.from(this.entries.values())
      .filter((e) => !e.active)
      .sort((a, b) => a.lastUsed - b.lastUsed)
    while (this.entries.size > this.maxSessions && idle.length) {
      const entry = idle.shift()
      await this.#discard(entry)
    }
  }

  async sweep(now = Date.now()) {
    const stale = Array.from(this.entries.values())
      .filter((e) => !e.active && now - e.lastUsed > this.idleMs)
    await Promise.all(stale.map((entry) => this.#discard(entry)))
  }

  stats() {
    let active = 0
    for (const entry of this.entries.values()) if (entry.active) active += 1
    return { sessions: this.entries.size, active, maxSessions: this.maxSessions }
  }

  async dispose() {
    clearInterval(this.timer)
    await this.closeAll()
  }
}

/** Start, handshake and close a binding without keeping a session. */
export async function testAcpBinding(binding, options = {}) {
  const manager = new AcpManager(options)
  try { return await manager.test(binding, options) } finally { await manager.dispose() }
}