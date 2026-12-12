import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WorkspaceGuard } from '../security/workspace-guard'

describe('WorkspaceGuard', () => {
  let tmpRoot = ''

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-guard-'))
    await fs.mkdir(path.join(tmpRoot, 'src'), { recursive: true })
    await fs.writeFile(path.join(tmpRoot, 'src', 'index.ts'), 'export const ok = true\n', 'utf8')
    await fs.writeFile(path.join(tmpRoot, '.env'), 'SECRET=123\n', 'utf8')
  })

  afterEach(async () => {
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true })
    }
  })

  it('允许读取工作区内合法相对路径与新建子路径', () => {
    const guard = new WorkspaceGuard(tmpRoot)
    const existing = guard.resolveSafePath('src/index.ts')
    expect(existing.relativePath).toBe('src/index.ts')

    const fresh = guard.resolveSafePath('src/utils/new-file.ts')
    expect(fresh.relativePath).toBe('src/utils/new-file.ts')
  })

  it('拦截 ../ 目录穿越与绝对路径越狱访问', () => {
    const guard = new WorkspaceGuard(tmpRoot)
    expect(() => guard.resolveSafePath('../outside.txt')).toThrow(/路径越界拦截/)
    expect(() => guard.resolveSafePath(path.resolve(tmpRoot, '..'))).toThrow(/路径越界拦截/)
  })

  it('拦截 .git/config 与 .env 敏感凭据文件访问', () => {
    const guard = new WorkspaceGuard(tmpRoot)
    expect(() => guard.resolveSafePath('.git/config')).toThrow(/安全策略拦截/)
    expect(() => guard.resolveSafePath('.env')).toThrow(/安全策略拦截/)
    expect(guard.resolveSafePath('.env', { allowSensitive: true }).relativePath).toBe('.env')
  })
})
