import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { grepSearchTool } from '../tools/grep-search.tool'

function buildToolContext(root: string) {
  return {
    turnId: 'turn_grep',
    workspaceGuard: new WorkspaceGuard(root),
    checkpointService: new CheckpointService(),
    terminalManager: new TerminalManagerService(),
    abortSignal: new AbortController().signal,
  }
}

describe('grepSearchTool', () => {
  let tmpRoot = ''

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-grep-'))
    await fs.mkdir(path.join(tmpRoot, 'src', 'utils'), { recursive: true })
    await fs.writeFile(
      path.join(tmpRoot, 'src', 'utils', 'http.ts'),
      [
        'export const apiClient = {}',
        'export function handlerResponseData(res: { code: number }) {',
        '  return res.code === 0',
        '}',
      ].join('\n'),
      'utf8',
    )
    await fs.writeFile(
      path.join(tmpRoot, 'src', 'utils', 'helper.ts'),
      'export const otherFlag = true\n',
      'utf8',
    )
    await fs.writeFile(path.join(tmpRoot, '.env'), 'API_SECRET=top-secret-value\n', 'utf8')
    await fs.mkdir(path.join(tmpRoot, '.ssh'), { recursive: true })
    await fs.writeFile(path.join(tmpRoot, 'id_rsa'), 'CANARY_SECRET_9527_ROOT_RSA\n', 'utf8')
    await fs.writeFile(
      path.join(tmpRoot, 'src', 'id_ed25519'),
      'CANARY_SECRET_9527_NESTED_ED25519\n',
      'utf8',
    )
    await fs.writeFile(
      path.join(tmpRoot, '.ssh', 'id_rsa'),
      'CANARY_SECRET_9527_SSH_RSA\n',
      'utf8',
    )
    await fs.writeFile(
      path.join(tmpRoot, '.env.production'),
      'CANARY_SECRET_9527_PROD\n',
      'utf8',
    )
    await fs.writeFile(
      path.join(tmpRoot, '.env.staging'),
      'CANARY_SECRET_9527_STAGING\n',
      'utf8',
    )
    await fs.writeFile(
      path.join(tmpRoot, '.env.example'),
      'CANARY_SECRET_9527_EXAMPLE\n',
      'utf8',
    )
  })

  afterEach(async () => {
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true })
    }
  })

  it('支持传入单文件路径执行正则检索并返回带文件名与行号的结果，不再抛 ENOTDIR', async () => {
    const ctx = buildToolContext(tmpRoot)
    const res = await grepSearchTool.execute(
      {
        path: 'src/utils/http.ts',
        pattern: 'export const|handler\\w+Data|code ===',
        regex: true,
      },
      ctx,
    )

    expect(res.ok).toBe(true)
    const normalized = res.content.replace(/\\/g, '/')
    expect(normalized).toContain('src/utils/http.ts:1:export const apiClient = {}')
    expect(normalized).toContain('src/utils/http.ts:2:export function handlerResponseData')
    expect(normalized).toContain('src/utils/http.ts:3:  return res.code === 0')
    expect(normalized).not.toContain('helper.ts')
  })

  it('支持在无 rg 的纯 Node 检索分支下对单文件安全匹配而不触发 scandir ENOTDIR', async () => {
    const prevRemote = process.env.ERJ_REMOTE_RUNTIME
    const prevPath = process.env.PATH
    process.env.ERJ_REMOTE_RUNTIME = '1'
    process.env.PATH = ''
    try {
      const ctx = buildToolContext(tmpRoot)
      const res = await grepSearchTool.execute(
        {
          path: 'src/utils/http.ts',
          pattern: 'handler\\w+Data',
          regex: true,
        },
        ctx,
      )
      expect(res.ok).toBe(true)
      expect(res.content).toContain('src/utils/http.ts:2:export function handlerResponseData')
    } finally {
      if (prevRemote === undefined) delete process.env.ERJ_REMOTE_RUNTIME
      else process.env.ERJ_REMOTE_RUNTIME = prevRemote
      if (prevPath === undefined) delete process.env.PATH
      else process.env.PATH = prevPath
    }
  })

  it('保持目录与 glob 过滤正常，并拦截不存在路径及敏感单文件 (.env)', async () => {
    const ctx = buildToolContext(tmpRoot)

    const dirRes = await grepSearchTool.execute(
      {
        path: 'src',
        pattern: 'export const',
        glob: '*.ts',
      },
      ctx,
    )
    expect(dirRes.ok).toBe(true)
    expect(dirRes.content).toContain('http.ts')
    expect(dirRes.content).toContain('helper.ts')

    const missingRes = await grepSearchTool.execute(
      {
        path: 'src/not-exists.ts',
        pattern: 'foo',
      },
      ctx,
    )
    expect(missingRes.ok).toBe(false)
    expect(missingRes.content).toContain('检索路径不存在')

    await expect(
      grepSearchTool.execute(
        {
          path: '.env',
          pattern: 'API_SECRET',
        },
        ctx,
      ),
    ).rejects.toThrow()
  })

  it('在 ripgrep 目录与显式 glob 检索下拦截私钥与敏感 env 文件，并保留 .env.example', async () => {
    const ctx = buildToolContext(tmpRoot)

    const dirRes = await grepSearchTool.execute(
      { path: '.', pattern: 'CANARY_SECRET_9527' },
      ctx,
    )
    expect(dirRes.ok).toBe(true)
    expect(dirRes.content).not.toContain('ROOT_RSA')
    expect(dirRes.content).not.toContain('NESTED_ED25519')
    expect(dirRes.content).not.toContain('SSH_RSA')
    expect(dirRes.content).not.toContain('PROD')
    expect(dirRes.content).not.toContain('STAGING')

    const rsaGlobRes = await grepSearchTool.execute(
      { path: '.', pattern: 'CANARY_SECRET_9527', glob: 'id_rsa' },
      ctx,
    )
    expect(rsaGlobRes.ok).toBe(true)
    expect(rsaGlobRes.content).not.toContain('ROOT_RSA')
    expect(rsaGlobRes.content).not.toContain('SSH_RSA')

    const envGlobRes = await grepSearchTool.execute(
      { path: '.', pattern: 'CANARY_SECRET_9527', glob: '.env*' },
      ctx,
    )
    expect(envGlobRes.ok).toBe(true)
    expect(envGlobRes.content).not.toContain('PROD')
    expect(envGlobRes.content).not.toContain('STAGING')
    expect(envGlobRes.content).toContain('.env.example:1:CANARY_SECRET_9527_EXAMPLE')
  })

  it('在无 rg 的纯 Node 检索分支下同样拦截私钥与敏感 env 文件，并保留 .env.example', async () => {
    const prevRemote = process.env.ERJ_REMOTE_RUNTIME
    const prevPath = process.env.PATH
    process.env.ERJ_REMOTE_RUNTIME = '1'
    process.env.PATH = ''
    try {
      const ctx = buildToolContext(tmpRoot)

      const dirRes = await grepSearchTool.execute(
        { path: '.', pattern: 'CANARY_SECRET_9527' },
        ctx,
      )
      expect(dirRes.ok).toBe(true)
      expect(dirRes.content).not.toContain('ROOT_RSA')
      expect(dirRes.content).not.toContain('NESTED_ED25519')
      expect(dirRes.content).not.toContain('SSH_RSA')

      const rsaGlobRes = await grepSearchTool.execute(
        { path: '.', pattern: 'CANARY_SECRET_9527', glob: 'id_rsa' },
        ctx,
      )
      expect(rsaGlobRes.ok).toBe(true)
      expect(rsaGlobRes.content).not.toContain('ROOT_RSA')

      const envGlobRes = await grepSearchTool.execute(
        { path: '.', pattern: 'CANARY_SECRET_9527', glob: '.env*' },
        ctx,
      )
      expect(envGlobRes.ok).toBe(true)
      expect(envGlobRes.content).not.toContain('PROD')
      expect(envGlobRes.content).not.toContain('STAGING')
      expect(envGlobRes.content).toContain('.env.example:1:CANARY_SECRET_9527_EXAMPLE')
    } finally {
      if (prevRemote === undefined) delete process.env.ERJ_REMOTE_RUNTIME
      else process.env.ERJ_REMOTE_RUNTIME = prevRemote
      if (prevPath === undefined) delete process.env.PATH
      else process.env.PATH = prevPath
    }
  })
})
