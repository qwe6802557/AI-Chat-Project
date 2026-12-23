import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LocalAgentMessage, TelemetryEventRecord } from '../../ipc/protocol'
import { compactSessionHistory } from '../agent/context-compactor'
import {
  buildTelemetryAccountScope,
  computeOutputTokensPerSec,
  runTrackedStreamCompletion,
} from '../agent/llm-telemetry'
import { SubagentRunnerService } from '../agent/subagent-runner.service'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider, LlmStreamResult } from '../llm/provider.interface'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

describe('llm-telemetry', () => {
  afterEach(async () => {
    vi.useRealTimers()
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  })

  it('多帧流式输出扣除 TTFT 按纯解码窗口计算速率，单帧缓冲安全退回总耗时', () => {
    expect(
      computeOutputTokensPerSec({
        completionTokens: 200,
        durationMs: 5000,
        firstTokenAt: 4000,
        lastTokenAt: 5000,
        outputChunkCount: 4,
      }),
    ).toBe(200)

    expect(
      computeOutputTokensPerSec({
        completionTokens: 100,
        durationMs: 2000,
        firstTokenAt: 1990,
        lastTokenAt: 1995,
        outputChunkCount: 1,
      }),
    ).toBe(50)

    expect(
      computeOutputTokensPerSec({
        completionTokens: 0,
        durationMs: 1200,
        firstTokenAt: 300,
        lastTokenAt: 1200,
        outputChunkCount: 3,
      }),
    ).toBeNull()
  })

  it('纯 tool_call_delta 步骤准确记录 ttftMs 且排除 Prefill 耗时计算输出速度', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)

    const recorded: TelemetryEventRecord[] = []
    const provider: ILlmProvider = {
      name: 'erj-cloud-gateway',
      async streamCompletion(_req, callbacks): Promise<LlmStreamResult> {
        vi.advanceTimersByTime(1500)
        callbacks.onToolCallDelta?.()
        vi.advanceTimersByTime(500)
        callbacks.onToolCallDelta?.()
        vi.advanceTimersByTime(50)
        return {
          answer: '',
          reasoning: '',
          toolCalls: [{ id: 'tc1', name: 'read_file', arguments: '{"path":"a.ts"}' }],
          finishReason: 'tool_calls',
          usage: { promptTokens: 2000, completionTokens: 100, totalTokens: 2100 },
          charge: { id: 'c1', modelId: 'z-ai/glm-5.4', credits: 5, status: 'captured' } as LlmStreamResult['charge'],
          creditsSnapshot: null,
        }
      },
    }

    await runTrackedStreamCompletion({
      provider,
      request: {
        model: 'z-ai/glm-5.4',
        clientRequestId: 'cg_test_tool_ttft',
        messages: [{ role: 'user', content: 'read' }],
      },
      abortSignal: new AbortController().signal,
      telemetry: {
        id: 'tel_tool_1',
        sessionId: 'sess_1',
        sessionTitle: '工具帧测试',
        workspaceRoot: 'D:/repo/demo',
        projectName: 'demo',
        turnId: 'turn_1',
        stepIndex: 1,
        onTelemetryEvent: (evt) => recorded.push(evt),
      },
    })

    expect(recorded).toHaveLength(1)
    expect(recorded[0].ttftMs).toBe(1500)
    expect(recorded[0].durationMs).toBe(2050)
    expect(recorded[0].outputTokensPerSec).toBe(200)
    expect(recorded[0].creditsCharged).toBe(5)
  })

  it('SubagentRunnerService 多步调用与异常均上报遥测并保留父项目归属', async () => {
    const repo = await makeTempDir('erj-sub-tel-')
    await fsp.writeFile(path.join(repo, 'index.ts'), 'export const x = 1\n', 'utf8')
    const runner = new SubagentRunnerService(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
    )

    const recorded: TelemetryEventRecord[] = []
    let callIdx = 0
    const provider: ILlmProvider = {
      name: 'erj-cloud-gateway',
      async streamCompletion(_req, callbacks): Promise<LlmStreamResult> {
        callIdx += 1
        if (callIdx === 1) {
          callbacks.onToolCallDelta?.()
          return {
            answer: '',
            reasoning: '',
            toolCalls: [{ id: 'tc_sub_1', name: 'list_dir', arguments: '{}' }],
            finishReason: 'tool_calls',
            usage: { promptTokens: 400, completionTokens: 60, totalTokens: 460 },
            charge: { id: 'cs1', modelId: 'z-ai/glm-5.4', credits: 3, status: 'captured' } as LlmStreamResult['charge'],
            creditsSnapshot: null,
          }
        }
        throw new Error('upstream 503')
      },
    }

    const res = await runner.runSubagent({
      input: { role: '调研员', task: '扫描目录', mode: 'research', maxSteps: 3 },
      parentGuard: new WorkspaceGuard(repo),
      provider,
      modelId: 'z-ai/glm-5.4',
      abortSignal: new AbortController().signal,
      sessionId: 'sess_parent',
      sessionTitle: '父会话',
      workspaceRoot: 'D:/repo/parent',
      projectName: 'parent-proj',
      parentTurnId: 'turn_p1',
      onTelemetryEvent: (evt) => recorded.push(evt),
    })

    expect(res.ok).toBe(false)
    expect(recorded).toHaveLength(2)
    expect(recorded[0].status).toBe('success')
    expect(recorded[0].projectName).toBe('parent-proj')
    expect(recorded[0].creditsCharged).toBe(3)
    expect(recorded[0].ttftMs).not.toBeNull()
    expect(recorded[1].status).toBe('error')
    expect(recorded[1].errorMessage).toContain('upstream 503')
    expect(recorded[1].creditsCharged).toBe(0)
  })

  it('compactSessionHistory 成功与异常降级均上报遥测', async () => {
    const messages: LocalAgentMessage[] = [
      { id: '1', turnId: 't1', role: 'user', content: '目标 A', timestamp: 1, status: 'done' },
      { id: '2', turnId: 't1', role: 'assistant', content: '完成 A', timestamp: 2, status: 'done' },
      { id: '3', turnId: 't2', role: 'user', content: '目标 B', timestamp: 3, status: 'done' },
    ]
    const recorded: TelemetryEventRecord[] = []
    const okProvider: ILlmProvider = {
      name: 'erj-cloud-gateway',
      async streamCompletion(_req, callbacks): Promise<LlmStreamResult> {
        callbacks.onAnswerDelta?.('摘要内容足够超过三十个字符用于覆盖默认确定性摘要文本验证遥测采集链路。')
        return {
          answer: '摘要内容足够超过三十个字符用于覆盖默认确定性摘要文本验证遥测采集链路。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 500, completionTokens: 80, totalTokens: 580 },
          charge: { id: 'cc1', modelId: 'z-ai/glm-5.4', credits: 2, status: 'captured' } as LlmStreamResult['charge'],
          creditsSnapshot: null,
        }
      },
    }

    await compactSessionHistory({
      sessionId: 'sess_cmp',
      messages,
      provider: okProvider,
      modelId: 'z-ai/glm-5.4',
      sessionTitle: '压缩会话',
      workspaceRoot: 'D:/repo/parent',
      projectName: 'parent-proj',
      onTelemetryEvent: (evt) => recorded.push(evt),
    })

    const failProvider: ILlmProvider = {
      name: 'openai-byok',
      async streamCompletion(): Promise<LlmStreamResult> {
        throw new Error('rate limit')
      },
    }

    await compactSessionHistory({
      sessionId: 'sess_cmp',
      messages,
      provider: failProvider,
      modelId: 'gpt-test',
      sessionTitle: '压缩会话',
      workspaceRoot: 'D:/repo/parent',
      projectName: 'parent-proj',
      onTelemetryEvent: (evt) => recorded.push(evt),
    })

    expect(recorded).toHaveLength(2)
    expect(recorded[0].status).toBe('success')
    expect(recorded[0].creditsCharged).toBe(2)
    expect(recorded[0].projectName).toBe('parent-proj')
    expect(recorded[1].status).toBe('error')
    expect(recorded[1].source).toBe('byok')
    expect(recorded[1].errorMessage).toContain('rate limit')
  })

  it('Failover 故障转移时将 modelId 归属至实际备用模型并写入 accountScope', async () => {
    const scope = buildTelemetryAccountScope('https://aichat.example.com/', 'user-42')
    expect(scope).toBe('https://aichat.example.com::user-42')

    const recorded: TelemetryEventRecord[] = []
    const provider: ILlmProvider = {
      name: 'erj-cloud-gateway',
      async streamCompletion(_req, callbacks): Promise<LlmStreamResult> {
        callbacks.onFailover?.({
          primaryModelId: 'primary/model-a',
          activeModelId: 'backup/model-b',
          providerName: 'backup-provider',
          reason: 'timeout',
        })
        callbacks.onAnswerDelta?.('ok')
        return {
          answer: 'ok',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 100, completionTokens: 20, totalTokens: 120 },
          charge: { id: 'cf1', modelId: 'backup/model-b', credits: 3, status: 'captured' } as LlmStreamResult['charge'],
          creditsSnapshot: null,
        }
      },
    }

    await runTrackedStreamCompletion({
      provider,
      request: {
        model: 'primary/model-a',
        clientRequestId: 'cg_failover_1',
        messages: [{ role: 'user', content: 'hi' }],
      },
      abortSignal: new AbortController().signal,
      telemetry: {
        id: 'tel_fo_1',
        accountScope: scope,
        sessionId: 'sess_1',
        sessionTitle: '降级测试',
        workspaceRoot: '',
        projectName: '未归属项目',
        turnId: 'turn_1',
        stepIndex: 1,
        onTelemetryEvent: (evt) => recorded.push(evt),
      },
    })

    expect(recorded).toHaveLength(1)
    expect(recorded[0].modelId).toBe('backup/model-b')
    expect(recorded[0].failoverFromModelId).toBe('primary/model-a')
    expect(recorded[0].retried).toBe(true)
    expect(recorded[0].accountScope).toBe('https://aichat.example.com::user-42')
  })
})
