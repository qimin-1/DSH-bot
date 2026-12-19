/**
 * Per-bot local CLI bridge.
 *
 * Some agent CLIs do not expose an ACP endpoint. A bot may bind one through
 * this module instead: every turn starts the command with an argv array, writes
 * the prompt to stdin, and reads the final text from stdout. It is deliberately
 * one process per turn, because interactive TUIs have no stable protocol and
 * keeping a TTY alive would turn pane rendering into the bot's transcript.
 *
 * Security boundaries mirror the ACP bridge:
 * - no shell: `spawn(command, args)` receives an argv array and prompt text is
 *   only ever written to stdin, never interpolated into a command line;
 * - environment variables are inherited by name from an allowlist plus the
 *   names the user explicitly lists; values are never stored in rooms.json;
 * - stdout/stderr are bounded and ANSI control sequences are removed;
 * - cancellation and timeout kill the process group instead of leaking a CLI.
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { acpEnvironment } from './acp.js'
import { redactSecrets, looksSecretLike } from './library.js'

export const CLI_MAX_COMMAND_CHARS = 500
export const CLI_MAX_CWD_CHARS = 500
export const CLI_MAX_ARGS = 32
export const CLI_MAX_ARG_CHARS = 1000
export const CLI_MAX_ENV_NAMES = 16
export const CLI_MAX_OUTPUT_CHARS = 200000
export const CLI_MAX_PROMPT_CHARS = 400000
export const CLI_STDERR_BYTES = 4096
export const CLI_DEFAULT_TIMEOUT_MS = 3600000
export const CLI_DEFAULT_CANCEL_GRACE_MS = 1200

/** Same variables a CLI normally needs; provider keys stay out unless named. */
const DENY_ENV = new Set([
  'NODE_OPTIONS', 'NODE_PATH', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'DYLD_INSERT_LIBRARIES',
  'DYLD_LIBRARY_PATH', 'PYTHONSTARTUP', 'PYTHONPATH', 'BASH_ENV', 'ENV', 'SHELLOPTS', 'PS4',
])

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/

export class CliError extends Error {
  constructor(code, message, detail) {
    super(message)
    this.name = 'CliError'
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
 * Validate and normalize one persisted CLI binding. Only environment variable
 * NAMES are accepted; passing a map of values is rejected rather than stored.
 */
export function normalizeCliBinding(raw, options = {}) {
  const requireCommand = options.requireCommand !== false
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const command = str(r.command, CLI_MAX_COMMAND_CHARS)
  if (!command && requireCommand) return { ok: false, error: 'CLI 命令不能为空' }
  if (hasControl(command)) return { ok: false, error: 'CLI 命令不能包含换行或空字符' }
  if (looksSecretLike(command)) return { ok: false, error: 'CLI 命令不能包含凭据；请用环境变量名传递' }
  const args = []
  if (r.args !== undefined) {
    if (!Array.isArray(r.args)) return { ok: false, error: 'CLI 参数必须是字符串数组' }
    for (const rawArg of r.args) {
      if (typeof rawArg !== 'string') return { ok: false, error: 'CLI 参数必须是字符串数组' }
      const arg = rawArg.slice(0, CLI_MAX_ARG_CHARS)
      if (hasControl(arg)) return { ok: false, error: 'CLI 参数不能包含换行或空字符' }
      if (looksSecretLike(arg)) return { ok: false, error: 'CLI 参数不能包含凭据；请用环境变量名传递' }
      // A blank line in the arguments editor is not an argument. It used to be
      // passed to the CLI as an empty positional, where it broke the command.
      if (arg.trim()) args.push(arg)
    }
    if (args.length > CLI_MAX_ARGS) return { ok: false, error: 'CLI 参数最多 ' + CLI_MAX_ARGS + ' 个' }
  }
  const cwd = str(r.cwd, CLI_MAX_CWD_CHARS)
  if (cwd && (!path.isAbsolute(cwd) || hasControl(cwd))) {
    return { ok: false, error: 'CLI 工作目录必须是绝对路径' }
  }
  const env = []
  if (r.env !== undefined) {
    if (!Array.isArray(r.env)) return { ok: false, error: 'CLI 环境变量必须是名称数组' }
    for (const rawName of r.env) {
      const name = str(rawName, 128)
      if (!name) continue
      if (!ENV_NAME.test(name)) return { ok: false, error: '环境变量名不合法：' + name.slice(0, 40) }
      if (DENY_ENV.has(name.toUpperCase())) return { ok: false, error: '不能继承环境变量 ' + name }
      if (!env.includes(name)) env.push(name)
    }
    if (env.length > CLI_MAX_ENV_NAMES) return { ok: false, error: 'CLI 环境变量最多 ' + CLI_MAX_ENV_NAMES + ' 个' }
  }
  return {
    ok: true,
    value: {
      preset: str(r.preset, 64),
      command,
      args,
      cwd,
      env,
    },
  }
}

export function cliSignature(binding) {
  const r = normalizeCliBinding(binding, { requireCommand: false })
  return r.ok ? JSON.stringify(r.value) : ''
}

/** Strip terminal control sequences and normalise the final answer. */
export function cleanCliOutput(value) {
  return String(value == null ? '' : value)
    .replace(/\u001B\][^\u0007]*(?:\u0007|\u001B\\)/g, '')
    .replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u0000/g, '')
    .trim()
}

function diagnostic(stderr, error) {
  const parts = []
  if (error) parts.push(String(error.message || error))
  if (stderr) {
    const lines = String(stderr).split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !/^at\s/.test(line) && !/^node:internal\//.test(line)
        && !/^\^+$/.test(line) && !/^throw err/.test(line) && !/^Node\.js v/.test(line)
        && !/^requireStack:/.test(line) && !/^[{}[\],]+$/.test(line))
    const errors = lines.filter((line) => /\berror\b/i.test(line))
    if (errors.length) parts.push(errors[errors.length - 1])
    else if (lines.length) parts.push(lines.slice(-2).join(' · '))
  }
  return redactSecrets(parts.join(' · ')).replace(/\s+/g, ' ').trim().slice(0, 500)
}

function killTree(child) {
  if (!child || !child.pid) return
  if (process.platform === 'win32') {
    // child.kill only reaches the wrapper; agent CLIs often spawn children.
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore', windowsHide: true,
      })
      killer.unref?.()
    } catch { /* already gone */ }
    try { child.kill('SIGKILL') } catch { /* already gone */ }
    return
  }
  try { process.kill(-child.pid, 'SIGTERM') } catch {
    try { child.kill('SIGTERM') } catch { /* already gone */ }
  }
  const timer = setTimeout(() => {
    try { process.kill(-child.pid, 'SIGKILL') } catch {
      try { child.kill('SIGKILL') } catch { /* already gone */ }
    }
  }, CLI_DEFAULT_CANCEL_GRACE_MS)
  timer.unref?.()
}

/**
 * Run one non-interactive CLI turn. The returned text is stdout, stripped of
 * ANSI controls. A non-zero exit is a failure even when the CLI printed text:
 * treating a diagnostic as an answer is worse than showing the exit error.
 */
export function runCli(binding, text, options = {}) {
  const normalized = normalizeCliBinding(binding)
  if (!normalized.ok) return Promise.reject(new CliError('CLI_BINDING', normalized.error))
  const prompt = String(text == null ? '' : text)
  if (!prompt.trim()) return Promise.reject(new CliError('CLI_PROMPT', 'CLI 提示不能为空'))
  if (prompt.length > CLI_MAX_PROMPT_CHARS) {
    return Promise.reject(new CliError('CLI_PROMPT', 'CLI 提示过长（超过 ' + CLI_MAX_PROMPT_CHARS + ' 字符）'))
  }
  const value = normalized.value
  const signal = options.signal
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? Math.floor(options.timeoutMs)
    : CLI_DEFAULT_TIMEOUT_MS
  const maxOutputChars = Number.isFinite(options.maxOutputChars) && options.maxOutputChars > 0
    ? Math.floor(options.maxOutputChars)
    : CLI_MAX_OUTPUT_CHARS
  const spawnImpl = options.spawnImpl || spawn
  const cwd = value.cwd || options.baseCwd || process.cwd()

  return new Promise((resolve, reject) => {
    let child
    let stdout = ''
    let stderr = ''
    let truncated = false
    let settled = false
    let timedOut = false
    let aborted = false
    let timer = null
    let grace = null
    const startedAt = Date.now()
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (grace) clearTimeout(grace)
      if (signal) signal.removeEventListener('abort', onAbort)
      fn(value)
    }
    const fail = (error) => finish(reject, error)
    const killLater = () => {
      killTree(child)
      grace = setTimeout(() => {
        fail(new CliError(aborted ? 'CLI_CANCELLED' : 'CLI_TIMEOUT',
          aborted ? 'CLI 回合已取消' : 'CLI 回合超时'))
      }, CLI_DEFAULT_CANCEL_GRACE_MS + 800)
      grace.unref?.()
    }
    const onAbort = () => {
      if (settled) return
      aborted = true
      killLater()
    }
    if (signal && signal.aborted) {
      fail(new CliError(
        signal.reason && signal.reason.name === 'TimeoutError' ? 'CLI_TIMEOUT' : 'CLI_CANCELLED',
        signal.reason && signal.reason.name === 'TimeoutError' ? 'CLI 回合超时' : 'CLI 回合已取消',
      ))
      return
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    timer = setTimeout(() => {
      timedOut = true
      killLater()
    }, timeoutMs)
    timer.unref?.()
    try {
      child = spawnImpl(value.command, value.args, {
        cwd,
        env: acpEnvironment(value.env),
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
      })
    } catch (e) {
      fail(new CliError('CLI_SPAWN', '无法启动 CLI：' + (e && e.message), diagnostic('', e)))
      return
    }
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk) => {
      const s = String(chunk)
      if (stdout.length < maxOutputChars) {
        stdout += s.slice(0, Math.max(0, maxOutputChars - stdout.length))
        if (stdout.length >= maxOutputChars) truncated = true
      } else {
        truncated = true
      }
      options.onUpdate?.({ text: s, total: stdout.length })
    })
    child.stderr?.on('data', (chunk) => {
      stderr = (stderr + String(chunk)).slice(-CLI_STDERR_BYTES)
    })
    // A write after the child closed stdin emits an async stream error.
    child.stdin?.on('error', (e) => {
      if (settled) return
      fail(new CliError('CLI_EXIT', 'CLI stdin 已关闭：' + (e && e.message), diagnostic(stderr, e)))
    })
    child.on('error', (e) => {
      fail(new CliError('CLI_SPAWN', 'CLI 进程启动失败：' + (e && e.message), diagnostic(stderr, e)))
    })
    child.on('close', (code, exitSignal) => {
      if (settled) return
      const signalTimedOut = Boolean(signal && signal.aborted && signal.reason && signal.reason.name === 'TimeoutError')
      if (timedOut || signalTimedOut) {
        fail(new CliError('CLI_TIMEOUT', 'CLI 回合超时'))
        return
      }
      if (aborted) {
        fail(new CliError('CLI_CANCELLED', 'CLI 回合已取消'))
        return
      }
      if (code !== 0) {
        fail(new CliError(
          'CLI_EXIT',
          'CLI 退出（' + (exitSignal ? 'signal ' + exitSignal : 'code ' + code) + '）',
          diagnostic(stderr, null),
        ))
        return
      }
      const cleaned = cleanCliOutput(stdout)
      finish(resolve, {
        text: cleaned,
        truncated,
        exitCode: code,
        elapsedMs: Date.now() - startedAt,
        stderr: redactSecrets(stderr).slice(-1000),
      })
    })
    try {
      child.stdin?.write(prompt)
      child.stdin?.end()
    } catch (e) {
      fail(new CliError('CLI_PROMPT', 'CLI 提示写入失败：' + (e && e.message)))
    }
  })
}