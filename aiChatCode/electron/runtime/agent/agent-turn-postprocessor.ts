import type { CodeCompletionMessage, CodeCompletionUsage } from '@erj/shared'
import {
  finishActiveReasoningSegments,
  stripPlanBlockFromSegments,
} from '../../ipc/agent-segments'
import type {
  AgentExecutionMode,
  LocalAgentMessage,
  LocalImageAttachmentMeta,
  LocalSessionDetail,
  LocalToolStep,
  ProposedExecutionPlan,
  RuntimeEvent,
  SessionWorktreeBinding,
} from '../../ipc/protocol'
import type {
  HookBatchOutcome,
  HookRunContext,
  HookSingleExecutionOutcome,
} from '../hooks/hook-runner.service'
import type { SessionStoreService } from '../persistence/session-store.service'
import type { RemoteWorkspaceDelegate } from '../ssh/remote-workspace.adapter'
import type { DiagnosticsGateService } from './diagnostics-gate.service'
import { extractProposedPlan } from './plan-extractor'

const MAX_SELF_HEAL_ATTEMPTS = 2

/**
 * 写后静态诊断门禁与受控自愈判定（无工具调用且存在未校验写操作时触发）
 */
export async function runPostEditDiagnosticsGate(params: {
  turnId: string
  step: number
  maxSteps: number
  executionRoot: string
  editRevision: number
  selfHealAttempts: number
  editedRelativePaths: Set<string>
  stepAnswer: string
  assistantMsg: LocalAgentMessage
  llmMessages: CodeCompletionMessage[]
  diagnosticsGate: DiagnosticsGateService
  remoteWorkspace?: RemoteWorkspaceDelegate
  abortSignal: AbortSignal
  upsertToolStep: (assistantMsg: LocalAgentMessage, step: LocalToolStep) => void
}): Promise<{
  action: 'done' | 'self-heal'
  verifiedRevision?: number
  selfHealAttempts: number
}> {
  const {
    turnId,
    step,
    maxSteps,
    executionRoot,
    editRevision,
    editedRelativePaths,
    stepAnswer,
    assistantMsg,
    llmMessages,
    diagnosticsGate,
    remoteWorkspace,
    abortSignal,
    upsertToolStep,
  } = params
  let { selfHealAttempts } = params

  const diagStepId = `diag_${turnId}_r${editRevision}_a${selfHealAttempts}`
  const diagStep: LocalToolStep = {
    id: diagStepId,
    name: 'diagnostics_gate',
    title: '写后静态诊断门禁',
    status: 'executing',
    args: { files: Array.from(editedRelativePaths) },
    summary: `校验 ${editedRelativePaths.size} 个修改文件...`,
  }
  upsertToolStep(assistantMsg, diagStep)

  const diagResult = remoteWorkspace
    ? await remoteWorkspace.runDiagnostics(Array.from(editedRelativePaths), abortSignal)
    : await diagnosticsGate.runPostEditDiagnostics({
        workspaceRoot: executionRoot,
        editedRelativePaths: Array.from(editedRelativePaths),
        abortSignal,
      })

  diagStep.durationMs = diagResult.durationMs
  diagStep.args = {
    command: diagResult.commandLabel,
    files: Array.from(editedRelativePaths),
  }

  if (diagResult.passed) {
    diagStep.status = 'success'
    diagStep.summary = diagResult.summary
    upsertToolStep(assistantMsg, diagStep)
    return {
      action: 'done',
      verifiedRevision: editRevision,
      selfHealAttempts,
    }
  }

  selfHealAttempts += 1
  diagStep.status = 'error'
  diagStep.outputPreview = diagResult.errorOutput
  diagStep.error = diagResult.summary

  if (selfHealAttempts <= MAX_SELF_HEAL_ATTEMPTS && step < maxSteps) {
    diagStep.summary = `${diagResult.summary}，触发自愈修复 (${selfHealAttempts}/${MAX_SELF_HEAL_ATTEMPTS})`
    upsertToolStep(assistantMsg, diagStep)

    llmMessages.push({
      role: 'assistant',
      content: stepAnswer,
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
    return { action: 'self-heal', selfHealAttempts }
  }

  diagStep.summary = `${diagResult.summary}（已达 ${MAX_SELF_HEAL_ATTEMPTS} 轮自愈上限）`
  upsertToolStep(assistantMsg, diagStep)
  return { action: 'done', selfHealAttempts }
}

/**
 * 将需要呈现给用户的 Hook 生命周期结果转换为步骤卡片（降噪：静默通过且无反馈的 Hook 不刷屏）
 */
export function buildHookStepFromOutcome(
  outcome: HookSingleExecutionOutcome,
): LocalToolStep | null {
  const shouldRender =
    outcome.blocked ||
    outcome.log.status === 'error' ||
    outcome.log.status === 'timeout' ||
    Boolean(outcome.feedback)
  if (!shouldRender) return null

  return {
    id: `hook_${outcome.log.id}`,
    name: 'lifecycle_hook',
    title: `${outcome.hook.event} · ${outcome.hook.name}`,
    status: outcome.blocked
      ? 'rejected'
      : outcome.log.status === 'passed'
        ? 'success'
        : 'error',
    source: 'hook',
    args: {
      event: outcome.hook.event,
      scope: outcome.hook.scope,
      command: outcome.hook.command,
      ...(outcome.log.toolName ? { tool: outcome.log.toolName } : {}),
      ...(outcome.log.targetPath ? { targetPath: outcome.log.targetPath } : {}),
    },
    summary:
      outcome.reason ||
      outcome.feedback?.slice(0, 120) ||
      `退出码 ${outcome.log.exitCode ?? 0}`,
    outputPreview:
      [outcome.log.stdout, outcome.log.stderr].filter(Boolean).join('\n').slice(0, 1200) ||
      undefined,
    error: outcome.blocked || outcome.log.status !== 'passed' ? outcome.reason : undefined,
    durationMs: outcome.log.durationMs,
  }
}

/**
 * 回合收尾：汇总 Token、闭合思考段、提取 Plan 蓝图、落盘会话、触发 Stop Hook 并广播结束事件
 */
export async function finalizeAgentRun(params: {
  sessionId: string
  prompt: string
  mode: AgentExecutionMode
  hasWorkspace: boolean
  executionRoot: string
  sessionStorageRoot: string
  worktree?: SessionWorktreeBinding
  existingSession: LocalSessionDetail | null
  historyMessages: LocalAgentMessage[]
  persistedImages: LocalImageAttachmentMeta[]
  assistantMsg: LocalAgentMessage
  totalPromptTokens: number
  totalCompletionTokens: number
  totalCachedPromptTokens?: number
  lastStepUsage?: CodeCompletionUsage | null
  finalStatus: 'done' | 'stopped' | 'error' | 'max_steps_reached'
  finalError?: string
  sessionStore: SessionStoreService
  runHooks: (ctx: HookRunContext) => Promise<HookBatchOutcome | null>
  emitEvent: (event: RuntimeEvent) => void
}): Promise<void> {
  const {
    sessionId,
    prompt,
    mode,
    hasWorkspace,
    executionRoot,
    sessionStorageRoot,
    worktree,
    existingSession,
    historyMessages,
    persistedImages,
    assistantMsg,
    totalPromptTokens,
    totalCompletionTokens,
    totalCachedPromptTokens = 0,
    lastStepUsage = null,
    finalStatus,
    finalError,
    sessionStore,
    runHooks,
    emitEvent,
  } = params

  const totalUsage: CodeCompletionUsage | null =
    totalPromptTokens > 0 || totalCompletionTokens > 0
      ? {
          promptTokens: totalPromptTokens,
          completionTokens: totalCompletionTokens,
          totalTokens: totalPromptTokens + totalCompletionTokens,
          ...(totalCachedPromptTokens > 0 ? { cachedPromptTokens: totalCachedPromptTokens } : {}),
        }
      : null

  assistantMsg.usage = totalUsage
  assistantMsg.contextWindowUsage = lastStepUsage ?? totalUsage
  assistantMsg.status = finalStatus === 'max_steps_reached' ? 'done' : finalStatus
  assistantMsg.error = finalError
  const reasoningEndStatus = finalStatus === 'stopped' ? 'stopped' : 'done'
  if (assistantMsg.reasoningStatus === 'thinking') {
    assistantMsg.reasoningStatus = reasoningEndStatus
  }
  if (assistantMsg.segments?.length) {
    assistantMsg.segments = finishActiveReasoningSegments(
      assistantMsg.segments,
      reasoningEndStatus,
    )
  }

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

  const normalizedPrompt = prompt.replace(/\s+/g, ' ').trim()
  const firstImageTitle =
    persistedImages.length > 0
      ? `图片分析 · ${persistedImages[0]?.name || '截图'}`
      : ''
  const sessionTitle =
    existingSession?.title ||
    (normalizedPrompt.length > 36
      ? `${normalizedPrompt.slice(0, 36).trimEnd()}…`
      : normalizedPrompt) ||
    firstImageTitle ||
    (hasWorkspace ? '新建编码任务' : '自由对话')

  const sessionDetail: LocalSessionDetail = {
    id: sessionId,
    title: sessionTitle,
    workspaceRoot: sessionStorageRoot,
    updatedAt: Date.now(),
    messageCount: historyMessages.length,
    pinned: existingSession?.pinned,
    archived: existingSession?.archived,
    unread: existingSession?.unread,
    worktree: worktree ?? existingSession?.worktree,
    messages: historyMessages,
  }
  await sessionStore.saveSession(sessionDetail).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn(`[AgentLoop] 会话落盘失败 (${sessionId}): ${msg}`)
  })

  await runHooks({
    event: 'Stop',
    sessionId,
    workspaceRoot: executionRoot || undefined,
    hasWorkspace,
  }).catch(() => undefined)

  emitEvent({
    kind: 'event',
    type: 'agent:run-finished',
    sessionId,
    messageId: assistantMsg.id,
    status: finalStatus,
    error: finalError,
    usage: totalUsage,
    contextWindowUsage: assistantMsg.contextWindowUsage ?? null,
    proposedPlan: extractedPlan,
    cleanedContent: cleanedPlanContent,
    segments: assistantMsg.segments,
  })
}
