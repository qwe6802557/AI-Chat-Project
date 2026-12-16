// @vitest-environment node
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function createControlledProvider(label: string, releaseSignal: Promise<void>): ILlmProvider {
  return {
    name: `mock-${label}`,
    async streamCompletion(_request, callbacks, abortSignal) {
      callbacks.onAnswerDelta?.(`[${label}-start]`)
      await Promise.race([
        releaseSignal,
        new Promise<void>((resolve) => {
          abortSignal.addEventListener('abort', () => resolve(), { once: true })
        }),
      ])
      if (abortSignal.aborted) {
        return {
          answer: `[${label}-start]`,
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: null,
          charge: null,
          creditsSnapshot: null,
        }
      }
      callbacks.onAnswerDelta?.(`[${label}-done]`)
      return {
        answer: `[${label}-start][${label}-done]`,
        reasoning: '',
        toolCalls: [],
        finishReason: 'stop',
        usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
        charge: null,
        creditsSnapshot: null,
      }
    },
  }
}

describe('AgentLoopEngine 多会话并发与目录写锁', () => {
  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  })

  it('跨目录两会话真并发流式互不串扰，同目录写会话被写锁拦截，同目录只读会话放行，且支持独立中止', async () => {
    const dirA = await makeTempDir('erj-conc-a-')
    const dirB = await makeTempDir('erj-conc-b-')
    const storageDir = await makeTempDir('erj-conc-store-')

    const events: RuntimeEvent[] = []
    const engine = new AgentLoopEngine(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
      new SessionStoreService(storageDir),
      (evt) => events.push(evt),
    )

    let releaseA!: () => void
    const gateA = new Promise<void>((r) => {
      releaseA = r
    })
    let releaseB!: () => void
    const gateB = new Promise<void>((r) => {
      releaseB = r
    })
    let releaseReadonly!: () => void
    const gateReadonly = new Promise<void>((r) => {
      releaseReadonly = r
    })

    const runA = engine.executeRun({
      sessionId: 'sess-a',
      prompt: '在目录 A 执行任务',
      modelId: 'mock-model',
      mode: 'agent',
      provider: createControlledProvider('A', gateA),
      workspaceGuard: new WorkspaceGuard(dirA),
      enablePostEditDiagnostics: false,
    })

    const runB = engine.executeRun({
      sessionId: 'sess-b',
      prompt: '在目录 B 执行任务',
      modelId: 'mock-model',
      mode: 'agent',
      provider: createControlledProvider('B', gateB),
      workspaceGuard: new WorkspaceGuard(dirB),
      enablePostEditDiagnostics: false,
    })

    await new Promise((r) => setTimeout(r, 40))

    // 同目录 A 试图启动第二个写会话，必须被并发写锁显式拒绝
    expect(() => engine.assertCanStartRun('sess-a-dup', dirA, 'agent')).toThrow(
      /Worktree 隔离目录/,
    )

    // 同目录 A 启动只读 ask 会话应放行并行
    const runReadonly = engine.executeRun({
      sessionId: 'sess-a-ro',
      prompt: '只读排查目录 A',
      modelId: 'mock-model',
      mode: 'ask',
      provider: createControlledProvider('RO', gateReadonly),
      workspaceGuard: new WorkspaceGuard(dirA),
      enablePostEditDiagnostics: false,
    })

    await new Promise((r) => setTimeout(r, 40))

    const active = engine.listActiveRuns()
    expect(active.map((r) => r.sessionId).sort()).toEqual(['sess-a', 'sess-a-ro', 'sess-b'])

    // 独立中止 sess-a 不影响 sess-b 与 sess-a-ro 正常完成
    expect(engine.stopRun('sess-a')).toBe(true)
    releaseB()
    releaseReadonly()
    releaseA()

    await Promise.all([runA, runB, runReadonly])

    expect(engine.listActiveRuns()).toEqual([])

    const finishA = events.find(
      (e) => e.type === 'agent:run-finished' && e.sessionId === 'sess-a',
    )
    const finishB = events.find(
      (e) => e.type === 'agent:run-finished' && e.sessionId === 'sess-b',
    )
    const finishRo = events.find(
      (e) => e.type === 'agent:run-finished' && e.sessionId === 'sess-a-ro',
    )
    expect(finishA && 'status' in finishA ? finishA.status : '').toBe('stopped')
    expect(finishB && 'status' in finishB ? finishB.status : '').toBe('done')
    expect(finishRo && 'status' in finishRo ? finishRo.status : '').toBe('done')

    // 完成后目录 A 写锁应已释放，允许启动新写会话
    expect(() => engine.assertCanStartRun('sess-a-next', dirA, 'agent')).not.toThrow()
  })
})
