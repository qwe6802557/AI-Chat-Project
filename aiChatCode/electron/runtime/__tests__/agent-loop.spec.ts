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
})
