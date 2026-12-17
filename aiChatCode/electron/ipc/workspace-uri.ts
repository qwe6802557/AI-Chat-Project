/**
 * 统一工作区 URI 工具（零 Node 依赖，供 electron 与 src 共用）
 * 约定远程工作区格式：ssh://<hostId><remoteAbsPath>，远端 Linux 路径严格保留大小写
 */

const SAFE_SSH_HOST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const SSH_URI_PREFIX = 'ssh://'

export interface ParsedSshWorkspaceUri {
  hostId: string
  remotePath: string
}

export interface WorkspaceDisplayInfo {
  isRemote: boolean
  name: string
  hostId?: string
  compactPath: string
}

/**
 * 校验 SSH 主机标识合法性（禁止以 - 开头，阻断 OpenSSH 选项注入）
 */
export function isValidSshHostId(raw: string): boolean {
  return SAFE_SSH_HOST_ID_RE.test(raw)
}

/**
 * 判断工作区标识是否为 ssh:// 远程 URI
 */
export function isSshWorkspaceUri(raw: string | null | undefined): boolean {
  if (!raw) return false
  return raw.trim().toLowerCase().startsWith(SSH_URI_PREFIX)
}

/**
 * 规范化 POSIX 绝对路径（不改变大小写，拒绝控制字符与空白）
 */
export function normalizeRemotePosixPath(rawPath: string): string {
  const trimmed = rawPath.trim()
  if (!trimmed || /[\0\r\n]/.test(trimmed)) {
    throw new Error('远端目录路径包含非法控制字符或为空')
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  const segments = withLeading.split('/')
  const stack: string[] = []
  for (const seg of segments) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      stack.pop()
      continue
    }
    stack.push(seg)
  }
  return stack.length === 0 ? '/' : `/${stack.join('/')}`
}

/**
 * 解析 ssh://<hostId><remoteAbsPath>；非远程 URI 返回 null，格式非法时抛出显式错误
 */
export function parseSshWorkspaceUri(raw: string): ParsedSshWorkspaceUri | null {
  const trimmed = raw.trim()
  if (!trimmed.toLowerCase().startsWith(SSH_URI_PREFIX)) {
    return null
  }
  const rest = trimmed.slice(SSH_URI_PREFIX.length)
  const slashIdx = rest.indexOf('/')
  if (slashIdx <= 0) {
    throw new Error(`无效的 SSH 工作区 URI（缺少远端绝对路径）: ${raw}`)
  }
  const hostId = rest.slice(0, slashIdx)
  if (!SAFE_SSH_HOST_ID_RE.test(hostId)) {
    throw new Error(`无效的 SSH 主机标识: ${hostId}`)
  }
  const remotePath = normalizeRemotePosixPath(rest.slice(slashIdx))
  return { hostId, remotePath }
}

/**
 * 构造标准 SSH 工作区 URI
 */
export function formatSshWorkspaceUri(hostId: string, remotePath: string): string {
  const cleanHost = hostId.trim()
  if (!SAFE_SSH_HOST_ID_RE.test(cleanHost)) {
    throw new Error(`SSH 主机标识不合法（仅支持字母、数字、.、_、-，且须以字母或数字开头）: ${hostId}`)
  }
  return `${SSH_URI_PREFIX}${cleanHost}${normalizeRemotePosixPath(remotePath)}`
}

/**
 * 跨平台工作区比较键：ssh:// 仅小写 hostId 并保留 Linux 路径大小写；本地路径按既有规则归一化
 */
export function normalizeWorkspaceKey(
  raw: string,
  options?: { caseInsensitiveLocal?: boolean },
): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (trimmed.toLowerCase().startsWith(SSH_URI_PREFIX)) {
    try {
      const parsed = parseSshWorkspaceUri(trimmed)
      if (parsed) {
        return `${SSH_URI_PREFIX}${parsed.hostId.toLowerCase()}${parsed.remotePath}`
      }
    } catch {
      return trimmed
    }
  }
  const normalized = trimmed.replace(/\\/g, '/').replace(/\/+$/, '')
  return options?.caseInsensitiveLocal ? normalized.toLowerCase() : normalized
}

/**
 * 提取工作区展示名称与紧凑路径
 */
export function extractWorkspaceDisplayInfo(raw: string): WorkspaceDisplayInfo {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { isRemote: false, name: '未选择项目', compactPath: '' }
  }
  if (trimmed.toLowerCase().startsWith(SSH_URI_PREFIX)) {
    try {
      const parsed = parseSshWorkspaceUri(trimmed)
      if (parsed) {
        const base =
          parsed.remotePath === '/'
            ? '/'
            : parsed.remotePath.split('/').filter(Boolean).pop() || parsed.remotePath
        return {
          isRemote: true,
          name: base,
          hostId: parsed.hostId,
          compactPath: parsed.remotePath,
        }
      }
    } catch {
      // 非法格式按原文本展示
    }
  }
  const clean = trimmed.replace(/\\/g, '/').replace(/\/+$/, '')
  const name = clean.split('/').pop() || clean
  return {
    isRemote: false,
    name,
    compactPath: clean,
  }
}
