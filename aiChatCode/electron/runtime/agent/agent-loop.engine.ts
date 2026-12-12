import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  CodeCompletionMessage,
  CodeCompletionUsage,
} from '@erj/shared'
import type {
  AgentExecutionMode,
  ContextMentionPayload,
  FileDiffRecord,
  LocalAgentMessage,
  LocalSessionDetail,
  LocalToolStep,
  ProposedExecutionPlan,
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
import { DiagnosticsGateService } from './diagnostics-gate.service'
import { extractProposedPlan } from './plan-extractor'
import { buildCodingSystemPrompt } from './system-prompt.builder'

const DEFAULT_MAX_STEPS = 20
const MAX_IDENTICAL_ERROR_RETRIES = 3
const MAX_SELF_HEAL_ATTEMPTS = 2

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
  contextMentions?: ContextMentionPayload[]
  approvedPlan?: ProposedExecutionPlan
  enablePostEditDiagnostics?: boolean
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
  ) {
    this.diagnosticsGate = diagnosticsGate ?? new DiagnosticsGateService()
  }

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
    const richContextBlock = await this.buildContextMentionsBlock(
      workspaceGuard,
      params.contextMentions,
    )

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

    const systemPrompt = await buildCodingSystemPrompt({
      workspaceRoot,
      mode,
      approvedPlan: params.approvedPlan,
    })

    const llmMessages: CodeCompletionMessage[] = [
      { role: 'system', content: systemPrompt },
      ...historyMessages.slice(0, -1).map((m, idx, arr) => ({
        role: m.role,
        content:
          idx === arr.length - 1 && richContextBlock
            ? `${m.content}\n\n${richContextBlock}`
            : m.content,
      })),
    ]

    const tools = this.toolRegistry.getToolDefinitions(mode)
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
              workspaceRoot,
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
            if (toolResult.ok && toolResult.changedFilePath) {
              editRevision += 1
              editedRelativePaths.add(toolResult.changedFilePath)
            }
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
        }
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
        proposedPlan: extractedPlan,
        cleanedContent: cleanedPlanContent,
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
      } else if (item.kind === 'file') {
        blocks.push(`[引用工作区文件]: ${path.posix.normalize(item.value.replace(/\\/g, '/'))}`)
      }
    }

    return blocks.join('\n\n')
  }
}
