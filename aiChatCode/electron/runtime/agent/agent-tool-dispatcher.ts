import crypto from 'node:crypto'
import type { CodeCompletionMessage } from '@erj/shared'
import type {
  AgentExecutionMode,
  FileDiffRecord,
  LocalAgentMessage,
  LocalGeneratedArtifact,
  LocalToolStep,
  PluginPrefsState,
  RuntimeEvent,
  TelemetryEventRecord,
  WorkspaceCloudPrefs,
} from '../../ipc/protocol'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { CloudSyncClient } from '../cloud/cloud-sync.client'
import type {
  HookBatchOutcome,
  HookRunContext,
  HookSingleExecutionOutcome,
} from '../hooks/hook-runner.service'
import type { ILlmProvider } from '../llm/provider.interface'
import { normalizePosixPath } from '../rules/glob-matcher'
import type { RuleRegistryService } from '../rules/rule-registry.service'
import type { PermissionPolicyEngine, PolicyOptions } from '../security/permission-policy'
import type { WorkspaceGuard } from '../security/workspace-guard'
import type { SkillRegistryService } from '../skills/skill-registry.service'
import type { RemoteWorkspaceDelegate } from '../ssh/remote-workspace.adapter'
import type { TerminalManagerService } from '../terminal/terminal-manager.service'
import type {
  ILocalFileAttachmentService,
  IMcpToolDiscoveryService,
} from '../tools/tool.interface'
import type { ToolRegistryService } from '../tools/tool-registry.service'
import type { ContextMentionsResolution } from './agent-context-assembler'
import {
  formatToolOutputWithHeadTail,
  TOOL_OUTPUT_SPILL_THRESHOLD_CHARS,
} from './context-compactor'
import type { SubagentRunnerService } from './subagent-runner.service'

const MAX_IDENTICAL_ERROR_RETRIES = 3
const MAX_PARALLEL_SUBAGENTS = 3
/** 连续只读且免审批工具调用受控并发扇出上限 */
const MAX_PARALLEL_READONLY_TOOLS = 6

export interface ToolCallDescriptor {
  id: string
  name: string
  arguments: string
}

export interface ToolLoopTrackers {
  lastErrorSignature: string
  identicalErrorCount: number
  editRevision: number
  editedRelativePaths: Set<string>
  injectedRuleIds: Set<string>
}

export interface ApprovalVerdict {
  decision: 'approved' | 'rejected'
  trustReadonlyCommands?: boolean
  trustMcpServerId?: string
}

export interface ToolBatchDispatchContext {
  sessionId: string
  turnId: string
  mode: AgentExecutionMode
  hasWorkspace: boolean
  executionRoot: string
  modelId: string
  provider: ILlmProvider
  accountScope?: string
  telemetrySessionTitle: string
  telemetryWorkspaceRoot: string
  telemetryProjectName: string
  abortSignal: AbortSignal
  policyOptions: PolicyOptions
  setPendingApproval: (pending: boolean) => void
  assistantMsg: LocalAgentMessage
  toolRegistry: ToolRegistryService
  permissionPolicy: PermissionPolicyEngine
  checkpointService: CheckpointService
  terminalManager: TerminalManagerService
  skillRegistry?: SkillRegistryService
  ruleRegistry?: RuleRegistryService
  cloudSyncClient?: CloudSyncClient
  subagentRunner?: SubagentRunnerService
  workspaceGuard?: WorkspaceGuard
  remoteWorkspace?: RemoteWorkspaceDelegate
  fileAttachmentService: ILocalFileAttachmentService
  mcpDiscoveryService?: IMcpToolDiscoveryService
  spillToolOutput?: (
    toolCallId: string,
    toolName: string,
    content: string,
  ) => Promise<{ spillFileName: string; totalLines: number } | null>
  cloudPrefs?: WorkspaceCloudPrefs
  pluginPrefs?: PluginPrefsState
  mentionResolution: ContextMentionsResolution
  workspaceKey?: string
  uuidSessionId?: string
  trackers: ToolLoopTrackers
  runHooks: (ctx: HookRunContext) => Promise<HookBatchOutcome | null>
  emitEvent: (event: RuntimeEvent) => void
  emitHookStepIfNeeded: (assistantMsg: LocalAgentMessage, outcome: HookSingleExecutionOutcome) => void
  upsertToolStep: (assistantMsg: LocalAgentMessage, step: LocalToolStep) => void
  waitForApproval: (
    approvalId: string,
    sessionId: string,
    abortSignal: AbortSignal,
  ) => Promise<ApprovalVerdict>
  onTelemetryEvent?: (record: TelemetryEventRecord) => void
}

async function executeSingleToolCall(
  call: ToolCallDescriptor,
  ctx: ToolBatchDispatchContext,
): Promise<{ message: CodeCompletionMessage | null; aborted: boolean }> {
  const {
    sessionId,
    turnId,
    mode,
    hasWorkspace,
    executionRoot,
    abortSignal,
    policyOptions,
    assistantMsg,
    toolRegistry,
    permissionPolicy,
    workspaceGuard,
    remoteWorkspace,
    trackers,
  } = ctx

  if (abortSignal.aborted) {
    return { message: null, aborted: true }
  }

  let parsedArgs: Record<string, unknown> = {}
  try {
    parsedArgs = call.arguments ? JSON.parse(call.arguments) : {}
  } catch {
    parsedArgs = { raw: call.arguments }
  }

  const tool = toolRegistry.getTool(call.name)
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
  ctx.upsertToolStep(assistantMsg, stepItem)

  if (!tool || (mode !== 'agent' && !tool.readonly)) {
    stepItem.status = 'rejected'
    stepItem.error = tool
      ? mode === 'plan'
        ? '当前处于只读架构规划 Plan 模式，已拦截写入或命令执行工具'
        : '当前处于只读 Ask 模式，已拦截写入或命令执行工具'
      : `未知工具: ${call.name}`
    ctx.upsertToolStep(assistantMsg, stepItem)
    return {
      aborted: false,
      message: {
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: stepItem.error,
      },
    }
  }

  if (!hasWorkspace && toolRegistry.requiresWorkspace(tool)) {
    stepItem.status = 'rejected'
    stepItem.error = '当前会话未关联本地项目工作区，暂不支持调用本地文件或工作区命令工具'
    ctx.upsertToolStep(assistantMsg, stepItem)
    return {
      aborted: false,
      message: {
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: stepItem.error,
      },
    }
  }

  const policy = permissionPolicy.evaluate(tool.name, parsedArgs, policyOptions, {
    source: tool.source,
    mcpMeta: tool.mcpMeta,
  })
  stepItem.riskLevel = policy.level
  stepItem.riskReason = policy.reason

  if (policy.decision === 'deny') {
    stepItem.status = 'rejected'
    stepItem.error = policy.reason
    ctx.upsertToolStep(assistantMsg, stepItem)
    return {
      aborted: false,
      message: {
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: `安全策略已拒绝执行该工具：${policy.reason}`,
      },
    }
  }

  const rawTargetPath =
    typeof parsedArgs.path === 'string'
      ? parsedArgs.path
      : typeof parsedArgs.filePath === 'string'
        ? parsedArgs.filePath
        : ''
  const normalizedTargetPath = rawTargetPath ? normalizePosixPath(rawTargetPath) : undefined

  // PreToolUse 生命周期 Hook：位于不可绕过黑名单之后、HITL 审批与工具执行之前
  const preOutcome = await ctx.runHooks({
    event: 'PreToolUse',
    sessionId,
    workspaceRoot: executionRoot || undefined,
    hasWorkspace,
    toolName: tool.name,
    targetPath: normalizedTargetPath,
    toolArgs: parsedArgs,
    abortSignal,
  })
  if (preOutcome) {
    for (const single of preOutcome.outcomes) {
      ctx.emitHookStepIfNeeded(assistantMsg, single)
    }
    if (preOutcome.blocked) {
      const blockReason =
        preOutcome.blockedBy?.reason ||
        `生命周期 Hook (${preOutcome.blockedBy?.hook.name || 'PreToolUse'}) 已阻断本次工具调用`
      stepItem.status = 'rejected'
      stepItem.error = blockReason
      ctx.upsertToolStep(assistantMsg, stepItem)
      return {
        aborted: false,
        message: {
          role: 'tool',
          tool_call_id: call.id,
          name: call.name,
          content: `生命周期 Hook 已阻断该工具执行：${blockReason}`,
        },
      }
    }
  }

  if (policy.decision === 'ask') {
    const approvalId = `apr_${crypto.randomUUID().slice(0, 10)}`
    stepItem.status = 'pending_approval'
    stepItem.approvalId = approvalId
    ctx.setPendingApproval(true)
    ctx.upsertToolStep(assistantMsg, stepItem)
    const approvalPromise = ctx.waitForApproval(approvalId, sessionId, abortSignal)
    ctx.emitEvent({
      kind: 'event',
      type: 'agent:approval-required',
      sessionId,
      messageId: assistantMsg.id,
      step: { ...stepItem },
    })

    const verdict = await approvalPromise
    ctx.setPendingApproval(false)
    if (verdict.trustReadonlyCommands) {
      policyOptions.trustReadonlyCommands = true
    }
    if (verdict.trustMcpServerId) {
      const current = policyOptions.trustedMcpServerIds || []
      if (!current.includes(verdict.trustMcpServerId)) {
        policyOptions.trustedMcpServerIds = [...current, verdict.trustMcpServerId]
      }
    }
    if (verdict.decision !== 'approved') {
      stepItem.status = 'rejected'
      stepItem.error = '用户拒绝了本次工具执行授权'
      ctx.upsertToolStep(assistantMsg, stepItem)
      return {
        aborted: false,
        message: {
          role: 'tool',
          tool_call_id: call.id,
          name: call.name,
          content:
            '用户已拒绝本次工具调用，请勿重复尝试相同高危操作，改用其他方案或直接向用户说明。',
        },
      }
    }
  }

  stepItem.status = 'executing'
  ctx.upsertToolStep(assistantMsg, stepItem)

  const startedAt = Date.now()
  let pendingOutputDelta = ''
  let pendingOutputBgTaskId: string | undefined
  let outputFlushTimer: ReturnType<typeof setTimeout> | null = null
  const flushCommandOutputDelta = () => {
    if (outputFlushTimer) {
      clearTimeout(outputFlushTimer)
      outputFlushTimer = null
    }
    if (!pendingOutputDelta) return
    const chunk = pendingOutputDelta
    const bgId = pendingOutputBgTaskId
    pendingOutputDelta = ''
    const nextPreview = `${stepItem.outputPreview || ''}${chunk}`
    stepItem.outputPreview =
      nextPreview.length > 4_000 ? nextPreview.slice(-4_000) : nextPreview
    if (bgId) stepItem.backgroundTaskId = bgId
    ctx.emitEvent({
      kind: 'event',
      type: 'agent:tool-output-delta',
      sessionId,
      messageId: assistantMsg.id,
      stepId: stepItem.id,
      chunk,
      ...(bgId ? { backgroundTaskId: bgId } : {}),
    })
  }
  const scheduleCommandOutputDelta = (chunk: string, backgroundTaskId?: string) => {
    if (!chunk) return
    pendingOutputDelta += chunk
    if (backgroundTaskId) pendingOutputBgTaskId = backgroundTaskId
    if (pendingOutputDelta.length >= 512) {
      flushCommandOutputDelta()
      return
    }
    if (!outputFlushTimer) {
      outputFlushTimer = setTimeout(flushCommandOutputDelta, 120)
    }
  }

  try {
    const shouldRunRemotely =
      Boolean(remoteWorkspace) &&
      (!tool.source || tool.source === 'builtin') &&
      tool.name !== 'load_skill' &&
      tool.name !== 'discover_mcp_tools' &&
      tool.name !== 'delegate_subagent' &&
      tool.name !== 'read_attachment_file' &&
      tool.name !== 'export_file_artifact'

    const toolResult = shouldRunRemotely
      ? await (async () => {
          const remoteRes = await remoteWorkspace!.executeTool({
            toolName: tool.name,
            args: parsedArgs,
            turnId,
            parentMode: mode,
            abortSignal,
          })
          for (const diff of remoteRes.diffs) {
            ctx.emitEvent({
              kind: 'event',
              type: 'workspace:file-changed-by-agent',
              diff,
              sessionId,
              workspaceRoot: executionRoot,
            })
          }
          return remoteRes.result
        })()
      : await tool.execute(parsedArgs, {
          turnId,
          parentMode: mode,
          workspaceGuard,
          checkpointService: ctx.checkpointService,
          terminalManager: ctx.terminalManager,
          backgroundTaskManager: ctx.terminalManager.backgroundTasks,
          skillRegistry: ctx.skillRegistry,
          cloudSyncClient: ctx.cloudSyncClient,
          fileAttachmentService: ctx.fileAttachmentService,
          mcpDiscoveryService: ctx.mcpDiscoveryService,
          boundKnowledgeBaseIds: ctx.cloudPrefs?.boundKnowledgeBaseIds,
          explicitMentionKbIds: ctx.mentionResolution.mentionKbIds,
          explicitMentionDocIds: ctx.mentionResolution.mentionDocIds,
          workspaceKey: ctx.workspaceKey,
          includeGlobalChatMemory: ctx.cloudPrefs?.includeGlobalChatMemory,
          sessionId: ctx.uuidSessionId,
          runtimeSessionId: sessionId,
          toolCallId: stepItem.id,
          pptStyle: ctx.pluginPrefs?.pptStyle,
          abortSignal,
          onCommandOutput: scheduleCommandOutputDelta,
          onPresentationGenerated: (presentation) => {
            ctx.emitEvent({
              kind: 'event',
              type: 'ppt:generated',
              presentation,
              sessionId,
            })
          },
          onArtifactCreated: (artifact: LocalGeneratedArtifact) => {
            assistantMsg.artifacts = [...(assistantMsg.artifacts || []), artifact]
            ctx.emitEvent({
              kind: 'event',
              type: 'agent:artifact-created',
              sessionId,
              messageId: assistantMsg.id,
              artifact,
            })
          },
          onFileChanged: (diff: FileDiffRecord) => {
            ctx.emitEvent({
              kind: 'event',
              type: 'workspace:file-changed-by-agent',
              diff,
              sessionId,
              workspaceRoot: executionRoot,
            })
          },
          delegateSubagent:
            ctx.subagentRunner && (workspaceGuard || remoteWorkspace)
              ? async (input) =>
                  ctx.subagentRunner!.runSubagent({
                    input,
                    parentGuard: workspaceGuard,
                    remoteWorkspace,
                    provider: ctx.provider,
                    modelId: ctx.modelId,
                    abortSignal,
                    accountScope: ctx.accountScope,
                    sessionId,
                    sessionTitle: ctx.telemetrySessionTitle,
                    workspaceRoot: ctx.telemetryWorkspaceRoot,
                    projectName: ctx.telemetryProjectName,
                    parentTurnId: turnId,
                    onCreditsUpdated: (creditsSnapshot, charge) => {
                      ctx.emitEvent({
                        kind: 'event',
                        type: 'agent:credits-updated',
                        creditsSnapshot,
                        charge,
                      })
                    },
                    onTelemetryEvent: ctx.onTelemetryEvent,
                    onSnapshot: (subSnapshot) => {
                      stepItem.subagent = subSnapshot
                      stepItem.summary = `${subSnapshot.role} · 第 ${subSnapshot.currentStep}/${subSnapshot.maxSteps} 步`
                      ctx.upsertToolStep(assistantMsg, stepItem)
                      ctx.emitEvent({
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

    flushCommandOutputDelta()
    stepItem.durationMs = Date.now() - startedAt
    stepItem.status = toolResult.ok ? 'success' : 'error'
    stepItem.summary = toolResult.summary
    stepItem.outputPreview = toolResult.content.slice(0, 1200)
    stepItem.changedFilePath = toolResult.changedFilePath
    stepItem.additions = toolResult.additions
    stepItem.deletions = toolResult.deletions
    if (toolResult.backgroundTaskId) {
      stepItem.backgroundTaskId = toolResult.backgroundTaskId
    }
    if (toolResult.backgroundTaskRunning !== undefined) {
      stepItem.backgroundTaskRunning = toolResult.backgroundTaskRunning
    }
    if (toolResult.subagent) {
      stepItem.subagent = toolResult.subagent
    }
    if (toolResult.cloudCitations) {
      stepItem.cloudCitations = toolResult.cloudCitations
    }
    if (toolResult.ok && toolResult.changedFilePath) {
      trackers.editRevision += 1
      trackers.editedRelativePaths.add(toolResult.changedFilePath)
    }
    if (!toolResult.ok) {
      stepItem.error = toolResult.summary
    }
    ctx.upsertToolStep(assistantMsg, stepItem)

    if (!toolResult.ok) {
      const sig = `${call.name}:${call.arguments}`
      if (sig === trackers.lastErrorSignature) {
        trackers.identicalErrorCount += 1
      } else {
        trackers.lastErrorSignature = sig
        trackers.identicalErrorCount = 1
      }
      if (trackers.identicalErrorCount >= MAX_IDENTICAL_ERROR_RETRIES) {
        throw new Error(
          `工具 ${call.name} 连续 ${MAX_IDENTICAL_ERROR_RETRIES} 次相同参数执行失败，已自动熔断防止死循环`,
        )
      }
    } else {
      trackers.lastErrorSignature = ''
      trackers.identicalErrorCount = 0
    }

    let enrichedToolContent = toolResult.content

    // 多步运行中动态按触及路径增量激活新命中的 Glob 作用域规则
    if (ctx.ruleRegistry) {
      const touchedPaths = [normalizedTargetPath, toolResult.changedFilePath].filter(
        (p): p is string => Boolean(p),
      )
      if (touchedPaths.length > 0) {
        const newlyMatchedRules = ctx.ruleRegistry.resolveRulesForContext({
          hasWorkspace,
          targetPaths: touchedPaths,
          alreadyInjectedIds: trackers.injectedRuleIds,
          includeAlwaysOn: false,
        })
        if (newlyMatchedRules.length > 0) {
          for (const rule of newlyMatchedRules) {
            trackers.injectedRuleIds.add(rule.id)
          }
          const dynamicRulesBlock = newlyMatchedRules
            .map(
              (rule) =>
                `[动态激活作用域规则 · ${rule.title} (${rule.relativePath})]\n${rule.body}`,
            )
            .join('\n\n')
          enrichedToolContent = `${enrichedToolContent}\n\n${dynamicRulesBlock}`
        }
      }
    }

    // PostToolUse 生命周期 Hook
    const postOutcome = await ctx.runHooks({
      event: 'PostToolUse',
      sessionId,
      workspaceRoot: executionRoot || undefined,
      hasWorkspace,
      toolName: tool.name,
      targetPath: toolResult.changedFilePath || normalizedTargetPath,
      toolArgs: parsedArgs,
      toolResult: {
        ok: toolResult.ok,
        summary: toolResult.summary,
        changedFilePath: toolResult.changedFilePath,
      },
      abortSignal,
    })
    if (postOutcome) {
      for (const single of postOutcome.outcomes) {
        ctx.emitHookStepIfNeeded(assistantMsg, single)
      }
      if (postOutcome.feedbackMessages.length > 0) {
        enrichedToolContent = `${enrichedToolContent}\n\n[PostToolUse Hook 反馈]\n${postOutcome.feedbackMessages.join('\n')}`
      }
    }

    // 超长工具输出在入队前一次性溢写至会话隔离目录并按头尾保真裁剪，既保住末尾错误栈又避免后续破坏前缀缓存
    if (enrichedToolContent.length > TOOL_OUTPUT_SPILL_THRESHOLD_CHARS) {
      let spillInfo: { spillFileName: string; totalLines: number } | null = null
      if (ctx.spillToolOutput) {
        try {
          spillInfo = await ctx.spillToolOutput(call.id, tool.name, enrichedToolContent)
        } catch {
          spillInfo = null
        }
      }
      enrichedToolContent = formatToolOutputWithHeadTail(enrichedToolContent, {
        spillFileName: spillInfo?.spillFileName,
        totalLines: spillInfo?.totalLines,
      }).content
    }

    return {
      aborted: false,
      message: {
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: enrichedToolContent,
      },
    }
  } catch (toolErr) {
    flushCommandOutputDelta()
    const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr)
    stepItem.durationMs = Date.now() - startedAt
    stepItem.status = 'error'
    stepItem.error = errMsg
    ctx.upsertToolStep(assistantMsg, stepItem)
    return {
      aborted: false,
      message: {
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: `工具执行失败: ${errMsg}`,
      },
    }
  }
}

/**
 * 预判单条工具调用是否满足「纯只读、免人工审批、无写副作用」并发执行条件
 */
function canRunInReadonlyParallelBatch(
  call: ToolCallDescriptor,
  ctx: ToolBatchDispatchContext,
): boolean {
  const tool = ctx.toolRegistry.getTool(call.name)
  if (!tool || !tool.readonly || tool.name === 'delegate_subagent') {
    return false
  }
  if (!ctx.hasWorkspace && ctx.toolRegistry.requiresWorkspace(tool)) {
    return false
  }
  let parsedArgs: Record<string, unknown> = {}
  try {
    parsedArgs = call.arguments ? JSON.parse(call.arguments) : {}
  } catch {
    return false
  }
  const policy = ctx.permissionPolicy.evaluate(tool.name, parsedArgs, ctx.policyOptions, {
    source: tool.source,
    mcpMeta: tool.mcpMeta,
  })
  return policy.decision === 'auto'
}

/**
 * 通用受控并发工作池：按原始索引收集结果，保证回写消息顺序与模型 tool_calls 完全一致
 */
async function runOrderedConcurrentSlice(
  slice: ToolCallDescriptor[],
  concurrencyLimit: number,
  ctx: ToolBatchDispatchContext,
): Promise<{ messages: CodeCompletionMessage[]; aborted: boolean }> {
  const orderedResults: Array<{ message: CodeCompletionMessage | null; aborted: boolean }> =
    new Array(slice.length).fill({ message: null, aborted: false })
  let cursor = 0
  const workerCount = Math.min(concurrencyLimit, slice.length)
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < slice.length) {
        if (ctx.abortSignal.aborted) break
        const idx = cursor
        cursor += 1
        orderedResults[idx] = await executeSingleToolCall(slice[idx], ctx)
      }
    }),
  )
  const messages: CodeCompletionMessage[] = []
  let aborted = ctx.abortSignal.aborted
  for (const item of orderedResults) {
    if (item.aborted) aborted = true
    if (item.message) messages.push(item.message)
  }
  return { messages, aborted }
}

/**
 * 编排单轮工具调用批：
 * - 全为子代理委派且多于 1 项时受控并发扇出（上限 3）
 * - 连续 2 项及以上「纯只读且免审批」工具按并发池加速（上限 6），并保持原始 tool_calls 返回顺序
 * - 遇到任何写入或需审批工具时自动建立同步屏障串行执行，避免写竞态与审批弹窗冲突
 */
export async function dispatchToolCallBatch(
  toolCalls: ToolCallDescriptor[],
  ctx: ToolBatchDispatchContext,
): Promise<{ messages: CodeCompletionMessage[]; aborted: boolean }> {
  const allSubagentCalls =
    toolCalls.length > 1 && toolCalls.every((c) => c.name === 'delegate_subagent')

  if (allSubagentCalls) {
    return runOrderedConcurrentSlice(toolCalls, MAX_PARALLEL_SUBAGENTS, ctx)
  }

  const messages: CodeCompletionMessage[] = []
  let cursor = 0
  while (cursor < toolCalls.length) {
    if (ctx.abortSignal.aborted) {
      return { messages, aborted: true }
    }

    if (canRunInReadonlyParallelBatch(toolCalls[cursor], ctx)) {
      let end = cursor + 1
      while (end < toolCalls.length && canRunInReadonlyParallelBatch(toolCalls[end], ctx)) {
        end += 1
      }
      const readonlySlice = toolCalls.slice(cursor, end)
      if (readonlySlice.length > 1) {
        const batchRes = await runOrderedConcurrentSlice(
          readonlySlice,
          MAX_PARALLEL_READONLY_TOOLS,
          ctx,
        )
        messages.push(...batchRes.messages)
        if (batchRes.aborted) {
          return { messages, aborted: true }
        }
        cursor = end
        continue
      }
    }

    const res = await executeSingleToolCall(toolCalls[cursor], ctx)
    if (res.message) messages.push(res.message)
    if (res.aborted) {
      return { messages, aborted: true }
    }
    cursor += 1
  }
  return { messages, aborted: false }
}
