/**
 * Local agent discovery for ACP and CLI bindings.
 *
 * The old panel only offered a fixed preset list. This module finds agent CLIs
 * that are actually installed for the DSH service user, so the operator can
 * pick one instead of remembering its command. It is deliberately bounded and
 * non-recursive: PATH plus the usual user/global bin directories, never a disk
 * walk. Discovery only stats known launch recipes; it never executes a file,
 * never claims ACP support before the explicit bind handshake, and never claims
 * a CLI will answer before its first real turn.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const AGENT_PROBE_TIMEOUT_MS = 1500
export const AGENT_SCAN_MAX_DIRS = 40
export const AGENT_SCAN_MAX_ENTRIES = 2000

/** Known ACP-capable (or ACP-adapter) commands, ordered by user priority. */
export const AGENT_CANDIDATES = [
  {
    id: 'hermes', label: 'Hermes Agent', command: 'hermes', args: ['acp'], env: ['HERMES_HOME'],
    protocol: 'acp',
    note: 'NousResearch/hermes-agent：hermes acp 的 ACP stdio 入口；先在该机器上完成 Hermes 登录。',
  },
  {
    id: 'zcode-acp', label: 'ZCode ACP', command: 'zcode-acp', args: ['server'], env: ['ZCODE_BIN', 'ZCODE_NODE'],
    protocol: 'acp',
    note: 'zcode-acp server：桥接本机 ZCode 的 headless 会话；先安装并让 zcode CLI 可见。',
  },
  {
    id: 'zcode', label: 'ZCode CLI (acp)', command: 'zcode', args: ['acp'], env: [],
    protocol: 'acp',
    note: 'ZCode CLI 自带 acp 子命令；版本不同入口可能不同，请用“测试连接”确认。',
  },
  {
    id: 'deepagents-acp', label: 'Deep Agents ACP', command: 'deepagents-acp', args: [], env: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'],
    protocol: 'acp',
    note: 'deepagents-acp：需要在其进程环境里有模型密钥；这里只传变量名，不存值。',
  },
  {
    id: 'claude-code-acp', label: 'Claude Code ACP', command: 'claude-code-acp', args: [], env: ['ANTHROPIC_API_KEY'],
    protocol: 'acp',
    note: 'claude-code-acp：Zed 的 Claude Code ACP 适配器；需要 claude CLI 与凭据环境。',
  },
  {
    id: 'codex-acp', label: 'Codex ACP', command: 'codex-acp', args: [], env: ['OPENAI_API_KEY'],
    protocol: 'acp',
    note: 'codex-acp：Codex CLI 的 ACP 适配器；需要 codex 登录或 OPENAI_API_KEY。',
  },
  {
    id: 'gemini-acp', label: 'Gemini CLI (ACP)', command: 'gemini', args: ['--experimental-acp'], env: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    protocol: 'acp',
    note: 'Gemini CLI 的 --experimental-acp 入口；版本差异较大，先测试握手。',
  },
  {
    id: 'qwen-acp', label: 'Qwen Code (ACP)', command: 'qwen', args: ['--acp'], env: ['OPENAI_API_KEY', 'DASHSCOPE_API_KEY'],
    protocol: 'acp',
    note: 'Qwen Code 的 ACP 入口；需要先完成 qwen 登录或提供兼容密钥。',
  },
  {
    id: 'opencode-acp', label: 'OpenCode (ACP)', command: 'opencode', args: ['acp'], env: [],
    protocol: 'acp',
    note: 'opencode acp：OpenCode 的 ACP 子命令；凭据由 OpenCode 自身配置。',
  },
  {
    id: 'kimi-acp', label: 'Kimi Code (ACP)', command: 'kimi', args: ['acp'], env: ['MOONSHOT_API_KEY'],
    protocol: 'acp',
    note: 'Kimi Code 的 ACP 入口；需要 Kimi 登录或 MOONSHOT_API_KEY。',
  },
  {
    id: 'cursor-agent-acp', label: 'Cursor Agent (ACP)', command: 'cursor-agent', args: ['acp'], env: [],
    protocol: 'acp',
    note: 'cursor-agent acp：Cursor 命令行 agent 的 ACP 入口；先登录 Cursor。',
  },
  {
    id: 'goose-acp', label: 'Goose (ACP)', command: 'goose', args: ['acp'], env: [],
    protocol: 'acp',
    note: 'goose acp：Block Goose 的 ACP 入口；版本不同参数可能不同。',
  },
  {
    id: 'amp-acp', label: 'Amp (ACP)', command: 'amp', args: ['acp'], env: ['AMP_API_KEY'],
    protocol: 'acp',
    note: 'amp acp：Amp CLI 的 ACP 入口；需要 Amp 登录或 AMP_API_KEY。',
  },
]

/**
 * Known CLI agents with a non-interactive entry point. These are starting
 * recipes, not protocol claims: discovery only proves the executable exists.
 * The operator can edit argv in the member sheet when a CLI version changes
 * its flags. The prompt itself is always written to stdin, never argv.
 */
export const CLI_CANDIDATES = [
  { id: 'cli-claude', label: 'Claude Code CLI', command: 'claude', args: ['-p'], env: ['ANTHROPIC_API_KEY'] },
  { id: 'cli-codex', label: 'Codex CLI', command: 'codex', args: ['exec', '-'], env: ['OPENAI_API_KEY'] },
  {
    id: 'cli-gemini', label: 'Gemini CLI', command: 'gemini',
    args: ['-p', 'Follow the user request supplied on stdin.'],
    env: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  },
  {
    id: 'cli-qwen', label: 'Qwen Code CLI', command: 'qwen',
    args: ['-p', 'Follow the user request supplied on stdin.'],
    env: ['OPENAI_API_KEY', 'DASHSCOPE_API_KEY'],
  },
  { id: 'cli-goose', label: 'Goose CLI', command: 'goose', args: ['run', '-i', '-'], env: [] },
]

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
    path.join(home, '.volta', 'bin'),
    path.join(home, '.asdf', 'shims'),
    path.join(home, '.local', 'share', 'mise', 'shims'),
    path.join(home, '.nvm', 'current', 'bin'),
    path.join(home, '.local', 'share', 'pnpm'),
    path.join(home, '.cargo', 'bin'),
    '/usr/local/bin',
    '/usr/bin',
    '/opt/homebrew/bin',
    '/opt/bin',
    '/snap/bin',
  ]
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || ''
    const local = process.env.LOCALAPPDATA || ''
    if (appData) out.push(path.join(appData, 'npm'))
    if (local) {
      out.push(path.join(local, 'Programs'))
      out.push(path.join(local, 'pnpm'))
      out.push(path.join(local, 'Volta', 'bin'))
    }
    out.push(path.join(home, 'AppData', 'Roaming', 'npm'))
    out.push(path.join(home, 'scoop', 'shims'))
  }
  return out
}

function candidateFiles(dir, command) {
  const exts = process.platform === 'win32'
    ? ['.exe', '.cmd', '.bat', '.ps1', '']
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
  const errors = []
  let truncated = false
  const seenDir = new Set()
  const envPath = options.path !== undefined ? String(options.path) : String(process.env.PATH || '')
  const split = process.platform === 'win32' ? ';' : ':'
  const fromPath = envPath.split(split).map((s) => s.trim()).filter(Boolean)
  const extras = Array.isArray(options.extraDirs) ? options.extraDirs : extraDirs()
  for (const d of [...fromPath, ...extras]) {
    const abs = path.resolve(d)
    if (seenDir.has(abs)) continue
    seenDir.add(abs)
    try { if (fs.statSync(abs).isDirectory()) dirs.push(abs) } catch (e) {
      if (e && e.code && e.code !== 'ENOENT' && e.code !== 'ENOTDIR') {
        errors.push({ dir: abs, code: String(e.code) })
      }
    }
    if (dirs.length >= AGENT_SCAN_MAX_DIRS) { truncated = true; break }
  }

  const found = []
  const seen = new Set()
  // One candidate id is one entry. The same command installed twice (a system
  // copy and a user copy, or a shim beside the real file) is two real paths
  // and used to be two identical rows in the picker; PATH order decides, as
  // it does for the shell.
  const seenId = new Set()
  const add = (entry) => {
    const key = realKey(entry.path)
    if (seen.has(key) || seenId.has(entry.id)) return
    seen.add(key)
    seenId.add(entry.id)
    found.push(entry)
  }

  for (const dir of dirs) {
    for (const c of [...AGENT_CANDIDATES, ...CLI_CANDIDATES.map((entry) => ({ ...entry, protocol: 'cli' }))]) {
      const file = candidateFiles(dir, c.command)[0]
      if (!file) continue
      const protocol = c.protocol === 'cli' ? 'cli' : 'acp'
      add({
        id: c.id,
        key: c.id + ':' + realKey(file),
        label: c.label,
        command: file,
        args: c.args.slice(),
        env: c.env.slice(),
        protocol,
        ...(protocol === 'acp' ? { permission: 'reject' } : {}),
        note: c.note || '',
        path: file,
        sourceDir: dir,
        acpLikely: protocol === 'acp',
        verification: { state: 'unverified', checkedAt: 0, error: '' },
        launchable: !shellWrapper(file),
        shellWrapper: shellWrapper(file),
        probeable: false,
        version: '',
      })
    }
  }

  found.sort((a, b) => {
    if (a.protocol !== b.protocol) return a.protocol === 'acp' ? -1 : 1
    return a.label.localeCompare(b.label)
  })
  return { agents: found, dirs, errors, truncated, scope: 'dsh-service-user' }
}

/** Explicit scan is still stat-only; ACP support is proved by the bind handshake. */
export async function discoverAgents(options = {}) {
  const scan = scanAgents(options)
  return { ok: true, ...scan, scannedAt: Date.now() }
}
