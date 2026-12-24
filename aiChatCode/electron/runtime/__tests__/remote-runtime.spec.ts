import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createRemoteRuntimeDispatcher } from '../../remote/remote-runtime.entry'
import { DocumentParserService } from '../files/document-parser.service'
import { execGit } from '../git/git-exec'
import { encodeRpcFrame, tryDecodeRpcFrame } from '../ssh/ssh-utils'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-remote-rt-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('remote-runtime NDJSON-RPC 调度器与帧协议', () => {
  it('免疫 MOTD 噪声行并准确编解码 ERJ_RPC 帧', () => {
    expect(tryDecodeRpcFrame('Welcome to Ubuntu 24.04 LTS')).toBeNull()
    expect(tryDecodeRpcFrame('ERJ_RPC:{broken')).toBeNull()
    const encoded = encodeRpcFrame({ kind: 'event', type: 'ready' }).trim()
    expect(tryDecodeRpcFrame(encoded)).toEqual({ kind: 'event', type: 'ready' })
  })

  it('支持 dir:list、文件读写、路径越界拦截、write_file Checkpoint 回滚与 Rules/Skills 扫描', async () => {
    const root = await makeTempDir()
    const ws = path.join(root, 'repo')
    await fs.mkdir(path.join(ws, 'src'), { recursive: true })
    await fs.mkdir(path.join(ws, '.agents', 'rules'), { recursive: true })
    await fs.mkdir(path.join(ws, '.agents', 'skills', 'demo-skill'), { recursive: true })
    await fs.writeFile(path.join(ws, 'src', 'app.ts'), 'export const answer = 41\n', 'utf8')
    await fs.writeFile(
      path.join(ws, '.agents', 'rules', 'style.md'),
      '---\ntitle: 风格规范\ndescription: 远端规则\ntrigger: always_on\n---\n保持简洁。\n',
      'utf8',
    )
    await fs.writeFile(
      path.join(ws, '.agents', 'skills', 'demo-skill', 'SKILL.md'),
      '---\nname: demo-skill\ndescription: 远端技能\n---\n技能正文\n',
      'utf8',
    )

    const dispatcher = createRemoteRuntimeDispatcher({ stateDir: path.join(root, 'state') })
    try {
      const ping = await dispatcher.dispatch({ id: '1', method: 'ping' })
      expect(ping.ok).toBe(true)

      const dirs = await dispatcher.dispatch({
        id: '2',
        method: 'dir:list',
        params: { targetPath: ws, includeHidden: false },
      })
      expect(dirs.ok).toBe(true)
      const dirData = dirs.data as { entries: Array<{ name: string }> }
      expect(dirData.entries.map((e) => e.name)).toEqual(['src'])

      const escapeRead = await dispatcher.dispatch({
        id: '3',
        method: 'fs:read-file',
        params: { workspaceRoot: ws, relativePath: '../secret.txt' },
      })
      expect(escapeRead.ok).toBe(false)

      const editRes = await dispatcher.dispatch({
        id: '4',
        method: 'tool:execute',
        params: {
          workspaceRoot: ws,
          turnId: 'turn-1',
          toolName: 'edit_file',
          args: { path: 'src/app.ts', target: '41', replacement: '42' },
        },
      })
      expect(editRes.ok).toBe(true)
      expect((editRes.data as { result: { ok: boolean } }).result.ok).toBe(true)
      expect(await fs.readFile(path.join(ws, 'src', 'app.ts'), 'utf8')).toContain('42')

      const revertRes = await dispatcher.dispatch({
        id: '5',
        method: 'checkpoint:revert-file',
        params: { turnId: 'turn-1', relativePath: 'src/app.ts' },
      })
      expect(revertRes.ok).toBe(true)
      expect(await fs.readFile(path.join(ws, 'src', 'app.ts'), 'utf8')).toContain('41')

      const blockedTool = await dispatcher.dispatch({
        id: '6',
        method: 'tool:execute',
        params: { workspaceRoot: ws, turnId: 'turn-1', toolName: 'load_skill', args: {} },
      })
      expect(blockedTool.ok).toBe(false)

      const rulesRes = await dispatcher.dispatch({
        id: '7',
        method: 'rules:scan',
        params: { workspaceRoot: ws },
      })
      expect(rulesRes.ok).toBe(true)
      const rulesData = rulesRes.data as { snapshot: { rules: Array<{ scope: string; title: string }> } }
      expect(rulesData.snapshot.rules.every((r) => r.scope === 'workspace')).toBe(true)

      const skillsRes = await dispatcher.dispatch({
        id: '8',
        method: 'skills:scan',
        params: { workspaceRoot: ws },
      })
      expect(skillsRes.ok).toBe(true)
      const skillsData = skillsRes.data as { skills: Array<{ name: string; scope: string }> }
      expect(skillsData.skills).toEqual([
        expect.objectContaining({ name: 'demo-skill', scope: 'workspace' }),
      ])
    } finally {
      dispatcher.dispose()
    }
  })

  it('支持远端 git:worktree-create/list/merge/remove 全生命周期并清理目录', async () => {
    const root = await makeTempDir()
    const repo = path.join(root, 'repo')
    await fs.mkdir(repo, { recursive: true })
    await execGit(repo, ['init', '-b', 'main'])
    await execGit(repo, ['config', 'user.email', 'wt@erj.local'])
    await execGit(repo, ['config', 'user.name', 'ERJ WT'])
    await fs.writeFile(path.join(repo, 'index.ts'), 'export const v = 1\n', 'utf8')
    await execGit(repo, ['add', 'index.ts'])
    await execGit(repo, ['commit', '-m', 'chore: init'])

    const dispatcher = createRemoteRuntimeDispatcher({ stateDir: path.join(root, 'server', 'state') })
    try {
      const created = await dispatcher.dispatch({
        id: 'wt-1',
        method: 'git:worktree-create',
        params: { workspaceRoot: repo, branch: 'wt/remote-demo' },
      })
      expect(created.ok).toBe(true)
      const createdData = created.data as { worktreePath: string; branch: string; parentRepoRoot: string }
      expect(createdData.branch).toBe('wt/remote-demo')
      expect(createdData.worktreePath).toContain('worktrees')

      const listed = await dispatcher.dispatch({
        id: 'wt-2',
        method: 'git:worktree-list',
        params: { workspaceRoot: repo },
      })
      expect(listed.ok).toBe(true)
      expect((listed.data as Array<{ branch: string }>).some((i) => i.branch === 'wt/remote-demo')).toBe(true)

      await fs.writeFile(path.join(createdData.worktreePath, 'feat.ts'), 'export const ok = true\n', 'utf8')
      await execGit(createdData.worktreePath, ['add', 'feat.ts'])
      await execGit(createdData.worktreePath, ['commit', '-m', 'feat: add remote file'])

      const merged = await dispatcher.dispatch({
        id: 'wt-3',
        method: 'git:worktree-merge',
        params: {
          worktreePath: createdData.worktreePath,
          targetBranch: 'main',
          strategy: 'squash',
          commitMessage: 'feat: merge remote wt',
          cleanupAfterMerge: true,
        },
      })
      expect(merged.ok).toBe(true)
      expect((merged.data as { cleanedUp: boolean }).cleanedUp).toBe(true)
      expect(await fs.readFile(path.join(repo, 'feat.ts'), 'utf8')).toContain('ok = true')

      const created2 = await dispatcher.dispatch({
        id: 'wt-4',
        method: 'git:worktree-create',
        params: { workspaceRoot: repo, branch: 'wt/remote-drop' },
      })
      expect(created2.ok).toBe(true)
      const wt2Path = (created2.data as { worktreePath: string }).worktreePath

      // 制造远端 Worktree 与主仓同名文件冲突，验证返回结构化冲突并保留 Worktree 目录
      await fs.writeFile(path.join(repo, 'feat.ts'), 'export const ok = "main"\n', 'utf8')
      await execGit(repo, ['add', 'feat.ts'])
      await execGit(repo, ['commit', '-m', 'chore: main modify feat'])
      await fs.writeFile(path.join(wt2Path, 'feat.ts'), 'export const ok = "wt"\n', 'utf8')
      await execGit(wt2Path, ['add', 'feat.ts'])
      await execGit(wt2Path, ['commit', '-m', 'chore: wt modify feat'])

      const conflictRes = await dispatcher.dispatch({
        id: 'wt-conflict',
        method: 'git:worktree-merge',
        params: {
          worktreePath: wt2Path,
          targetBranch: 'main',
          strategy: 'squash',
          cleanupAfterMerge: true,
        },
      })
      expect(conflictRes.ok).toBe(true)
      expect(conflictRes.data).toMatchObject({
        merged: false,
        cleanedUp: false,
        conflict: {
          sourceBranch: 'wt/remote-drop',
          targetBranch: 'main',
          files: ['feat.ts'],
          abortedCleanly: true,
        },
      })
      await expect(fs.access(wt2Path)).resolves.toBeUndefined()

      const removed = await dispatcher.dispatch({
        id: 'wt-5',
        method: 'git:worktree-remove',
        params: { workspaceRoot: repo, worktreePath: wt2Path, deleteBranch: false, forceRemove: true },
      })
      expect(removed.ok).toBe(true)
      await expect(fs.access(wt2Path)).rejects.toThrow()
    } finally {
      dispatcher.dispose()
    }
  }, 30_000)

  it('支持远端 fs:write-binary 与 fs:create-entry / rename-entry / delete-entry 及越界拦截', async () => {
    const root = await makeTempDir()
    const ws = path.join(root, 'repo')
    await fs.mkdir(ws, { recursive: true })
    const dispatcher = createRemoteRuntimeDispatcher({ stateDir: path.join(root, 'state') })
    try {
      const payloadBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01])
      const writeBin = await dispatcher.dispatch({
        id: 'bin-1',
        method: 'fs:write-binary',
        params: {
          workspaceRoot: ws,
          relativePath: 'out/report.xlsx',
          dataBase64: payloadBytes.toString('base64'),
          turnId: 'turn-bin',
          summaryLabel: 'Excel',
        },
      })
      expect(writeBin.ok).toBe(true)
      const diskBytes = await fs.readFile(path.join(ws, 'out', 'report.xlsx'))
      expect(diskBytes.equals(payloadBytes)).toBe(true)

      const created = await dispatcher.dispatch({
        id: 'crud-1',
        method: 'fs:create-entry',
        params: { workspaceRoot: ws, entryType: 'file', relativePath: 'notes/draft.md' },
      })
      expect(created.ok).toBe(true)

      const renamed = await dispatcher.dispatch({
        id: 'crud-2',
        method: 'fs:rename-entry',
        params: {
          workspaceRoot: ws,
          oldRelativePath: 'notes/draft.md',
          newRelativePath: 'notes/final.md',
        },
      })
      expect(renamed.ok).toBe(true)

      const badDelete = await dispatcher.dispatch({
        id: 'crud-3',
        method: 'fs:delete-entry',
        params: { workspaceRoot: ws, relativePath: '.' },
      })
      expect(badDelete.ok).toBe(false)

      const deleted = await dispatcher.dispatch({
        id: 'crud-4',
        method: 'fs:delete-entry',
        params: { workspaceRoot: ws, relativePath: 'notes' },
      })
      expect(deleted.ok).toBe(true)
      await expect(fs.access(path.join(ws, 'notes'))).rejects.toThrow()
    } finally {
      dispatcher.dispose()
    }
  })

  it('支持远端 fs:read-binary 受控读取、敏感凭据/越界/超限拦截及本机 DocumentParserService 探测预览闭环', async () => {
    const root = await makeTempDir()
    const ws = path.join(root, 'repo')
    await fs.mkdir(path.join(ws, 'data'), { recursive: true })
    await fs.writeFile(path.join(root, 'outside.txt'), 'secret outside', 'utf8')
    await fs.writeFile(
      path.join(ws, 'data', 'metrics.csv'),
      'name,score\nalpha,95\nbeta,88\n',
      'utf8',
    )
    await fs.writeFile(path.join(ws, '.env'), 'API_KEY=secret', 'utf8')
    await fs.writeFile(path.join(ws, '.env.example'), 'API_KEY=placeholder', 'utf8')
    await fs.writeFile(path.join(ws, 'empty.txt'), '', 'utf8')

    const dispatcher = createRemoteRuntimeDispatcher({ stateDir: path.join(root, 'state') })
    const parser = new DocumentParserService()
    try {
      const readCsv = await dispatcher.dispatch({
        id: 'rb-1',
        method: 'fs:read-binary',
        params: { workspaceRoot: ws, relativePath: 'data/metrics.csv' },
      })
      expect(readCsv.ok).toBe(true)
      const csvPayload = readCsv.data as {
        relativePath: string
        name: string
        dataBase64: string
        sizeBytes: number
      }
      expect(csvPayload.relativePath).toBe('data/metrics.csv')
      expect(csvPayload.name).toBe('metrics.csv')
      const csvBuf = Buffer.from(csvPayload.dataBase64, 'base64')
      const inspected = await parser.inspectBuffer(csvBuf, csvPayload.name)
      expect(inspected.category).toBe('spreadsheet')
      expect(inspected.lineCount).toBe(3)
      expect(inspected.summaryLabel).toContain('3 行')
      expect(inspected.summaryLabel).toContain('2 列')
      const preview = await parser.readPreviewFromBuffer(csvBuf, csvPayload.name)
      expect(preview.kind).toBe('spreadsheet')
      expect(preview.headers).toEqual(['name', 'score'])
      expect(preview.rows).toEqual([
        ['alpha', '95'],
        ['beta', '88'],
      ])

      const escapeRes = await dispatcher.dispatch({
        id: 'rb-2',
        method: 'fs:read-binary',
        params: { workspaceRoot: ws, relativePath: '../outside.txt' },
      })
      expect(escapeRes.ok).toBe(false)
      expect(escapeRes.error).toContain('越界')

      const envRes = await dispatcher.dispatch({
        id: 'rb-3',
        method: 'fs:read-binary',
        params: { workspaceRoot: ws, relativePath: '.env' },
      })
      expect(envRes.ok).toBe(false)
      expect(envRes.error).toContain('敏感凭据')

      const envExampleRes = await dispatcher.dispatch({
        id: 'rb-4',
        method: 'fs:read-binary',
        params: { workspaceRoot: ws, relativePath: '.env.example' },
      })
      expect(envExampleRes.ok).toBe(true)

      const dirRes = await dispatcher.dispatch({
        id: 'rb-5',
        method: 'fs:read-binary',
        params: { workspaceRoot: ws, relativePath: 'data' },
      })
      expect(dirRes.ok).toBe(false)
      expect(dirRes.error).toContain('不是有效文件')

      const emptyRes = await dispatcher.dispatch({
        id: 'rb-6',
        method: 'fs:read-binary',
        params: { workspaceRoot: ws, relativePath: 'empty.txt' },
      })
      expect(emptyRes.ok).toBe(false)
      expect(emptyRes.error).toContain('内容为空')

      const oversizeRes = await dispatcher.dispatch({
        id: 'rb-7',
        method: 'fs:read-binary',
        params: { workspaceRoot: ws, relativePath: 'data/metrics.csv', maxBytes: 16 },
      })
      expect(oversizeRes.ok).toBe(false)
      expect(oversizeRes.error).toContain('上限')
    } finally {
      dispatcher.dispose()
    }
  })
})
