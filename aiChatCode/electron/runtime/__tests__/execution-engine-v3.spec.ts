import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeEvent } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import { HysteresisContextCompactor } from '../agent/context-compactor'
import { DiagnosticsGateService } from '../agent/diagnostics-gate.service'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import {
  clearByokCompatibilityCache,
  OpenAiByokProvider,
} from '../llm/openai-byok.provider'
import type { ILlmProvider, LlmStreamResult } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { editFileTool } from '../tools/edit-file.tool'
import { fileOutlineTool } from '../tools/file-outline.tool'
import { findReferencesTool } from '../tools/find-references.tool'
import { manageTaskTool } from '../tools/manage-task.tool'
import { runCommandTool } from '../tools/run-command.tool'
import { ToolRegistryService } from '../tools/tool-registry.service'

describe('Execution Engine & Reasoning Efficiency v3 (P0 Trilogy)', () => {
  let tmpWorkspace = ''
  let tmpStorage = ''
  let terminalManager: TerminalManagerService

  beforeEach(async () => {
    clearByokCompatibilityCache()
    tmpWorkspace = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-execv3-ws-'))
    tmpStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-execv3-store-'))
    terminalManager = new TerminalManagerService()
  })

  afterEach(async () => {
    terminalManager.disposeAll()
    if (process.platform === 'win32') {
      await new Promise((r) => setTimeout(r, 150))
    }
    if (tmpWorkspace) {
      await fs.rm(tmpWorkspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 })
    }
    if (tmpStorage) {
      await fs.rm(tmpStorage, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 })
    }
  })

  it('Wave 1: OpenAiByokProvider 透传 reasoning_effort 并在 400 不兼容时降级缓存；HysteresisCompactor 输出 stablePrefixEndIndex', async () => {
    const compactor = new HysteresisContextCompactor({ maxContextTokens: 32_000 })
    const prep = compactor.prepareMessages([
      { role: 'system', content: 'STATIC_SYS' },
      { role: 'user', content: 'turn 1' },
      { role: 'assistant', content: 'resp 1' },
      { role: 'user', content: 'turn 2' },
    ])
    expect(prep.stablePrefixEndIndex).toBe(2)

    const encoder = new TextEncoder()
    const makeSseResponse = (text: string) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  choices: [{ delta: { content: text }, finish_reason: 'stop' }],
                })}\n\ndata: [DONE]\n\n`,
              ),
            )
            controller.close()
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      )

    const sentBodies: Array<Record<string, unknown>> = []
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const parsed = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
      sentBodies.push(parsed)
      if (sentBodies.length === 1) {
        return new Response(
          JSON.stringify({ error: { message: 'Unknown parameter: reasoning_effort' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return makeSseResponse('OK_BYOK')
    })

    try {
      const provider = new OpenAiByokProvider('https://byok.example.com/v1', 'sk-demo')
      const res = await provider.streamCompletion(
        {
          model: 'deepseek-r1',
          clientRequestId: 'cg_byok_1',
          messages: [{ role: 'user', content: 'hi' }],
          reasoningEffort: 'max',
        },
        {},
        new AbortController().signal,
      )
      expect(res.answer).toBe('OK_BYOK')
      expect(sentBodies).toHaveLength(2)
      expect(sentBodies[0].reasoning_effort).toBe('high')
      expect(sentBodies[1].reasoning_effort).toBeUndefined()
    } finally {
      fetchMock.mockRestore()
    }
  })

  it('Wave 2: run_command(background=true) 启动交互式后台进程，经 manage_task 完成 list / send_input / status 增量读取与 kill 进程树回收', async () => {
    const guard = new WorkspaceGuard(tmpWorkspace)
    const checkpoint = new CheckpointService()
    const scriptPath = path.join(tmpWorkspace, 'interactive-worker.cjs')
    await fs.writeFile(
      scriptPath,
      [
        'console.log("WORKER_READY");',
        'process.stdin.setEncoding("utf8");',
        'process.stdin.on("data", (chunk) => {',
        '  const line = String(chunk).trim();',
        '  if (line) console.log("ECHO:" + line);',
        '});',
        'setInterval(() => {}, 1000);',
      ].join('\n'),
      'utf8',
    )

    const toolCtx = {
      turnId: 't-bg-1',
      runtimeSessionId: 'sess-bg-1',
      workspaceGuard: guard,
      checkpointService: checkpoint,
      terminalManager,
      backgroundTaskManager: terminalManager.backgroundTasks,
      abortSignal: new AbortController().signal,
    }

    const startRes = await runCommandTool.execute(
      {
        command: `node "${scriptPath}"`,
        background: true,
        isDaemon: true,
        waitMsBeforeAsync: 800,
      },
      toolCtx,
    )

    expect(startRes.ok).toBe(true)
    expect(startRes.backgroundTaskId).toMatch(/^bg_/)
    expect(startRes.backgroundTaskRunning).toBe(true)
    const taskId = startRes.backgroundTaskId!

    const listRes = await manageTaskTool.execute({ action: 'list' }, toolCtx)
    expect(listRes.ok).toBe(true)
    expect(listRes.content).toContain(taskId)

    // 先确认交互子进程已打印启动就绪标记，避免在高负载下未就绪时过早写入 stdin
    if (!startRes.content.includes('WORKER_READY')) {
      const readyRes = await manageTaskTool.execute(
        { action: 'status', taskId, waitMs: 4000, includeFullTail: true },
        toolCtx,
      )
      expect(readyRes.content).toContain('WORKER_READY')
    }

    const inputRes = await manageTaskTool.execute(
      { action: 'send_input', taskId, input: 'PING_V3\n' },
      toolCtx,
    )
    expect(inputRes.ok).toBe(true)

    const statusRes = await manageTaskTool.execute(
      { action: 'status', taskId, waitMs: 3000, includeFullTail: true },
      toolCtx,
    )
    expect(statusRes.ok).toBe(true)
    expect(statusRes.content).toContain('ECHO:PING_V3')

    const killRes = await manageTaskTool.execute({ action: 'kill', taskId }, toolCtx)
    expect(killRes.ok).toBe(true)
    expect(killRes.backgroundTaskRunning).toBe(false)

    const afterKill = await manageTaskTool.execute({ action: 'status', taskId }, toolCtx)
    expect(afterKill.content).toContain('状态: killed')
  })

  it('Wave 2: AgentLoopEngine 运行命令时实时推送 agent:tool-output-delta 并透传 reasoningEffort 与 promptCacheHint', async () => {
    const events: RuntimeEvent[] = []
    const engine = new AgentLoopEngine(
      new ToolRegistryService(),
      new CheckpointService(),
      terminalManager,
      new SessionStoreService(tmpStorage),
      (evt) => events.push(evt),
    )

    let step = 0
    let seenEffort: string | undefined
    let seenCacheHintEnabled = false
    const provider: ILlmProvider = {
      name: 'mock-v3-loop',
      async streamCompletion(req): Promise<LlmStreamResult> {
        step += 1
        seenEffort = req.reasoningEffort
        seenCacheHintEnabled = req.promptCacheHint?.enabled === true
        if (step === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'c_stream_1',
                name: 'run_command',
                arguments: JSON.stringify({
                  command: 'node -e "console.log(\'STREAM_LINE_ALPHA\')"',
                }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 200, completionTokens: 20, totalTokens: 220 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        return {
          answer: '命令已实时流式完成。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 260, completionTokens: 15, totalTokens: 275 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    await engine.executeRun({
      sessionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      prompt: '输出测试行',
      modelId: 'test-model',
      reasoningEffort: 'high',
      mode: 'agent',
      permissionMode: 'turbo',
      provider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
      enablePostEditDiagnostics: false,
    })

    expect(seenEffort).toBe('high')
    expect(seenCacheHintEnabled).toBe(true)
    const streamDeltas = events
      .filter(
        (e): e is Extract<RuntimeEvent, { type: 'agent:tool-output-delta' }> =>
          e.type === 'agent:tool-output-delta',
      )
      .map((e) => e.chunk)
      .join('')
    expect(streamDeltas).toContain('STREAM_LINE_ALPHA')
  })

  it('Wave 3: edit_file 支持同文件原子 Multi-Edit（全部通过一次性写入，任一块失配或重叠零写盘）', async () => {
    const guard = new WorkspaceGuard(tmpWorkspace)
    const checkpoint = new CheckpointService()
    const targetFile = path.join(tmpWorkspace, 'multi.ts')
    const initial = [
      'export const API_VERSION = "v1"',
      'export const MAX_RETRIES = 2',
      'export function ping() {',
      '  return "old"',
      '}',
      '',
    ].join('\n')
    await fs.writeFile(targetFile, initial, 'utf8')

    const ctx = {
      turnId: 't-multi-1',
      workspaceGuard: guard,
      checkpointService: checkpoint,
      terminalManager,
      abortSignal: new AbortController().signal,
    }

    // 含失配块时必须严格原子拒绝（第 1 块匹配也不能被写入）
    const failRes = await editFileTool.execute(
      {
        path: 'multi.ts',
        edits: [
          { target: 'API_VERSION = "v1"', replacement: 'API_VERSION = "v2"' },
          { target: 'NON_EXISTENT_SYMBOL = 999', replacement: 'SHOULD_FAIL' },
        ],
      },
      ctx,
    )
    expect(failRes.ok).toBe(false)
    expect(failRes.content).toContain('edits[1]')
    expect(await fs.readFile(targetFile, 'utf8')).toBe(initial)

    // 区间重叠时原子拒绝
    const overlapRes = await editFileTool.execute(
      {
        path: 'multi.ts',
        edits: [
          { target: 'export const API_VERSION = "v1"', replacement: 'A' },
          { target: 'API_VERSION = "v1"', replacement: 'B' },
        ],
      },
      ctx,
    )
    expect(overlapRes.ok).toBe(false)
    expect(overlapRes.summary).toContain('重叠')
    expect(await fs.readFile(targetFile, 'utf8')).toBe(initial)

    // 3 处合法多块一次性原子写入
    const okRes = await editFileTool.execute(
      {
        path: 'multi.ts',
        edits: [
          { target: 'API_VERSION = "v1"', replacement: 'API_VERSION = "v3"' },
          { target: 'MAX_RETRIES = 2', replacement: 'MAX_RETRIES = 5' },
          { target: 'return "old"', replacement: 'return "new"' },
        ],
      },
      ctx,
    )
    expect(okRes.ok).toBe(true)
    expect(okRes.summary).toContain('3 处原子替换')
    const updated = await fs.readFile(targetFile, 'utf8')
    expect(updated).toContain('API_VERSION = "v3"')
    expect(updated).toContain('MAX_RETRIES = 5')
    expect(updated).toContain('return "new"')

    // 单次 Checkpoint 回滚恢复全部 3 处改动
    await checkpoint.revertTurn('t-multi-1')
    expect(await fs.readFile(targetFile, 'utf8')).toBe(initial)
  })

  it('Wave 3: file_outline 精准提取 TS/Vue/Python 大纲与行号，find_references 区分定义与引用并过滤敏感文件', async () => {
    const guard = new WorkspaceGuard(tmpWorkspace)
    const checkpoint = new CheckpointService()
    const ctx = {
      turnId: 't-nav-1',
      workspaceGuard: guard,
      checkpointService: checkpoint,
      terminalManager,
      abortSignal: new AbortController().signal,
    }

    await fs.writeFile(
      path.join(tmpWorkspace, 'service.ts'),
      [
        'export interface OrderPayload {',
        '  id: string',
        '}',
        '',
        'export class BillingEngine {',
        '  calculateTotal(items: number[]): number {',
        '    return items.reduce((a, b) => a + b, 0)',
        '  }',
        '}',
        '',
        'export function createBillingEngine() {',
        '  return new BillingEngine()',
        '}',
      ].join('\n'),
      'utf8',
    )
    await fs.writeFile(
      path.join(tmpWorkspace, 'consumer.ts'),
      [
        'import { BillingEngine } from "./service"',
        'const engine = new BillingEngine()',
        'engine.calculateTotal([10, 20])',
      ].join('\n'),
      'utf8',
    )
    await fs.writeFile(
      path.join(tmpWorkspace, 'Panel.vue'),
      [
        '<template><div>ok</div></template>',
        '<script setup lang="ts">',
        'export function formatBadge(n: number) {',
        '  return String(n)',
        '}',
        '</script>',
      ].join('\n'),
      'utf8',
    )
    await fs.writeFile(
      path.join(tmpWorkspace, 'worker.py'),
      [
        'class SyncWorker:',
        '    def run_sync(self, batch_id: str):',
        '        return batch_id',
      ].join('\n'),
      'utf8',
    )
    await fs.writeFile(path.join(tmpWorkspace, '.env'), 'SECRET_BILLING=BillingEngine\n', 'utf8')

    const tsOutline = await fileOutlineTool.execute({ path: 'service.ts' }, ctx)
    expect(tsOutline.ok).toBe(true)
    expect(tsOutline.content).toContain('interface OrderPayload')
    expect(tsOutline.content).toContain('class BillingEngine')
    expect(tsOutline.content).toContain('BillingEngine.calculateTotal')
    expect(tsOutline.content).toContain('function createBillingEngine')

    const vueOutline = await fileOutlineTool.execute({ path: 'Panel.vue' }, ctx)
    expect(vueOutline.ok).toBe(true)
    expect(vueOutline.content).toContain('formatBadge')
    expect(vueOutline.content).toContain('L3')

    const pyOutline = await fileOutlineTool.execute({ path: 'worker.py' }, ctx)
    expect(pyOutline.ok).toBe(true)
    expect(pyOutline.content).toContain('class SyncWorker')
    expect(pyOutline.content).toContain('method run_sync')

    const refs = await findReferencesTool.execute({ symbol: 'BillingEngine' }, ctx)
    expect(refs.ok).toBe(true)
    expect(refs.content).toContain('### 定义位置')
    expect(refs.content).toContain('service.ts:5')
    expect(refs.content).toContain('### 引用位置')
    expect(refs.content).toContain('consumer.ts')
    // 严格遵守 WorkspaceGuard 过滤 .env
    expect(refs.content).not.toContain('.env')
  })

  it('Wave 3: DiagnosticsGateService 识别 Python 文件语法错误并在修复后放行（环境具备 Python 时）', async () => {
    const gate = new DiagnosticsGateService()
    const pyFile = path.join(tmpWorkspace, 'check_me.py')
    await fs.writeFile(pyFile, 'def broken(:\n    pass\n', 'utf8')

    const badRes = await gate.runPostEditDiagnostics({
      workspaceRoot: tmpWorkspace,
      editedRelativePaths: ['check_me.py'],
    })

    // 若本机安装了 python 或 ruff，必须拦截语法错并在修复后通过；若无 python 环境则安全跳过不误报
    if (!badRes.skipped) {
      expect(badRes.passed).toBe(false)
      await fs.writeFile(pyFile, 'def ok(x: int) -> int:\n    return x + 1\n', 'utf8')
      const okRes = await gate.runPostEditDiagnostics({
        workspaceRoot: tmpWorkspace,
        editedRelativePaths: ['check_me.py'],
      })
      expect(okRes.passed).toBe(true)
    }
  })
})
