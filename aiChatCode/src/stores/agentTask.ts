import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { SharedAiModel } from '@erj/shared'
import {
  appendAnswerToSegments,
  registerToolStepInSegments,
} from '../../electron/ipc/agent-segments'
import type {
  AgentExecutionMode,
  ContextMentionPayload,
  ExecutionPermissionMode,
  LocalAgentMessage,
  LocalSessionDetail,
  LocalSessionSummary,
  LocalToolStep,
  ProposedExecutionPlan,
  RuntimeEvent,
  SessionWorktreeBinding,
} from '../../electron/ipc/protocol'
import { getActiveChatModels } from '@/api/model'
import {
  PREVIEW_DIFF_RECORD,
  PREVIEW_MODELS,
  PREVIEW_PENDING_APPROVAL_STEP,
  PREVIEW_SESSIONS,
  PREVIEW_SESSION_DETAILS,
} from '@/demo/preview-fixtures'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from './auth'
import { useDiffReviewStore } from './diffReview'
import { useEcosystemStore } from './ecosystem'
import { useWorkbenchLayoutStore } from './workbenchLayout'
import { useWorkspaceStore } from './workspace'

export interface ProjectSessionGroup {
  projectName: string
  workspaceRoot: string
  sessions: LocalSessionSummary[]
}

export interface ActiveTaskStepsSummary {
  completed: number
  total: number
  percent: number
  items: LocalToolStep[]
}

export interface LatestCommandVerification {
  command: string
  status: LocalToolStep['status']
  durationMs?: number
  outputPreview?: string
  error?: string
}

/**
 * 上下文窗口各组成部分的 Token 占用分解
 */
export interface ContextWindowBreakdown {
  instructionsTokens: number
  conversationTokens: number
  totalUsedTokens: number
  freeTokens: number
  maxTokens: number
  percent: number
}

function extractProjectName(workspaceRoot: string): string {
  const clean = workspaceRoot.replace(/\\/g, '/').replace(/\/+$/, '')
  return clean.split('/').pop() || clean || '未命名工作区'
}

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

const PERMISSION_POLICY_STORAGE_KEY = 'erj_code_permission_policy_v1'

interface PersistedPermissionPolicy {
  permissionMode: ExecutionPermissionMode
  requireEditApproval: boolean
  trustReadonlyCommands: boolean
}

function loadPermissionPolicy(): PersistedPermissionPolicy {
  try {
    const raw = localStorage.getItem(PERMISSION_POLICY_STORAGE_KEY)
    if (!raw) {
      return {
        permissionMode: 'balanced',
        requireEditApproval: false,
        trustReadonlyCommands: false,
      }
    }
    const parsed = JSON.parse(raw) as Partial<PersistedPermissionPolicy>
    const mode: ExecutionPermissionMode =
      parsed.permissionMode === 'strict' ||
      parsed.permissionMode === 'balanced' ||
      parsed.permissionMode === 'turbo'
        ? parsed.permissionMode
        : 'balanced'
    return {
      permissionMode: mode,
      requireEditApproval: Boolean(parsed.requireEditApproval),
      trustReadonlyCommands: Boolean(parsed.trustReadonlyCommands),
    }
  } catch {
    return {
      permissionMode: 'balanced',
      requireEditApproval: false,
      trustReadonlyCommands: false,
    }
  }
}

export const useAgentTaskStore = defineStore('agentTask', () => {
  const initialPolicy = loadPermissionPolicy()
  const models = ref<SharedAiModel[]>([])
  const selectedModelId = ref<string>('')
  const mode = ref<AgentExecutionMode>('agent')
  const permissionMode = ref<ExecutionPermissionMode>(initialPolicy.permissionMode)
  const requireEditApproval = ref(initialPolicy.requireEditApproval)
  const trustReadonlyCommands = ref(initialPolicy.trustReadonlyCommands)

  const persistPermissionPolicy = () => {
    try {
      localStorage.setItem(
        PERMISSION_POLICY_STORAGE_KEY,
        JSON.stringify({
          permissionMode: permissionMode.value,
          requireEditApproval: requireEditApproval.value,
          trustReadonlyCommands: trustReadonlyCommands.value,
        }),
      )
    } catch {
      // 忽略本地存储异常
    }
  }

  const setPermissionMode = (nextMode: ExecutionPermissionMode) => {
    permissionMode.value = nextMode
    if (nextMode === 'strict') {
      requireEditApproval.value = true
      trustReadonlyCommands.value = false
    } else if (nextMode === 'turbo') {
      requireEditApproval.value = false
      trustReadonlyCommands.value = true
    } else {
      requireEditApproval.value = false
    }
    persistPermissionPolicy()
  }

  const setRequireEditApproval = (enabled: boolean) => {
    requireEditApproval.value = enabled
    if (permissionMode.value === 'turbo' && enabled) {
      permissionMode.value = 'balanced'
    }
    persistPermissionPolicy()
  }

  const setTrustReadonlyCommands = (enabled: boolean) => {
    trustReadonlyCommands.value = enabled
    if (permissionMode.value === 'strict' && enabled) {
      permissionMode.value = 'balanced'
    } else if (permissionMode.value === 'turbo' && !enabled) {
      permissionMode.value = 'balanced'
    }
    persistPermissionPolicy()
  }

  const sessions = ref<LocalSessionSummary[]>([])
  const activeSessionId = ref<string>(createUuid())
  const activeWorktree = ref<SessionWorktreeBinding | null>(null)
  const messages = ref<LocalAgentMessage[]>([])
  const runStatus = ref<
    'idle' | 'running' | 'awaiting_approval' | 'stopped' | 'max_steps_reached'
  >('idle')
  const currentStepIndex = ref(0)
  const pendingApproval = ref<{
    sessionId: string
    messageId: string
    step: LocalToolStep
  } | null>(null)
  const lastError = ref<string>('')

  const isRunning = computed(
    () => runStatus.value === 'running' || runStatus.value === 'awaiting_approval',
  )

  const effectiveModelId = computed(() => {
    const layoutStore = useWorkbenchLayoutStore()
    if (layoutStore.isByokActive) {
      return layoutStore.byokConfig.modelId.trim()
    }
    if (layoutStore.dualModelConfig.enabled) {
      if (mode.value === 'plan') {
        return layoutStore.dualModelConfig.plannerModelId || selectedModelId.value
      }
      return layoutStore.dualModelConfig.executorModelId || selectedModelId.value
    }
    return selectedModelId.value
  })

  const selectedModel = computed(
    () =>
      models.value.find((m) => m.modelId === effectiveModelId.value) ||
      models.value.find((m) => m.modelId === selectedModelId.value) ||
      null,
  )

  const maxContextWindow = computed(() => selectedModel.value?.contextLength || 128_000)

  const instructionsContextTokens = computed(() => {
    const ecosystemStore = useEcosystemStore()
    const builtinToolCount = mode.value === 'agent' ? 8 : 4
    let total = 480 + builtinToolCount * 165

    for (const srv of ecosystemStore.mcpServers) {
      if (srv.status !== 'connected') continue
      for (const tool of srv.tools) {
        const schemaChars = JSON.stringify(tool.inputSchema || {}).length
        const chars =
          tool.qualifiedName.length + (tool.description?.length || 0) + schemaChars
        total += Math.ceil(chars / 3.5)
      }
    }

    if (ecosystemStore.workspaceSkills.length > 0) {
      total += 180
      for (const skill of ecosystemStore.workspaceSkills) {
        total += Math.ceil((skill.name.length + skill.description.length + 28) / 3.5)
      }
    }

    return total
  })

  const conversationContextTokens = computed(() => {
    if (messages.value.length === 0) return 0
    let total = 0
    for (const msg of messages.value) {
      if (msg.usage?.totalTokens) {
        total += msg.usage.totalTokens
      } else {
        const stepsLen = (msg.toolSteps || []).reduce(
          (sum, s) => sum + (s.summary?.length || 0) + (s.outputPreview?.length || 0),
          0,
        )
        const rawChars = msg.content.length + (msg.reasoning?.length || 0) + stepsLen
        total += Math.ceil(rawChars / 3.5)
      }
    }
    return total
  })

  const contextBreakdown = computed<ContextWindowBreakdown>(() => {
    const maxTokens = maxContextWindow.value
    const instructionsTokens = instructionsContextTokens.value
    const conversationTokens = conversationContextTokens.value
    const totalUsedTokens = instructionsTokens + conversationTokens
    const freeTokens = Math.max(0, maxTokens - totalUsedTokens)
    const rawPct = maxTokens > 0 ? Math.round((totalUsedTokens / maxTokens) * 100) : 0
    const percent = totalUsedTokens === 0 ? 0 : Math.min(100, Math.max(1, rawPct))
    return {
      instructionsTokens,
      conversationTokens,
      totalUsedTokens,
      freeTokens,
      maxTokens,
      percent,
    }
  })

  const estimatedContextTokens = computed(() => contextBreakdown.value.totalUsedTokens)

  const contextUsagePercent = computed(() => contextBreakdown.value.percent)

  const latestTurnTelemetry = computed(() => {
    const layoutStore = useWorkbenchLayoutStore()
    for (let i = messages.value.length - 1; i >= 0; i -= 1) {
      const msg = messages.value[i]
      if (msg.role === 'assistant' && (msg.usage || msg.charge)) {
        return {
          totalTokens: msg.usage?.totalTokens ?? 0,
          credits: msg.charge?.credits ?? null,
          isByok: layoutStore.isByokActive,
        }
      }
    }
    return {
      totalTokens: 0,
      credits: null as number | null,
      isByok: layoutStore.isByokActive,
    }
  })

  const activeTaskSteps = computed<ActiveTaskStepsSummary>(() => {
    for (let i = messages.value.length - 1; i >= 0; i -= 1) {
      const msg = messages.value[i]
      if (msg.role === 'assistant' && msg.toolSteps && msg.toolSteps.length > 0) {
        const items = msg.toolSteps
        const completed = items.filter((s) => s.status === 'success').length
        const total = items.length
        const percent = total > 0 ? Math.round((completed / total) * 100) : 0
        return { completed, total, percent, items }
      }
    }
    return { completed: 0, total: 0, percent: 0, items: [] }
  })

  const latestCommandVerification = computed<LatestCommandVerification | null>(() => {
    for (let i = messages.value.length - 1; i >= 0; i -= 1) {
      const msg = messages.value[i]
      if (msg.role !== 'assistant' || !msg.toolSteps?.length) continue
      for (let j = msg.toolSteps.length - 1; j >= 0; j -= 1) {
        const step = msg.toolSteps[j]
        if (step.name === 'run_command' || step.name === 'diagnostics_gate') {
          const cmd =
            typeof step.args.command === 'string'
              ? step.args.command
              : step.summary || step.title
          return {
            command: cmd,
            status: step.status,
            durationMs: step.durationMs,
            outputPreview: step.outputPreview,
            error: step.error,
          }
        }
      }
    }
    return null
  })

  const pinnedSessions = computed(() => sessions.value.filter((s) => Boolean(s.pinned)))

  const groupedSessionsByProject = computed<ProjectSessionGroup[]>(() => {
    const map = new Map<string, ProjectSessionGroup>()
    for (const item of sessions.value) {
      const key = item.workspaceRoot.toLowerCase()
      let group = map.get(key)
      if (!group) {
        group = {
          projectName: extractProjectName(item.workspaceRoot),
          workspaceRoot: item.workspaceRoot,
          sessions: [],
        }
        map.set(key, group)
      }
      group.sessions.push(item)
    }
    return Array.from(map.values())
  })

  const ensureDualModelDefaults = () => {
    const layoutStore = useWorkbenchLayoutStore()
    if (models.value.length === 0) return
    const patch: { plannerModelId?: string; executorModelId?: string } = {}
    const hasPlanner = models.value.some(
      (m) => m.modelId === layoutStore.dualModelConfig.plannerModelId,
    )
    const hasExecutor = models.value.some(
      (m) => m.modelId === layoutStore.dualModelConfig.executorModelId,
    )
    if (!hasPlanner) {
      const strongPlanner =
        models.value.find((m) =>
          /r1|pro|opus|sonnet|reasoner|max/i.test(`${m.modelId} ${m.modelName}`),
        ) || models.value[0]
      patch.plannerModelId = strongPlanner.modelId
    }
    if (!hasExecutor) {
      const plannerId = patch.plannerModelId || layoutStore.dualModelConfig.plannerModelId
      const fastExecutor =
        models.value.find(
          (m) =>
            m.modelId !== plannerId &&
            /coder|flash|glm|sonnet|chat/i.test(`${m.modelId} ${m.modelName}`),
        ) ||
        models.value.find((m) => m.modelId === selectedModelId.value) ||
        models.value[0]
      patch.executorModelId = fastExecutor.modelId
    }
    if (patch.plannerModelId || patch.executorModelId) {
      layoutStore.updateDualModelConfig(patch)
    }
  }

  const loadModels = async () => {
    const res = await getActiveChatModels()
    models.value = Array.isArray(res.data) ? res.data : []
    if (!selectedModelId.value && models.value.length > 0) {
      selectedModelId.value = models.value[0].modelId
    }
    ensureDualModelDefaults()
  }

  const refreshSessions = async () => {
    if (!runtimeBridge.isElectronRuntimeAvailable()) return
    const workspaceStore = useWorkspaceStore()
    const roots = Array.from(
      new Set(
        [
          workspaceStore.primaryProjectRoot,
          ...workspaceStore.recentWorkspaces,
        ].filter(Boolean),
      ),
    )
    if (roots.length > 1) {
      sessions.value = await runtimeBridge.invoke<LocalSessionSummary[]>({
        type: 'agent:list-all-sessions',
        workspaceRoots: roots,
      })
      return
    }
    if (roots.length === 1) {
      sessions.value = await runtimeBridge.invoke<LocalSessionSummary[]>({
        type: 'agent:list-all-sessions',
        workspaceRoots: roots,
      })
      return
    }
    sessions.value = await runtimeBridge.invoke<LocalSessionSummary[]>({
      type: 'agent:list-sessions',
    })
  }

  const togglePinSession = async (item: LocalSessionSummary) => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      sessions.value = sessions.value.map((s) =>
        s.id === item.id ? { ...s, pinned: !s.pinned } : s,
      )
      return
    }
    const res = await runtimeBridge.invoke<{ pinned: boolean }>({
      type: 'agent:toggle-pin-session',
      workspaceRoot: item.workspaceRoot,
      sessionId: item.id,
    })
    sessions.value = sessions.value.map((s) =>
      s.id === item.id ? { ...s, pinned: res.pinned } : s,
    )
  }

  const createNewSession = () => {
    const authStore = useAuthStore()
    if (isRunning.value && !authStore.isUiPreviewMode) return
    activeSessionId.value = createUuid()
    activeWorktree.value = null
    messages.value = []
    runStatus.value = 'idle'
    pendingApproval.value = null
    lastError.value = ''
  }

  /**
   * 基于当前父仓库创建并进入独立 Worktree 隔离会话（会话归属父项目）
   */
  const createWorktreeSession = async (params: {
    branch: string
    baseBranch?: string
    copyEnvFiles?: boolean
  }): Promise<SessionWorktreeBinding> => {
    const workspaceStore = useWorkspaceStore()
    const created = await workspaceStore.createWorktreeDirectory(params)
    const binding: SessionWorktreeBinding = {
      worktreePath: created.worktreePath,
      parentWorkspaceRoot: created.parentRepoRoot,
      branch: created.branch,
      baseBranch: created.baseBranch,
      createdAt: Date.now(),
    }
    activeSessionId.value = createUuid()
    activeWorktree.value = binding
    messages.value = []
    runStatus.value = 'idle'
    pendingApproval.value = null
    lastError.value = ''
    return binding
  }

  /**
   * 从当前 Worktree 视图切换回父仓库主工作区
   */
  const exitWorktreeToMainRepo = async () => {
    const workspaceStore = useWorkspaceStore()
    const mainRoot =
      activeWorktree.value?.parentWorkspaceRoot || workspaceStore.primaryProjectRoot
    activeWorktree.value = null
    if (
      mainRoot &&
      mainRoot.toLowerCase() !== workspaceStore.workspaceRoot.toLowerCase()
    ) {
      await workspaceStore.openWorkspace(mainRoot, { recordRecent: true })
    }
    await refreshSessions()
  }

  const selectSession = async (sessionId: string, workspaceRoot?: string) => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      const previewDetail = PREVIEW_SESSION_DETAILS[sessionId]
      activeSessionId.value = sessionId
      activeWorktree.value = null
      messages.value = previewDetail
        ? JSON.parse(JSON.stringify(previewDetail.messages))
        : []
      if (sessionId === 'preview-session-01') {
        runStatus.value = 'awaiting_approval'
        pendingApproval.value = {
          sessionId,
          messageId: 'preview-msg-asst-1',
          step: { ...PREVIEW_PENDING_APPROVAL_STEP },
        }
      } else {
        runStatus.value = 'idle'
        pendingApproval.value = null
      }
      lastError.value = ''
      return
    }
    if (isRunning.value) return
    const workspaceStore = useWorkspaceStore()
    const storageRoot = workspaceRoot || workspaceStore.primaryProjectRoot
    const detail = await runtimeBridge.invoke<LocalSessionDetail | null>({
      type: 'agent:load-session',
      sessionId,
      workspaceRoot: storageRoot,
    })

    const wt = detail?.worktree
    if (wt && !wt.cleanedAt) {
      try {
        if (wt.worktreePath.toLowerCase() !== workspaceStore.workspaceRoot.toLowerCase()) {
          await workspaceStore.openWorkspace(wt.worktreePath, {
            recordRecent: false,
            parentRepoRoot: wt.parentWorkspaceRoot,
          })
        }
        activeWorktree.value = wt
      } catch {
        activeWorktree.value = null
        await runtimeBridge
          .invoke({
            type: 'agent:mark-worktree-cleaned',
            workspaceRoot: wt.parentWorkspaceRoot,
            worktreePath: wt.worktreePath,
          })
          .catch(() => undefined)
        if (
          wt.parentWorkspaceRoot.toLowerCase() !==
          workspaceStore.workspaceRoot.toLowerCase()
        ) {
          await workspaceStore.openWorkspace(wt.parentWorkspaceRoot, { recordRecent: true })
        }
      }
    } else {
      activeWorktree.value = null
      if (
        storageRoot &&
        storageRoot.toLowerCase() !== workspaceStore.workspaceRoot.toLowerCase()
      ) {
        await workspaceStore.openWorkspace(storageRoot, { recordRecent: true })
      }
    }

    activeSessionId.value = sessionId
    messages.value = detail?.messages || []
    runStatus.value = 'idle'
    pendingApproval.value = null
    lastError.value = ''
  }

  const deleteSession = async (sessionId: string, workspaceRoot?: string) => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      sessions.value = sessions.value.filter((s) => s.id !== sessionId)
      if (activeSessionId.value === sessionId) {
        createNewSession()
      }
      return
    }
    const workspaceStore = useWorkspaceStore()
    const targetSession = sessions.value.find((s) => s.id === sessionId)
    await runtimeBridge.invoke({
      type: 'agent:delete-session',
      sessionId,
      workspaceRoot:
        workspaceRoot || targetSession?.workspaceRoot || workspaceStore.primaryProjectRoot,
    })
    if (activeSessionId.value === sessionId) {
      createNewSession()
    }
    await refreshSessions()
  }

  const hydratePreviewSession = () => {
    const diffStore = useDiffReviewStore()
    models.value = [...PREVIEW_MODELS]
    selectedModelId.value = PREVIEW_MODELS[0]?.modelId || ''
    ensureDualModelDefaults()
    sessions.value = PREVIEW_SESSIONS.map((item) => ({ ...item }))
    activeSessionId.value = 'preview-session-01'
    messages.value = JSON.parse(
      JSON.stringify(PREVIEW_SESSION_DETAILS['preview-session-01'].messages),
    ) as LocalAgentMessage[]
    currentStepIndex.value = 3
    runStatus.value = 'awaiting_approval'
    pendingApproval.value = {
      sessionId: 'preview-session-01',
      messageId: 'preview-msg-asst-1',
      step: { ...PREVIEW_PENDING_APPROVAL_STEP },
    }
    diffStore.recordAgentDiff({ ...PREVIEW_DIFF_RECORD })
  }

  const resetPreviewSession = () => {
    const diffStore = useDiffReviewStore()
    sessions.value = []
    messages.value = []
    runStatus.value = 'idle'
    pendingApproval.value = null
    currentStepIndex.value = 0
    lastError.value = ''
    diffStore.clearAll()
  }

  const startTask = async (
    prompt: string,
    mentionedFiles: string[] = [],
    options?: {
      contextMentions?: ContextMentionPayload[]
      activatedSkills?: string[]
      approvedPlan?: ProposedExecutionPlan
    },
  ) => {
    const authStore = useAuthStore()
    const workspaceStore = useWorkspaceStore()
    const layoutStore = useWorkbenchLayoutStore()

    if (!workspaceStore.workspaceRoot) {
      throw new Error('请先在顶栏选择一个本地项目工作区目录')
    }

    const useByok = layoutStore.byokConfig.enabled
    const resolvedModelId = effectiveModelId.value
    if (useByok) {
      if (!layoutStore.isByokActive) {
        throw new Error('已启用自有 Key (BYOK)，请先在「模型与自有 Key」完善 Base URL、API Key 与模型 ID')
      }
    } else {
      if (!authStore.token) {
        throw new Error('登录凭证无效，请重新登录')
      }
      if (!resolvedModelId) {
        throw new Error('请先选择一个可用对话模型')
      }
    }

    lastError.value = ''
    runStatus.value = 'running'
    currentStepIndex.value = 1

    const storageRoot =
      activeWorktree.value?.parentWorkspaceRoot || workspaceStore.primaryProjectRoot

    await runtimeBridge.invoke({
      type: 'agent:start-run',
      sessionId: activeSessionId.value,
      sessionWorkspaceRoot: storageRoot || undefined,
      worktree: activeWorktree.value || undefined,
      prompt,
      modelId: resolvedModelId,
      mode: mode.value,
      apiBaseUrl: authStore.apiBaseUrl,
      jwtToken: authStore.token || '',
      byokConfig: useByok
        ? {
            enabled: true,
            baseUrl: layoutStore.byokConfig.baseUrl.trim(),
            apiKey: layoutStore.byokConfig.apiKey.trim(),
            modelId: layoutStore.byokConfig.modelId.trim(),
          }
        : undefined,
      mentionedFiles,
      contextMentions: options?.contextMentions,
      activatedSkills: options?.activatedSkills,
      approvedPlan: options?.approvedPlan,
      enablePostEditDiagnostics: layoutStore.postEditDiagnosticsEnabled,
      permissionMode: permissionMode.value,
      requireEditApproval: requireEditApproval.value,
      trustReadonlyCommands: trustReadonlyCommands.value,
    })
  }

  /**
   * 批准 Plan 蓝图并自动切换至 Agent 执行模式（支持双模型路由或临时指定执行模型）
   */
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
              outputPreview: "TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.",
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

  /**
   * 主动压缩当前会话上下文（/compact 或点击环形上下文仪触发）
   */
  const compactActiveSession = async (): Promise<boolean> => {
    if (messages.value.length <= 2) return false
    const authStore = useAuthStore()
    const layoutStore = useWorkbenchLayoutStore()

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
        content: [
          '### 会话上下文压缩摘要',
          `- 已压缩较早轮次共 ${head.length} 条消息，显著释放上下文窗口占用；`,
          touched.length > 0
            ? `- 保留已修改文件锚点：${touched.join(', ')}`
            : '- 保留核心任务目标与架构约束。',
        ].join('\n'),
        timestamp: Date.now(),
        status: 'done',
      }
      messages.value = [digest, ...keepTail]
      return true
    }

    const workspaceStore = useWorkspaceStore()
    const storageRoot =
      activeWorktree.value?.parentWorkspaceRoot || workspaceStore.primaryProjectRoot

    const res = await runtimeBridge.invoke<{
      compacted: boolean
      messages: LocalAgentMessage[]
    }>({
      type: 'agent:compact-session',
      sessionId: activeSessionId.value,
      sessionWorkspaceRoot: storageRoot || undefined,
      apiBaseUrl: authStore.apiBaseUrl,
      jwtToken: authStore.token || '',
      modelId: effectiveModelId.value,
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

  const stopTask = async () => {
    await runtimeBridge.invoke({
      type: 'agent:stop-run',
      sessionId: activeSessionId.value,
    })
    pendingApproval.value = null
    runStatus.value = 'stopped'
  }

  const steerTask = async (instruction: string) => {
    if (!instruction.trim()) return
    await runtimeBridge.invoke({
      type: 'agent:steer-run',
      sessionId: activeSessionId.value,
      message: instruction.trim(),
    })
  }

  const decideApproval = async (
    decision: 'approved' | 'rejected',
    trustReadonly = false,
    trustMcpServerId?: string,
  ) => {
    const pending = pendingApproval.value
    if (!pending?.step.approvalId) return
    const effectiveTrustReadonly = decision === 'approved' && trustReadonly
    const effectiveTrustMcpServerId = decision === 'approved' ? trustMcpServerId : undefined
    if (effectiveTrustReadonly) {
      trustReadonlyCommands.value = true
    }
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      const targetMsg = messages.value.find((m) => m.id === pending.messageId)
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
      pendingApproval.value = null
      runStatus.value = 'idle'
      return
    }
    await runtimeBridge.invoke({
      type: 'agent:decide-approval',
      approvalId: pending.step.approvalId,
      decision,
      trustReadonlyCommands: effectiveTrustReadonly,
      trustMcpServerId: effectiveTrustMcpServerId,
    })
    pendingApproval.value = null
    runStatus.value = 'running'
  }

  const handleRuntimeEvent = (event: RuntimeEvent) => {
    const authStore = useAuthStore()
    const workspaceStore = useWorkspaceStore()
    const diffReviewStore = useDiffReviewStore()

    if (event.type === 'workspace:tree-changed') {
      void workspaceStore.refreshTree()
      void workspaceStore.refreshGitStatus()
      return
    }

    if (event.type === 'workspace:file-changed-by-agent') {
      diffReviewStore.recordAgentDiff(event.diff)
      workspaceStore.handleAgentDiskChange(event.diff)
      void workspaceStore.refreshGitStatus()
      return
    }

    if (event.type === 'agent:credits-updated') {
      authStore.updateCreditsSnapshot(event.creditsSnapshot)
      return
    }

    if (!('sessionId' in event) || event.sessionId !== activeSessionId.value) {
      return
    }

    switch (event.type) {
      case 'agent:run-started': {
        messages.value.push(event.userMessage, {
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
        runStatus.value = 'running'
        break
      }
      case 'agent:step-started': {
        currentStepIndex.value = event.stepIndex
        break
      }
      case 'agent:reasoning-delta': {
        const target = messages.value.find((m) => m.id === event.messageId)
        if (target) {
          target.reasoning = `${target.reasoning || ''}${event.delta}`
          target.reasoningStatus = 'thinking'
        }
        break
      }
      case 'agent:reasoning-done': {
        const target = messages.value.find((m) => m.id === event.messageId)
        if (target && target.reasoning) {
          target.reasoningStatus = 'done'
        }
        break
      }
      case 'agent:answer-delta': {
        const target = messages.value.find((m) => m.id === event.messageId)
        if (target) {
          target.content += event.delta
          target.segments = appendAnswerToSegments(
            target.segments || [],
            event.delta,
          )
        }
        break
      }
      case 'agent:tool-step': {
        const target = messages.value.find((m) => m.id === event.messageId)
        if (target) {
          const list = target.toolSteps ? [...target.toolSteps] : []
          const idx = list.findIndex((s) => s.id === event.step.id)
          if (idx === -1) list.push(event.step)
          else list[idx] = event.step
          target.toolSteps = list
          target.segments = registerToolStepInSegments(
            target.segments || [],
            event.step.id,
          )
        }
        break
      }
      case 'agent:approval-required': {
        runStatus.value = 'awaiting_approval'
        pendingApproval.value = {
          sessionId: event.sessionId,
          messageId: event.messageId,
          step: event.step,
        }
        break
      }
      case 'agent:run-finished': {
        const target = messages.value.find((m) => m.id === event.messageId)
        if (target) {
          target.status =
            event.status === 'max_steps_reached' ? 'done' : event.status
          target.usage = event.usage ?? target.usage
          target.error = event.error
          if (typeof event.cleanedContent === 'string') {
            target.content = event.cleanedContent
          }
          if (Array.isArray(event.segments)) {
            target.segments = event.segments
          }
          if (event.proposedPlan !== undefined) {
            target.proposedPlan = event.proposedPlan
          }
          if (target.reasoningStatus === 'thinking') {
            target.reasoningStatus =
              event.status === 'stopped' ? 'stopped' : 'done'
          }
        }
        if (event.status === 'done') {
          for (const msg of messages.value) {
            if (msg.proposedPlan?.status === 'executing') {
              msg.proposedPlan = { ...msg.proposedPlan, status: 'completed' }
            }
          }
        }
        pendingApproval.value = null
        lastError.value = event.error || ''
        runStatus.value =
          event.status === 'max_steps_reached'
            ? 'max_steps_reached'
            : event.status === 'stopped'
              ? 'stopped'
              : 'idle'
        void refreshSessions()
        break
      }
    }
  }

  return {
    models,
    selectedModelId,
    effectiveModelId,
    selectedModel,
    maxContextWindow,
    contextBreakdown,
    estimatedContextTokens,
    contextUsagePercent,
    latestTurnTelemetry,
    activeTaskSteps,
    latestCommandVerification,
    mode,
    permissionMode,
    requireEditApproval,
    trustReadonlyCommands,
    setPermissionMode,
    setRequireEditApproval,
    setTrustReadonlyCommands,
    sessions,
    pinnedSessions,
    groupedSessionsByProject,
    activeSessionId,
    activeWorktree,
    messages,
    runStatus,
    currentStepIndex,
    pendingApproval,
    lastError,
    isRunning,
    loadModels,
    refreshSessions,
    togglePinSession,
    createNewSession,
    createWorktreeSession,
    exitWorktreeToMainRepo,
    selectSession,
    deleteSession,
    startTask,
    approveAndExecutePlan,
    compactActiveSession,
    stopTask,
    steerTask,
    decideApproval,
    handleRuntimeEvent,
    hydratePreviewSession,
    resetPreviewSession,
  }
})
