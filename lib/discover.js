/**
 * Local agent discovery for ACP bindings.
 *
 * The old panel only offered a fixed preset list. This module finds agent CLIs
 * that are actually installed for the DSH service user, so the operator can
 * pick one instead of remembering its command. It is deliberately bounded and
 * non-recursive: PATH plus the usual user/global bin directories, never a disk
 * walk. Discovery itself only stats files; `--version` probes run only on an
 * explicit panel action and only for known agent names, never for every
 * `*acp*` executable found in a directory.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { acpEnvironment } from './acp.js'

export const AGENT_PROBE_TIMEOUT_MS = 1500
export const AGENT_SCAN_MAX_DIRS = 40
export const AGENT_SCAN_MAX_ENTRIES = 2000

/** Known ACP-capable (or ACP-adapter) commands, ordered by user priority. */
export const AGENT_CANDIDATES = [
  {
    id: 'hermes', label: 'Hermes Agent', command: 'hermes', args: ['acp'], env: ['HERMES_HOME'],
    note: 'NousResearch/hermes-agent：hermes acp 的 ACP stdio 入口；先在该机器上完成 Hermes 登录。',
  },
  {
    id: 'zcode-acp', label: 'ZCode ACP', command: 'zcode-acp', args: ['server'], env: ['ZCODE_BIN', 'ZCODE_NODE'],
    note: 'zcode-acp server：桥接本机 ZCode 的 headless 会话；先安装并让 zcode CLI 可见。',
  },
  {
    id: 'zcode', label: 'ZCode CLI (acp)', command: 'zcode', args: ['acp'], env: [],
    note: 'ZCode CLI 自带 acp 子命令；版本不同入口可能不同，请用“测试连接”确认。',
  },
  {
    id: 'deepagents-acp', label: 'Deep Agents ACP', command: 'deepagents-acp', args: [], env: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'],
    note: 'deepagents-acp：需要在其进程环境里有模型密钥；这里只传变量名，不存值。',
  },
  {
    id: 'claude-code-acp', label: 'Claude Code ACP', command: 'claude-code-acp', args: [], env: ['ANTHROPIC_API_KEY'],
    note: 'claude-code-acp：Zed 的 Claude Code ACP 适配器；需要 claude CLI 与凭据环境。',
  },
  {
    id: 'codex-acp', label: 'Codex ACP', command: 'codex-acp', args: [], env: ['OPENAI_API_KEY'],
    note: 'codex-acp：Codex CLI 的 ACP 适配器；需要 codex 登录或 OPENAI_API_KEY。',
  },
  {
    id: 'gemini-acp', label: 'Gemini CLI (ACP)', command: 'gemini', args: ['--experimental-acp'], env: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    note: 'Gemini CLI 的 --experimental-acp 入口；版本差异较大，先测试握手。',
  },
  {
    id: 'qwen-acp', label: 'Qwen Code (ACP)', command: 'qwen', args: ['--acp'], env: ['OPENAI_API_KEY', 'DASHSCOPE_API_KEY'],
    note: 'Qwen Code 的 ACP 入口；需要先完成 qwen 登录或提供兼容密钥。',
  },
  {
    id: 'opencode-acp', label: 'OpenCode (ACP)', command: 'opencode', args: ['acp'], env: [],
    note: 'opencode acp：OpenCode 的 ACP 子命令；凭据由 OpenCode 自身配置。',
  },
  {
    id: 'kimi-acp', label: 'Kimi Code (ACP)', command: 'kimi', args: ['acp'], env: ['MOONSHOT_API_KEY'],
    note: 'Kimi Code 的 ACP 入口；需要 Kimi 登录或 MOONSHOT_API_KEY。',
  },
  {
    id: 'cursor-agent-acp', label: 'Cursor Agent (ACP)', command: 'cursor-agent', args: ['acp'], env: [],
    note: 'cursor-agent acp：Cursor 命令行 agent 的 ACP 入口；先登录 Cursor。',
  },
  {
    id: 'goose-acp', label: 'Goose (ACP)', command: 'goose', args: ['acp'], env: [],
    note: 'goose acp：Block Goose 的 ACP 入口；版本不同参数可能不同。',
  },
  {
    id: 'amp-acp', label: 'Amp (ACP)', command: 'amp', args: ['acp'], env: ['AMP_API_KEY'],
    note: 'amp acp：Amp CLI 的 ACP 入口；需要 Amp 登录或 AMP_API_KEY。',
  },
]

const GENERIC_ACP = /(^|[-_.])acp([-_.]|$)/i

function isFileExecutable(file) {
  try {
    const st = fs.statSync(file)
    if (!st.isFile()) return false
    fs.accessSync(file, fs.constants.X_OK)
    return true
  } catch { return false }
}

function pathDirs() {
  const raw = String(process.env.PATH || '')
  const split = process.platform === 'win32' ? ';' : ':'
  return raw.split(split).map((s) => s.trim()).filter(Boolean)
}

function extraDirs() {
  const home = os.homedir()
  const out = [
    path.join(home, '.local', 'bin'),
    path.join(home, 'bin'),
    path.join(home, '.npm-global', 'bin'),
    '/usr/local/bin',
    '/opt/homebrew/bin',
  ]
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || ''
    const local = process.env.LOCALAPPDATA || ''
    if (appData) out.push(path.join(appData, 'npm'))
    if (local) out.push(path.join(local, 'Programs'))
    out.push(path.join(home, 'AppData', 'Roaming', 'npm'))
  }
  return out
}

function candidateFiles(dir, command) {
  const exts = process.platform === 'win32'
    ? ['', '.exe', '.cmd', '.bat', '.ps1']
    : ['']
  return exts.map((ext) => path.join(dir, command + ext)).filter(isFileExecutable)
}

function shellWrapper(file) {
  return /\.(?:cmd|bat|ps1)$/i.test(file)
}

function realKey(file) {
  try { return fs.realpathSync(file) } catch { return file }
}

/** Stat-only discovery. Safe to call on a panel GET; never executes a file. */
export function scanAgents(options = {}) {
  const dirs = []
  const seenDir = new Set()
  const envPath = options.path !== undefined ? String(options.path) : String(process.env.PATH || '')
  const split = process.platform === 'win32' ? ';' : ':'
  const fromPath = envPath.split(split).map((s) => s.trim()).filter(Boolean)
  const extras = Array.isArray(options.extraDirs) ? options.extraDirs : extraDirs()
  for (const d of [...fromPath, ...extras]) {
    const abs = path.resolve(d)
    if (seenDir.has(abs)) continue
    seenDir.add(abs)
    try { if (fs.statSync(abs).isDirectory()) dirs.push(abs) } catch { /* missing PATH entry */ }
    if (dirs.length >= AGENT_SCAN_MAX_DIRS) break
  }

  const found = []
  const seen = new Set()
  const add = (entry) => {
    const key = realKey(entry.path)
    if (seen.has(key)) return
    seen.add(key)
    found.push(entry)
  }

  for (const dir of dirs) {
    for (const c of AGENT_CANDIDATES) {
      const file = candidateFiles(dir, c.command)[0]
      if (!file) continue
      add({
        id: c.id,
        label: c.label,
        command: file,
        args: c.args.slice(),
        env: c.env.slice(),
        permission: 'reject',
        note: c.note,
        path: file,
        sourceDir: dir,
        acpLikely: true,
        shellWrapper: shellWrapper(file),
        probeable: !shellWrapper(file),
        version: '',
      })
    }
    // Generic `<name>-acp` executables are listed but never auto-probed: a
    // random executable in PATH is not trusted just because its name says ACP.
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, AGENT_SCAN_MAX_ENTRIES) } catch { entries = [] }
    for (const e of entries) {
      if (!e || !(e.isFile() || e.isSymbolicLink())) continue
      const base = e.name.replace(/\.(?:exe|cmd|bat|ps1)$/i, '')
      if (!GENERIC_ACP.test(base)) continue
      if (AGENT_CANDIDATES.some((c) => c.command.toLowerCase() === base.toLowerCase())) continue
      const file = path.join(dir, e.name)
      if (!isFileExecutable(file)) continue
      add({
        id: 'local-' + base.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32),
        label: base,
        command: file,
        args: [],
        env: [],
        permission: 'reject',
        note: '本机发现的 ACP 名称可执行文件；未自动执行，请用“测试连接”确认它真的实现 ACP。',
        path: file,
        sourceDir: dir,
        acpLikely: true,
        shellWrapper: shellWrapper(file),
        probeable: false,
        version: '',
        generic: true,
      })
    }
  }

  found.sort((a, b) => {
    if (a.acpLikely !== b.acpLikely) return a.acpLikely ? -1 : 1
    return a.label.localeCompare(b.label)
  })
  return { agents: found, dirs }
}

/** Capture a short version line; never used to decide ACP support. */
function probeVersion(file, timeoutMs) {
  return new Promise((resolve) => {
    let out = ''
    let done = false
    let child
    const finish = (text) => {
      if (done) return
      done = true
      resolve(String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160))
    }
    try {
      child = spawn(file, ['--version'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        env: acpEnvironment([]),
      })
    } catch { finish(''); return }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* already gone */ }
      finish(out)
    }, timeoutMs)
    if (timer && typeof timer.unref === 'function') timer.unref()
    const take = (buf) => { if (out.length < 400) out += String(buf || '') }
    if (child.stdout) child.stdout.on('data', take)
    if (child.stderr) child.stderr.on('data', take)
    child.on('error', () => { clearTimeout(timer); finish(out) })
    child.on('close', () => { clearTimeout(timer); finish(out) })
  })
}

/**
 * Discovery with explicit probe phase. The panel calls this only after the
 * operator presses "扫描本机"; the result is cached by the host.
 */
export async function discoverAgents(options = {}) {
  const scan = scanAgents(options)
  const timeoutMs = Math.min(5000, Math.max(300, Number(options.timeoutMs) || AGENT_PROBE_TIMEOUT_MS))
  const agents = scan.agents.map((a) => ({ ...a }))
  if (options.probe !== false) {
    const probed = agents.filter((a) => a.probeable).slice(0, 16)
    await Promise.all(probed.map(async (a) => {
      a.version = await probeVersion(a.command, timeoutMs)
    }))
  }
  return { ok: true, agents, dirs: scan.dirs, scannedAt: Date.now() }
}