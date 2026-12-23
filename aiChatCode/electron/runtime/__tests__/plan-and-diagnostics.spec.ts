import fs from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LocalAgentMessage, RuntimeEvent } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import {
  buildDeterministicSessionDigest,
  compactConversationMessages,
} from '../agent/context-compactor'
import { DiagnosticsGateService } from '../agent/diagnostics-gate.service'
import { extractProposedPlan } from '../agent/plan-extractor'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider, LlmStreamResult } from '../llm/provider.interface'
import { WorkspaceGuard } from '../security/workspace-guard'
import { SessionStoreService } from '../persistence/session-store.service'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

describe('Direction 2: Plan Extractor, Diagnostics Gate & Self-Healing Loop', () => {
  let tmpBase: string
  let tmpWorkspace: string
  let tmpStorage: string

  beforeEach(async () => {
    const cacheRoot = path.join(process.cwd(), 'node_modules', '.cache')
    await fs.mkdir(cacheRoot, { recursive: true })
    tmpBase = await fs.mkdtemp(path.join(cacheRoot, 'vitest-d2-'))
    tmpWorkspace = path.join(tmpBase, 'workspace')
    tmpStorage = path.join(tmpBase, 'storage')
    await fs.mkdir(tmpWorkspace, { recursive: true })
    await fs.mkdir(tmpStorage, { recursive: true })
  })

  afterEach(async () => {
    await fs.rm(tmpBase, { recursive: true, force: true })
  })

  it('extractProposedPlan 优先解析 erj-plan JSON 围栏并剥离围栏正文，缺失时平滑降级 Markdown 列表', () => {
    const withFence = [
      '已完成只读审计，以下是实施方案说明：',
      '```erj-plan',
      JSON.stringify({
        summary: '重构写后诊断门禁并补齐自愈上限',
        targetFiles: [
          'electron/runtime/agent/diagnostics-gate.service.ts',
          'electron/runtime/agent/agent-loop.engine.ts',
        ],
        steps: ['定位最近 package.json', '解析静态检查错误并触发自愈'],
        verificationCommand: 'npm run type-check',
      }),
      '```',
    ].join('\n\n')

    const parsed = extractProposedPlan(withFence)
    expect(parsed.plan).not.toBeNull()
    expect(parsed.plan?.summary).toBe('重构写后诊断门禁并补齐自愈上限')
    expect(parsed.plan?.targetFiles).toHaveLength(2)
    expect(parsed.plan?.steps).toHaveLength(2)
    expect(parsed.plan?.verificationCommand).toBe('npm run type-check')
    expect(parsed.plan?.status).toBe('pending')
    expect(parsed.cleanedContent).not.toContain('erj-plan')
    expect(parsed.cleanedContent).toContain('已完成只读审计')

    const markdownFallback = [
      '## 架构重构方案',
      '1. 修改 `src/stores/agentTask.ts` 引入双模型切换逻辑',
      '2. 调整 `src/views/Workbench/AgentComposerBar.vue` 增加符号引用菜单',
    ].join('\n')

    const fallback = extractProposedPlan(markdownFallback)
    expect(fallback.plan).not.toBeNull()
    expect(fallback.plan?.steps).toHaveLength(2)
    expect(fallback.plan?.targetFiles).toEqual([
      'src/stores/agentTask.ts',
      'src/views/Workbench/AgentComposerBar.vue',
    ])
  })

  it('DiagnosticsGateService 可精确拦截非法 JSON 与非法 JS 语法并在修复后放行', async () => {
    const gate = new DiagnosticsGateService()

    const jsonPath = path.join(tmpWorkspace, 'config.json')
    await fs.writeFile(jsonPath, '{ "broken": true, }', 'utf8')
    const badJson = await gate.runPostEditDiagnostics({
      workspaceRoot: tmpWorkspace,
      editedRelativePaths: ['config.json'],
    })
    expect(badJson.passed).toBe(false)
    expect(badJson.commandLabel).toContain('JSON.parse')

    await fs.writeFile(jsonPath, '{ "broken": false }\n', 'utf8')
    const okJson = await gate.runPostEditDiagnostics({
      workspaceRoot: tmpWorkspace,
      editedRelativePaths: ['config.json'],
    })
    expect(okJson.passed).toBe(true)

    const jsPath = path.join(tmpWorkspace, 'app.js')
    await fs.writeFile(jsPath, 'export const broken = (\n', 'utf8')
    const badJs = await gate.runPostEditDiagnostics({
      workspaceRoot: tmpWorkspace,
      editedRelativePaths: ['app.js'],
    })
    expect(badJs.passed).toBe(false)
    expect(badJs.commandLabel).toContain('node --check')

    await fs.writeFile(jsPath, 'export const ok = 42\n', 'utf8')
    const okJs = await gate.runPostEditDiagnostics({
      workspaceRoot: tmpWorkspace,
      editedRelativePaths: ['app.js'],
    })
    expect(okJs.passed).toBe(true)
  })

  it('Plan 模式完成时自动提取结构化 proposedPlan 并随 run-finished 下发', async () => {
    const engine = new AgentLoopEngine(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
      new SessionStoreService(tmpStorage),
      (e) => events.push(e),
    )
    const events: RuntimeEvent[] = []

    const mockProvider: ILlmProvider = {
      name: 'mock-planner',
      async streamCompletion(_req, callbacks): Promise<LlmStreamResult> {
        const answer = [
          '已梳理完毕。',
          '```erj-plan',
          '{"summary":"优化符号检索","targetFiles":["src/stores/workspace.ts"],"steps":["增加防抖检索","绑定右键跳转"]}',
          '```',
        ].join('\n')
        callbacks.onAnswerDelta?.(answer)
        return {
          answer,
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 80, completionTokens: 40, totalTokens: 120 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    await engine.executeRun({
      sessionId: '33333333-3333-4333-8333-333333333333',
      prompt: '制定符号检索改造计划',
      modelId: 'planner-model',
      mode: 'plan',
      provider: mockProvider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    const finished = events.find((e) => e.type === 'agent:run-finished')
    expect(finished?.type).toBe('agent:run-finished')
    if (finished?.type === 'agent:run-finished') {
      expect(finished.proposedPlan?.summary).toBe('优化符号检索')
      expect(finished.proposedPlan?.steps).toHaveLength(2)
      expect(finished.cleanedContent).toBe('已梳理完毕。')
    }
  })

  it('Agent 写后诊断门禁发现 JS 语法错误时自动回注自愈并在修复后收敛通过', async () => {
    await fs.writeFile(path.join(tmpWorkspace, 'calc.js'), 'export const add = (a, b) => a + b\n', 'utf8')

    const events: RuntimeEvent[] = []
    const engine = new AgentLoopEngine(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
      new SessionStoreService(tmpStorage),
      (e) => events.push(e),
    )

    let callCount = 0
    let receivedSelfHealPrompt = false

    const mockProvider: ILlmProvider = {
      name: 'mock-self-heal',
      async streamCompletion(req, callbacks): Promise<LlmStreamResult> {
        callCount += 1
        if (
          req.messages.some(
            (m) =>
              m.role === 'user' &&
              typeof m.content === 'string' &&
              m.content.includes('写后静态诊断门禁未通过'),
          )
        ) {
          receivedSelfHealPrompt = true
        }

        // 第 1 步：故意写入含语法错误的 JS 代码
        if (callCount === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'call_bad_edit',
                name: 'edit_file',
                arguments: JSON.stringify({
                  path: 'calc.js',
                  target: 'export const add = (a, b) => a + b',
                  replacement: 'export const add = (a, b) => (a + b',
                }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70 },
            charge: null,
            creditsSnapshot: null,
          }
        }

        // 第 2 步：模型误以为完工，触发写后静态诊断门禁拦截
        if (callCount === 2) {
          callbacks.onAnswerDelta?.('修改完成。')
          return {
            answer: '修改完成。',
            reasoning: '',
            toolCalls: [],
            finishReason: 'stop',
            usage: { promptTokens: 60, completionTokens: 15, totalTokens: 75 },
            charge: null,
            creditsSnapshot: null,
          }
        }

        // 第 3 步：收到门禁错误反馈后执行自愈补丁
        if (callCount === 3) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'call_heal_edit',
                name: 'edit_file',
                arguments: JSON.stringify({
                  path: 'calc.js',
                  target: 'export const add = (a, b) => (a + b',
                  replacement: 'export const add = (a, b) => (a + b)',
                }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 80, completionTokens: 20, totalTokens: 100 },
            charge: null,
            creditsSnapshot: null,
          }
        }

        // 第 4 步：自愈后收敛并通过复检
        callbacks.onAnswerDelta?.('已补全右括号并通过静态校验。')
        return {
          answer: '已补全右括号并通过静态校验。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 90, completionTokens: 20, totalTokens: 110 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    await engine.executeRun({
      sessionId: '44444444-4444-4444-8444-444444444444',
      prompt: '更新 calc.js',
      modelId: 'exec-model',
      mode: 'agent',
      provider: mockProvider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    expect(receivedSelfHealPrompt).toBe(true)
    const content = await fs.readFile(path.join(tmpWorkspace, 'calc.js'), 'utf8')
    expect(content).toContain('export const add = (a, b) => (a + b)')

    const diagEvents = events.filter(
      (e) => e.type === 'agent:tool-step' && e.step.name === 'diagnostics_gate',
    )
    expect(diagEvents.some((e) => e.type === 'agent:tool-step' && e.step.status === 'error')).toBe(
      true,
    )
    expect(diagEvents.some((e) => e.type === 'agent:tool-step' && e.step.status === 'success')).toBe(
      true,
    )
  })

  it('自愈持续失败时在达到 2 轮上限后硬收敛退出，不触发死循环', async () => {
    await fs.writeFile(path.join(tmpWorkspace, 'bad.js'), 'export const x = 1\n', 'utf8')

    const events: RuntimeEvent[] = []
    const engine = new AgentLoopEngine(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
      new SessionStoreService(tmpStorage),
      (e) => events.push(e),
    )

    let calls = 0
    const stubbornProvider: ILlmProvider = {
      name: 'mock-stubborn',
      async streamCompletion(): Promise<LlmStreamResult> {
        calls += 1
        if (calls === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'call_break_js',
                name: 'edit_file',
                arguments: JSON.stringify({
                  path: 'bad.js',
                  target: 'export const x = 1',
                  replacement: 'export const x = ((',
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
          answer: '无法继续修复',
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
      sessionId: '55555555-5555-4555-8555-555555555555',
      prompt: '修改 bad.js',
      modelId: 'exec-model',
      mode: 'agent',
      provider: stubbornProvider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    // 1 次 edit + 初始收敛(触发1/2) + 自愈1(触发2/2) + 自愈2(触及上限收敛) = 4 次调用
    expect(calls).toBe(4)
    expect(
      events.some(
        (e) =>
          e.type === 'agent:tool-step' &&
          e.step.name === 'diagnostics_gate' &&
          e.step.summary?.includes('自愈上限'),
      ),
    ).toBe(true)
    expect(
      events.some((e) => e.type === 'agent:run-finished' && e.status === 'done'),
    ).toBe(true)
  })

  it('上下文压缩在超限时生成结构化工作记忆锚点并保留关键改动记录', () => {
    const longHistory = [
      { role: 'system' as const, content: 'SYS' },
      ...Array.from({ length: 12 }, (_, idx) => ({
        role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
        content: `第 ${idx + 1} 轮需求：${'x'.repeat(240)}`,
      })),
    ]

    const compacted = compactConversationMessages(longHistory, 1800)
    expect(compacted.length).toBeLessThan(longHistory.length)
    expect(
      compacted.some(
        (m) =>
          typeof m.content === 'string' && m.content.includes('[会话工作记忆锚点'),
      ),
    ).toBe(true)

    const sampleMessages: LocalAgentMessage[] = [
      {
        id: 'u1',
        turnId: 't1',
        role: 'user',
        content: '排查工作区越界路径守卫',
        timestamp: 1,
      },
      {
        id: 'a1',
        turnId: 't1',
        role: 'assistant',
        content: '已完成 realpath 校验加固。',
        toolSteps: [
          {
            id: 's1',
            name: 'edit_file',
            title: '应用补丁',
            status: 'success',
            args: {},
            changedFilePath: 'electron/runtime/security/workspace-guard.ts',
          },
          {
            id: 's2',
            name: 'diagnostics_gate',
            title: '写后静态诊断门禁',
            status: 'success',
            args: {},
            summary: '静态校验通过',
          },
        ],
        timestamp: 2,
      },
    ]

    const digest = buildDeterministicSessionDigest(sampleMessages)
    expect(digest).toContain('排查工作区越界路径守卫')
    expect(digest).toContain('workspace-guard.ts')
    expect(digest).toContain('静态校验通过')
  })

  it('DiagnosticsGateService 在 Monorepo 同时改动多个子包时并发检查并捕获第 2 子包错误', async () => {
    const pkgA = path.join(tmpWorkspace, 'packages', 'pkg-a')
    const pkgB = path.join(tmpWorkspace, 'packages', 'pkg-b')
    await fs.mkdir(pkgA, { recursive: true })
    await fs.mkdir(pkgB, { recursive: true })
    await fs.writeFile(path.join(pkgA, 'package.json'), JSON.stringify({ name: 'pkg-a' }), 'utf8')
    await fs.writeFile(path.join(pkgB, 'package.json'), JSON.stringify({ name: 'pkg-b' }), 'utf8')
    await fs.writeFile(path.join(pkgA, 'ok.js'), 'export const a = 1\n', 'utf8')
    await fs.writeFile(path.join(pkgB, 'broken.js'), 'export const b = (\n', 'utf8')

    const gate = new DiagnosticsGateService()
    const res = await gate.runPostEditDiagnostics({
      workspaceRoot: tmpWorkspace,
      editedRelativePaths: ['packages/pkg-a/ok.js', 'packages/pkg-b/broken.js'],
    })
    expect(res.passed).toBe(false)
    expect(res.summary).toContain('1/2')
    expect(res.errorOutput).toContain('packages/pkg-b')
    expect(res.errorOutput).toContain('broken.js')
  })

  it('extractProposedPlan 兼容无序列表与单步方案，过滤代码围栏 diff 并拒绝普通闲聊误判', () => {
    const unorderedPlan = extractProposedPlan(
      [
        '## 改造方案',
        '- 修改 `src/stores/workspace.ts` 同步标签重命名',
        '- 补充 `electron/runtime/index.ts` 路径校验',
        '- 验证命令：`npm run type-check`',
      ].join('\n'),
    )
    expect(unorderedPlan.plan).not.toBeNull()
    expect(unorderedPlan.plan?.summary).toBe('改造方案')
    expect(unorderedPlan.plan?.steps).toHaveLength(3)
    expect(unorderedPlan.plan?.steps[0]).toBe('修改 src/stores/workspace.ts 同步标签重命名')
    expect(unorderedPlan.plan?.targetFiles).toEqual([
      'src/stores/workspace.ts',
      'electron/runtime/index.ts',
    ])
    expect(unorderedPlan.plan?.verificationCommand).toBe('npm run type-check')

    const singleWithPath = extractProposedPlan(
      '## 修复方案\n- 修改 `src/stores/workspace.ts` 同步重命名标签',
    )
    expect(singleWithPath.plan?.summary).toBe('修复方案')
    expect(singleWithPath.plan?.steps).toHaveLength(1)
    expect(singleWithPath.plan?.targetFiles).toEqual(['src/stores/workspace.ts'])

    const singleOrdered = extractProposedPlan('1. 调整权限正则拦截换行符注入')
    expect(singleOrdered.plan?.steps).toEqual(['调整权限正则拦截换行符注入'])

    const withDiffFence = extractProposedPlan(
      [
        '## 修复计划',
        '- 更新 `src/config.ts` 默认超时阈值',
        '```diff',
        '- const timeout = 1000',
        '+ const timeout = 3000',
        '```',
      ].join('\n'),
    )
    expect(withDiffFence.plan?.summary).toBe('修复计划')
    expect(withDiffFence.plan?.steps).toEqual(['更新 src/config.ts 默认超时阈值'])

    expect(extractProposedPlan('好的，我已经了解了。').plan).toBeNull()
    expect(extractProposedPlan('- 好的').plan).toBeNull()
  })

  it('compactConversationMessages 按 assistant(tool_calls) + 连续 tool 原子组整组剥离，杜绝孤儿 tool 触发 HTTP 400', () => {
    const history = [
      { role: 'system' as const, content: 'SYS' },
      {
        role: 'assistant' as const,
        content: '',
        tool_calls: [
          {
            id: 'call_a1',
            type: 'function' as const,
            function: { name: 'read_file', arguments: JSON.stringify({ path: 'a.ts', pad: 'X'.repeat(1200) }) },
          },
          {
            id: 'call_a2',
            type: 'function' as const,
            function: { name: 'read_file', arguments: JSON.stringify({ path: 'b.ts', pad: 'Y'.repeat(1200) }) },
          },
        ],
      },
      { role: 'tool' as const, tool_call_id: 'call_a1', name: 'read_file', content: 'A'.repeat(180) },
      { role: 'tool' as const, tool_call_id: 'call_a2', name: 'read_file', content: 'B'.repeat(180) },
      { role: 'user' as const, content: '尾声 1' },
      { role: 'assistant' as const, content: '回复 1' },
      { role: 'user' as const, content: '尾声 2' },
      { role: 'assistant' as const, content: '回复 2' },
      { role: 'user' as const, content: '尾声 3' },
      { role: 'assistant' as const, content: '回复 3' },
    ]

    // 阈值精确设定为仅剥离第一条 assistant 消息即低于上限，验证整组（assistant + 2 tool）必须一并剥离
    const compacted = compactConversationMessages(history, 1500)
    const pendingToolIds = new Set<string>()
    for (const msg of compacted) {
      if (msg.role === 'assistant' && msg.tool_calls?.length) {
        for (const tc of msg.tool_calls) pendingToolIds.add(tc.id)
      } else if (msg.role === 'tool') {
        expect(msg.tool_call_id).toBeDefined()
        expect(pendingToolIds.has(msg.tool_call_id!)).toBe(true)
        pendingToolIds.delete(msg.tool_call_id!)
      }
    }
    expect(pendingToolIds.size).toBe(0)
    expect(compacted.some((m) => m.role === 'tool')).toBe(false)
    expect(
      compacted.some((m) => typeof m.content === 'string' && m.content.includes('已执行工具轨迹')),
    ).toBe(true)
  })
})
