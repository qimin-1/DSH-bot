/**
 * Workspace area discovery and safe-root validation.
 *
 * The operator can point the global workspace at a normal directory such as a
 * desktop, documents folder or a mounted disk area. The supervisor may propose
 * such a directory, but the host only accepts an existing, non-hidden directory
 * under the user's home or a mounted disk area, and always asks the operator to
 * confirm before changing the global workspace.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const DISK_FSTYPES = new Set([
  'ext2', 'ext3', 'ext4', 'xfs', 'btrfs', 'zfs', 'vfat', 'fat', 'exfat',
  'ntfs', 'ntfs3', 'fuseblk', 'f2fs', 'jfs', 'reiserfs', 'udf', 'iso9660',
])

function unescapeMount(value) {
  return String(value || '').replace(/\\([0-7]{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
}

export function diskMounts({ platform = process.platform, mountInfo = '/proc/self/mountinfo' } = {}) {
  if (platform === 'win32') {
    const out = []
    for (let code = 67; code <= 90; code += 1) {
      const root = String.fromCharCode(code) + ':\\'
      try {
        if (fs.statSync(root).isDirectory()) out.push({ mount: root, source: root, fstype: 'ntfs' })
      } catch { /* absent drive */ }
    }
    return out
  }
  let text = ''
  try { text = fs.readFileSync(mountInfo, 'utf8') } catch { return [] }
  const out = []
  const seen = new Set()
  for (const line of text.split('\n')) {
    const [left, right] = line.split(' - ')
    if (!left || !right) continue
    const parts = left.split(' ')
    const mount = unescapeMount(parts[4] || '')
    const [fstype, source] = right.split(' ')
    const sourceText = String(source || '')
    const fstypeText = String(fstype || '')
    if (!mount || !path.isAbsolute(mount)) continue
    // Snap/loop images, tmpfs and container overlays are not user disks.
    if (sourceText.startsWith('/dev/loop') || ['squashfs', 'tmpfs', 'overlay'].includes(fstypeText)) continue
    if (!sourceText.startsWith('/dev/') && !DISK_FSTYPES.has(fstypeText)) continue
    if (!DISK_FSTYPES.has(fstypeText) && !sourceText.startsWith('/dev/')) continue
    if (mount === '/' || mount.startsWith('/boot') || mount.startsWith('/proc') || mount.startsWith('/sys')) continue
    if (mount === '/snap' || mount.startsWith('/snap/') || mount.startsWith('/run/') || mount.startsWith('/var/')) continue
    if (seen.has(mount)) continue
    seen.add(mount)
    out.push({ mount, source: String(source || ''), fstype: String(fstype || '') })
  }
  return out
}

function existingDir(dir) {
  try {
    const st = fs.statSync(dir)
    return st.isDirectory()
  } catch { return false }
}

function cleanLabel(value, max = 120) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Read-only candidate list for the workspace picker and supervisor proposals. */
export function workspaceAreas({ platform = process.platform, home = os.homedir(), cap = 80 } = {}) {
  const out = []
  const seen = new Set()
  const add = (dir, title, kind = 'area') => {
    if (out.length >= cap) return
    const raw = String(dir || '').trim()
    if (!raw) return
    const abs = path.resolve(raw)
    if (seen.has(abs) || !existingDir(abs)) return
    seen.add(abs)
    out.push({ path: abs, title: cleanLabel(title || path.basename(abs) || abs), kind })
  }
  const homeAbs = path.resolve(String(home || os.homedir()))
  add(homeAbs, '主目录', 'area')
  for (const [name, title] of [
    ['Desktop', '桌面'], ['桌面', '桌面'],
    ['Documents', '文档'], ['文档', '文档'],
    ['Downloads', '下载'], ['下载', '下载'],
  ]) add(path.join(homeAbs, name), title, 'area')
  const disks = diskMounts({ platform })
  for (const disk of disks) {
    const mount = path.resolve(disk.mount)
    if (platform === 'win32') {
      add(mount, '磁盘 ' + mount.slice(0, 2), 'disk')
      continue
    }
    const base = path.basename(mount) || mount
    add(mount, '硬盘 ' + base, 'disk')
    let entries = []
    try { entries = fs.readdirSync(mount, { withFileTypes: true }) } catch { continue }
    entries.sort((a, b) => String(a.name).localeCompare(String(b.name)))
    let added = 0
    for (const ent of entries) {
      if (added >= 12 || out.length >= cap) break
      if (!ent.isDirectory() || ent.isSymbolicLink() || ent.name.startsWith('.')) continue
      add(path.join(mount, ent.name), base + ' / ' + ent.name, 'disk')
      added += 1
    }
  }
  return out
}

function hiddenSegment(abs) {
  const root = path.parse(abs).root
  return abs.slice(root.length).split(/[\\/]+/).some((part) => part && part.startsWith('.'))
}

function within(child, parent, platform = process.platform) {
  const fold = (value) => {
    const resolved = path.resolve(value)
    return platform === 'win32' ? resolved.toLowerCase() : resolved
  }
  const c = fold(child)
  const p = fold(parent)
  if (c === p) return true
  return c.startsWith(p.endsWith(path.sep) ? p : p + path.sep)
}

/** The real directory a selected path resolves to, following links/junctions. */
function realDirectory(dir) {
  try {
    const real = typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(dir) : fs.realpathSync(dir)
    return existingDir(real) ? real : ''
  } catch { return '' }
}

/**
 * Validate a supervisor-proposed workspace path. Returns `{ok, path}` or an
 * error. `forbidden` holds host data directories that must never become a
 * bot's cwd (the plugin store, DSH data dir, ...). Hidden segments are refused
 * unconditionally so `.ssh`, `.dsh` and similar directories cannot be chosen.
 */
export function validateWorkspaceArea(raw, {
  platform = process.platform,
  home = os.homedir(),
  forbidden = [],
} = {}) {
  const text = String(raw || '').trim()
  if (!text) return { ok: false, error: '缺少目录路径' }
  if (!path.isAbsolute(text)) return { ok: false, error: '工作区必须使用绝对路径' }
  const abs = path.resolve(text)
  if (abs === path.parse(abs).root) return { ok: false, error: '不能直接使用磁盘根目录' }
  // Validate the resolved target, not only the spelling of the link. A
  // non-hidden junction under the home directory can otherwise point at .ssh,
  // .dsh or an internal host data tree and bypass both guards below.
  const canonical = realDirectory(abs)
  if (!canonical) return { ok: false, error: '目录不存在' }
  if (canonical === path.parse(canonical).root) return { ok: false, error: '不能直接使用磁盘根目录' }
  if (hiddenSegment(abs) || hiddenSegment(canonical)) return { ok: false, error: '不能选择隐藏目录' }
  for (const deny of forbidden || []) {
    if (!deny) continue
    // Refuse only directories inside the host data tree. Home is a legal area
    // even though DSH keeps its hidden data directory below it.
    const denyAbs = path.resolve(deny)
    const denyReal = realDirectory(denyAbs) || denyAbs
    if (within(abs, denyAbs, platform) || within(canonical, denyAbs, platform)
      || within(canonical, denyReal, platform)) {
      return { ok: false, error: '不能选择宿主数据目录' }
    }
  }
  const homeAbs = realDirectory(path.resolve(String(home || os.homedir()))) || path.resolve(String(home || os.homedir()))
  let allowed = within(canonical, homeAbs, platform)
  if (!allowed) {
    const disks = diskMounts({ platform })
    allowed = disks.some((disk) => within(canonical, realDirectory(disk.mount) || disk.mount, platform))
  }
  if (!allowed) {
    if (platform !== 'win32') {
      for (const safe of ['/mnt', '/media', '/srv', '/data']) {
        const realSafe = realDirectory(safe)
        if (realSafe && within(canonical, realSafe, platform)) { allowed = true; break }
      }
    }
  }
  if (!allowed) return { ok: false, error: '仅允许主目录、桌面、文档、下载或硬盘目录' }
  return { ok: true, path: canonical }
}
