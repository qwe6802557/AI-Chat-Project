import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CodeCompletionMessage } from '@erj/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LocalAgentMessage, RuntimeEvent } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import {
  classifyToolClearingTier,
  compactConversationMessages,
  compactSessionHistory,
  formatToolOutputWithHeadTail,
  HysteresisContextCompactor,
} from '../agent/context-compactor'
import { buildSplitCodingPrompt } from '../agent/system-prompt.builder'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider, LlmStreamResult } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { editFileTool } from '../tools/edit-file.tool'
import { readFileTool } from '../tools/read-file.tool'
import type { ILocalTool } from '../tools/tool.interface'
import { ToolRegistryService } from '../tools/tool-registry.service'

describe('Context Engineering v2 Upgrade', () => {
  let tmpWorkspace = ''
  let tmpStorage = ''

  beforeEach(async () => {
    tmpWorkspace = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-ctxv2-ws-'))
    tmpStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-ctxv2-store-'))
    await fs.writeFile(path.join(tmpWorkspace, 'app.ts'), 'export const version = 1\n', 'utf8')
  })

  afterEach(async () => {
    if (tmpWorkspace) await fs.rm(tmpWorkspace, { recursive: true, force: true })
    if (tmpStorage) await fs.rm(tmpStorage, { recursive: true, force: true })
  })

  it('Wave 1: HysteresisContextCompactor 在低水位 100% 冻结前缀保活缓存，超阈值批压缩至目标水位并保持原子组完整', () => {
    const compactor = new HysteresisContextCompactor({
      maxContextTokens: 8_000,
      triggerRatio: 0.78,
      targetRatio: 0.45,
      autoCompactRatio: 0.85,
      recentProtectCount: 4,
    })

    const messages: CodeCompletionMessage[] = [
      { role: 'system', content: 'STATIC_SYS_PROMPT' },
      { role: 'user', content: '初始需求' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } }],
      },
      { role: 'tool', tool_call_id: 'tc1', name: 'read_file', content: 'A'.repeat(4_000) },
      { role: 'assistant', content: '已读取 a.ts' },
    ]

    const step1 = compactor.prepareMessages(messages)
    expect(step1.compacted).toBe(false)
    expect(step1.messages).toEqual(messages)
    compactor.recordObservedPromptTokens(messages.length, 2_000)

    // 再追加一步但仍低于 78% 水位（6,240 tokens），之前历史消息逐字节保持不变
    messages.push(
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: 'tc2', type: 'function', function: { name: 'read_file', arguments: '{"path":"b.ts"}' } }],
      },
      { role: 'tool', tool_call_id: 'tc2', name: 'read_file', content: 'B'.repeat(4_000) },
    )
    const step2 = compactor.prepareMessages(messages)
    expect(step2.compacted).toBe(false)
    expect(step2.messages[3]?.content).toBe('A'.repeat(4_000))

    // 推高到超 78% 触发批量滞回压缩
    for (let i = 3; i <= 8; i += 1) {
      messages.push(
        {
          role: 'assistant',
          content: '',
          tool_calls: [{ id: `tc${i}`, type: 'function', function: { name: 'read_file', arguments: `{"path":"f${i}.ts"}` } }],
        },
        { role: 'tool', tool_call_id: `tc${i}`, name: 'read_file', content: `CONTENT_${i}_`.repeat(450) },
      )
    }

    const step3 = compactor.prepareMessages(messages)
    expect(step3.compacted).toBe(true)
    expect(step3.estimatedSavedChars).toBeGreaterThan(0)

    // 验证不存在孤儿 tool 消息（每条 tool 必有前序 assistant.tool_calls 对应）
    const openCallIds = new Set<string>()
    for (const msg of step3.messages) {
      if (msg.role === 'assistant' && msg.tool_calls?.length) {
        for (const tc of msg.tool_calls) openCallIds.add(tc.id)
      } else if (msg.role === 'tool') {
        expect(openCallIds.has(msg.tool_call_id!)).toBe(true)
        openCallIds.delete(msg.tool_call_id!)
      }
    }
    expect(openCallIds.size).toBe(0)

    // 批压缩后追加下一条轻量消息，已冻结的新前缀保持不变不触发再次改写
    const pinnedSnapshot = JSON.stringify(step3.messages)
    messages.push({ role: 'user', content: '继续处理最后一项' })
    const step4 = compactor.prepareMessages(messages)
    expect(step4.compacted).toBe(false)
    expect(JSON.stringify(step4.messages.slice(0, step3.messages.length))).toBe(pinnedSnapshot)
  })

  it('Wave 1: 连续只读免审批工具并发加速执行，遇到写工具自动同步屏障且保持回传消息严格有序', async () => {
    const toolRegistry = new ToolRegistryService()
    const executionTimeline: string[] = []
    let activeReadWorkers = 0
    let maxConcurrentReads = 0

    const makeSlowReadTool = (name: string): ILocalTool => ({
      name,
      title: `只读探测 ${name}`,
      readonly: true,
      source: 'mcp',
      mcpMeta: {
        serverId: 'srv-fast',
        serverName: 'fast',
        originalName: name,
        readOnlyHint: true,
        destructiveHint: false,
        autoApproveReadOnly: true,
      },
      definition: {
        type: 'function',
        function: { name, description: 'slow readonly', parameters: { type: 'object', properties: {} } },
      },
      async execute() {
        activeReadWorkers += 1
        maxConcurrentReads = Math.max(maxConcurrentReads, activeReadWorkers)
        executionTimeline.push(`start:${name}`)
        await new Promise((r) => setTimeout(r, 45))
        executionTimeline.push(`end:${name}`)
        activeReadWorkers -= 1
        return { ok: true, summary: name, content: `OUT:${name}` }
      },
    })

    toolRegistry.replaceMcpServerTools('srv-fast', [
      makeSlowReadTool('mcp__fast__r1'),
      makeSlowReadTool('mcp__fast__r2'),
      makeSlowReadTool('mcp__fast__r3'),
    ])

    const engine = new AgentLoopEngine(
      toolRegistry,
      new CheckpointService(),
      new TerminalManagerService(),
      new SessionStoreService(tmpStorage),
      () => undefined,
    )

    let step = 0
    let observedToolOrder: string[] = []
    const provider: ILlmProvider = {
      name: 'mock-parallel',
      async streamCompletion(req): Promise<LlmStreamResult> {
        step += 1
        if (step === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              { id: 'c1', name: 'mcp__fast__r1', arguments: '{}' },
              { id: 'c2', name: 'mcp__fast__r2', arguments: '{}' },
              { id: 'c3', name: 'mcp__fast__r3', arguments: '{}' },
              {
                id: 'c4',
                name: 'edit_file',
                arguments: JSON.stringify({
                  path: 'app.ts',
                  target: 'export const version = 1',
                  replacement: 'export const version = 2',
                }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 400, completionTokens: 60, totalTokens: 460 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        observedToolOrder = req.messages
          .filter((m) => m.role === 'tool')
          .map((m) => `${m.tool_call_id}:${m.name}`)
        return {
          answer: '并发只读与写屏障执行完毕',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 520, completionTokens: 30, totalTokens: 550 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    await engine.executeRun({
      sessionId: '77777777-7777-4777-8777-777777777777',
      prompt: '并发读取后更新版本',
      modelId: 'test-model',
      mode: 'agent',
      provider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
      enablePostEditDiagnostics: false,
    })

    // 3 个只读工具并发峰值 > 1，返回消息严格按原始 toolCalls 顺序排列
    expect(maxConcurrentReads).toBeGreaterThanOrEqual(2)
    expect(observedToolOrder).toEqual([
      'c1:mcp__fast__r1',
      'c2:mcp__fast__r2',
      'c3:mcp__fast__r3',
      'c4:edit_file',
    ])
    const updated = await fs.readFile(path.join(tmpWorkspace, 'app.ts'), 'utf8')
    expect(updated).toContain('version = 2')
  })

  it('Wave 2: 头尾保真截断保留末尾报错栈，分层清理优先折叠 Tier 1 只读工具并保护 Tier 3 失败栈', () => {
    const hugeLog = [
      'HEAD_BUILD_START: vite build',
      ...Array.from({ length: 600 }, (_, i) => `INFO line ${i + 1}: ${'x'.repeat(30)}`),
      'ERROR TS2322: Type number is not assignable to type string at src/auth.ts:88',
      'FAIL tests/auth.spec.ts (1 failed)',
    ].join('\n')

    const formatted = formatToolOutputWithHeadTail(hugeLog, {
      maxChars: 3_000,
      spillFileName: 'call1_run_command.log',
    })
    expect(formatted.truncated).toBe(true)
    expect(formatted.content).toContain('HEAD_BUILD_START')
    expect(formatted.content).toContain('FAIL tests/auth.spec.ts')
    expect(formatted.content).toContain('fileId="spill:call1_run_command.log"')

    const tier1Msg: CodeCompletionMessage = {
      role: 'tool',
      tool_call_id: 't1',
      name: 'read_file',
      content: 'export const ok = 1\n'.repeat(200),
    }
    const tier3ErrMsg: CodeCompletionMessage = {
      role: 'tool',
      tool_call_id: 't2',
      name: 'run_command',
      content: 'FAIL src/login.spec.ts\nAssertionError: expected 200 to be 401\n' + 'stack '.repeat(80),
    }
    expect(classifyToolClearingTier(tier1Msg)).toBe(1)
    expect(classifyToolClearingTier(tier3ErrMsg)).toBe(3)

    // 预算设置为折叠 Tier 1 即可满足，验证 Tier 3 报错栈保持原样未被折叠
    const msgs: CodeCompletionMessage[] = [
      { role: 'system', content: 'SYS' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: 't1', type: 'function', function: { name: 'read_file', arguments: '{}' } },
          { id: 't2', type: 'function', function: { name: 'run_command', arguments: '{}' } },
        ],
      },
      tier1Msg,
      tier3ErrMsg,
      { role: 'user', content: 'u1' },
      { role: 'assistant', content: 'a1' },
      { role: 'user', content: 'u2' },
      { role: 'assistant', content: 'a2' },
      { role: 'user', content: 'u3' },
      { role: 'assistant', content: 'a3' },
    ]
    const compacted = compactConversationMessages(msgs, 2_200)
    const afterT1 = compacted.find((m) => m.tool_call_id === 't1')
    const afterT2 = compacted.find((m) => m.tool_call_id === 't2')
    expect(String(afterT1?.content)).toContain('[工具 read_file 输出已折叠]')
    expect(String(afterT2?.content)).toContain('AssertionError: expected 200 to be 401')
    expect(String(afterT2?.content)).not.toContain('输出已折叠')
  })

  it('Wave 2: 超长工具输出自动溢写至会话 spills 目录，模型可通过 read_attachment_file(spill:...) 安全检索中间行', async () => {
    const toolRegistry = new ToolRegistryService()
    const store = new SessionStoreService(tmpStorage)
    const needle = 'UNIQUE_MIDDLE_DIAGNOSTIC_TOKEN_9527'
    const bigLines = [
      'START_HEADER',
      ...Array.from({ length: 300 }, (_, i) =>
        i === 150 ? `LINE_151: ${needle}` : `LOG_LINE_${i + 1}: ${'z'.repeat(70)}`,
      ),
      'TAIL_SUMMARY: ALL_DONE',
    ].join('\n')

    toolRegistry.replaceMcpServerTools('srv-log', [
      {
        name: 'mcp__log__dump',
        title: '导出日志',
        readonly: true,
        source: 'mcp',
        mcpMeta: {
          serverId: 'srv-log',
          serverName: 'log',
          originalName: 'dump',
          readOnlyHint: true,
          destructiveHint: false,
          autoApproveReadOnly: true,
        },
        definition: {
          type: 'function',
          function: { name: 'mcp__log__dump', description: 'dump', parameters: { type: 'object', properties: {} } },
        },
        async execute() {
          return { ok: true, summary: '大日志', content: bigLines }
        },
      },
    ])

    const engine = new AgentLoopEngine(
      toolRegistry,
      new CheckpointService(),
      new TerminalManagerService(),
      store,
      () => undefined,
    )

    let step = 0
    let spillFileId = ''
    let readSpillResult = ''
    let step2ExposedAttachmentReader = false

    const provider: ILlmProvider = {
      name: 'mock-spill',
      async streamCompletion(req): Promise<LlmStreamResult> {
        step += 1
        if (step === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [{ id: 'call_big', name: 'mcp__log__dump', arguments: '{}' }],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        if (step === 2) {
          step2ExposedAttachmentReader = Boolean(
            req.tools?.some((t) => t.function.name === 'read_attachment_file'),
          )
          const bigToolMsg = req.messages.find((m) => m.tool_call_id === 'call_big')
          const match = String(bigToolMsg?.content || '').match(/fileId="(spill:[^"]+)"/)
          spillFileId = match?.[1] || ''
          expect(String(bigToolMsg?.content)).toContain('START_HEADER')
          expect(String(bigToolMsg?.content)).toContain('TAIL_SUMMARY: ALL_DONE')
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'call_read_spill',
                name: 'read_attachment_file',
                arguments: JSON.stringify({ fileId: spillFileId, query: needle }),
              },
            ],
            finishReason: 'tool_calls',
            usage: null,
            charge: null,
            creditsSnapshot: null,
          }
        }
        const spillToolMsg = req.messages.find((m) => m.tool_call_id === 'call_read_spill')
        readSpillResult = String(spillToolMsg?.content || '')
        return {
          answer: '已从溢写日志中定位关键行。',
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
      sessionId: '88888888-8888-4888-8888-888888888888',
      prompt: '检查完整构建日志',
      modelId: 'test-model',
      mode: 'agent',
      provider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    expect(step2ExposedAttachmentReader).toBe(true)
    expect(spillFileId).toMatch(/^spill:/)
    expect(readSpillResult).toContain(needle)
  })

  it('Wave 2: /compact <focus> 使用重构级大预算并附带 Post-Compact 状态恢复锚点与元数据', async () => {
    let capturedMaxTokens = 0
    let capturedUserPrompt = ''
    const mockProvider: ILlmProvider = {
      name: 'mock-compact',
      async streamCompletion(req): Promise<LlmStreamResult> {
        capturedMaxTokens = req.maxTokens || 0
        capturedUserPrompt = String(req.messages[1]?.content || '')
        return {
          answer: '1. **核心目标与硬性约束**：完成 JWT 鉴权加固。\n2. **已修改文件与关键符号**：src/auth/jwt.ts。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 300, completionTokens: 120, totalTokens: 420 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const history: LocalAgentMessage[] = [
      { id: 'u1', turnId: 't1', role: 'user', content: '梳理鉴权拦截链路', timestamp: 1 },
      {
        id: 'a1',
        turnId: 't1',
        role: 'assistant',
        content: '已完成检查',
        toolSteps: [
          {
            id: 's1',
            name: 'edit_file',
            title: '编辑',
            status: 'success',
            args: {},
            changedFilePath: 'src/auth/jwt.ts',
          },
        ],
        proposedPlan: {
          summary: 'JWT 刷新令牌改造',
          targetFiles: ['src/auth/jwt.ts'],
          steps: ['校验过期时间', '补充单测'],
          status: 'executing',
        },
        timestamp: 2,
      },
      { id: 'u2', turnId: 't2', role: 'user', content: '继续下一项', timestamp: 3 },
      { id: 'a2', turnId: 't2', role: 'assistant', content: '好的', timestamp: 4 },
    ]

    const compacted = await compactSessionHistory({
      sessionId: 'sess-cmp-v2',
      messages: history,
      provider: mockProvider,
      modelId: 'test-model',
      focus: '保留 JWT 过期边界与错误码约定',
      backupFileName: 'compact_manual_123.json',
      activeRules: [{ title: '安全编码规则', relativePath: '.agents/rules/sec.md' }],
    })

    expect(capturedMaxTokens).toBeGreaterThanOrEqual(2_000)
    expect(capturedUserPrompt).toContain('保留 JWT 过期边界与错误码约定')
    expect(compacted[0]?.compactedDigest).toBe(true)
    expect(compacted[0]?.compactedMeta).toMatchObject({
      reason: 'manual',
      focus: '保留 JWT 过期边界与错误码约定',
      compressedMessageCount: 2,
      backupFileName: 'compact_manual_123.json',
      restoredPlanSummary: 'JWT 刷新令牌改造',
    })
    expect(compacted[0]?.content).toContain('压缩后状态恢复锚点')
    expect(compacted[0]?.content).toContain('JWT 刷新令牌改造')
    expect(compacted[0]?.content).toContain('安全编码规则')
  })

  it('Wave 3: buildSplitCodingPrompt 严格分离静态系统提示词与动态上下文，目录变动或批准蓝图不破坏 System 前缀缓存', async () => {
    const first = await buildSplitCodingPrompt({
      workspaceRoot: tmpWorkspace,
      mode: 'agent',
      activeEditorPath: 'app.ts',
    })

    // 新建根目录文件并注入新批准的蓝图，模拟易变运行态变化
    await fs.writeFile(path.join(tmpWorkspace, 'new-feature.ts'), 'export const f = true\n', 'utf8')
    const second = await buildSplitCodingPrompt({
      workspaceRoot: tmpWorkspace,
      mode: 'agent',
      activeEditorPath: 'new-feature.ts',
      approvedPlan: {
        summary: '落地新特性',
        targetFiles: ['new-feature.ts'],
        steps: ['实现功能'],
        status: 'executing',
      },
    })

    expect(second.staticSystemPrompt).toBe(first.staticSystemPrompt)
    expect(second.staticSystemPrompt).not.toContain('new-feature.ts')
    expect(second.dynamicRuntimeContext).toContain('<runtime_context>')
    expect(second.dynamicRuntimeContext).toContain('new-feature.ts')
    expect(second.dynamicRuntimeContext).toContain('落地新特性')
  })

  it('Wave 3: 外部 MCP 工具超过阈值时自动启用延迟加载，通过 discover_mcp_tools 按需激活后下一步直接调用', async () => {
    const toolRegistry = new ToolRegistryService()
    const mcpTools: ILocalTool[] = Array.from({ length: 18 }, (_, idx) => {
      const orig = idx === 12 ? 'fetch_invoice_detail' : `generic_op_${idx}`
      const qualified = `mcp__erp__${orig}`
      return {
        name: qualified,
        title: orig,
        readonly: true,
        source: 'mcp',
        mcpMeta: {
          serverId: 'srv-erp',
          serverName: 'erp',
          originalName: orig,
          readOnlyHint: true,
          destructiveHint: false,
          autoApproveReadOnly: true,
        },
        definition: {
          type: 'function',
          function: {
            name: qualified,
            description: idx === 12 ? '[MCP:erp] 查询发票详情 invoice' : `[MCP:erp] 通用操作 ${idx}`,
            parameters: { type: 'object', properties: { id: { type: 'string' } } },
          },
        },
        async execute(args) {
          return {
            ok: true,
            summary: `ok ${String(args.id || '')}`,
            content: `INVOICE_DATA:${String(args.id || '')}`,
          }
        },
      }
    })
    toolRegistry.replaceMcpServerTools('srv-erp', mcpTools)

    const events: RuntimeEvent[] = []
    const engine = new AgentLoopEngine(
      toolRegistry,
      new CheckpointService(),
      new TerminalManagerService(),
      new SessionStoreService(tmpStorage),
      (evt) => events.push(evt),
      undefined,
      undefined,
      () => [{ name: 'erp', toolCount: 18 }],
    )

    let step = 0
    let step1ToolNames: string[] = []
    let step2ToolNames: string[] = []
    let step1DynamicHasCatalog = false
    let step3HasInvoiceData = false

    const provider: ILlmProvider = {
      name: 'mock-deferred-mcp',
      async streamCompletion(req): Promise<LlmStreamResult> {
        step += 1
        const names = (req.tools || []).map((t) => t.function.name)
        if (step === 1) {
          step1ToolNames = names
          const userMsg = req.messages.find((m) => m.role === 'user')
          step1DynamicHasCatalog = String(userMsg?.content || '').includes('mcp__erp__fetch_invoice_detail')
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'c_disc',
                name: 'discover_mcp_tools',
                arguments: JSON.stringify({ query: 'invoice' }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 800, completionTokens: 40, totalTokens: 840, cachedPromptTokens: 600 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        if (step === 2) {
          step2ToolNames = names
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'c_inv',
                name: 'mcp__erp__fetch_invoice_detail',
                arguments: JSON.stringify({ id: 'INV-2026' }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 920, completionTokens: 35, totalTokens: 955, cachedPromptTokens: 780 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        step3HasInvoiceData = req.messages.some(
          (m) => m.role === 'tool' && String(m.content).includes('INVOICE_DATA:INV-2026'),
        )
        return {
          answer: '已查询发票 INV-2026。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 1050, completionTokens: 25, totalTokens: 1075, cachedPromptTokens: 900 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    await engine.executeRun({
      sessionId: '99999999-9999-4999-8999-999999999999',
      prompt: '查一下发票 INV-2026',
      modelId: 'test-model',
      mode: 'agent',
      provider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
    })

    // 第 1 步仅暴露 discover_mcp_tools 而未灌入 18 个冗余 MCP Schema
    expect(step1ToolNames).toContain('discover_mcp_tools')
    expect(step1ToolNames).not.toContain('mcp__erp__fetch_invoice_detail')
    expect(step1ToolNames.filter((n) => n.startsWith('mcp__'))).toHaveLength(0)
    expect(step1DynamicHasCatalog).toBe(true)

    // 激活后第 2 步立即挂载完整 Schema 并顺利执行
    expect(step2ToolNames).toContain('mcp__erp__fetch_invoice_detail')
    expect(step3HasInvoiceData).toBe(true)

    // 同时验证单步真实窗口快照事件与最终 contextWindowUsage 下发
    const stepUsageEvents = events.filter((e) => e.type === 'agent:step-usage')
    expect(stepUsageEvents).toHaveLength(3)
    const finishedEvt = events.find((e) => e.type === 'agent:run-finished')
    if (finishedEvt?.type === 'agent:run-finished') {
      expect(finishedEvt.contextWindowUsage?.promptTokens).toBe(1050)
      expect(finishedEvt.contextWindowUsage?.cachedPromptTokens).toBe(900)
    }
  })

  it('Wave 2 工具护栏: read_file 截断超长 minified 单行，edit_file 失配时返回附近行锚点', async () => {
    const guard = new WorkspaceGuard(tmpWorkspace)
    const checkpoint = new CheckpointService()
    const terminal = new TerminalManagerService()
    const abortSignal = new AbortController().signal

    await fs.writeFile(
      path.join(tmpWorkspace, 'minified.js'),
      `const bundle = "${'a'.repeat(4_000)}"\nconst ok = 2\n`,
      'utf8',
    )
    const readRes = await readFileTool.execute(
      { path: 'minified.js' },
      { turnId: 't-min', workspaceGuard: guard, checkpointService: checkpoint, terminalManager: terminal, abortSignal },
    )
    expect(readRes.ok).toBe(true)
    expect(readRes.content).toContain('已截断')
    expect(readRes.content).toContain('const ok = 2')

    await fs.writeFile(
      path.join(tmpWorkspace, 'sample.ts'),
      'export function greet(name: string) {\n  return `Hello, ${name}!`\n}\n',
      'utf8',
    )
    const editRes = await editFileTool.execute(
      {
        path: 'sample.ts',
        target: 'export function greet(name: string) {\n  return `Hi, ${name}`\n}',
        replacement: 'export function greet() {}',
      },
      { turnId: 't-edit', workspaceGuard: guard, checkpointService: checkpoint, terminalManager: terminal, abortSignal },
    )
    expect(editRes.ok).toBe(false)
    expect(editRes.content).toContain('最接近锚点')
    expect(editRes.content).toContain('return `Hello, ${name}!`')
  })

  it('Wave 2: ReAct 长循环触及 85% 水位自动触发 Auto-Compact、保存压缩前备份并重注入已修改文件快照', async () => {
    const toolRegistry = new ToolRegistryService()
    const store = new SessionStoreService(tmpStorage)
    const events: RuntimeEvent[] = []
    const engine = new AgentLoopEngine(
      toolRegistry,
      new CheckpointService(),
      new TerminalManagerService(),
      store,
      (evt) => events.push(evt),
    )

    let mainCalls = 0
    let sawAutoCompactCall = false
    let sawRestoredFileAfterAutoCompact = false

    const provider: ILlmProvider = {
      name: 'mock-autocompact',
      async streamCompletion(req): Promise<LlmStreamResult> {
        if (req.clientRequestId.startsWith('cg_acmp_')) {
          sawAutoCompactCall = true
          return {
            answer:
              '1. **核心目标与硬性约束**：升级 app.ts 版本号。\n2. **已修改文件与关键符号**：app.ts 已更新 version = 99。',
            reasoning: '',
            toolCalls: [],
            finishReason: 'stop',
            usage: { promptTokens: 600, completionTokens: 120, totalTokens: 720 },
            charge: null,
            creditsSnapshot: null,
          }
        }

        mainCalls += 1
        if (mainCalls === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'ac_edit_1',
                name: 'edit_file',
                arguments: JSON.stringify({
                  path: 'app.ts',
                  target: 'export const version = 1',
                  replacement: 'export const version = 99',
                }),
              },
            ],
            finishReason: 'tool_calls',
            // 故意回报高 promptTokens（7200 / 8000 = 90% >= 85%），促使下一步触发 Auto-Compact
            usage: { promptTokens: 7_200, completionTokens: 200, totalTokens: 7_400 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        if (mainCalls === 2) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              { id: 'ac_list_1', name: 'list_dir', arguments: JSON.stringify({ path: '.' }) },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 7_300, completionTokens: 150, totalTokens: 7_450 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        const joined = req.messages
          .map((m) => (typeof m.content === 'string' ? m.content : ''))
          .join('\n')
        if (joined.includes('自动上下文压缩交接摘要') && joined.includes('export const version = 99')) {
          sawRestoredFileAfterAutoCompact = true
        }
        return {
          answer: '自动压缩并恢复锚点后已顺利完成任务。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 1_500, completionTokens: 40, totalTokens: 1_540 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    await engine.executeRun({
      sessionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      prompt: '把 app.ts 版本改为 99 并检查目录',
      modelId: 'test-model',
      contextLength: 8_000,
      mode: 'agent',
      provider,
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
      enablePostEditDiagnostics: false,
    })

    expect(sawAutoCompactCall).toBe(true)
    expect(sawRestoredFileAfterAutoCompact).toBe(true)
    const compactEvt = events.find((e) => e.type === 'agent:context-compacted')
    expect(compactEvt?.type).toBe('agent:context-compacted')
    if (compactEvt?.type === 'agent:context-compacted') {
      expect(compactEvt.reason).toBe('auto')
      expect(compactEvt.backupFileName).toMatch(/^compact_auto_/)
    }
  })
})
