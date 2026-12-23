import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider, LlmStreamResult } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import { SkillRegistryService } from '../skills/skill-registry.service'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

describe('AgentLoopEngine', () => {
  let tmpWorkspace = ''
  let tmpStorage = ''

  beforeEach(async () => {
    tmpWorkspace = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-agent-ws-'))
    tmpStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-agent-store-'))
    await fs.writeFile(path.join(tmpWorkspace, 'hello.txt'), 'hello world\n', 'utf8')
  })

  afterEach(async () => {
    if (tmpWorkspace) await fs.rm(tmpWorkspace, { recursive: true, force: true })
    if (tmpStorage) await fs.rm(tmpStorage, { recursive: true, force: true })
  })

  it('完成多步工具调用、HITL 审批挂起与放行、Steer 注入与会话落盘', async () => {
    const events: RuntimeEvent[] = []
    const toolRegistry = new ToolRegistryService()
    const checkpoint = new CheckpointService()
    const terminal = new TerminalManagerService()
    const store = new SessionStoreService(tmpStorage)
    const engine = new AgentLoopEngine(
      toolRegistry,
      checkpoint,
      terminal,
      store,
      (evt) => {
        events.push(evt)
        if (evt.type === 'agent:approval-required' && evt.step.approvalId) {
          // 模拟用户在审批卡片点击放行，并同时注入即时干预
          engine.steerRun(evt.sessionId, '完成后只汇报一行摘要')
          engine.decideApproval(evt.step.approvalId, 'approved')
        }
      },
    )

    let stepCalls = 0
    let seenSteer = false
    const mockProvider: ILlmProvider = {
      name: 'mock',
      async streamCompletion(req, callbacks): Promise<LlmStreamResult> {
        stepCalls += 1
        if (req.messages.some((m) => typeof m.content === 'string' && m.content.includes('完成后只汇报一行摘要'))) {
          seenSteer = true
        }
        if (stepCalls === 1) {
          return {
            answer: '',
            reasoning: '先编辑文件',
            toolCalls: [
              {
                id: 'call_edit_1',
                name: 'edit_file',
                arguments: JSON.stringify({
                  path: 'hello.txt',
                  target: 'hello world',
                  replacement: 'hello erj code',
                }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 100, completionTokens: 40, totalTokens: 140 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        if (stepCalls === 2) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'call_cmd_1',
                name: 'run_command',
                arguments: JSON.stringify({ command: 'echo ok' }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 120, completionTokens: 20, totalTokens: 140 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        callbacks.onAnswerDelta?.('已完成修改并通过验证。')
        return {
          answer: '已完成修改并通过验证。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 150, completionTokens: 30, totalTokens: 180 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const sessionId = '11111111-1111-4111-8111-111111111111'
    await engine.executeRun({
      sessionId,
      prompt: '把 hello.txt 改为 hello erj code 并验证',
      modelId: 'test-model',
      mode: 'agent',
      provider: mockProvider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    const updatedFile = await fs.readFile(path.join(tmpWorkspace, 'hello.txt'), 'utf8')
    expect(updatedFile).toContain('hello erj code')
    expect(seenSteer).toBe(true)
    expect(events.some((e) => e.type === 'agent:approval-required')).toBe(true)
    expect(events.some((e) => e.type === 'workspace:file-changed-by-agent')).toBe(true)
    expect(
      events.some((e) => e.type === 'agent:run-finished' && e.status === 'done'),
    ).toBe(true)

    const saved = await store.loadSession(tmpWorkspace, sessionId)
    expect(saved?.messages.length).toBe(2)
  })

  it('Plan 只读架构规划模式仅暴露只读工具并拦截文件改写调用', async () => {
    const toolRegistry = new ToolRegistryService()
    expect(toolRegistry.getToolDefinitions('plan').every((t) => !['edit_file', 'write_file', 'run_command'].includes(t.function.name))).toBe(true)

    const checkpoint = new CheckpointService()
    const terminal = new TerminalManagerService()
    const store = new SessionStoreService(tmpStorage)
    const events: RuntimeEvent[] = []
    const engine = new AgentLoopEngine(toolRegistry, checkpoint, terminal, store, (e) =>
      events.push(e),
    )

    let calls = 0
    const mockProvider: ILlmProvider = {
      name: 'mock-plan',
      async streamCompletion(_req, callbacks): Promise<LlmStreamResult> {
        calls += 1
        if (calls === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'call_plan_blocked',
                name: 'edit_file',
                arguments: JSON.stringify({
                  path: 'hello.txt',
                  target: 'hello world',
                  replacement: 'should not happen',
                }),
              },
            ],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        callbacks.onAnswerDelta?.('已输出只读架构规划方案。')
        return {
          answer: '已输出只读架构规划方案。',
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
      sessionId: '22222222-2222-4222-8222-222222222222',
      prompt: '制定 hello.txt 改造计划',
      modelId: 'test-model',
      mode: 'plan',
      provider: mockProvider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    const untouched = await fs.readFile(path.join(tmpWorkspace, 'hello.txt'), 'utf8')
    expect(untouched).toBe('hello world\n')
    expect(
      events.some(
        (e) =>
          e.type === 'agent:tool-step' &&
          e.step.id === 'call_plan_blocked' &&
          e.step.status === 'rejected',
      ),
    ).toBe(true)
  })

  it('支持 .agents/skills 两阶段加载（Stage 1 索引 + load_skill 按需正文）及动态 MCP 工具会话级只读信任审批', async () => {
    const skillDir = path.join(tmpWorkspace, '.agents', 'skills', 'code-style')
    await fs.mkdir(skillDir, { recursive: true })
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      '---\nname: code-style\ndescription: 严格代码规范审查指南\n---\n始终清理未使用的导入变量并禁用兜底逻辑。',
      'utf8',
    )

    const skillRegistry = new SkillRegistryService({ globalSkillsRoot: null })
    await skillRegistry.scan(tmpWorkspace)

    const toolRegistry = new ToolRegistryService()
    let mcpExecCount = 0
    toolRegistry.replaceMcpServerTools('srv-docs', [
      {
        name: 'mcp__docs__lookup',
        title: '文档检索',
        readonly: true,
        source: 'mcp',
        mcpMeta: {
          serverId: 'srv-docs',
          serverName: 'docs',
          originalName: 'lookup',
          readOnlyHint: true,
          destructiveHint: false,
          autoApproveReadOnly: false,
        },
        definition: {
          type: 'function',
          function: {
            name: 'mcp__docs__lookup',
            description: '[MCP:docs] 查询文档',
            parameters: { type: 'object', properties: { q: { type: 'string' } } },
          },
        },
        async execute(args) {
          mcpExecCount += 1
          return {
            ok: true,
            summary: `命中 ${String(args.q || '')}`,
            content: `DOC_RESULT:${String(args.q || '')}`,
          }
        },
      },
    ])

    const approvalEvents: RuntimeEvent[] = []
    const engine = new AgentLoopEngine(
      toolRegistry,
      new CheckpointService(),
      new TerminalManagerService(),
      new SessionStoreService(tmpStorage),
      (evt) => {
        if (evt.type === 'agent:approval-required' && evt.step.approvalId) {
          approvalEvents.push(evt)
          engine.decideApproval(evt.step.approvalId, 'approved', false, evt.step.serverId)
        }
      },
      undefined,
      skillRegistry,
      () => [{ name: 'docs', toolCount: 1 }],
    )

    let turn = 0
    let seenSkillIndexInSystemPrompt = false
    let seenSkillBodyInToolOutput = false
    let seenMcpOutput = false

    const provider: ILlmProvider = {
      name: 'mock-ecosystem',
      async streamCompletion(req, callbacks): Promise<LlmStreamResult> {
        turn += 1
        const sysContent = String(req.messages[0]?.content || '')
        if (sysContent.includes('code-style') && !sysContent.includes('始终清理未使用的导入变量')) {
          seenSkillIndexInSystemPrompt = true
        }
        if (req.messages.some((m) => m.role === 'tool' && String(m.content).includes('始终清理未使用的导入变量'))) {
          seenSkillBodyInToolOutput = true
        }
        if (req.messages.some((m) => m.role === 'tool' && String(m.content).includes('DOC_RESULT:second'))) {
          seenMcpOutput = true
        }

        if (turn === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              { id: 'c1', name: 'load_skill', arguments: JSON.stringify({ name: 'code-style' }) },
              { id: 'c2', name: 'mcp__docs__lookup', arguments: JSON.stringify({ q: 'first' }) },
            ],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        if (turn === 2) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              { id: 'c3', name: 'mcp__docs__lookup', arguments: JSON.stringify({ q: 'second' }) },
            ],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        callbacks.onAnswerDelta?.('技能与 MCP 闭环验证完成')
        return {
          answer: '技能与 MCP 闭环验证完成',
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
      sessionId: '33333333-3333-4333-8333-333333333333',
      prompt: '按规范检查并查询文档',
      modelId: 'test-model',
      mode: 'agent',
      provider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    expect(seenSkillIndexInSystemPrompt).toBe(true)
    expect(seenSkillBodyInToolOutput).toBe(true)
    expect(seenMcpOutput).toBe(true)
    expect(mcpExecCount).toBe(2)
    // 第一次调用 MCP 触发人工审批并勾选信任该服务后，第二次同服务只读调用自动放行
    expect(approvalEvents).toHaveLength(1)
  })

  it('多步工具调用前后均输出正文时自动补齐 Markdown 段落空行，避免文本粘连', async () => {
    const events: RuntimeEvent[] = []
    const toolRegistry = new ToolRegistryService()
    const checkpoint = new CheckpointService()
    const terminal = new TerminalManagerService()
    const store = new SessionStoreService(tmpStorage)
    const engine = new AgentLoopEngine(toolRegistry, checkpoint, terminal, store, (evt) => {
      events.push(evt)
    })

    let stepCalls = 0
    const provider: ILlmProvider = {
      name: 'mock-multi-text',
      async streamCompletion(_req, callbacks): Promise<LlmStreamResult> {
        stepCalls += 1
        if (stepCalls === 1) {
          callbacks.onAnswerDelta?.('先读取目录统计隐藏项：')
          return {
            answer: '先读取目录统计隐藏项：',
            reasoning: '',
            toolCalls: [{ id: 'c_list', name: 'list_dir', arguments: JSON.stringify({ path: '.' }) }],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        callbacks.onAnswerDelta?.('工作区根目录共有 59 个子文件夹。')
        return {
          answer: '工作区根目录共有 59 个子文件夹。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: null,
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const sessionId = '44444444-4444-4444-8444-444444444444'
    await engine.executeRun({
      sessionId,
      prompt: '统计目录数量',
      modelId: 'test-model',
      mode: 'agent',
      provider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    const streamedText = events
      .filter((e): e is Extract<RuntimeEvent, { type: 'agent:answer-delta' }> => e.type === 'agent:answer-delta')
      .map((e) => e.delta)
      .join('')
    expect(streamedText).toBe('先读取目录统计隐藏项：\n\n工作区根目录共有 59 个子文件夹。')

    const saved = await store.loadSession(tmpWorkspace, sessionId)
    expect(saved?.messages[1]?.content).toBe(
      '先读取目录统计隐藏项：\n\n工作区根目录共有 59 个子文件夹。',
    )
    expect(saved?.messages[1]?.segments).toEqual([
      { id: 'seg_txt_1', kind: 'text', content: '先读取目录统计隐藏项：' },
      { id: 'seg_tools_2', kind: 'tools', stepIds: ['c_list'] },
      { id: 'seg_txt_3', kind: 'text', content: '工作区根目录共有 59 个子文件夹。' },
    ])
    const finishedEvt = events.find(
      (e): e is Extract<RuntimeEvent, { type: 'agent:run-finished' }> =>
        e.type === 'agent:run-finished',
    )
    expect(finishedEvt?.segments).toEqual(saved?.messages[1]?.segments)
  })

  it('多步思考与工具调用交错执行时在 segments 中按真实顺序落盘独立 reasoning 分段', async () => {
    const events: RuntimeEvent[] = []
    const toolRegistry = new ToolRegistryService()
    const checkpoint = new CheckpointService()
    const terminal = new TerminalManagerService()
    const store = new SessionStoreService(tmpStorage)
    const engine = new AgentLoopEngine(toolRegistry, checkpoint, terminal, store, (evt) => {
      events.push(evt)
    })

    let stepNum = 0
    const provider: ILlmProvider = {
      name: 'mock-multi-reasoning',
      async streamCompletion(_req, callbacks): Promise<LlmStreamResult> {
        stepNum += 1
        if (stepNum === 1) {
          callbacks.onReasoningDelta?.('先列出目录确认结构')
          callbacks.onReasoningDone?.()
          return {
            answer: '',
            reasoning: '先列出目录确认结构',
            toolCalls: [{ id: 'c_dir', name: 'list_dir', arguments: JSON.stringify({ path: '.' }) }],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        callbacks.onReasoningDelta?.('已拿到目录结果，整理最终回复')
        callbacks.onReasoningDone?.()
        callbacks.onAnswerDelta?.('工作区检查完成。')
        return {
          answer: '工作区检查完成。',
          reasoning: '已拿到目录结果，整理最终回复',
          toolCalls: [],
          finishReason: 'stop',
          usage: null,
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const sessionId = '55555555-5555-4555-8555-555555555555'
    await engine.executeRun({
      sessionId,
      prompt: '检查工作区',
      modelId: 'test-model',
      mode: 'agent',
      provider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    const saved = await store.loadSession(tmpWorkspace, sessionId)
    expect(saved?.messages[1]?.segments).toEqual([
      { id: 'seg_reason_1', kind: 'reasoning', content: '先列出目录确认结构', status: 'done' },
      { id: 'seg_tools_2', kind: 'tools', stepIds: ['c_dir'] },
      {
        id: 'seg_reason_3',
        kind: 'reasoning',
        content: '已拿到目录结果，整理最终回复',
        status: 'done',
      },
      { id: 'seg_txt_4', kind: 'text', content: '工作区检查完成。' },
    ])
    const finishedEvt = events.find(
      (e): e is Extract<RuntimeEvent, { type: 'agent:run-finished' }> =>
        e.type === 'agent:run-finished',
    )
    expect(finishedEvt?.segments).toEqual(saved?.messages[1]?.segments)
  })

  it('第二轮对话向历史 assistant 消息注入轻量化工具调用轨迹，防止多轮失忆', async () => {
    const toolRegistry = new ToolRegistryService()
    const checkpoint = new CheckpointService()
    const terminal = new TerminalManagerService()
    const store = new SessionStoreService(tmpStorage)
    const engine = new AgentLoopEngine(toolRegistry, checkpoint, terminal, store, () => undefined)

    let callNo = 0
    let turn2HistoryText = ''
    const provider: ILlmProvider = {
      name: 'mock-multiturn',
      async streamCompletion(req): Promise<LlmStreamResult> {
        callNo += 1
        if (callNo === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'mt_read',
                name: 'read_file',
                arguments: JSON.stringify({ path: 'hello.txt' }),
              },
              {
                id: 'mt_edit',
                name: 'edit_file',
                arguments: JSON.stringify({
                  path: 'hello.txt',
                  target: 'hello world',
                  replacement: 'hello continuity',
                }),
              },
            ],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        if (callNo === 2) {
          return {
            answer: '已更新 hello.txt。',
            reasoning: '',
            toolCalls: [],
            finishReason: 'stop',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        turn2HistoryText = req.messages
          .filter((m) => m.role === 'assistant')
          .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
          .join('\n')
        return {
          answer: '延续确认完毕。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: null,
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const sessionId = '66666666-6666-4666-8666-666666666666'
    await engine.executeRun({
      sessionId,
      prompt: '读取并更新 hello.txt',
      modelId: 'test-model',
      mode: 'agent',
      provider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })
    await engine.executeRun({
      sessionId,
      prompt: '上一轮改了哪些文件？',
      modelId: 'test-model',
      mode: 'agent',
      provider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    expect(turn2HistoryText).toContain('[历史已执行工具轨迹]')
    expect(turn2HistoryText).toContain('read_file(hello.txt)')
    expect(turn2HistoryText).toContain('edit_file(hello.txt)')
  })
})
