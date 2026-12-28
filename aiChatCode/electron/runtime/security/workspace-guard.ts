import fs from 'node:fs'
import path from 'node:path'

/**
 * 敏感凭证与系统保护路径模式（阻断未经授权读取或篡改）
 */
const BLOCKED_SEGMENTS = [
  '.git/config',
  '.git/hooks',
  '.git/credentials',
  '.ssh',
  '.erj/permissions.local.json',
]

const SENSITIVE_BASENAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.production.local',
  'id_rsa',
  'id_ed25519',
])

function normalizeGuardRelativePath(relativePosix: string): string {
  return relativePosix.replace(/\\/g, '/').replace(/^(\.\/)+/, '').toLowerCase()
}

export function isBlockedPath(relativePosix: string): boolean {
  const normalized = normalizeGuardRelativePath(relativePosix)
  return BLOCKED_SEGMENTS.some(
    (seg) =>
      normalized === seg ||
      normalized.startsWith(`${seg}/`) ||
      normalized.includes(`/${seg}/`) ||
      normalized.endsWith(`/${seg}`),
  )
}

export function isSensitiveFilePath(relativePosix: string): boolean {
  const normalized = normalizeGuardRelativePath(relativePosix)
  const base = path.posix.basename(normalized)
  return (
    SENSITIVE_BASENAMES.has(base) ||
    (base.startsWith('.env.') &&
      !base.endsWith('.example') &&
      !base.endsWith('.development'))
  )
}

export function isBlockedOrSensitivePath(relativePosix: string): boolean {
  return isBlockedPath(relativePosix) || isSensitiveFilePath(relativePosix)
}

/**
 * 工作区路径沙箱守卫
 * 强制校验目标路径（含符号链接 realpath）落在已授权的工作区根目录内
 */
export class WorkspaceGuard {
  private readonly canonicalRoot: string

  constructor(workspaceRoot: string) {
    if (!workspaceRoot || !workspaceRoot.trim()) {
      throw new Error('工作区根目录不能为空')
    }
    const resolved = path.resolve(workspaceRoot)
    if (!fs.existsSync(resolved)) {
      throw new Error(`工作区目录不存在: ${resolved}`)
    }
    this.canonicalRoot = fs.realpathSync(resolved)
  }

  getRoot(): string {
    return this.canonicalRoot
  }

  /**
   * 解析并强校验目标路径是否严格位于工作区内部
   */
  resolveSafePath(
    targetPath: string,
    options: { allowSensitive?: boolean } = {},
  ): { absolutePath: string; relativePath: string } {
    if (!targetPath || !targetPath.trim()) {
      throw new Error('目标文件路径不能为空')
    }

    const candidate = path.isAbsolute(targetPath)
      ? path.resolve(targetPath)
      : path.resolve(this.canonicalRoot, targetPath)

    // 先做词法边界检查，快速拦截 ../ 越狱
    this.assertInsideRoot(candidate)

    // 再做符号链接 realpath 检查（若文件尚未创建，则向上回溯最近已存在父目录）
    const realCandidate = this.resolveNearestExistingRealpath(candidate)
    this.assertInsideRoot(realCandidate)

    const relativePosix = path
      .relative(this.canonicalRoot, candidate)
      .split(path.sep)
      .join('/')

    this.assertNotBlockedPath(relativePosix, options.allowSensitive === true)

    return {
      absolutePath: candidate,
      relativePath: relativePosix || '.',
    }
  }

  /**
   * 校验目录路径（允许根目录本身 `.`）
   */
  resolveSafeDir(targetPath = '.'): { absolutePath: string; relativePath: string } {
    return this.resolveSafePath(targetPath || '.', { allowSensitive: true })
  }

  private assertInsideRoot(target: string): void {
    const rel = path.relative(this.canonicalRoot, target)
    if (
      rel === '..' ||
      rel.startsWith(`..${path.sep}`) ||
      path.isAbsolute(rel)
    ) {
      throw new Error(`路径越界拦截: 禁止访问工作区外路径 (${target})`)
    }
  }

  private resolveNearestExistingRealpath(target: string): string {
    let cursor = target
    while (!fs.existsSync(cursor)) {
      const parent = path.dirname(cursor)
      if (parent === cursor) {
        return cursor
      }
      cursor = parent
    }
    const realExisting = fs.realpathSync(cursor)
    const remainder = path.relative(cursor, target)
    return remainder ? path.join(realExisting, remainder) : realExisting
  }

  /**
   * 判定工作区相对路径是否命中受保护系统/仓库元数据段
   */
  isBlockedPath(relativePosix: string): boolean {
    return isBlockedPath(relativePosix)
  }

  /**
   * 判定工作区相对路径是否为禁止默认检索或直读的敏感凭据文件
   */
  isSensitiveFilePath(relativePosix: string): boolean {
    return isSensitiveFilePath(relativePosix)
  }

  /**
   * 统一判定路径是否命中受保护段或敏感凭据规则
   */
  isBlockedOrSensitivePath(relativePosix: string): boolean {
    return isBlockedOrSensitivePath(relativePosix)
  }

  private assertNotBlockedPath(
    relativePosix: string,
    allowSensitive: boolean,
  ): void {
    if (this.isBlockedPath(relativePosix)) {
      throw new Error(`安全策略拦截: 禁止访问受保护路径 (${relativePosix})`)
    }

    if (!allowSensitive && this.isSensitiveFilePath(relativePosix)) {
      throw new Error(`安全策略拦截: 禁止直接读取敏感凭据文件 (${relativePosix})`)
    }
  }
}
