import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import { isSshWorkspaceUri, normalizeWorkspaceKey } from '../../ipc/workspace-uri'

/**
 * 剥离 Git 远端地址中的协议、凭据与尾部 .git，保证多端同仓生成一致的匿名作用域键
 */
export function normalizeGitRemoteIdentifier(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!trimmed) return ''

  // 处理 SSH 风格 git@github.com:org/repo.git
  const scpMatch = /^[^@]+@([^:]+):(.+)$/.exec(trimmed)
  if (scpMatch && !trimmed.includes('://')) {
    const host = scpMatch[1].trim().toLowerCase()
    const repoPath = scpMatch[2].trim().replace(/\.git$/i, '').replace(/^\/+/, '')
    return `${host}/${repoPath}`.toLowerCase()
  }

  try {
    const parsed = new URL(trimmed)
    const host = parsed.hostname.toLowerCase()
    const cleanPath = parsed.pathname.replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '')
    return `${host}/${cleanPath}`.toLowerCase()
  } catch {
    return trimmed.replace(/\.git$/i, '').toLowerCase()
  }
}

async function readLocalGitOriginUrl(workspaceRoot: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['config', '--get', 'remote.origin.url'],
      { cwd: workspaceRoot, windowsHide: true, timeout: 2500 },
      (err, stdout) => {
        if (err) {
          resolve(null)
          return
        }
        const raw = String(stdout || '').trim()
        resolve(raw || null)
      },
    )
  })
}

/**
 * 计算发往云端的匿名工作区作用域键（16 位哈希），不泄露本机绝对目录或主机地址
 */
export async function resolveAnonymousWorkspaceKey(params: {
  workspaceRoot?: string
  standalone?: boolean
  remoteOriginOverride?: string | null
}): Promise<string> {
  const trimmedRoot = params.workspaceRoot?.trim() || ''
  if (params.standalone || !trimmedRoot) {
    return 'standalone'
  }

  let seed = ''
  if (params.remoteOriginOverride?.trim()) {
    seed = `git:${normalizeGitRemoteIdentifier(params.remoteOriginOverride)}`
  } else if (!isSshWorkspaceUri(trimmedRoot)) {
    const origin = await readLocalGitOriginUrl(trimmedRoot)
    if (origin) {
      seed = `git:${normalizeGitRemoteIdentifier(origin)}`
    }
  }

  if (!seed) {
    seed = `path:${normalizeWorkspaceKey(trimmedRoot)}`
  }

  const hash = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 16)
  return `ws_${hash}`
}
