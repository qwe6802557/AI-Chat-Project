import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createRemoteRuntimeDispatcher } from '../../remote/remote-runtime.entry'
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
})
