import type { ComputedRef, Ref, WritableComputedRef } from 'vue'
import type { SharedAiModel } from '@erj/shared'
import {
  appendAnswerToSegments,
  appendReasoningToSegments,
  finishActiveReasoningSegments,
  registerToolStepInSegments,
} from '../../../electron/ipc/agent-segments'
import type {
  AgentExecutionMode,
  ContextMentionPayload,
  ExecutionPermissionMode,
  LocalAgentMessage,
  LocalFileAttachmentInput,
  LocalImageAttachmentInput,
  LocalSessionSummary,
  ProposedExecutionPlan,
  RuntimeEvent,
  SandboxExecutionMode,
  SessionWorktreeBinding,
} from '../../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from '../auth'
import { useDiffReviewStore } from '../diffReview'
import { useEcosystemStore } from '../ecosystem'
import { useWorkbenchLayoutStore } from '../workbenchLayout'
import { useWorkspaceStore } from '../workspace'
import {
  type SessionRunStatus,
  type SessionRuntimeBucket,
  normalizeWorkspacePathKey,
} from './types'

export interface AgentRunAndEventDeps {
  selectedModelId: Ref<string>
  effectiveModelId: ComputedRef<string>
  selectedModel: ComputedRef<SharedAiModel | null>
  activeModelSupportsVision: ComputedRef<boolean>
  mode: Ref<AgentExecutionMode>
  permissionMode: Ref<ExecutionPermissionMode>
  requireEditApproval: Ref<boolean>
  trustReadonlyCommands: Ref<boolean>
  secretRedactionEnabled: Ref<boolean>
  sandboxMode: Ref<SandboxExecutionMode>
  sandboxAllowNetwork: Ref<boolean>
  sandboxDockerImage: Ref<string>
  sessions: Ref<LocalSessionSummary[]>
  activeSessionId: Ref<string>
  activeWorktree: WritableComputedRef<SessionWorktreeBinding | null>
  isActiveSessionStandalone: ComputedRef<boolean>
  messages: WritableComputedRef<LocalAgentMessage[]>
  runStatus: WritableComputedRef<SessionRunStatus>
  ensureBucket: (sessionId: string) => SessionRuntimeBucket
  refreshSessions: () => Promise<void>
}

/**
 * 构建 Agent 任务启动、蓝图批准执行、上下文压缩、审批裁决与 Runtime 流式事件归约器
 */
export function createAgentRunAndEventActions(deps: AgentRunAndEventDeps) {
  const {
    selectedModelId,
    effectiveModelId,
    selectedModel,
    activeModelSupportsVision,
    mode,
    permissionMode,
    requireEditApproval,
    trustReadonlyCommands,
    secretRedactionEnabled,
    sandboxMode,
    sandboxAllowNetwork,
    sandboxDockerImage,
    sessions,
    activeSessionId,
    activeWorktree,
    isActiveSessionStandalone,
    messages,
    runStatus,
    ensureBucket,
  } = deps

  const startTask = async (
    prompt: string,
    mentionedFiles: string[] = [],
    options?: {
      contextMentions?: ContextMentionPayload[]
      images?: LocalImageAttachmentInput[]
      files?: LocalFileAttachmentInput[]
      activatedSkills?: string[]
      approvedPlan?: ProposedExecutionPlan
    },
  ) => {
    const authStore = useAuthStore()
    const workspaceStore = useWorkspaceStore()
    const layoutStore = useWorkbenchLayoutStore()
    const ecosystemStore = useEcosystemStore()

    const useByok = layoutStore.byokConfig.enabled
    const resolvedModelId = effectiveModelId.value
    const attachedImages = options?.images || []
    const attachedFiles = options?.files || []
    if (useByok) {
      if (!layoutStore.isByokActive) {
        throw new Error(
          '已启用自有 Key (BYOK)，请先在「模型与自有 Key」完善 Base URL、API Key 与模型 ID',
        )
      }
    } else {
      if (!authStore.token) {
        throw new Error('登录凭证无效，请重新登录')
      }
      if (!resolvedModelId) {
        throw new Error('请先选择一个可用对话模型')
      }
      if (attachedImages.length > 0 && !activeModelSupportsVision.value) {
        throw new Error(
          `当前模型「${selectedModel.value?.modelName || resolvedModelId}」不支持图像视觉输入，请先切换支持视觉的模型`,
        )
      }
    }

    const sid = activeSessionId.value
    const bucket = ensureBucket(sid)
    const standaloneRun =
      isActiveSessionStandalone.value || !workspaceStore.workspaceRoot.trim()
    const storageRoot = standaloneRun
      ? ''
      : bucket.worktree?.parentWorkspaceRoot || workspaceStore.primaryProjectRoot
    const executionRoot = standaloneRun
      ? ''
      : bucket.worktree?.worktreePath || workspaceStore.workspaceRoot

    bucket.lastError = ''
    bucket.runStatus = 'running'
    bucket.currentStepIndex = 1
    bucket.unreadCompleted = false
    bucket.standalone = standaloneRun
    bucket.workspaceRoot = storageRoot
    if (standaloneRun) {
      bucket.worktree = null
    }
    bucket.startedAt = Date.now()
    if (!bucket.titleHint) {
      const compactPrompt = prompt.replace(/\s+/g, ' ').trim()
      const fileFallbackTitle =
        attachedFiles.length > 0
          ? `文件处理 · ${attachedFiles[0]?.name || '附件'}`
          : attachedImages.length > 0
            ? `图片分析 · ${attachedImages[0]?.name || '截图'}`
            : ''
      bucket.titleHint =
        (compactPrompt.length > 36 ? `${compactPrompt.slice(0, 36)}…` : compactPrompt) ||
        fileFallbackTitle
    }

    if (!sessions.value.some((s) => s.id === sid)) {
      sessions.value = [
        {
          id: sid,
          title: bucket.titleHint || (standaloneRun ? '自由对话' : '运行中的任务'),
          workspaceRoot: storageRoot,
          updatedAt: Date.now(),
          messageCount: bucket.messages.length + 1,
          worktree: standaloneRun ? undefined : bucket.worktree || undefined,
        },
        ...sessions.value,
      ]
    }

    try {
      await runtimeBridge.invoke({
        type: 'agent:start-run',
        sessionId: sid,
        standalone: standaloneRun,
        sessionWorkspaceRoot: storageRoot,
        executionWorkspaceRoot: executionRoot || undefined,
        worktree: standaloneRun ? undefined : bucket.worktree || undefined,
        prompt,
        modelId: resolvedModelId,
        contextLength: selectedModel.value?.contextLength || 128_000,
        modelSupportsVision: useByok ? true : activeModelSupportsVision.value,
        reasoningEffort: layoutStore.reasoningEffort,
        mode: mode.value,
        apiBaseUrl: authStore.apiBaseUrl,
        jwtToken: authStore.token || '',
        userId: authStore.user?.id,
        byokConfig: useByok
          ? {
              enabled: true,
              baseUrl: layoutStore.byokConfig.baseUrl.trim(),
              apiKey: layoutStore.byokConfig.apiKey.trim(),
              modelId: layoutStore.byokConfig.modelId.trim(),
            }
          : undefined,
        mentionedFiles: standaloneRun ? undefined : mentionedFiles,
        contextMentions: options?.contextMentions,
        images: attachedImages.length > 0 ? attachedImages : undefined,
        files: attachedFiles.length > 0 ? attachedFiles : undefined,
        activatedSkills: options?.activatedSkills,
        manualRuleIds:
          ecosystemStore.manualActiveRuleIds.length > 0
            ? [...ecosystemStore.manualActiveRuleIds]
            : undefined,
        activeEditorPath:
          !standaloneRun && workspaceStore.activeTabPath
            ? workspaceStore.activeTabPath
            : undefined,
        approvedPlan: options?.approvedPlan,
        enablePostEditDiagnostics: standaloneRun
          ? false
          : layoutStore.postEditDiagnosticsEnabled,
        permissionMode: permissionMode.value,
        requireEditApproval: requireEditApproval.value,
        trustReadonlyCommands: trustReadonlyCommands.value,
        secretRedactionEnabled: secretRedactionEnabled.value,
        sandboxMode: sandboxMode.value,
        sandboxAllowNetwork: sandboxAllowNetwork.value,
        sandboxDockerImage: sandboxDockerImage.value,
      })
    } catch (err) {
      bucket.runStatus = 'idle'
      bucket.lastError = err instanceof Error ? err.message : String(err)
      throw err
    }
  }

  const approveAndExecutePlan = async (
    messageId: string,
    overrideExecutorModelId?: string,
  ) => {
    const authStore = useAuthStore()
    const layoutStore = useWorkbenchLayoutStore()
    const target = messages.value.find((m) => m.id === messageId)
    if (!target?.proposedPlan) return

    if (overrideExecutorModelId) {
      if (layoutStore.dualModelConfig.enabled) {
        layoutStore.updateDualModelConfig({ executorModelId: overrideExecutorModelId })
      } else {
        selectedModelId.value = overrideExecutorModelId
      }
    }

    target.proposedPlan = { ...target.proposedPlan, status: 'executing' }
    mode.value = 'agent'

    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const turnId = `preview-exec-${Date.now()}`
      const execModel = effectiveModelId.value || 'claude-3-5-sonnet'
      messages.value.push(
        {
          id: `msg_u_${turnId}`,
          turnId,
          role: 'user',
          mode: 'agent',
          modelId: execModel,
          content: `批准并执行蓝图：${target.proposedPlan.summary}`,
          timestamp: Date.now(),
          status: 'done',
        },
        {
          id: `msg_a_${turnId}`,
          turnId,
          role: 'assistant',
          mode: 'agent',
          modelId: execModel,
          toolSteps: [
            {
              id: `${turnId}-edit`,
              name: 'edit_file',
              title: '应用精准补丁',
              status: 'success',
              args: { path: target.proposedPlan.targetFiles[0] || 'workspace-guard.ts' },
              summary: '+14 / -3 行',
              changedFilePath: target.proposedPlan.targetFiles[0],
              additions: 14,
              deletions: 3,
              durationMs: 36,
            },
            {
              id: `${turnId}-diag-1`,
              name: 'diagnostics_gate',
              title: '写后静态诊断门禁',
              status: 'error',
              args: { command: 'npm run type-check' },
              summary: '检测到静态类型错误，触发自愈修复 (1/2)',
              outputPreview:
                "TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.",
              error: '检测到静态类型错误',
              durationMs: 418,
            },
            {
              id: `${turnId}-heal`,
              name: 'edit_file',
              title: '应用精准补丁',
              status: 'success',
              args: { path: target.proposedPlan.targetFiles[0] || 'workspace-guard.ts' },
              summary: '+2 / -1 行（类型收窄自愈）',
              changedFilePath: target.proposedPlan.targetFiles[0],
              additions: 2,
              deletions: 1,
              durationMs: 19,
            },
            {
              id: `${turnId}-diag-2`,
              name: 'diagnostics_gate',
              title: '写后静态诊断门禁',
              status: 'success',
              args: { command: 'npm run type-check' },
              summary: '静态类型校验通过 (0 错误 · 384ms)',
              durationMs: 384,
            },
          ],
          content:
            '已按批准蓝图完成代码落地；写后静态诊断门禁捕获了 1 处可选字符串类型收窄问题，并已在自愈第 1 轮自动修复且复检通过（0 错误）。',
          usage: { promptTokens: 860, completionTokens: 290, totalTokens: 1150 },
          timestamp: Date.now() + 100,
          status: 'done',
        },
      )
      target.proposedPlan = { ...target.proposedPlan, status: 'completed' }
      runStatus.value = 'idle'
      return
    }

    const planSnapshot: ProposedExecutionPlan = {
      ...target.proposedPlan,
      status: 'executing',
    }
    const execPrompt = `请严格按已批准的实施蓝图（${planSnapshot.summary}）逐步落地代码修改，并在修改完成后通过写后静态诊断门禁验证。`
    await startTask(execPrompt, planSnapshot.targetFiles, {
      approvedPlan: planSnapshot,
    })
  }

  const compactActiveSession = async (focus?: string): Promise<boolean> => {
    if (messages.value.length <= 2) return false
    const authStore = useAuthStore()
    const layoutStore = useWorkbenchLayoutStore()
    const cleanFocus = focus?.trim() || undefined

    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const keepTail = messages.value.slice(-1)
      const head = messages.value.slice(0, -1)
      const touched = Array.from(
        new Set(
          head
            .flatMap((m) => m.toolSteps || [])
            .map((s) => s.changedFilePath)
            .filter((v): v is string => Boolean(v)),
        ),
      )
      const digest: LocalAgentMessage = {
        id: `msg_cmp_${Date.now()}`,
        turnId: `turn_cmp_${Date.now()}`,
        role: 'assistant',
        compactedDigest: true,
        compactedMeta: {
          reason: 'manual',
          focus: cleanFocus,
          compressedMessageCount: head.length,
          restoredFiles: touched.slice(0, 3),
        },
        content: [
          '### 会话上下文压缩摘要',
          `- 已压缩较早轮次共 ${head.length} 条消息，显著释放上下文窗口占用；`,
          cleanFocus ? `- **指定聚焦保留**：${cleanFocus}` : '',
          touched.length > 0
            ? `- 保留已修改文件锚点：${touched.join(', ')}`
            : '- 保留核心任务目标与架构约束。',
        ]
          .filter(Boolean)
          .join('\n'),
        timestamp: Date.now(),
        status: 'done',
      }
      messages.value = [digest, ...keepTail]
      return true
    }

    const workspaceStore = useWorkspaceStore()
    const storageRoot = isActiveSessionStandalone.value
      ? ''
      : activeWorktree.value?.parentWorkspaceRoot || workspaceStore.primaryProjectRoot

    const res = await runtimeBridge.invoke<{
      compacted: boolean
      messages: LocalAgentMessage[]
    }>({
      type: 'agent:compact-session',
      sessionId: activeSessionId.value,
      sessionWorkspaceRoot: storageRoot,
      apiBaseUrl: authStore.apiBaseUrl,
      jwtToken: authStore.token || '',
      userId: authStore.user?.id,
      modelId: effectiveModelId.value,
      focus: cleanFocus,
      byokConfig: layoutStore.byokConfig.enabled
        ? {
            enabled: true,
            baseUrl: layoutStore.byokConfig.baseUrl.trim(),
            apiKey: layoutStore.byokConfig.apiKey.trim(),
            modelId: layoutStore.byokConfig.modelId.trim(),
          }
        : undefined,
    })
    if (res.compacted && Array.isArray(res.messages)) {
      messages.value = res.messages
      return true
    }
    return false
  }

  const stopTask = async (targetSessionId?: string) => {
    const sid = targetSessionId || activeSessionId.value
    const bucket = ensureBucket(sid)
    await runtimeBridge.invoke({
      type: 'agent:stop-run',
      sessionId: sid,
    })
    bucket.pendingApproval = null
    bucket.runStatus = 'stopped'
  }

  const steerTask = async (instruction: string, targetSessionId?: string) => {
    if (!instruction.trim()) return
    await runtimeBridge.invoke({
      type: 'agent:steer-run',
      sessionId: targetSessionId || activeSessionId.value,
      message: instruction.trim(),
    })
  }

  const decideApproval = async (
    decision: 'approved' | 'rejected',
    trustReadonly = false,
    trustMcpServerId?: string,
    targetSessionId?: string,
    alwaysAllowRule?: string,
  ) => {
    const sid = targetSessionId || activeSessionId.value
    const bucket = ensureBucket(sid)
    const pending = bucket.pendingApproval
    if (!pending?.step.approvalId) return
    const effectiveTrustReadonly = decision === 'approved' && trustReadonly
    const effectiveTrustMcpServerId = decision === 'approved' ? trustMcpServerId : undefined
    const effectiveAlwaysAllowRule =
      decision === 'approved' && alwaysAllowRule?.trim()
        ? alwaysAllowRule.trim()
        : undefined
    if (effectiveTrustReadonly) {
      trustReadonlyCommands.value = true
    }
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      const targetMsg = bucket.messages.find((m) => m.id === pending.messageId)
      if (targetMsg?.toolSteps) {
        targetMsg.toolSteps = targetMsg.toolSteps.map((s) =>
          s.id === pending.step.id
            ? {
                ...s,
                status: decision === 'approved' ? 'success' : 'rejected',
                durationMs: decision === 'approved' ? 412 : undefined,
                outputPreview:
                  decision === 'approved'
                    ? 'PASS src/modules/code-gateway/code-gateway.service.spec.ts (4 passed)'
                    : undefined,
                error: decision === 'rejected' ? '操作者已终止此次终端命令调用' : undefined,
              }
            : s,
        )
        targetMsg.status = 'done'
      }
      bucket.pendingApproval = null
      bucket.runStatus = 'idle'
      return
    }
    await runtimeBridge.invoke({
      type: 'agent:decide-approval',
      approvalId: pending.step.approvalId,
      decision,
      trustReadonlyCommands: effectiveTrustReadonly,
      trustMcpServerId: effectiveTrustMcpServerId,
      alwaysAllowRule: effectiveAlwaysAllowRule,
    })
    bucket.pendingApproval = null
    bucket.runStatus = 'running'
  }

  const handleRuntimeEvent = (event: RuntimeEvent) => {
    const authStore = useAuthStore()
    const workspaceStore = useWorkspaceStore()
    const diffReviewStore = useDiffReviewStore()

    if (event.type === 'workspace:tree-changed') {
      void workspaceStore.refreshTree().catch(() => undefined)
      void workspaceStore.refreshGitStatus().catch(() => undefined)
      return
    }

    if (event.type === 'workspace:file-changed-by-agent') {
      const sameWorkspace =
        !event.workspaceRoot ||
        !workspaceStore.workspaceRoot ||
        normalizeWorkspacePathKey(event.workspaceRoot) ===
          normalizeWorkspacePathKey(workspaceStore.workspaceRoot)
      const isActiveSessionEvent =
        !event.sessionId || event.sessionId === activeSessionId.value
      if (sameWorkspace) {
        if (isActiveSessionEvent) {
          diffReviewStore.recordAgentDiff(event.diff)
          workspaceStore.handleAgentDiskChange(event.diff)
        }
        void workspaceStore.refreshGitStatus().catch(() => undefined)
      }
      return
    }

    if (event.type === 'agent:credits-updated') {
      authStore.updateCreditsSnapshot(event.creditsSnapshot)
      return
    }

    if (
      event.type === 'ppt:generated' ||
      event.type === 'telemetry:recorded' ||
      !('sessionId' in event) ||
      !event.sessionId
    ) {
      return
    }

    const bucket = ensureBucket(event.sessionId)

    switch (event.type) {
      case 'agent:run-started': {
        bucket.messages.push(event.userMessage, {
          id: event.assistantMessageId,
          turnId: event.turnId,
          role: 'assistant',
          content: '',
          reasoning: '',
          toolSteps: [],
          segments: [],
          timestamp: Date.now(),
          status: 'streaming',
        })
        bucket.runStatus = 'running'
        bucket.unreadCompleted = false
        break
      }
      case 'agent:step-started': {
        bucket.currentStepIndex = event.stepIndex
        break
      }
      case 'agent:step-usage': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target) {
          target.contextWindowUsage = event.usage
        }
        break
      }
      case 'agent:context-compacted': {
        // 自动压缩事件由工具步骤卡片记录，此处无需打断当前流式消息队列
        break
      }
      case 'agent:reasoning-delta': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target) {
          target.reasoning = `${target.reasoning || ''}${event.delta}`
          target.reasoningStatus = 'thinking'
          target.segments = appendReasoningToSegments(target.segments || [], event.delta)
        }
        break
      }
      case 'agent:reasoning-done': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target) {
          if (target.reasoning) {
            target.reasoningStatus = 'done'
          }
          target.segments = finishActiveReasoningSegments(target.segments || [], 'done')
        }
        break
      }
      case 'agent:answer-delta': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target) {
          target.content += event.delta
          target.segments = appendAnswerToSegments(target.segments || [], event.delta)
        }
        break
      }
      case 'agent:tool-step': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target) {
          const list = target.toolSteps ? [...target.toolSteps] : []
          const idx = list.findIndex((s) => s.id === event.step.id)
          if (idx === -1) list.push(event.step)
          else list[idx] = event.step
          target.toolSteps = list
          target.segments = registerToolStepInSegments(target.segments || [], event.step.id)
        }
        break
      }
      case 'agent:tool-output-delta': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target?.toolSteps) {
          const maxLivePreviewChars = 4_000
          target.toolSteps = target.toolSteps.map((step) => {
            if (step.id !== event.stepId) return step
            const combined = `${step.outputPreview || ''}${event.chunk}`
            const trimmed =
              combined.length > maxLivePreviewChars
                ? combined.slice(-maxLivePreviewChars)
                : combined
            return {
              ...step,
              outputPreview: trimmed,
              ...(event.backgroundTaskId
                ? { backgroundTaskId: event.backgroundTaskId }
                : {}),
            }
          })
        }
        break
      }
      case 'agent:subagent-updated': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target?.toolSteps) {
          target.toolSteps = target.toolSteps.map((s) =>
            s.id === event.stepId
              ? {
                  ...s,
                  subagent: event.subagent,
                  summary: `${event.subagent.role} · 第 ${event.subagent.currentStep}/${event.subagent.maxSteps} 步`,
                }
              : s,
          )
        }
        break
      }
      case 'agent:approval-required': {
        bucket.runStatus = 'awaiting_approval'
        bucket.pendingApproval = {
          sessionId: event.sessionId,
          messageId: event.messageId,
          step: event.step,
        }
        break
      }
      case 'agent:artifact-created': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target) {
          const current = target.artifacts || []
          if (!current.some((item) => item.id === event.artifact.id)) {
            target.artifacts = [...current, event.artifact]
          }
        }
        break
      }
      case 'agent:run-finished': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target) {
          target.status = event.status === 'max_steps_reached' ? 'done' : event.status
          target.usage = event.usage ?? target.usage
          if (event.contextWindowUsage !== undefined) {
            target.contextWindowUsage = event.contextWindowUsage
          }
          target.error = event.error
          if (typeof event.cleanedContent === 'string') {
            target.content = event.cleanedContent
          }
          const reasoningEndStatus = event.status === 'stopped' ? 'stopped' : 'done'
          if (Array.isArray(event.segments)) {
            target.segments = event.segments
          } else if (target.segments?.length) {
            target.segments = finishActiveReasoningSegments(
              target.segments,
              reasoningEndStatus,
            )
          }
          if (event.proposedPlan !== undefined) {
            target.proposedPlan = event.proposedPlan
          }
          if (target.reasoningStatus === 'thinking') {
            target.reasoningStatus = reasoningEndStatus
          }
        }
        if (event.status === 'done') {
          for (const msg of bucket.messages) {
            if (msg.proposedPlan?.status === 'executing') {
              msg.proposedPlan = { ...msg.proposedPlan, status: 'completed' }
            }
          }
        }
        bucket.pendingApproval = null
        bucket.lastError = event.error || ''
        bucket.runStatus =
          event.status === 'max_steps_reached'
            ? 'max_steps_reached'
            : event.status === 'stopped'
              ? 'stopped'
              : 'idle'
        if (event.sessionId !== activeSessionId.value && event.status !== 'stopped') {
          bucket.unreadCompleted = true
        }
        void deps.refreshSessions().catch(() => undefined)
        break
      }
    }
  }

  return {
    startTask,
    approveAndExecutePlan,
    compactActiveSession,
    stopTask,
    steerTask,
    decideApproval,
    handleRuntimeEvent,
  }
}
