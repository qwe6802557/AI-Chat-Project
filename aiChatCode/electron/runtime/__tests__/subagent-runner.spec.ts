// @vitest-environment node
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeEvent, SubagentExecutionSnapshot } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import { SubagentRunnerService } from '../agent/subagent-runner.service'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import { execGit } from '../git/git-exec'
import { GitWorktreeService } from '../git/git-worktree.service'
import type { ILlmProvider } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import type { RemoteWorkspaceDelegate } from '../ssh/remote-workspace.adapter'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

async function initGitRepo(dir: string): Promise<void> {
  await execGit(dir, ['init', '-b', 'main'])
  await execGit(dir, ['config', 'user.email', 'sub@erj.local'])
  await execGit(dir, ['config', 'user.name', 'ERJ Subagent'])
  await fsp.writeFile(path.join(dir, 'app.ts'), 'export const value = 1\n', 'utf8')
  await execGit(dir, ['add', 'app.ts'])
  await execGit(dir, ['commit', '-m', 'chore: init'])
}

describe('SubagentRunnerService 与 delegate_subagent 编排', () => {
  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  })

  it('research 模式仅放行只读工具并硬拦截写工具与嵌套派生，同时支持父级级联中止', async () => {
    const repo = await makeTempDir('erj-sub-ro-')
    await fsp.writeFile(path.join(repo, 'hello.ts'), 'export const greeting = "hi"\n', 'utf8')

    const toolRegistry = new ToolRegistryService()
    const runner = new SubagentRunnerService(
      toolRegistry,
      new CheckpointService(),
      new TerminalManagerService(),
    )

    let turn = 0
    const snapshots: SubagentExecutionSnapshot[] = []
    const mockProvider: ILlmProvider = {
      name: 'mock-research',
      async streamCompletion(request) {
        // 核验注入给子代理的工具列表绝不包含 delegate_subagent 或写工具
        const names = (request.tools || []).map((t) => t.function.name)
        expect(names).not.toContain('delegate_subagent')
        expect(names).not.toContain('edit_file')
        expect(names).toContain('read_file')

        turn += 1
        if (turn === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'c1',
                name: 'read_file',
                arguments: JSON.stringify({ path: 'hello.ts' }),
              },
              {
                id: 'c2',
                name: 'delegate_subagent',
                arguments: JSON.stringify({ role: '递归', task: '不应允许' }),
              },
            ],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        return {
          answer: '核实完毕：hello.ts 导出了 greeting 常量。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 40, completionTokens: 15, totalTokens: 55 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const res = await runner.runSubagent({
      input: { role: '只读调研员', task: '检查 hello.ts 导出符号', mode: 'research' },
      parentGuard: new WorkspaceGuard(repo),
      provider: mockProvider,
      modelId: 'mock',
      abortSignal: new AbortController().signal,
      onSnapshot: (snap) => snapshots.push(snap),
    })

    expect(res.ok).toBe(true)
    expect(res.content).toContain('greeting')
    expect(res.snapshot.childSteps[0]?.status).toBe('success')
    expect(res.snapshot.childSteps[1]?.status).toBe('rejected')
    expect(snapshots.length).toBeGreaterThanOrEqual(3)
  })

  it('worker 模式自动创建独立 Git Worktree 隔离写入，主仓完全零污染', async () => {
    const repo = await makeTempDir('erj-sub-wt-main-')
    const userData = await makeTempDir('erj-sub-wt-data-')
    await initGitRepo(repo)

    const wtService = new GitWorktreeService(userData)
    const runner = new SubagentRunnerService(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
      wtService,
    )

    let turn = 0
    const mockProvider: ILlmProvider = {
      name: 'mock-worker',
      async streamCompletion() {
        turn += 1
        if (turn === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'w1',
                name: 'write_file',
                arguments: JSON.stringify({
                  path: 'sub-feature.ts',
                  content: 'export const fromWorker = true\n',
                }),
              },
            ],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        return {
          answer: '已在隔离 Worktree 中新增 sub-feature.ts。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: null,
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const res = await runner.runSubagent({
      input: {
        role: '功能实现子代理',
        task: '新增 sub-feature.ts',
        mode: 'worker',
        worktreeBranch: 'wt/sub-worker-test',
      },
      parentGuard: new WorkspaceGuard(repo),
      provider: mockProvider,
      modelId: 'mock',
      abortSignal: new AbortController().signal,
    })

    expect(res.ok).toBe(true)
    expect(res.snapshot.worktreeBranch).toBe('wt/sub-worker-test')
    expect(res.snapshot.changedFiles).toEqual(['sub-feature.ts'])
    // 校验隔离目录已写入新文件，而主仓完全未受污染
    expect(
      await fsp.readFile(path.join(res.snapshot.worktreePath!, 'sub-feature.ts'), 'utf8'),
    ).toContain('fromWorker = true')
    await expect(fsp.access(path.join(repo, 'sub-feature.ts'))).rejects.toThrow()
  }, 30_000)

  it('主 Agent 同轮发起 4 个子代理委派时受控并发扇出（并发峰值 <= 3）并推送实时子代理快照', async () => {
    const repo = await makeTempDir('erj-sub-fanout-')
    const storageDir = await makeTempDir('erj-sub-fanout-store-')
    await fsp.writeFile(path.join(repo, 'a.ts'), 'export const a = 1\n', 'utf8')

    const toolRegistry = new ToolRegistryService()
    const checkpoint = new CheckpointService()
    const terminal = new TerminalManagerService()
    const subagentRunner = new SubagentRunnerService(toolRegistry, checkpoint, terminal)

    const events: RuntimeEvent[] = []
    const engine = new AgentLoopEngine(
      toolRegistry,
      checkpoint,
      terminal,
      new SessionStoreService(storageDir),
      (evt) => events.push(evt),
      undefined,
      undefined,
      undefined,
      undefined,
      subagentRunner,
    )

    let activeSubCount = 0
    let maxSubConcurrency = 0
    let parentTurn = 0

    const provider: ILlmProvider = {
      name: 'mock-fanout',
      async streamCompletion(request) {
        const rawSys = request.messages[0]?.content
        const sys = typeof rawSys === 'string' ? rawSys : ''
        if (sys.includes('派生的专项子代理')) {
          activeSubCount += 1
          maxSubConcurrency = Math.max(maxSubConcurrency, activeSubCount)
          await new Promise((r) => setTimeout(r, 45))
          activeSubCount -= 1
          return {
            answer: '子代理调研完成',
            reasoning: '',
            toolCalls: [],
            finishReason: 'stop',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }

        parentTurn += 1
        if (parentTurn === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [1, 2, 3, 4].map((idx) => ({
              id: `sub_call_${idx}`,
              name: 'delegate_subagent',
              arguments: JSON.stringify({
                role: `调研员-${idx}`,
                task: `检查模块 ${idx}`,
                mode: 'research',
              }),
            })),
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        return {
          answer: '已汇总 4 路子代理调研结论。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: null,
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    await engine.executeRun({
      sessionId: 'sess-fanout',
      prompt: '并行调研 4 个模块',
      modelId: 'mock',
      mode: 'agent',
      provider,
      workspaceGuard: new WorkspaceGuard(repo),
      enablePostEditDiagnostics: false,
    })

    expect(maxSubConcurrency).toBeGreaterThanOrEqual(2)
    expect(maxSubConcurrency).toBeLessThanOrEqual(3)
    const subEvents = events.filter((e) => e.type === 'agent:subagent-updated')
    expect(subEvents.length).toBeGreaterThanOrEqual(4)
  })

  it('SSH 远程 worker 模式通过 remoteWorkspace 创建隔离 Worktree 并以 parentMode=agent 执行写工具', async () => {
    const runner = new SubagentRunnerService(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
    )

    const calls: Array<{ remotePath: string; toolName: string; parentMode?: string }> = []
    const makeDelegate = (remotePath: string): RemoteWorkspaceDelegate => ({
      workspaceUri: `ssh://linux-dev${remotePath}`,
      hostId: 'linux-dev',
      hostLabel: 'Linux Dev',
      remotePath,
      osLabel: 'Linux (bash) · SSH 远程主机 Linux Dev',
      executeTool: async (p) => {
        calls.push({ remotePath, toolName: p.toolName, parentMode: p.parentMode })
        return {
          result: { ok: true, summary: '已写入', content: 'ok', changedFilePath: 'remote.ts' },
          diffs: [],
        }
      },
      runDiagnostics: async () => ({
        passed: true,
        skipped: true,
        commandLabel: '',
        summary: '',
        errorOutput: '',
        durationMs: 0,
      }),
      runLifecycleHooks: async () => ({
        blocked: false,
        outcomes: [],
        feedbackMessages: [],
        additionalContexts: [],
      }),
      listTopLevelSummary: async () => 'src/',
      readFile: async (rel) => ({ relativePath: rel, content: '' }),
      writeBinaryFile: async (p) => ({
        absolutePath: `${remotePath}/${p.relativePath}`,
        relativePath: p.relativePath,
        sizeBytes: Buffer.from(p.dataBase64, 'base64').byteLength,
        diff: null,
      }),
      listDirNames: async () => [],
      getHeadDiff: async () => '',
      createWorktree: async ({ branch }) => ({
        worktreePath: `ssh://linux-dev/home/ubuntu/.erj-code-server/worktrees/abc/${branch.replace('/', '-')}`,
        parentRepoRoot: 'ssh://linux-dev/home/ubuntu/repo',
        branch,
        baseBranch: 'main',
        copiedEnvFiles: [],
      }),
      finalizeWorkerWorktree: async () => ({ outcome: 'committed', commitHash: 'abc1234' }),
      forRemotePath: (nextPath) => makeDelegate(nextPath),
    })

    let turn = 0
    const provider: ILlmProvider = {
      name: 'mock-remote-worker',
      async streamCompletion() {
        turn += 1
        if (turn === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'rw1',
                name: 'write_file',
                arguments: JSON.stringify({ path: 'remote.ts', content: 'export const x = 1\n' }),
              },
            ],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        return {
          answer: '远端写入完成。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: null,
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const res = await runner.runSubagent({
      input: { role: '远端实现', task: '创建 remote.ts', mode: 'worker', worktreeBranch: 'wt/r1' },
      remoteWorkspace: makeDelegate('/home/ubuntu/repo'),
      provider,
      modelId: 'mock',
      abortSignal: new AbortController().signal,
    })

    expect(res.ok).toBe(true)
    expect(res.snapshot.worktreeBranch).toBe('wt/r1')
    expect(res.snapshot.worktreePath).toBe(
      'ssh://linux-dev/home/ubuntu/.erj-code-server/worktrees/abc/wt-r1',
    )
    expect(calls).toEqual([
      {
        remotePath: '/home/ubuntu/.erj-code-server/worktrees/abc/wt-r1',
        toolName: 'write_file',
        parentMode: 'agent',
      },
    ])
  })

  it('worker 子代理在零改动与异常失败时自动清理 Worktree，在有改动时自动提交以衔接回流合并', async () => {
    const repo = await makeTempDir('erj-sub-wt-clean-')
    const userData = await makeTempDir('erj-sub-wt-clean-data-')
    await initGitRepo(repo)

    const wtService = new GitWorktreeService(userData)
    const runner = new SubagentRunnerService(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
      wtService,
    )

    const zeroChangeRes = await runner.runSubagent({
      input: { role: '无改动探索', task: '检查即可', mode: 'worker', worktreeBranch: 'wt/sub-empty' },
      parentGuard: new WorkspaceGuard(repo),
      provider: {
        name: 'mock-empty',
        async streamCompletion() {
          return {
            answer: '无需改动',
            reasoning: '',
            toolCalls: [],
            finishReason: 'stop',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        },
      },
      modelId: 'mock',
      abortSignal: new AbortController().signal,
    })
    expect(zeroChangeRes.ok).toBe(true)
    expect(zeroChangeRes.snapshot.worktreePath).toBeUndefined()
    expect(zeroChangeRes.summary).toContain('无净改动已清理 Worktree')

    const failRes = await runner.runSubagent({
      input: { role: '失败任务', task: '触发异常', mode: 'worker', worktreeBranch: 'wt/sub-fail' },
      parentGuard: new WorkspaceGuard(repo),
      provider: {
        name: 'mock-fail',
        async streamCompletion() {
          throw new Error('simulated worker failure')
        },
      },
      modelId: 'mock',
      abortSignal: new AbortController().signal,
    })
    expect(failRes.ok).toBe(false)
    expect(failRes.snapshot.worktreePath).toBeUndefined()
    expect(await wtService.listWorktrees(repo)).toHaveLength(1)

    let commitTurn = 0
    const dirtyRes = await runner.runSubagent({
      input: { role: '提交闭环', task: '新增 feature.ts', mode: 'worker', worktreeBranch: 'wt/sub-commit' },
      parentGuard: new WorkspaceGuard(repo),
      provider: {
        name: 'mock-commit',
        async streamCompletion() {
          commitTurn += 1
          if (commitTurn === 1) {
            return {
              answer: '',
              reasoning: '',
              toolCalls: [
                {
                  id: 'wc1',
                  name: 'write_file',
                  arguments: JSON.stringify({
                    path: 'feature.ts',
                    content: 'export const committed = true\n',
                  }),
                },
              ],
              finishReason: 'tool_calls',
              usage: null,
              charge: null,
              creditsSnapshot: null,
            }
          }
          return {
            answer: '已创建 feature.ts',
            reasoning: '',
            toolCalls: [],
            finishReason: 'stop',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        },
      },
      modelId: 'mock',
      abortSignal: new AbortController().signal,
    })
    expect(dirtyRes.ok).toBe(true)
    expect(dirtyRes.snapshot.worktreePath).toBeTruthy()
    expect(dirtyRes.summary).toContain('已提交')

    const mergeRes = await wtService.mergeWorktreeBack({
      worktreePath: dirtyRes.snapshot.worktreePath!,
      targetBranch: 'main',
      strategy: 'squash',
      cleanupAfterMerge: true,
    })
    expect(mergeRes.merged).toBe(true)
    expect(mergeRes.cleanedUp).toBe(true)
    expect(await fsp.readFile(path.join(repo, 'feature.ts'), 'utf8')).toContain('committed = true')
    expect(await wtService.listWorktrees(repo)).toHaveLength(1)
  }, 45_000)
})
