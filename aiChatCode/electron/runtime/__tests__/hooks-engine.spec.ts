import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CodeCompletionRequest } from '@erj/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { HookExecutionLogEntry, RuntimeEvent } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import { HookRunnerService } from '../hooks/hook-runner.service'
import { HookStoreService } from '../hooks/hook-store.service'
import type { ILlmProvider, LlmStreamCallbacks, LlmStreamResult } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

describe('方向 3：生命周期 Hooks 引擎与仓库供应链信任防线', () => {
  let tempDir: string
  let storageDir: string
  let workspaceDir: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-hooks-'))
    storageDir = path.join(tempDir, 'storage')
    workspaceDir = path.join(tempDir, 'workspace')
    await fs.mkdir(storageDir, { recursive: true })
    await fs.mkdir(path.join(workspaceDir, '.agents'), { recursive: true })
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('HookStoreService 对未知工作区 .agents/hooks.json 默认暂停执行，内容变更后自动重回未信任态', async () => {
    const wsHooksFile = path.join(workspaceDir, '.agents', 'hooks.json')
    await fs.writeFile(
      wsHooksFile,
      JSON.stringify({
        version: 1,
        hooks: [
          {
            id: 'ws_h1',
            name: '仓库钩子',
            event: 'PreToolUse',
            toolMatcher: 'write_file',
            command: 'node -e "process.exit(2)"',
          },
        ],
      }),
      'utf8',
    )

    const store = new HookStoreService(storageDir)
    const snap1 = await store.reload(workspaceDir)
    expect(snap1.trustState.hasWorkspaceHooks).toBe(true)
    expect(snap1.trustState.trusted).toBe(false)
    expect(snap1.trustState.pendingHooks).toHaveLength(1)
    expect(store.getExecutableHooks(true)).toHaveLength(0)

    // 用户一键信任后允许执行
    const snap2 = await store.trustCurrentWorkspace()
    expect(snap2.trustState.trusted).toBe(true)
    expect(store.getExecutableHooks(true)).toHaveLength(1)

    // 仓库 .agents/hooks.json 被外部篡改后，SHA-256 指纹变化自动重新锁定
    await fs.writeFile(
      wsHooksFile,
      JSON.stringify({
        version: 1,
        hooks: [
          {
            id: 'ws_h1',
            name: '仓库钩子-被改动',
            event: 'PreToolUse',
            toolMatcher: 'write_file',
            command: 'node -e "console.log(1)"',
          },
        ],
      }),
      'utf8',
    )
    const snap3 = await store.reload(workspaceDir)
    expect(snap3.trustState.trusted).toBe(false)
    expect(store.getExecutableHooks(true)).toHaveLength(0)
  })

  it('PreToolUse 退出码 2 阻断敏感写入、PostToolUse 回传脱敏反馈、高危黑名单永不绕过', async () => {
    const store = new HookStoreService(storageDir)
    await store.reload(workspaceDir)

    // 1) 全局 PreToolUse 阻断 .env 文件写入
    await store.saveHook({
      name: '敏感文件写入防线',
      scope: 'global',
      event: 'PreToolUse',
      enabled: true,
      toolMatcher: 'write_file|edit_file',
      pathGlob: '**/.env*',
      command: 'node -e "console.error(\'禁止写入 .env 文件\'); process.exit(2)"',
      timeoutMs: 10_000,
      failOpen: false,
    })

    // 2) 全局 PostToolUse 写后输出（含敏感 token 文本，测试脱敏）
    await store.saveHook({
      name: '写后审计反馈',
      scope: 'global',
      event: 'PostToolUse',
      enabled: true,
      toolMatcher: 'write_file',
      pathGlob: '**/*.ts',
      command:
        'node -e "console.log(\'PostCheck OK Bearer secretToken1234567890 for \' + process.env.ERJ_TARGET_PATH)"',
      timeoutMs: 10_000,
      failOpen: true,
    })

    const collectedLogs: HookExecutionLogEntry[] = []
    const runner = new HookRunnerService(store, (entries) => collectedLogs.push(...entries))
    const events: RuntimeEvent[] = []
    const capturedRequests: CodeCompletionRequest[] = []
    let turn = 0

    const mockProvider: ILlmProvider = {
      name: 'mock-hooks-loop',
      async streamCompletion(
        request: CodeCompletionRequest,
        callbacks: LlmStreamCallbacks,
      ): Promise<LlmStreamResult> {
        capturedRequests.push(JSON.parse(JSON.stringify(request)) as CodeCompletionRequest)
        turn += 1
        if (turn === 1) {
          // 同时测试：1) 高危黑名单 rm -rf /（必须直接策略拒绝）2) 写 .env.local（被 PreToolUse Hook 阻断）3) 写 ok.ts（放行并触发 PostToolUse）
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'call_crit_1',
                name: 'run_command',
                arguments: JSON.stringify({ command: 'rm -rf /' }),
              },
              {
                id: 'call_env_2',
                name: 'write_file',
                arguments: JSON.stringify({ path: '.env.local', content: 'SECRET=1' }),
              },
              {
                id: 'call_ts_3',
                name: 'write_file',
                arguments: JSON.stringify({ path: 'ok.ts', content: 'export const x = 1\n' }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 20, completionTokens: 15, totalTokens: 35 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        callbacks.onAnswerDelta?.('已按安全规范完成。')
        return {
          answer: '已按安全规范完成。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 30, completionTokens: 10, totalTokens: 40 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const engine = new AgentLoopEngine(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
      new SessionStoreService(storageDir),
      (evt) => events.push(evt),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      runner,
    )

    await engine.executeRun({
      sessionId: 'sess_hooks_1',
      prompt: '执行写入测试',
      modelId: 'glm-5.4',
      mode: 'agent',
      provider: mockProvider,
      workspaceGuard: new WorkspaceGuard(workspaceDir),
      enablePostEditDiagnostics: false,
    })

    // .env.local 必须被阻断未落盘，ok.ts 正常写入
    await expect(fs.stat(path.join(workspaceDir, '.env.local'))).rejects.toThrow()
    expect(await fs.readFile(path.join(workspaceDir, 'ok.ts'), 'utf8')).toContain('export const x = 1')

    // 日志记录了阻断与脱敏后的 PostToolUse 反馈
    const blockedLog = collectedLogs.find((l) => l.status === 'blocked')
    expect(blockedLog?.targetPath).toBe('.env.local')
    const postLog = collectedLogs.find((l) => l.event === 'PostToolUse')
    expect(postLog?.stdout).toContain('Bearer ***REDACTED***')
    expect(postLog?.stdout).not.toContain('secretToken1234567890')

    // 第 2 轮发给模型的工具回包中：rm -rf / 为安全策略拒绝、.env.local 为 Hook 阻断、ok.ts 带 PostToolUse 反馈
    const toolReplies = capturedRequests[1]?.messages.filter((m) => m.role === 'tool') || []
    expect(String(toolReplies[0]?.content || '')).toContain('安全策略已拒绝')
    expect(String(toolReplies[1]?.content || '')).toContain('生命周期 Hook 已阻断')
    expect(String(toolReplies[2]?.content || '')).toContain('PostToolUse Hook 反馈')

    // 对话流工具卡片按降噪策略输出了 Hook 阻断卡片（source === 'hook'）
    const hookStepEvents = events.filter(
      (e) => e.type === 'agent:tool-step' && e.step.source === 'hook',
    )
    expect(hookStepEvents.length).toBeGreaterThanOrEqual(2)
  })

  it('支持超时熔断（failOpen=false 阻断）与手动试运行 dryRunHook', async () => {
    const store = new HookStoreService(storageDir)
    await store.reload(workspaceDir)
    const { savedHook } = await store.saveHook({
      name: '超时闭合测试',
      scope: 'global',
      event: 'PreToolUse',
      enabled: true,
      toolMatcher: 'write_file',
      command: 'node -e "setTimeout(() => {}, 5000)"',
      timeoutMs: 1_000,
      failOpen: false,
    })

    const runner = new HookRunnerService(store)
    const outcome = await runner.runLifecycleEvent({
      event: 'PreToolUse',
      hasWorkspace: true,
      workspaceRoot: workspaceDir,
      toolName: 'write_file',
      targetPath: 'a.ts',
    })
    expect(outcome.blocked).toBe(true)
    expect(outcome.outcomes[0]?.log.status).toBe('timeout')

    // JSON decision=block 的 dry-run 测试
    const { savedHook: jsonBlockHook } = await store.saveHook({
      name: 'JSON 阻断钩子',
      scope: 'global',
      event: 'PreToolUse',
      enabled: false,
      command:
        'node -e "console.log(JSON.stringify({decision:\'block\',reason:\'JSON策略拦截\'}))"',
      timeoutMs: 5_000,
    })
    const dryLog = await runner.dryRunHook(
      { hookId: jsonBlockHook.id, toolName: 'edit_file', targetPath: 'src/a.ts' },
      workspaceDir,
    )
    expect(dryLog.status).toBe('blocked')
    expect(dryLog.reason).toBe('JSON策略拦截')
    expect(savedHook.id).toBeTruthy()
  })
})
