import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  CodeCompletionMessage,
  CodeCompletionUsage,
} from '@erj/shared'
import {
  appendAnswerToSegments,
  registerToolStepInSegments,
  stripPlanBlockFromSegments,
} from '../../ipc/agent-segments'
import type {
  ActiveAgentRunSnapshot,
  AgentExecutionMode,
  ContextMentionPayload,
  ExecutionPermissionMode,
  FileDiffRecord,
  LocalAgentMessage,
  LocalSessionDetail,
  LocalToolStep,
  McpResourceContentResult,
  ProposedExecutionPlan,
  RuntimeEvent,
  SessionWorktreeBinding,
} from '../../ipc/protocol'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import { normalizePathKey } from '../git/git-exec'
import type { ILlmProvider } from '../llm/provider.interface'
import type { SessionStoreService } from '../persistence/session-store.service'
import {
  PermissionPolicyEngine,
  type PolicyOptions,
} from '../security/permission-policy'
import type { WorkspaceGuard } from '../security/workspace-guard'
import type { SkillRegistryService } from '../skills/skill-registry.service'
import type { TerminalManagerService } from '../terminal/terminal-manager.service'
import type { ToolRegistryService } from '../tools/tool-registry.service'
import { compactConversationMessages } from './context-compactor'
import { DiagnosticsGateService } from './diagnostics-gate.service'
import { extractProposedPlan } from './plan-extractor'
import type { SubagentRunnerService } from './subagent-runner.service'
import { buildCodingSystemPrompt } from './system-prompt.builder'

const DEFAULT_MAX_STEPS = 20
const MAX_IDENTICAL_ERROR_RETRIES = 3
const MAX_SELF_HEAL_ATTEMPTS = 2
const MAX_PARALLEL_SUBAGENTS = 3

interface PendingApprovalEntry {
  resolve: (decision: {
    decision: 'approved' | 'rejected'
    trustReadonlyCommands?: boolean
    trustMcpServerId?: string
  }) => void
  sessionId: string
}

interface ActiveRunState {
  sessionId: string
  turnId: string
  workspaceRoot: string
  executionWorkspaceRoot: string
  mode: AgentExecutionMode
  currentStep: number
  startedAt: number
  hasPendingApproval: boolean
  abortController: AbortController
  steerQueue: string[]
  policyOptions: PolicyOptions
}

export interface AgentRunParams {
  sessionId: string
  sessionWorkspaceRoot?: string
  worktree?: SessionWorktreeBinding
  prompt: string
  modelId: string
  mode: AgentExecutionMode
  provider: ILlmProvider
  workspaceGuard: WorkspaceGuard
  mentionedFiles?: string[]
  contextMentions?: ContextMentionPayload[]
  activatedSkills?: string[]
  approvedPlan?: ProposedExecutionPlan
  enablePostEditDiagnostics?: boolean
  permissionMode?: ExecutionPermissionMode
  requireEditApproval?: boolean
  trustReadonlyCommands?: boolean
  maxSteps?: number
}

/**
 * 本地多步编码 ReAct 引擎
 * - 负责多轮 LLM 推理、本地工具调度、三级权限审批挂起、写后静态诊断自愈与防死循环熔断
 */
export class AgentLoopEngine {
  private readonly activeRuns = new Map<string, ActiveRunState>()
  private readonly activeWriteRoots = new Map<string, string>()
  private readonly pendingApprovals = new Map<string, PendingApprovalEntry>()
  private readonly permissionPolicy = new PermissionPolicyEngine()
  private readonly diagnosticsGate: DiagnosticsGateService

  constructor(
    private readonly toolRegistry: ToolRegistryService,
    private readonly checkpointService: CheckpointService,
    private readonly terminalManager: TerminalManagerService,
    private readonly sessionStore: SessionStoreService,
    private readonly emitEvent: (event: RuntimeEvent) => void,
    diagnosticsGate?: DiagnosticsGateService,
    private readonly skillRegistry?: SkillRegistryService,
    private readonly getConnectedMcpServers?: () => Array<{
      name: string
      toolCount: number
    }>,
    private readonly readMcpResource?: (
      serverId: string,
      uri: string,
    ) => Promise<McpResourceContentResult>,
    private readonly subagentRunner?: SubagentRunnerService,
  ) {
    this.diagnosticsGate = diagnosticsGate ?? new DiagnosticsGateService()
  }

  isRunning(sessionId: string): boolean {
    return this.activeRuns.has(sessionId)
  }

  /**
   * 前置校验会话与目录并发写锁（允许同目录只读并发，拦截同目录多写任务竞态覆盖）
   */
  assertCanStartRun(
    sessionId: string,
    executionWorkspaceRoot: string,
    mode: AgentExecutionMode,
  ): void {
    if (this.activeRuns.has(sessionId)) {
      throw new Error('该任务会话已有运行中的 Agent，请等待完成或先停止')
    }
    if (mode === 'agent') {
      const rootKey = normalizePathKey(executionWorkspaceRoot)
      const ownerSessionId = this.activeWriteRoots.get(rootKey)
      if (ownerSessionId && ownerSessionId !== sessionId) {
        throw new Error(
          '当前工作目录已有运行中的写入会话。为避免并发写文件冲突，请切换或新建 Worktree 隔离目录后再并行开发',
        )
      }
    }
  }

  /**
   * 导出当前所有活跃运行中会话的快照列表
   */
  listActiveRuns(): ActiveAgentRunSnapshot[] {
    return Array.from(this.activeRuns.values()).map((run) => ({
      sessionId: run.sessionId,
      workspaceRoot: run.workspaceRoot,
      executionWorkspaceRoot: run.executionWorkspaceRoot,
      mode: run.mode,
      status: run.hasPendingApproval ? 'awaiting_approval' : 'running',
      currentStep: run.currentStep,
      startedAt: run.startedAt,
      hasPendingApproval: run.hasPendingApproval,
    }))
  }

  /**
   * 显式中止指定会话正在运行的编码任务
   */
  stopRun(sessionId: string): boolean {
    const run = this.activeRuns.get(sessionId)
    if (!run) return false
    run.abortController.abort()
    for (const [approvalId, pending] of this.pendingApprovals.entries()) {
      if (pending.sessionId === sessionId) {
        pending.resolve({ decision: 'rejected' })
        this.pendingApprovals.delete(approvalId)
      }
    }
    return true
  }

  /**
   * 在多步执行期间注入即时干预指导（下一检查点生效）
   */
  steerRun(sessionId: string, message: string): boolean {
    const run = this.activeRuns.get(sessionId)
    if (!run || !message.trim()) return false
    run.steerQueue.push(message.trim())
    return true
  }

  /**
   * 响应来自前端渲染进程的 HITL 工具审批裁决
   */
  decideApproval(
    approvalId: string,
    decision: 'approved' | 'rejected',
    trustReadonlyCommands?: boolean,
    trustMcpServerId?: string,
  ): boolean {
    const pending = this.pendingApprovals.get(approvalId)
    if (!pending) return false
    this.pendingApprovals.delete(approvalId)
    pending.resolve({ decision, trustReadonlyCommands, trustMcpServerId })
    return true
  }

  /**
   * 执行单次用户指令对应的完整 ReAct 闭环
   */
  async executeRun(params: AgentRunParams): Promise<void> {
    const { sessionId, workspaceGuard, mode } = params
    const executionRoot = workspaceGuard.getRoot()
    const sessionStorageRoot = params.sessionWorkspaceRoot?.trim() || executionRoot
    const writeRootKey = normalizePathKey(executionRoot)

    this.assertCanStartRun(sessionId, executionRoot, mode)

    const turnId = `turn_${crypto.randomUUID().slice(0, 12)}`
    const runUuidCompact = crypto.randomUUID().replace(/-/g, '').slice(0, 24)
    const abortController = new AbortController()
    const runState: ActiveRunState = {
      sessionId,
      turnId,
      workspaceRoot: sessionStorageRoot,
      executionWorkspaceRoot: executionRoot,
      mode,
      currentStep: 0,
      startedAt: Date.now(),
      hasPendingApproval: false,
      abortController,
      steerQueue: [],
      policyOptions: {
        permissionMode: params.permissionMode,
        requireEditApproval: params.requireEditApproval,
        trustReadonlyCommands: params.trustReadonlyCommands,
        trustedMcpServerIds: [],
      },
    }
    this.activeRuns.set(sessionId, runState)
    if (mode === 'agent') {
      this.activeWriteRoots.set(writeRootKey, sessionId)
    }

    const existingSession = await this.sessionStore.loadSession(
      sessionStorageRoot,
      sessionId,
    )
    const historyMessages: LocalAgentMessage[] = existingSession?.messages
      ? [...existingSession.messages]
      : []

    const mentionedBlock =
      params.mentionedFiles && params.mentionedFiles.length > 0
        ? `\n\n[用户引用的工作区文件]: ${params.mentionedFiles.join(', ')}`
        : ''
    const richContextBlock = await this.buildContextMentionsBlock(
      workspaceGuard,
      params.contextMentions,
    )
    const activatedSkillBlock = await this.buildActivatedSkillsBlock(
      params.prompt,
      params.activatedSkills,
    )
    const combinedExtraContext = [richContextBlock, activatedSkillBlock]
      .filter(Boolean)
      .join('\n\n')

    const userMsg: LocalAgentMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      turnId,
      role: 'user',
      content: `${params.prompt.trim()}${mentionedBlock}`,
      mode,
      modelId: params.modelId,
      timestamp: Date.now(),
      status: 'done',
    }
    const assistantMsg: LocalAgentMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      turnId,
      role: 'assistant',
      content: '',
      reasoning: '',
      reasoningStatus: undefined,
      toolSteps: [],
      segments: [],
      mode,
      modelId: params.modelId,
      timestamp: Date.now(),
      status: 'streaming',
    }

    historyMessages.push(userMsg, assistantMsg)
    this.emitEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId,
      turnId,
      userMessage: userMsg,
      assistantMessageId: assistantMsg.id,
    })

    const availableSkills = this.skillRegistry
      ? this.skillRegistry.getCatalogSnapshot().skills
      : []
    const connectedMcpServers = this.getConnectedMcpServers
      ? this.getConnectedMcpServers()
      : []

    const systemPrompt = await buildCodingSystemPrompt({
      workspaceRoot: executionRoot,
      mode,
      approvedPlan: params.approvedPlan,
      availableSkills,
      connectedMcpServers,
    })

    const llmMessages: CodeCompletionMessage[] = [
      { role: 'system', content: systemPrompt },
      ...historyMessages.slice(0, -1).map((m, idx, arr) => ({
        role: m.role,
        content:
          idx === arr.length - 1 && combinedExtraContext
            ? `${m.content}\n\n${combinedExtraContext}`
            : m.content,
      })),
    ]

    const maxSteps = Math.max(1, params.maxSteps ?? DEFAULT_MAX_STEPS)
    let totalPromptTokens = 0
    let totalCompletionTokens = 0
    let lastErrorSignature = ''
    let identicalErrorCount = 0
    let editRevision = 0
    let verifiedRevision = 0
    let selfHealAttempts = 0
    const editedRelativePaths = new Set<string>()
    let finalStatus: 'done' | 'stopped' | 'error' | 'max_steps_reached' = 'done'
    let finalError: string | undefined

    try {
      for (let step = 1; step <= maxSteps; step += 1) {
        if (abortController.signal.aborted) {
          finalStatus = 'stopped'
          break
        }

        // 在每轮推理前注入用户即时干预指导
        while (runState.steerQueue.length > 0) {
          const steerText = runState.steerQueue.shift()!
          llmMessages.push({
            role: 'user',
            content: `【用户即时干预指导】：${steerText}`,
          })
        }

        runState.currentStep = step
        this.emitEvent({
          kind: 'event',
          type: 'agent:step-started',
          sessionId,
          turnId,
          stepIndex: step,
        })

        const compacted = compactConversationMessages(llmMessages)
        // 每轮动态导出最新工具清单（兼容运行中 MCP 热更新）
        const tools = this.toolRegistry.getToolDefinitions(mode, {
          hasSkills: availableSkills.length > 0,
        })
        // 严格遵守 chat_credit_charges.clientRequestId <= 64 字符约束
        const clientRequestId = `cg_${runUuidCompact}_s${step}`
        let hasEmittedReasoningInStep = false
        let hasEmittedAnswerInStep = false

        const stepResult = await params.provider.streamCompletion(
          {
            model: params.modelId,
            clientRequestId,
            sessionId: this.isUuid(sessionId) ? sessionId : undefined,
            messages: compacted,
            tools,
            toolChoice: tools.length > 0 ? 'auto' : undefined,
          },
          {
            onReasoningDelta: (delta) => {
              if (!delta) return
              let chunk = delta
              if (!hasEmittedReasoningInStep) {
                hasEmittedReasoningInStep = true
                const existing = assistantMsg.reasoning || ''
                if (existing.trim().length > 0) {
                  const trailing = existing.match(/\n+$/)?.[0].length || 0
                  const leading = delta.match(/^\n+/)?.[0].length || 0
                  const missing = Math.max(0, 2 - trailing - leading)
                  if (missing > 0) {
                    chunk = `${'\n'.repeat(missing)}${delta}`
                  }
                }
              }
              assistantMsg.reasoning = `${assistantMsg.reasoning || ''}${chunk}`
              assistantMsg.reasoningStatus = 'thinking'
              this.emitEvent({
                kind: 'event',
                type: 'agent:reasoning-delta',
                sessionId,
                messageId: assistantMsg.id,
                delta: chunk,
              })
            },
            onReasoningDone: () => {
              if (assistantMsg.reasoning) {
                assistantMsg.reasoningStatus = 'done'
                this.emitEvent({
                  kind: 'event',
                  type: 'agent:reasoning-done',
                  sessionId,
                  messageId: assistantMsg.id,
                })
              }
            },
            onAnswerDelta: (delta) => {
              if (!delta) return
              let chunk = delta
              // 多步工具调用之间强制补齐 Markdown 段落空行，避免前后步文本粘连
              if (!hasEmittedAnswerInStep) {
                hasEmittedAnswerInStep = true
                if (assistantMsg.content.trim().length > 0) {
                  const trailing = assistantMsg.content.match(/\n+$/)?.[0].length || 0
                  const leading = delta.match(/^\n+/)?.[0].length || 0
                  const missing = Math.max(0, 2 - trailing - leading)
                  if (missing > 0) {
                    chunk = `${'\n'.repeat(missing)}${delta}`
                  }
                }
              }
              assistantMsg.content += chunk
              assistantMsg.segments = appendAnswerToSegments(
                assistantMsg.segments || [],
                delta,
              )
              this.emitEvent({
                kind: 'event',
                type: 'agent:answer-delta',
                sessionId,
                messageId: assistantMsg.id,
                delta: chunk,
              })
            },
            onCreditsUpdated: (creditsSnapshot, charge) => {
              if (charge) assistantMsg.charge = charge
              this.emitEvent({
                kind: 'event',
                type: 'agent:credits-updated',
                creditsSnapshot,
                charge,
              })
            },
          },
          abortController.signal,
        )

        if (stepResult.usage) {
          totalPromptTokens += stepResult.usage.promptTokens || 0
          totalCompletionTokens += stepResult.usage.completionTokens || 0
        }

        if (abortController.signal.aborted) {
          finalStatus = 'stopped'
          break
        }

        // 无工具调用时：若本回合存在未校验的磁盘写操作，自动触发写后静态诊断门禁与受控自愈
        if (stepResult.toolCalls.length === 0) {
          const shouldRunDiagnostics =
            mode === 'agent' &&
            params.enablePostEditDiagnostics !== false &&
            editRevision > verifiedRevision &&
            editedRelativePaths.size > 0

          if (shouldRunDiagnostics) {
            const diagStepId = `diag_${turnId}_r${editRevision}_a${selfHealAttempts}`
            const diagStep: LocalToolStep = {
              id: diagStepId,
              name: 'diagnostics_gate',
              title: '写后静态诊断门禁',
              status: 'executing',
              args: { files: Array.from(editedRelativePaths) },
              summary: `校验 ${editedRelativePaths.size} 个修改文件...`,
            }
            this.upsertToolStep(assistantMsg, diagStep)

            const diagResult = await this.diagnosticsGate.runPostEditDiagnostics({
              workspaceRoot: executionRoot,
              editedRelativePaths: Array.from(editedRelativePaths),
              abortSignal: abortController.signal,
            })

            diagStep.durationMs = diagResult.durationMs
            diagStep.args = {
              command: diagResult.commandLabel,
              files: Array.from(editedRelativePaths),
            }

            if (diagResult.passed) {
              diagStep.status = 'success'
              diagStep.summary = diagResult.summary
              this.upsertToolStep(assistantMsg, diagStep)
              verifiedRevision = editRevision
              finalStatus = 'done'
              break
            }

            selfHealAttempts += 1
            diagStep.status = 'error'
            diagStep.outputPreview = diagResult.errorOutput
            diagStep.error = diagResult.summary

            if (selfHealAttempts <= MAX_SELF_HEAL_ATTEMPTS && step < maxSteps) {
              diagStep.summary = `${diagResult.summary}，触发自愈修复 (${selfHealAttempts}/${MAX_SELF_HEAL_ATTEMPTS})`
              this.upsertToolStep(assistantMsg, diagStep)

              llmMessages.push({
                role: 'assistant',
                content: stepResult.answer || '',
              })
              llmMessages.push({
                role: 'user',
                content: [
                  `【写后静态诊断门禁未通过（自愈第 ${selfHealAttempts}/${MAX_SELF_HEAL_ATTEMPTS} 轮）】`,
                  `校验命令：${diagResult.commandLabel}`,
                  `报错输出：\n${diagResult.errorOutput}`,
                  '请立即使用 edit_file 针对上述静态/语法报错执行最小化修复，无需重复长篇总结。',
                ].join('\n\n'),
              })
              continue
            }

            diagStep.summary = `${diagResult.summary}（已达 ${MAX_SELF_HEAL_ATTEMPTS} 轮自愈上限）`
            this.upsertToolStep(assistantMsg, diagStep)
          }

          finalStatus = 'done'
          break
        }

        // 追加助手工具调用帧至对话上下文
        llmMessages.push({
          role: 'assistant',
          content: stepResult.answer || '',
          tool_calls: stepResult.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.arguments },
          })),
        })

        const executeSingleToolCall = async (call: {
          id: string
          name: string
          arguments: string
        }): Promise<CodeCompletionMessage | null> => {
          if (abortController.signal.aborted) {
            finalStatus = 'stopped'
            return null
          }

          let parsedArgs: Record<string, unknown> = {}
          try {
            parsedArgs = call.arguments ? JSON.parse(call.arguments) : {}
          } catch {
            parsedArgs = { raw: call.arguments }
          }

          const tool = this.toolRegistry.getTool(call.name)
          const stepItem: LocalToolStep = {
            id: call.id,
            name: call.name,
            title: tool?.title || call.name,
            status: 'calling',
            args: parsedArgs,
            source: tool?.source || 'builtin',
            serverId: tool?.mcpMeta?.serverId,
            serverName: tool?.mcpMeta?.serverName,
            originalToolName: tool?.mcpMeta?.originalName,
            mcpReadOnlyHint: tool?.mcpMeta?.readOnlyHint,
          }
          this.upsertToolStep(assistantMsg, stepItem)

          if (!tool || (mode !== 'agent' && !tool.readonly)) {
            stepItem.status = 'rejected'
            stepItem.error = tool
              ? mode === 'plan'
                ? '当前处于只读架构规划 Plan 模式，已拦截写入或命令执行工具'
                : '当前处于只读 Ask 模式，已拦截写入或命令执行工具'
              : `未知工具: ${call.name}`
            this.upsertToolStep(assistantMsg, stepItem)
            return {
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: stepItem.error,
            }
          }

          const policy = this.permissionPolicy.evaluate(
            tool.name,
            parsedArgs,
            runState.policyOptions,
            {
              source: tool.source,
              mcpMeta: tool.mcpMeta,
            },
          )
          stepItem.riskLevel = policy.level
          stepItem.riskReason = policy.reason

          if (policy.decision === 'deny') {
            stepItem.status = 'rejected'
            stepItem.error = policy.reason
            this.upsertToolStep(assistantMsg, stepItem)
            return {
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: `安全策略已拒绝执行该工具：${policy.reason}`,
            }
          }

          if (policy.decision === 'ask') {
            const approvalId = `apr_${crypto.randomUUID().slice(0, 10)}`
            stepItem.status = 'pending_approval'
            stepItem.approvalId = approvalId
            runState.hasPendingApproval = true
            this.upsertToolStep(assistantMsg, stepItem)
            const approvalPromise = this.waitForApproval(
              approvalId,
              sessionId,
              abortController.signal,
            )
            this.emitEvent({
              kind: 'event',
              type: 'agent:approval-required',
              sessionId,
              messageId: assistantMsg.id,
              step: { ...stepItem },
            })

            const verdict = await approvalPromise
            runState.hasPendingApproval = false
            if (verdict.trustReadonlyCommands) {
              runState.policyOptions.trustReadonlyCommands = true
            }
            if (verdict.trustMcpServerId) {
              const current = runState.policyOptions.trustedMcpServerIds || []
              if (!current.includes(verdict.trustMcpServerId)) {
                runState.policyOptions.trustedMcpServerIds = [
                  ...current,
                  verdict.trustMcpServerId,
                ]
              }
            }
            if (verdict.decision !== 'approved') {
              stepItem.status = 'rejected'
              stepItem.error = '用户拒绝了本次工具执行授权'
              this.upsertToolStep(assistantMsg, stepItem)
              return {
                role: 'tool',
                tool_call_id: call.id,
                name: call.name,
                content:
                  '用户已拒绝本次工具调用，请勿重复尝试相同高危操作，改用其他方案或直接向用户说明。',
              }
            }
          }

          stepItem.status = 'executing'
          this.upsertToolStep(assistantMsg, stepItem)

          const startedAt = Date.now()
          try {
            const toolResult = await tool.execute(parsedArgs, {
              turnId,
              parentMode: mode,
              workspaceGuard,
              checkpointService: this.checkpointService,
              terminalManager: this.terminalManager,
              skillRegistry: this.skillRegistry,
              abortSignal: abortController.signal,
              onFileChanged: (diff: FileDiffRecord) => {
                this.emitEvent({
                  kind: 'event',
                  type: 'workspace:file-changed-by-agent',
                  diff,
                  sessionId,
                  workspaceRoot: executionRoot,
                })
              },
              delegateSubagent: this.subagentRunner
                ? async (input) =>
                    this.subagentRunner!.runSubagent({
                      input,
                      parentGuard: workspaceGuard,
                      provider: params.provider,
                      modelId: params.modelId,
                      abortSignal: abortController.signal,
                      onSnapshot: (subSnapshot) => {
                        stepItem.subagent = subSnapshot
                        stepItem.summary = `${subSnapshot.role} · 第 ${subSnapshot.currentStep}/${subSnapshot.maxSteps} 步`
                        this.upsertToolStep(assistantMsg, stepItem)
                        this.emitEvent({
                          kind: 'event',
                          type: 'agent:subagent-updated',
                          sessionId,
                          messageId: assistantMsg.id,
                          stepId: stepItem.id,
                          subagent: subSnapshot,
                        })
                      },
                    })
                : undefined,
            })

            stepItem.durationMs = Date.now() - startedAt
            stepItem.status = toolResult.ok ? 'success' : 'error'
            stepItem.summary = toolResult.summary
            stepItem.outputPreview = toolResult.content.slice(0, 1200)
            stepItem.changedFilePath = toolResult.changedFilePath
            stepItem.additions = toolResult.additions
            stepItem.deletions = toolResult.deletions
            if (toolResult.subagent) {
              stepItem.subagent = toolResult.subagent
            }
            if (toolResult.ok && toolResult.changedFilePath) {
              editRevision += 1
              editedRelativePaths.add(toolResult.changedFilePath)
            }
            if (!toolResult.ok) {
              stepItem.error = toolResult.summary
            }
            this.upsertToolStep(assistantMsg, stepItem)

            if (!toolResult.ok) {
              const sig = `${call.name}:${call.arguments}`
              if (sig === lastErrorSignature) {
                identicalErrorCount += 1
              } else {
                lastErrorSignature = sig
                identicalErrorCount = 1
              }
              if (identicalErrorCount >= MAX_IDENTICAL_ERROR_RETRIES) {
                throw new Error(
                  `工具 ${call.name} 连续 ${MAX_IDENTICAL_ERROR_RETRIES} 次相同参数执行失败，已自动熔断防止死循环`,
                )
              }
            } else {
              lastErrorSignature = ''
              identicalErrorCount = 0
            }

            return {
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: toolResult.content,
            }
          } catch (toolErr) {
            const errMsg =
              toolErr instanceof Error ? toolErr.message : String(toolErr)
            stepItem.durationMs = Date.now() - startedAt
            stepItem.status = 'error'
            stepItem.error = errMsg
            this.upsertToolStep(assistantMsg, stepItem)
            return {
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: `工具执行失败: ${errMsg}`,
            }
          }
        }

        // 同轮全为子代理委派且多于 1 项时启用受控并发扇出（上限 3），普通工具保持有序执行
        const allSubagentCalls =
          stepResult.toolCalls.length > 1 &&
          stepResult.toolCalls.every((c) => c.name === 'delegate_subagent')

        if (allSubagentCalls) {
          const orderedResults: Array<CodeCompletionMessage | null> = new Array(
            stepResult.toolCalls.length,
          ).fill(null)
          let cursor = 0
          const workerCount = Math.min(MAX_PARALLEL_SUBAGENTS, stepResult.toolCalls.length)
          await Promise.all(
            Array.from({ length: workerCount }, async () => {
              while (cursor < stepResult.toolCalls.length) {
                const idx = cursor
                cursor += 1
                orderedResults[idx] = await executeSingleToolCall(stepResult.toolCalls[idx])
              }
            }),
          )
          for (const msg of orderedResults) {
            if (msg) llmMessages.push(msg)
          }
        } else {
          for (const call of stepResult.toolCalls) {
            if (abortController.signal.aborted) {
              finalStatus = 'stopped'
              break
            }
            const toolMsg = await executeSingleToolCall(call)
            if (toolMsg) llmMessages.push(toolMsg)
          }
        }

        if (step === maxSteps) {
          finalStatus = 'max_steps_reached'
        }
      }
    } catch (error: unknown) {
      if (abortController.signal.aborted) {
        finalStatus = 'stopped'
      } else {
        finalStatus = 'error'
        finalError = error instanceof Error ? error.message : String(error)
      }
    } finally {
      this.activeRuns.delete(sessionId)
      if (this.activeWriteRoots.get(writeRootKey) === sessionId) {
        this.activeWriteRoots.delete(writeRootKey)
      }

      const totalUsage: CodeCompletionUsage | null =
        totalPromptTokens > 0 || totalCompletionTokens > 0
          ? {
              promptTokens: totalPromptTokens,
              completionTokens: totalCompletionTokens,
              totalTokens: totalPromptTokens + totalCompletionTokens,
            }
          : null

      assistantMsg.usage = totalUsage
      assistantMsg.status =
        finalStatus === 'max_steps_reached' ? 'done' : finalStatus
      assistantMsg.error = finalError
      if (assistantMsg.reasoningStatus === 'thinking') {
        assistantMsg.reasoningStatus =
          finalStatus === 'stopped' ? 'stopped' : 'done'
      }

      // Plan 模式正常结束时自动解析结构化实施蓝图供前端渲染一键批准交接卡
      let extractedPlan: ProposedExecutionPlan | null = null
      let cleanedPlanContent: string | undefined
      if (mode === 'plan' && finalStatus === 'done' && assistantMsg.content.trim()) {
        const extracted = extractProposedPlan(assistantMsg.content)
        if (extracted.plan) {
          extractedPlan = extracted.plan
          cleanedPlanContent = extracted.cleanedContent
          assistantMsg.proposedPlan = extractedPlan
          assistantMsg.content = cleanedPlanContent
          if (assistantMsg.segments?.length) {
            assistantMsg.segments = stripPlanBlockFromSegments(
              assistantMsg.segments,
              (raw) => extractProposedPlan(raw).cleanedContent,
            )
          }
        }
      }

      const normalizedPrompt = params.prompt.replace(/\s+/g, ' ').trim()
      const sessionTitle =
        existingSession?.title ||
        (normalizedPrompt.length > 36
          ? `${normalizedPrompt.slice(0, 36).trimEnd()}…`
          : normalizedPrompt) ||
        '新建编码任务'

      const sessionDetail: LocalSessionDetail = {
        id: sessionId,
        title: sessionTitle,
        workspaceRoot: sessionStorageRoot,
        updatedAt: Date.now(),
        messageCount: historyMessages.length,
        pinned: existingSession?.pinned,
        worktree: params.worktree ?? existingSession?.worktree,
        messages: historyMessages,
      }
      await this.sessionStore.saveSession(sessionDetail).catch(() => undefined)

      this.emitEvent({
        kind: 'event',
        type: 'agent:run-finished',
        sessionId,
        messageId: assistantMsg.id,
        status: finalStatus,
        error: finalError,
        usage: totalUsage,
        proposedPlan: extractedPlan,
        cleanedContent: cleanedPlanContent,
        segments: assistantMsg.segments,
      })
    }
  }

  private upsertToolStep(
    assistantMsg: LocalAgentMessage,
    step: LocalToolStep,
  ): void {
    const list = assistantMsg.toolSteps || []
    const idx = list.findIndex((item) => item.id === step.id)
    const cloned: LocalToolStep = { ...step }
    if (idx === -1) {
      list.push(cloned)
    } else {
      list[idx] = cloned
    }
    assistantMsg.toolSteps = list
    assistantMsg.segments = registerToolStepInSegments(
      assistantMsg.segments || [],
      cloned.id,
    )
    this.emitEvent({
      kind: 'event',
      type: 'agent:tool-step',
      sessionId: this.findSessionIdByMessage(assistantMsg.turnId),
      messageId: assistantMsg.id,
      step: cloned,
    })
  }

  private findSessionIdByMessage(turnId: string): string {
    for (const run of this.activeRuns.values()) {
      if (run.turnId === turnId) return run.sessionId
    }
    return ''
  }

  private waitForApproval(
    approvalId: string,
    sessionId: string,
    abortSignal: AbortSignal,
  ): Promise<{
    decision: 'approved' | 'rejected'
    trustReadonlyCommands?: boolean
    trustMcpServerId?: string
  }> {
    return new Promise((resolve) => {
      const onAbort = () => {
        this.pendingApprovals.delete(approvalId)
        resolve({ decision: 'rejected' })
      }
      abortSignal.addEventListener('abort', onAbort, { once: true })

      this.pendingApprovals.set(approvalId, {
        sessionId,
        resolve: (verdict) => {
          abortSignal.removeEventListener('abort', onAbort)
          resolve(verdict)
        },
      })
    })
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  }

  /**
   * 组装 @folder / @symbol / @diff / @terminal 多维引用上下文块
   */
  private async buildContextMentionsBlock(
    workspaceGuard: WorkspaceGuard,
    mentions?: ContextMentionPayload[],
  ): Promise<string> {
    if (!mentions || mentions.length === 0) return ''
    const blocks: string[] = []

    for (const item of mentions.slice(0, 8)) {
      if (item.kind === 'folder') {
        try {
          const { absolutePath, relativePath } = workspaceGuard.resolveSafePath(item.value)
          const entries = await fsp.readdir(absolutePath, { withFileTypes: true })
          const listing = entries
            .filter((e) => !['.git', 'node_modules', 'dist'].includes(e.name))
            .slice(0, 40)
            .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
            .join(', ')
          blocks.push(`[引用目录 @folder:${relativePath}]\n包含项：${listing || '(空目录)'}`)
        } catch {
          // 跳过非法或不存在的目录
        }
      } else if (item.kind === 'symbol') {
        const [relFile, lineRaw] = item.value.split(':')
        const lineNum = Number.parseInt(lineRaw || '1', 10) || 1
        try {
          const { absolutePath, relativePath } = workspaceGuard.resolveSafePath(relFile)
          const raw = await fsp.readFile(absolutePath, 'utf8')
          const lines = raw.split(/\r?\n/)
          const start = Math.max(0, lineNum - 4)
          const end = Math.min(lines.length, lineNum + 18)
          const snippet = lines
            .slice(start, end)
            .map((l, idx) => `${start + idx + 1}: ${l}`)
            .join('\n')
          blocks.push(`[引用符号 ${item.label} (${relativePath}:${lineNum})]\n${snippet}`)
        } catch {
          if (item.inlineContent) {
            blocks.push(`[引用符号 ${item.label}]\n${item.inlineContent.slice(0, 1200)}`)
          }
        }
      } else if (item.kind === 'diff') {
        const diffText = await new Promise<string>((resolve) => {
          execFile(
            'git',
            ['diff', '--stat', '--patch', 'HEAD'],
            { cwd: workspaceGuard.getRoot(), windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
            (err, stdout) => {
              if (err) {
                resolve(item.inlineContent || '')
                return
              }
              resolve(String(stdout || '').trim() || item.inlineContent || '')
            },
          )
        })
        if (diffText) {
          blocks.push(`[引用未提交 Diff (@diff)]\n${diffText.slice(0, 8000)}`)
        }
      } else if (item.kind === 'terminal' && item.inlineContent?.trim()) {
        blocks.push(
          `[引用最近终端输出 (@terminal)]\n${item.inlineContent.trim().slice(-6000)}`,
        )
      } else if (item.kind === 'mcp-resource') {
        if (item.inlineContent?.trim()) {
          blocks.push(
            `[引用 MCP 资源 ${item.label}]\n${item.inlineContent.trim().slice(0, 16000)}`,
          )
        } else if (this.readMcpResource) {
          const sepIdx = item.value.indexOf('::')
          if (sepIdx > 0) {
            const serverId = item.value.slice(0, sepIdx)
            const uri = item.value.slice(sepIdx + 2)
            try {
              const res = await this.readMcpResource(serverId, uri)
              const body = res.items
                .map((chunk) =>
                  typeof chunk.text === 'string'
                    ? chunk.text
                    : `[二进制资源 ${chunk.mimeType || 'binary'}, ${chunk.byteLength || 0} bytes]`,
                )
                .join('\n\n')
                .trim()
              if (body) {
                blocks.push(
                  `[引用 MCP 资源 ${item.label} (${res.serverName} · ${res.uri})]\n${body.slice(0, 16000)}`,
                )
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err)
              blocks.push(`[引用 MCP 资源失败 ${item.label}]: ${msg}`)
            }
          }
        }
      } else if (item.kind === 'file') {
        blocks.push(`[引用工作区文件]: ${path.posix.normalize(item.value.replace(/\\/g, '/'))}`)
      }
    }

    return blocks.join('\n\n')
  }

  /**
   * 当用户通过句首或句中 /<skill-name> 显式触发工程技能时，首轮直接执行 Stage 2 正文注入
   */
  private async buildActivatedSkillsBlock(
    prompt: string,
    explicitNames?: string[],
  ): Promise<string> {
    if (!this.skillRegistry || !this.skillRegistry.hasSkills()) return ''

    const catalogNames = new Set(
      this.skillRegistry.getCatalogSnapshot().skills.map((s) => s.name),
    )
    const requested = new Set<string>(
      (explicitNames || []).map((name) => name.trim().toLowerCase()).filter(Boolean),
    )

    // 支持句首与句中多处 /<skill-name> 提及（如「深度分析代码并阅读 /read-aichat 恢复上下文」）
    const slashTokenRe =
      /(?:^|\s)\/([a-z0-9][a-z0-9_-]{0,63})(?=$|[\s,，。；;!?！？)）])/gi
    let match: RegExpExecArray | null
    while ((match = slashTokenRe.exec(prompt)) !== null) {
      const candidate = match[1].toLowerCase()
      if (catalogNames.has(candidate)) {
        requested.add(candidate)
      }
    }

    if (requested.size === 0) return ''

    const blocks: string[] = []
    for (const skillName of Array.from(requested).slice(0, 3)) {
      if (!catalogNames.has(skillName)) continue
      const detail = await this.skillRegistry.loadSkillDetail(skillName)
      const resourceHint =
        detail.resourceFiles.length > 0
          ? `\n[附属参考文件（可按需用 load_skill 读取）]: ${detail.resourceFiles.join(', ')}`
          : ''
      blocks.push(
        `[已显式激活工程技能: /${detail.summary.name} (${detail.summary.relativePath})]\n${detail.body}${resourceHint}`,
      )
    }
    return blocks.join('\n\n')
  }
}
