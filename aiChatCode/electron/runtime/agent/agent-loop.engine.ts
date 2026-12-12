import crypto from 'node:crypto'
import type {
  CodeCompletionMessage,
  CodeCompletionUsage,
} from '@erj/shared'
import type {
  AgentExecutionMode,
  FileDiffRecord,
  LocalAgentMessage,
  LocalSessionDetail,
  LocalToolStep,
  RuntimeEvent,
} from '../../ipc/protocol'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider } from '../llm/provider.interface'
import type { SessionStoreService } from '../persistence/session-store.service'
import {
  PermissionPolicyEngine,
  type PolicyOptions,
} from '../security/permission-policy'
import type { WorkspaceGuard } from '../security/workspace-guard'
import type { TerminalManagerService } from '../terminal/terminal-manager.service'
import type { ToolRegistryService } from '../tools/tool-registry.service'
import { compactConversationMessages } from './context-compactor'
import { buildCodingSystemPrompt } from './system-prompt.builder'

const DEFAULT_MAX_STEPS = 20
const MAX_IDENTICAL_ERROR_RETRIES = 3

interface PendingApprovalEntry {
  resolve: (decision: {
    decision: 'approved' | 'rejected'
    trustReadonlyCommands?: boolean
  }) => void
  sessionId: string
}

interface ActiveRunState {
  sessionId: string
  turnId: string
  abortController: AbortController
  steerQueue: string[]
  policyOptions: PolicyOptions
}

export interface AgentRunParams {
  sessionId: string
  prompt: string
  modelId: string
  mode: AgentExecutionMode
  provider: ILlmProvider
  workspaceGuard: WorkspaceGuard
  mentionedFiles?: string[]
  requireEditApproval?: boolean
  trustReadonlyCommands?: boolean
  maxSteps?: number
}

/**
 * 本地多步编码 ReAct 引擎
 * - 负责多轮 LLM 推理、本地工具调度、三级权限审批挂起、Steer 实时干预与防死循环熔断
 */
export class AgentLoopEngine {
  private readonly activeRuns = new Map<string, ActiveRunState>()
  private readonly pendingApprovals = new Map<string, PendingApprovalEntry>()
  private readonly permissionPolicy = new PermissionPolicyEngine()

  constructor(
    private readonly toolRegistry: ToolRegistryService,
    private readonly checkpointService: CheckpointService,
    private readonly terminalManager: TerminalManagerService,
    private readonly sessionStore: SessionStoreService,
    private readonly emitEvent: (event: RuntimeEvent) => void,
  ) {}

  isRunning(sessionId: string): boolean {
    return this.activeRuns.has(sessionId)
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
  ): boolean {
    const pending = this.pendingApprovals.get(approvalId)
    if (!pending) return false
    this.pendingApprovals.delete(approvalId)
    pending.resolve({ decision, trustReadonlyCommands })
    return true
  }

  /**
   * 执行单次用户指令对应的完整 ReAct 闭环
   */
  async executeRun(params: AgentRunParams): Promise<void> {
    const { sessionId, workspaceGuard, mode } = params
    if (this.activeRuns.has(sessionId)) {
      throw new Error('该任务会话已有运行中的 Agent，请等待完成或先停止')
    }

    const turnId = `turn_${crypto.randomUUID().slice(0, 12)}`
    const runUuidCompact = crypto.randomUUID().replace(/-/g, '').slice(0, 24)
    const abortController = new AbortController()
    const runState: ActiveRunState = {
      sessionId,
      turnId,
      abortController,
      steerQueue: [],
      policyOptions: {
        requireEditApproval: params.requireEditApproval,
        trustReadonlyCommands: params.trustReadonlyCommands,
      },
    }
    this.activeRuns.set(sessionId, runState)

    const workspaceRoot = workspaceGuard.getRoot()
    const existingSession = await this.sessionStore.loadSession(
      workspaceRoot,
      sessionId,
    )
    const historyMessages: LocalAgentMessage[] = existingSession?.messages
      ? [...existingSession.messages]
      : []

    const mentionedBlock =
      params.mentionedFiles && params.mentionedFiles.length > 0
        ? `\n\n[用户引用的工作区文件]: ${params.mentionedFiles.join(', ')}`
        : ''

    const userMsg: LocalAgentMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      turnId,
      role: 'user',
      content: `${params.prompt.trim()}${mentionedBlock}`,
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

    const systemPrompt = await buildCodingSystemPrompt({
      workspaceRoot,
      mode,
    })

    const llmMessages: CodeCompletionMessage[] = [
      { role: 'system', content: systemPrompt },
      ...historyMessages.slice(0, -1).map((m) => ({
        role: m.role,
        content: m.content,
      })),
    ]

    const tools = this.toolRegistry.getToolDefinitions(mode)
    const maxSteps = Math.max(1, params.maxSteps ?? DEFAULT_MAX_STEPS)
    let totalPromptTokens = 0
    let totalCompletionTokens = 0
    let lastErrorSignature = ''
    let identicalErrorCount = 0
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

        this.emitEvent({
          kind: 'event',
          type: 'agent:step-started',
          sessionId,
          turnId,
          stepIndex: step,
        })

        const compacted = compactConversationMessages(llmMessages)
        // 严格遵守 chat_credit_charges.clientRequestId <= 64 字符约束
        const clientRequestId = `cg_${runUuidCompact}_s${step}`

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
              assistantMsg.reasoning = `${assistantMsg.reasoning || ''}${delta}`
              assistantMsg.reasoningStatus = 'thinking'
              this.emitEvent({
                kind: 'event',
                type: 'agent:reasoning-delta',
                sessionId,
                messageId: assistantMsg.id,
                delta,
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
              assistantMsg.content += delta
              this.emitEvent({
                kind: 'event',
                type: 'agent:answer-delta',
                sessionId,
                messageId: assistantMsg.id,
                delta,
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

        // 无工具调用表示本轮已收敛完成
        if (stepResult.toolCalls.length === 0) {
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

        // 逐项执行本地工具并完成权限审批与 Checkpoint 追踪
        for (const call of stepResult.toolCalls) {
          if (abortController.signal.aborted) {
            finalStatus = 'stopped'
            break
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
            llmMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: stepItem.error,
            })
            continue
          }

          const policy = this.permissionPolicy.evaluate(
            tool.name,
            parsedArgs,
            runState.policyOptions,
          )
          stepItem.riskLevel = policy.level
          stepItem.riskReason = policy.reason

          if (policy.decision === 'deny') {
            stepItem.status = 'rejected'
            stepItem.error = policy.reason
            this.upsertToolStep(assistantMsg, stepItem)
            llmMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: `安全策略已拒绝执行该工具：${policy.reason}`,
            })
            continue
          }

          if (policy.decision === 'ask') {
            const approvalId = `apr_${crypto.randomUUID().slice(0, 10)}`
            stepItem.status = 'pending_approval'
            stepItem.approvalId = approvalId
            this.upsertToolStep(assistantMsg, stepItem)
            // 先注册 pendingApproval 监听再推送事件，避免同步回调竞态丢失裁决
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
            if (verdict.trustReadonlyCommands) {
              runState.policyOptions.trustReadonlyCommands = true
            }
            if (verdict.decision !== 'approved') {
              stepItem.status = 'rejected'
              stepItem.error = '用户拒绝了本次工具执行授权'
              this.upsertToolStep(assistantMsg, stepItem)
              llmMessages.push({
                role: 'tool',
                tool_call_id: call.id,
                name: call.name,
                content: '用户已拒绝本次工具调用，请勿重复尝试相同高危操作，改用其他方案或直接向用户说明。',
              })
              continue
            }
          }

          stepItem.status = 'executing'
          this.upsertToolStep(assistantMsg, stepItem)

          const startedAt = Date.now()
          try {
            const toolResult = await tool.execute(parsedArgs, {
              turnId,
              workspaceGuard,
              checkpointService: this.checkpointService,
              terminalManager: this.terminalManager,
              abortSignal: abortController.signal,
              onFileChanged: (diff: FileDiffRecord) => {
                this.emitEvent({
                  kind: 'event',
                  type: 'workspace:file-changed-by-agent',
                  diff,
                })
              },
            })

            stepItem.durationMs = Date.now() - startedAt
            stepItem.status = toolResult.ok ? 'success' : 'error'
            stepItem.summary = toolResult.summary
            stepItem.outputPreview = toolResult.content.slice(0, 1200)
            stepItem.changedFilePath = toolResult.changedFilePath
            stepItem.additions = toolResult.additions
            stepItem.deletions = toolResult.deletions
            if (!toolResult.ok) {
              stepItem.error = toolResult.summary
            }
            this.upsertToolStep(assistantMsg, stepItem)

            llmMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: toolResult.content,
            })

            // 连续相同参数报错熔断保护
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
          } catch (toolErr) {
            const errMsg =
              toolErr instanceof Error ? toolErr.message : String(toolErr)
            stepItem.durationMs = Date.now() - startedAt
            stepItem.status = 'error'
            stepItem.error = errMsg
            this.upsertToolStep(assistantMsg, stepItem)
            llmMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: `工具执行失败: ${errMsg}`,
            })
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

      const sessionTitle =
        existingSession?.title ||
        params.prompt.trim().slice(0, 36) ||
        '新建编码任务'

      const sessionDetail: LocalSessionDetail = {
        id: sessionId,
        title: sessionTitle,
        workspaceRoot,
        updatedAt: Date.now(),
        messageCount: historyMessages.length,
        pinned: existingSession?.pinned,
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
}
