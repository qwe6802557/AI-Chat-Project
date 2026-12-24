import { computed, ref } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import type { SharedAiModel } from '@erj/shared'
import {
  appendAnswerToSegments,
  appendReasoningToSegments,
  finishActiveReasoningSegments,
  registerToolStepInSegments,
} from '../../electron/ipc/agent-segments'
import {
  extractWorkspaceDisplayInfo,
  isSshWorkspaceUri,
  normalizeWorkspaceKey,
  parseSshWorkspaceUri,
} from '../../electron/ipc/workspace-uri'
import type {
  ActiveAgentRunSnapshot,
  AgentExecutionMode,
  ContextMentionPayload,
  DraftFileInspectionResult,
  ExecutionPermissionMode,
  FileDiffRecord,
  LocalAgentMessage,
  LocalFileAttachmentInput,
  LocalFileAttachmentMeta,
  LocalFilePreviewPayload,
  LocalImageAttachmentInput,
  LocalImageAttachmentMeta,
  LocalSessionDetail,
  LocalSessionSummary,
  LocalToolStep,
  ProposedExecutionPlan,
  RuntimeEvent,
  SessionWorktreeBinding,
} from '../../electron/ipc/protocol'
import {
  createDraftFromPersistedFile,
  toRuntimeFileInput,
  type DraftFileAttachment,
} from '@/utils/file-attachment'
import {
  createDraftFromResolvedAttachment,
  toRuntimeImageInput,
  type DraftImageAttachment,
} from '@/utils/image-attachment'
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
import { useSshStore } from './ssh'
import { useWorkbenchLayoutStore } from './workbenchLayout'
import { useWorkspaceStore } from './workspace'

export type SessionRunStatus =
  | 'idle'
  | 'running'
  | 'awaiting_approval'
  | 'stopped'
  | 'max_steps_reached'

export interface SessionPendingApproval {
  sessionId: string
  messageId: string
  step: LocalToolStep
}

/**
 * 单个会话的并发运行时状态桶（支持后台流式持续推进与自由秒切）
 */
export interface SessionRuntimeBucket {
  sessionId: string
  messages: LocalAgentMessage[]
  runStatus: SessionRunStatus
  currentStepIndex: number
  pendingApproval: SessionPendingApproval | null
  lastError: string
  unreadCompleted: boolean
  worktree: SessionWorktreeBinding | null
  workspaceRoot: string
  /** 是否显式处于「不关联项目」独立自由会话模式 */
  standalone: boolean
  titleHint: string
  startedAt: number
}

/**
 * 跨会话并发看板条目
 */
export interface ConcurrentSessionMissionItem {
  sessionId: string
  title: string
  workspaceRoot: string
  branch?: string
  status: SessionRunStatus
  currentStepIndex: number
  hasPendingApproval: boolean
  pendingToolTitle?: string
  unreadCompleted: boolean
  isActive: boolean
}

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

function normalizeWorkspacePathKey(raw: string): string {
  return normalizeWorkspaceKey(raw, { caseInsensitiveLocal: true })
}

function createEmptyBucket(
  sessionId: string,
  options?: { standalone?: boolean },
): SessionRuntimeBucket {
  return {
    sessionId,
    messages: [],
    runStatus: 'idle',
    currentStepIndex: 0,
    pendingApproval: null,
    lastError: '',
    unreadCompleted: false,
    worktree: null,
    workspaceRoot: '',
    standalone: Boolean(options?.standalone),
    titleHint: '',
    startedAt: 0,
  }
}

function extractProjectName(workspaceRoot: string): string {
  return extractWorkspaceDisplayInfo(workspaceRoot).name || '未命名工作区'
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
  const initialSessionId = createUuid()
  const activeSessionId = ref<string>(initialSessionId)
  const sessionStates = ref<Record<string, SessionRuntimeBucket>>({
    [initialSessionId]: createEmptyBucket(initialSessionId),
  })

  const ensureBucket = (sessionId: string): SessionRuntimeBucket => {
    let bucket = sessionStates.value[sessionId]
    if (!bucket) {
      bucket = createEmptyBucket(sessionId)
      sessionStates.value[sessionId] = bucket
    }
    return bucket
  }

  const activeWorktree = computed<SessionWorktreeBinding | null>({
    get: () => ensureBucket(activeSessionId.value).worktree,
    set: (val) => {
      ensureBucket(activeSessionId.value).worktree = val
    },
  })

  /**
   * 当前活跃会话是否处于「不关联项目」独立模式
   * - 显式切换为不关联项目、打开独立历史会话、或尚未打开任何本地工作区时均为 true
   */
  const isActiveSessionStandalone = computed<boolean>(() => {
    const workspaceStore = useWorkspaceStore()
    const bucket = ensureBucket(activeSessionId.value)
    if (bucket.worktree) return false
    if (bucket.standalone) return true
    if (bucket.workspaceRoot.trim()) return false
    const meta = sessions.value.find((s) => s.id === activeSessionId.value)
    if (meta) return !meta.workspaceRoot.trim()
    return !workspaceStore.workspaceRoot.trim()
  })

  /**
   * 切换当前会话的项目关联模式（仅在发送前或空会话时切换；切为不关联项目时保留已知项目列表不销毁）
   */
  const setActiveSessionStandalone = (standalone: boolean) => {
    const bucket = ensureBucket(activeSessionId.value)
    bucket.standalone = standalone
    if (standalone) {
      bucket.workspaceRoot = ''
      bucket.worktree = null
    }
  }

  const messages = computed<LocalAgentMessage[]>({
    get: () => ensureBucket(activeSessionId.value).messages,
    set: (val) => {
      ensureBucket(activeSessionId.value).messages = val
    },
  })

  const runStatus = computed<SessionRunStatus>({
    get: () => ensureBucket(activeSessionId.value).runStatus,
    set: (val) => {
      ensureBucket(activeSessionId.value).runStatus = val
    },
  })

  const currentStepIndex = computed<number>({
    get: () => ensureBucket(activeSessionId.value).currentStepIndex,
    set: (val) => {
      ensureBucket(activeSessionId.value).currentStepIndex = val
    },
  })

  const pendingApproval = computed<SessionPendingApproval | null>({
    get: () => ensureBucket(activeSessionId.value).pendingApproval,
    set: (val) => {
      ensureBucket(activeSessionId.value).pendingApproval = val
    },
  })

  const lastError = computed<string>({
    get: () => ensureBucket(activeSessionId.value).lastError,
    set: (val) => {
      ensureBucket(activeSessionId.value).lastError = val
    },
  })

  const isRunning = computed(
    () => runStatus.value === 'running' || runStatus.value === 'awaiting_approval',
  )

  /**
   * 获取任意会话的实时状态角标（用于左侧项目会话树秒级反馈后台并发进度）
   */
  const getSessionBadgeStatus = (
    sessionId: string,
  ): 'awaiting_approval' | 'running' | 'unread' | 'idle' => {
    const bucket = sessionStates.value[sessionId]
    if (!bucket) return 'idle'
    if (bucket.runStatus === 'awaiting_approval' || bucket.pendingApproval) {
      return 'awaiting_approval'
    }
    if (bucket.runStatus === 'running') {
      return 'running'
    }
    if (bucket.unreadCompleted && sessionId !== activeSessionId.value) {
      return 'unread'
    }
    return 'idle'
  }

  /**
   * 聚合全部运行中、待审批及后台刚完成未读的并发会话清单
   */
  const concurrentMissions = computed<ConcurrentSessionMissionItem[]>(() => {
    const summaryMap = new Map(sessions.value.map((s) => [s.id, s]))
    const list: ConcurrentSessionMissionItem[] = []
    for (const bucket of Object.values(sessionStates.value)) {
      const isBusy =
        bucket.runStatus === 'running' || bucket.runStatus === 'awaiting_approval'
      const isUnreadBg = bucket.unreadCompleted && bucket.sessionId !== activeSessionId.value
      if (!isBusy && !isUnreadBg) continue

      const meta = summaryMap.get(bucket.sessionId)
      const firstUserText = bucket.messages.find((m) => m.role === 'user')?.content?.trim()
      const title =
        meta?.title ||
        bucket.titleHint ||
        (firstUserText ? firstUserText.slice(0, 32) : '运行中的任务')

      list.push({
        sessionId: bucket.sessionId,
        title,
        workspaceRoot: meta?.workspaceRoot || bucket.workspaceRoot,
        branch: bucket.worktree?.branch || meta?.worktree?.branch,
        status: bucket.runStatus,
        currentStepIndex: bucket.currentStepIndex,
        hasPendingApproval: Boolean(bucket.pendingApproval),
        pendingToolTitle: bucket.pendingApproval?.step.title,
        unreadCompleted: isUnreadBg,
        isActive: bucket.sessionId === activeSessionId.value,
      })
    }

    const priority = (item: ConcurrentSessionMissionItem): number => {
      if (item.hasPendingApproval) return 0
      if (item.status === 'running') return 1
      return 2
    }
    return list.sort((a, b) => priority(a) - priority(b))
  })

  const backgroundRunningCount = computed(
    () =>
      concurrentMissions.value.filter(
        (m) =>
          !m.isActive && (m.status === 'running' || m.status === 'awaiting_approval'),
      ).length,
  )

  const pendingApprovalsCount = computed(
    () => concurrentMissions.value.filter((m) => m.hasPendingApproval).length,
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

  /** 当前有效模型是否支持视觉图像输入（BYOK 透传模式默认放行交由上游决定） */
  const activeModelSupportsVision = computed(() => {
    const layoutStore = useWorkbenchLayoutStore()
    if (layoutStore.isByokActive) return true
    return Boolean(selectedModel.value?.supportsVision)
  })

  /** 从云端已激活模型列表中自动挑选一款推荐视觉模型，用于一键切换 */
  const recommendedVisionModel = computed<SharedAiModel | null>(() => {
    const visionCandidates = models.value.filter(
      (m) => m.isActive !== false && Boolean(m.supportsVision),
    )
    if (visionCandidates.length === 0) return null
    const preferredPattern =
      /glm-5\.4|glm-5\.3-flash|qwen4|minimax-m[34]|doubao-seed-2|kimi-k3|step-5|deepseek-v4\.1|sensenova-6\.9|claude|gpt-(4o|5|6)|gemini|glm-4(\.\d+)?v|qwen.*vl|vision/i
    return (
      visionCandidates.find((m) => preferredPattern.test(m.modelId)) ||
      visionCandidates[0] ||
      null
    )
  })

  /** 一键切换至推荐视觉模型（兼容单模型与双模型编排） */
  const switchToRecommendedVisionModel = (): SharedAiModel | null => {
    const target = recommendedVisionModel.value
    if (!target) return null
    const layoutStore = useWorkbenchLayoutStore()
    if (layoutStore.dualModelConfig.enabled && !layoutStore.isByokActive) {
      if (mode.value === 'plan') {
        layoutStore.updateDualModelConfig({ plannerModelId: target.modelId })
      } else {
        layoutStore.updateDualModelConfig({ executorModelId: target.modelId })
      }
    } else {
      selectedModelId.value = target.modelId
    }
    return target
  }

  /** 会话图片附件预览 Data URI 内存缓存，避免重复跨进程读盘 */
  const attachmentPreviewCache = new Map<string, string | null>()

  const buildAttachmentCacheKey = (
    workspaceRoot: string,
    sessionId: string,
    attachmentFileName: string,
  ): string =>
    `${workspaceRoot.trim() ? normalizeWorkspacePathKey(workspaceRoot) : '__standalone__'}::${sessionId}::${attachmentFileName}`

  /**
   * 按需解析历史或当前会话中图片的预览 Data URI（支持冷重启后懒加载水合，兼容项目会话与独立会话）
   */
  const resolveAttachmentPreview = async (
    meta: LocalImageAttachmentMeta,
    options?: { sessionId?: string; workspaceRoot?: string },
  ): Promise<string | null> => {
    if (meta.previewDataUrl) return meta.previewDataUrl
    if (!meta.attachmentFileName) return null

    const workspaceStore = useWorkspaceStore()
    const sid = options?.sessionId || activeSessionId.value
    const bucket = sessionStates.value[sid]
    const sessionMeta = sessions.value.find((s) => s.id === sid)
    const isStandaloneTarget =
      options?.workspaceRoot !== undefined
        ? !options.workspaceRoot.trim()
        : Boolean(bucket?.standalone) ||
          (sessionMeta
            ? !sessionMeta.workspaceRoot.trim()
            : !bucket?.workspaceRoot?.trim() && !workspaceStore.workspaceRoot.trim())
    const storageRoot = isStandaloneTarget
      ? ''
      : options?.workspaceRoot ||
        bucket?.workspaceRoot ||
        bucket?.worktree?.parentWorkspaceRoot ||
        sessionMeta?.workspaceRoot ||
        workspaceStore.primaryProjectRoot ||
        workspaceStore.workspaceRoot

    const cacheKey = buildAttachmentCacheKey(
      storageRoot,
      sid,
      meta.attachmentFileName,
    )
    if (attachmentPreviewCache.has(cacheKey)) {
      return attachmentPreviewCache.get(cacheKey) ?? null
    }

    if (!runtimeBridge.isElectronRuntimeAvailable()) {
      return null
    }

    try {
      const res = await runtimeBridge.invoke<{ dataUrl: string | null }>({
        type: 'session:read-attachment',
        workspaceRoot: storageRoot,
        sessionId: sid,
        attachmentFileName: meta.attachmentFileName,
        mimeType: meta.mimeType,
      })
      const dataUrl = res?.dataUrl || null
      attachmentPreviewCache.set(cacheKey, dataUrl)
      return dataUrl
    } catch {
      attachmentPreviewCache.set(cacheKey, null)
      return null
    }
  }

  const maxContextWindow = computed(() => selectedModel.value?.contextLength || 128_000)

  const instructionsContextTokens = computed(() => {
    const ecosystemStore = useEcosystemStore()
    const builtinToolCount = isActiveSessionStandalone.value
      ? 0
      : mode.value === 'agent'
        ? 8
        : 4
    let total = (isActiveSessionStandalone.value ? 320 : 480) + builtinToolCount * 165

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

    if (ecosystemStore.totalEnabledAlwaysRuleChars > 0) {
      total += Math.ceil(ecosystemStore.totalEnabledAlwaysRuleChars / 3.5)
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
        const imageTokens = (msg.images?.length || 0) * 1200
        total += Math.ceil(rawChars / 3.5) + imageTokens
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
          const rawCmd =
            typeof step.args.command === 'string'
              ? step.args.command
              : step.summary || step.title
          const cmd =
            rawCmd === 'syntax-skip'
              ? step.summary || '无适用静态检查器，跳过门禁'
              : rawCmd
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

  const pinnedSessions = computed(() =>
    sessions.value.filter((s) => Boolean(s.pinned) && !s.archived),
  )

  const archivedSessions = computed<LocalSessionSummary[]>(() =>
    sessions.value.filter((s) => Boolean(s.archived)),
  )

  /** 未关联任何本地项目的独立会话列表（自动排除已置顶与已归档会话，避免左侧边栏跨区重复） */
  const standaloneSessions = computed<LocalSessionSummary[]>(() =>
    sessions.value.filter((s) => !s.workspaceRoot?.trim() && !s.pinned && !s.archived),
  )

  const groupedSessionsByProject = computed<ProjectSessionGroup[]>(() => {
    const map = new Map<string, ProjectSessionGroup>()
    for (const item of sessions.value) {
      if (!item.workspaceRoot?.trim() || item.archived) continue
      const key = normalizeWorkspacePathKey(item.workspaceRoot)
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
      const defaultModel = models.value.find((m) => m.isDefault) || models.value[0]
      selectedModelId.value = defaultModel.modelId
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
    sessions.value = await runtimeBridge.invoke<LocalSessionSummary[]>({
      type: 'agent:list-all-sessions',
      workspaceRoots: roots,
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

  const renameSession = async (item: LocalSessionSummary, nextTitle: string) => {
    const cleanTitle = nextTitle.trim().slice(0, 120)
    if (!cleanTitle) {
      throw new Error('会话名称不能为空')
    }
    const authStore = useAuthStore()
    const layoutStore = useWorkbenchLayoutStore()
    if (authStore.isUiPreviewMode) {
      sessions.value = sessions.value.map((s) =>
        s.id === item.id ? { ...s, title: cleanTitle } : s,
      )
      layoutStore.syncSecondarySessionTitle(item.id, cleanTitle)
      return
    }
    const updated = await runtimeBridge.invoke<LocalSessionSummary>({
      type: 'agent:rename-session',
      workspaceRoot: item.workspaceRoot,
      sessionId: item.id,
      title: cleanTitle,
    })
    sessions.value = sessions.value.map((s) =>
      s.id === item.id ? { ...s, title: updated.title } : s,
    )
    layoutStore.syncSecondarySessionTitle(item.id, updated.title)
  }

  const setSessionUnread = async (item: LocalSessionSummary, unread: boolean) => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      sessions.value = sessions.value.map((s) =>
        s.id === item.id ? { ...s, unread } : s,
      )
      return
    }
    const res = await runtimeBridge.invoke<{ unread: boolean }>({
      type: 'agent:set-session-unread',
      workspaceRoot: item.workspaceRoot,
      sessionId: item.id,
      unread,
    })
    sessions.value = sessions.value.map((s) =>
      s.id === item.id ? { ...s, unread: res.unread } : s,
    )
  }

  const setSessionArchived = async (item: LocalSessionSummary, archived: boolean) => {
    const authStore = useAuthStore()
    const layoutStore = useWorkbenchLayoutStore()
    if (authStore.isUiPreviewMode) {
      sessions.value = sessions.value.map((s) =>
        s.id === item.id
          ? { ...s, archived, pinned: archived ? false : s.pinned }
          : s,
      )
      if (archived && activeSessionId.value === item.id) {
        createNewSession({ standalone: !item.workspaceRoot?.trim() })
      }
      if (archived && layoutStore.secondarySessionPane?.sessionId === item.id) {
        layoutStore.closeSecondarySessionPane()
      }
      return
    }
    const res = await runtimeBridge.invoke<{ archived: boolean }>({
      type: 'agent:set-session-archived',
      workspaceRoot: item.workspaceRoot,
      sessionId: item.id,
      archived,
    })
    sessions.value = sessions.value.map((s) =>
      s.id === item.id
        ? { ...s, archived: res.archived, pinned: res.archived ? false : s.pinned }
        : s,
    )
    if (res.archived && activeSessionId.value === item.id) {
      createNewSession({ standalone: !item.workspaceRoot?.trim() })
    }
    if (res.archived && layoutStore.secondarySessionPane?.sessionId === item.id) {
      layoutStore.closeSecondarySessionPane()
    }
  }

  const loadSessionDetail = async (
    item: LocalSessionSummary,
  ): Promise<LocalSessionDetail | null> => {
    const authStore = useAuthStore()
    const existing = sessionStates.value[item.id]
    if (
      existing &&
      (existing.runStatus === 'running' ||
        existing.runStatus === 'awaiting_approval' ||
        existing.messages.length > 0)
    ) {
      return {
        ...item,
        messages: existing.messages,
      }
    }
    if (authStore.isUiPreviewMode) {
      return {
        ...item,
        messages: existing ? existing.messages : [],
      }
    }
    const detail = await runtimeBridge.invoke<LocalSessionDetail | null>({
      type: 'agent:load-session',
      sessionId: item.id,
      workspaceRoot: item.workspaceRoot,
    })
    if (detail) {
      // 预热会话响应式桶，确保拆分视图持续接收后续后台流式增量
      const targetBucket = ensureBucket(item.id)
      if (targetBucket.messages.length === 0 && targetBucket.runStatus === 'idle') {
        targetBucket.messages = detail.messages || []
        targetBucket.workspaceRoot = detail.workspaceRoot || item.workspaceRoot
        targetBucket.standalone = !targetBucket.workspaceRoot.trim()
      }
      return {
        ...detail,
        messages: targetBucket.messages,
      }
    }
    return null
  }

  const getSessionFilePath = async (item: LocalSessionSummary): Promise<string> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      return `preview://sessions/${item.id}.json`
    }
    const res = await runtimeBridge.invoke<{ filePath: string }>({
      type: 'agent:get-session-path',
      workspaceRoot: item.workspaceRoot,
      sessionId: item.id,
    })
    return res.filePath
  }

  const forkSession = async (
    item: LocalSessionSummary,
    options?: { title?: string; worktree?: SessionWorktreeBinding },
  ): Promise<LocalSessionDetail | null> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      const nextId = createUuid()
      const srcMessages = sessionStates.value[item.id]?.messages || []
      const cloned: LocalSessionDetail = {
        ...item,
        id: nextId,
        title: options?.title?.trim() || `${item.title} · 分支`,
        updatedAt: Date.now(),
        pinned: false,
        archived: false,
        unread: false,
        worktree: options?.worktree ?? item.worktree,
        messages: JSON.parse(JSON.stringify(srcMessages)),
      }
      sessions.value = [cloned, ...sessions.value]
      const bucket = ensureBucket(nextId)
      bucket.standalone = !cloned.workspaceRoot?.trim()
      bucket.messages = cloned.messages
      bucket.workspaceRoot = cloned.workspaceRoot
      activeSessionId.value = nextId
      return cloned
    }

    const forked = await runtimeBridge.invoke<LocalSessionDetail>({
      type: 'agent:fork-session',
      workspaceRoot: item.workspaceRoot,
      sessionId: item.id,
      title: options?.title,
      worktree: options?.worktree,
    })
    const bucket = ensureBucket(forked.id)
    bucket.standalone = !forked.workspaceRoot?.trim()
    bucket.messages = forked.messages || []
    bucket.workspaceRoot = forked.workspaceRoot || ''
    bucket.runStatus = 'idle'
    bucket.pendingApproval = null
    bucket.lastError = ''
    activeSessionId.value = forked.id
    await refreshSessions()
    return forked
  }

  /**
   * 按当前会话消息中的轮次列表异步水合底层 Checkpoint 快照，切仓或切会话后防竞态更新
   */
  const hydrateSessionDiffReview = async (sessionId: string): Promise<void> => {
    const diffStore = useDiffReviewStore()
    const bucket = sessionStates.value[sessionId]
    if (!bucket || bucket.standalone || !runtimeBridge.isElectronRuntimeAvailable()) {
      diffStore.replaceSessionDiffs([])
      return
    }
    const seen = new Set<string>()
    const turnIds: string[] = []
    for (const msg of bucket.messages) {
      const tid = msg.turnId?.trim()
      if (tid && !seen.has(tid)) {
        seen.add(tid)
        turnIds.push(tid)
      }
    }
    if (turnIds.length === 0) {
      diffStore.replaceSessionDiffs([])
      return
    }
    const res = await runtimeBridge
      .invoke<{ diffs?: FileDiffRecord[] }>({
        type: 'checkpoint:get-turn-diffs',
        turnIds,
      })
      .catch(() => ({ diffs: [] }))
    if (activeSessionId.value !== sessionId) return
    diffStore.replaceSessionDiffs(Array.isArray(res?.diffs) ? res.diffs : [])
  }

  /**
   * 新建对话会话（传 standalone=true 显式创建「不关联项目」自由会话；未传时延续当前关联状态）
   */
  const createNewSession = (options?: { standalone?: boolean }) => {
    const workspaceStore = useWorkspaceStore()
    const shouldBeStandalone =
      options?.standalone !== undefined
        ? options.standalone
        : !workspaceStore.workspaceRoot.trim() || isActiveSessionStandalone.value
    const nextId = createUuid()
    activeSessionId.value = nextId
    sessionStates.value[nextId] = createEmptyBucket(nextId, {
      standalone: shouldBeStandalone,
    })
    useDiffReviewStore().replaceSessionDiffs([])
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
    const nextId = createUuid()
    const bucket = createEmptyBucket(nextId)
    bucket.worktree = binding
    bucket.workspaceRoot = created.parentRepoRoot
    sessionStates.value[nextId] = bucket
    activeSessionId.value = nextId
    useDiffReviewStore().replaceSessionDiffs([])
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
      normalizeWorkspacePathKey(mainRoot) !==
        normalizeWorkspacePathKey(workspaceStore.workspaceRoot)
    ) {
      await workspaceStore.openWorkspace(mainRoot, { recordRecent: true })
    }
    await refreshSessions()
  }

  const selectSession = async (sessionId: string, workspaceRoot?: string) => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      const existingBucket = sessionStates.value[sessionId]
      activeSessionId.value = sessionId
      const bucket = ensureBucket(sessionId)
      bucket.unreadCompleted = false
      if (!existingBucket || existingBucket.messages.length === 0) {
        const previewDetail = PREVIEW_SESSION_DETAILS[sessionId]
        bucket.messages = previewDetail
          ? JSON.parse(JSON.stringify(previewDetail.messages))
          : []
        if (sessionId === 'preview-session-01') {
          bucket.runStatus = 'awaiting_approval'
          bucket.pendingApproval = {
            sessionId,
            messageId: 'preview-msg-asst-1',
            step: { ...PREVIEW_PENDING_APPROVAL_STEP },
          }
        } else {
          bucket.runStatus = 'idle'
          bucket.pendingApproval = null
        }
      }
      bucket.lastError = ''
      const diffStore = useDiffReviewStore()
      diffStore.replaceSessionDiffs(
        sessionId === 'preview-session-01' ? [{ ...PREVIEW_DIFF_RECORD }] : [],
      )
      return
    }

    const workspaceStore = useWorkspaceStore()
    const bucket = ensureBucket(sessionId)
    bucket.unreadCompleted = false
    const isBucketHot =
      bucket.runStatus === 'running' ||
      bucket.runStatus === 'awaiting_approval' ||
      bucket.messages.length > 0

    const sessionMeta = sessions.value.find((s) => s.id === sessionId)
    const hasExplicitRoot = workspaceRoot !== undefined
    const isStandaloneTarget = hasExplicitRoot
      ? !workspaceRoot.trim()
      : sessionMeta
        ? !sessionMeta.workspaceRoot.trim()
        : Boolean(bucket.standalone)
    const storageRoot = isStandaloneTarget
      ? ''
      : workspaceRoot ||
        bucket.workspaceRoot ||
        sessionMeta?.workspaceRoot ||
        workspaceStore.primaryProjectRoot

    let detail: LocalSessionDetail | null = null
    if (!isBucketHot) {
      detail = await runtimeBridge.invoke<LocalSessionDetail | null>({
        type: 'agent:load-session',
        sessionId,
        workspaceRoot: storageRoot,
      })
    }

    if (isStandaloneTarget) {
      bucket.standalone = true
      bucket.workspaceRoot = ''
      bucket.worktree = null
    } else {
      bucket.standalone = false
      const wt = bucket.worktree ?? detail?.worktree ?? sessionMeta?.worktree
      if (wt && !wt.cleanedAt) {
        const isOfflineRemoteWt = (() => {
          if (!isSshWorkspaceUri(wt.worktreePath)) return false
          const parsedWt = parseSshWorkspaceUri(wt.worktreePath)
          return !parsedWt || !useSshStore().isHostConnected(parsedWt.hostId)
        })()
        if (isOfflineRemoteWt) {
          // 远端主机未连接时保留绑定并展示重连横幅，避免误判为 Worktree 已清理
          workspaceStore.setPendingRemoteWorkspace(wt.worktreePath)
          bucket.worktree = wt
        } else {
          try {
            if (
              normalizeWorkspacePathKey(wt.worktreePath) !==
              normalizeWorkspacePathKey(workspaceStore.workspaceRoot)
            ) {
              await workspaceStore.openWorkspace(wt.worktreePath, {
                recordRecent: false,
                parentRepoRoot: wt.parentWorkspaceRoot,
              })
            }
            bucket.worktree = wt
          } catch {
            bucket.worktree = null
            await runtimeBridge
              .invoke({
                type: 'agent:mark-worktree-cleaned',
                workspaceRoot: wt.parentWorkspaceRoot,
                worktreePath: wt.worktreePath,
              })
              .catch(() => undefined)
            if (
              normalizeWorkspacePathKey(wt.parentWorkspaceRoot) !==
              normalizeWorkspacePathKey(workspaceStore.workspaceRoot)
            ) {
              await workspaceStore.openWorkspace(wt.parentWorkspaceRoot, { recordRecent: true })
            }
          }
        }
      } else {
        bucket.worktree = null
        if (
          storageRoot &&
          normalizeWorkspacePathKey(storageRoot) !==
            normalizeWorkspacePathKey(workspaceStore.workspaceRoot)
        ) {
          if (isSshWorkspaceUri(storageRoot)) {
            const parsed = parseSshWorkspaceUri(storageRoot)
            const sshStore = useSshStore()
            if (parsed && sshStore.isHostConnected(parsed.hostId)) {
              await workspaceStore.openWorkspace(storageRoot, { recordRecent: true })
            } else {
              workspaceStore.setPendingRemoteWorkspace(storageRoot)
            }
          } else {
            await workspaceStore.openWorkspace(storageRoot, { recordRecent: true })
          }
        }
      }

      if (storageRoot) {
        bucket.workspaceRoot = storageRoot
      }
    }
    if (!isBucketHot) {
      bucket.messages = detail?.messages || []
      bucket.runStatus = 'idle'
      bucket.pendingApproval = null
      bucket.lastError = ''
    }
    activeSessionId.value = sessionId
    const matchedSummary = sessions.value.find((s) => s.id === sessionId)
    if (matchedSummary?.unread) {
      void setSessionUnread(matchedSummary, false).catch(() => undefined)
    }
    await hydrateSessionDiffReview(sessionId)
  }

  const deleteSession = async (sessionId: string, workspaceRoot?: string) => {
    const authStore = useAuthStore()
    const existingBucket = sessionStates.value[sessionId]
    if (
      !authStore.isUiPreviewMode &&
      existingBucket &&
      (existingBucket.runStatus === 'running' ||
        existingBucket.runStatus === 'awaiting_approval')
    ) {
      await stopTask(sessionId).catch(() => undefined)
    }

    if (authStore.isUiPreviewMode) {
      sessions.value = sessions.value.filter((s) => s.id !== sessionId)
      delete sessionStates.value[sessionId]
      if (activeSessionId.value === sessionId) {
        createNewSession()
      }
      return
    }
    const workspaceStore = useWorkspaceStore()
    const targetSession = sessions.value.find((s) => s.id === sessionId)
    const resolvedWorkspaceRoot =
      workspaceRoot !== undefined
        ? workspaceRoot
        : targetSession !== undefined
          ? targetSession.workspaceRoot
          : existingBucket?.standalone
            ? ''
            : existingBucket?.workspaceRoot || workspaceStore.primaryProjectRoot
    await runtimeBridge.invoke({
      type: 'agent:delete-session',
      sessionId,
      workspaceRoot: resolvedWorkspaceRoot,
    })
    delete sessionStates.value[sessionId]
    for (const key of attachmentPreviewCache.keys()) {
      if (key.includes(`::${sessionId}::`)) {
        attachmentPreviewCache.delete(key)
      }
    }
    if (activeSessionId.value === sessionId) {
      createNewSession()
    }
    const layoutStore = useWorkbenchLayoutStore()
    if (layoutStore.secondarySessionPane?.sessionId === sessionId) {
      layoutStore.closeSecondarySessionPane()
    }
    await refreshSessions()
  }

  /**
   * 将已在 Runtime 中断或失活的会话运行桶与未收尾流式气泡收敛至可重试终态
   */
  const reconcileInterruptedBucket = (
    bucket: SessionRuntimeBucket,
    reason: string,
  ): boolean => {
    let changed = false
    if (bucket.runStatus === 'running' || bucket.runStatus === 'awaiting_approval') {
      bucket.runStatus = 'idle'
      bucket.pendingApproval = null
      bucket.lastError = reason
      changed = true
    } else if (bucket.pendingApproval) {
      bucket.pendingApproval = null
      changed = true
    }

    for (const msg of bucket.messages) {
      if (msg.status === 'streaming') {
        msg.status = 'error'
        msg.error = msg.error || reason
        changed = true
      }
      if (msg.reasoningStatus === 'thinking') {
        msg.reasoningStatus = 'stopped'
        changed = true
      }
      if (msg.segments?.length) {
        const nextSegs = finishActiveReasoningSegments(msg.segments, 'stopped')
        if (nextSegs !== msg.segments) {
          msg.segments = nextSegs
          changed = true
        }
      }
      if (msg.toolSteps?.some((s) => s.status === 'calling' || s.status === 'executing' || s.status === 'pending_approval')) {
        msg.toolSteps = msg.toolSteps.map((s) =>
          s.status === 'calling' || s.status === 'executing' || s.status === 'pending_approval'
            ? { ...s, status: 'error', error: s.error || reason }
            : s,
        )
        changed = true
      }
    }
    return changed
  }

  /**
   * 致命崩溃不再自动重启时立即解锁全部本地运行中会话桶，防止界面永久假死
   */
  const handleRuntimeProcessCrashed = (
    reason = '本地 Runtime 进程异常退出，当前执行已中止',
  ): void => {
    for (const bucket of Object.values(sessionStates.value)) {
      reconcileInterruptedBucket(bucket, reason)
    }
  }

  /**
   * 与 Runtime 同步当前后台活跃运行的会话快照，并收敛已在后端消亡的本地残留运行态
   */
  const syncActiveRunsFromRuntime = async (options?: {
    interruptReason?: string
  }): Promise<ActiveAgentRunSnapshot[]> => {
    if (!runtimeBridge.isElectronRuntimeAvailable()) return []
    let activeList: ActiveAgentRunSnapshot[]
    try {
      activeList = await runtimeBridge.invoke<ActiveAgentRunSnapshot[]>({
        type: 'agent:list-active-runs',
      })
    } catch {
      // RPC 失败时不误清本地状态，等待下次恢复对账
      return []
    }
    const activeIds = new Set<string>()
    for (const item of activeList) {
      activeIds.add(item.sessionId)
      const bucket = ensureBucket(item.sessionId)
      bucket.workspaceRoot = item.workspaceRoot
      bucket.standalone = !item.workspaceRoot?.trim()
      bucket.runStatus = item.status
      bucket.currentStepIndex = item.currentStep
      bucket.startedAt = item.startedAt
    }

    const reason =
      options?.interruptReason || '本地 Runtime 进程已重启，未完成的任务已中断，请重试'
    for (const [sid, bucket] of Object.entries(sessionStates.value)) {
      if (!activeIds.has(sid)) {
        reconcileInterruptedBucket(bucket, reason)
      }
    }

    if (activeSessionId.value) {
      await hydrateSessionDiffReview(activeSessionId.value).catch(() => undefined)
    }
    return activeList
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
    const freshId = createUuid()
    sessions.value = []
    sessionStates.value = {
      [freshId]: createEmptyBucket(freshId),
    }
    activeSessionId.value = freshId
    diffStore.clearAll()
  }

  const resolveRewindStorageRoot = (sid: string): string => {
    const workspaceStore = useWorkspaceStore()
    const bucket = sessionStates.value[sid]
    const targetSession = sessions.value.find((s) => s.id === sid)
    if (bucket?.standalone || (targetSession && !targetSession.workspaceRoot?.trim())) {
      return ''
    }
    return (
      targetSession?.workspaceRoot ||
      bucket?.worktree?.parentWorkspaceRoot ||
      bucket?.workspaceRoot ||
      workspaceStore.primaryProjectRoot ||
      ''
    )
  }

  const getRewindPreview = (targetMessageId: string) => {
    const diffStore = useDiffReviewStore()
    const sid = activeSessionId.value
    const bucket = sessionStates.value[sid]
    const list = bucket?.messages || []
    const targetIdx = list.findIndex((m) => m.id === targetMessageId)
    if (targetIdx === -1) return null

    const targetMessage = list[targetIdx]
    const removedMessages = list.slice(targetIdx)
    const seenTurns = new Set<string>()
    const turnIdsDesc: string[] = []
    // 逆序收集受影响轮次，确保多轮改写同一文件时按后改先撤的栈序还原基线
    for (let i = removedMessages.length - 1; i >= 0; i -= 1) {
      const tid = removedMessages[i].turnId
      if (tid && !seenTurns.has(tid)) {
        seenTurns.add(tid)
        turnIdsDesc.push(tid)
      }
    }

    const { affectedTurnIds, affectedFiles } =
      diffStore.getRewindTargetsForTurns(turnIdsDesc)

    return {
      targetMessage,
      removedCount: removedMessages.length,
      affectedTurnIds,
      affectedFiles,
    }
  }

  /**
   * 批量读取历史消息附带图片并转换为输入舱与剪贴板可直接消费的草稿对象
   */
  const hydrateMessageImagesToDrafts = async (
    images: LocalImageAttachmentMeta[] | undefined,
    sessionId: string = activeSessionId.value,
    workspaceRoot?: string,
  ): Promise<DraftImageAttachment[]> => {
    if (!images || images.length === 0) return []
    const resolvedRoot =
      workspaceRoot !== undefined ? workspaceRoot : resolveRewindStorageRoot(sessionId)
    const restored: DraftImageAttachment[] = []
    for (const meta of images) {
      const dataUrl = await resolveAttachmentPreview(meta, {
        sessionId,
        workspaceRoot: resolvedRoot,
      })
      if (!dataUrl) continue
      restored.push(createDraftFromResolvedAttachment(meta, dataUrl))
    }
    return restored
  }

  const resolveSessionStorageRootForUi = (
    sessionId?: string,
    workspaceRoot?: string,
  ): string => {
    const workspaceStore = useWorkspaceStore()
    const sid = sessionId || activeSessionId.value
    const bucket = sessionStates.value[sid]
    const sessionMeta = sessions.value.find((s) => s.id === sid)
    const isStandaloneTarget =
      workspaceRoot !== undefined
        ? !workspaceRoot.trim()
        : Boolean(bucket?.standalone) ||
          (sessionMeta
            ? !sessionMeta.workspaceRoot.trim()
            : !bucket?.workspaceRoot?.trim() && !workspaceStore.workspaceRoot.trim())
    return isStandaloneTarget
      ? ''
      : workspaceRoot ||
        bucket?.workspaceRoot ||
        bucket?.worktree?.parentWorkspaceRoot ||
        sessionMeta?.workspaceRoot ||
        workspaceStore.primaryProjectRoot ||
        workspaceStore.workspaceRoot
  }

  /**
   * 轻量探测待发送草稿文件元信息（工作表、页数、行数、编码与估算 Token）
   */
  const inspectDraftFile = async (params: {
    sourcePath?: string
    name?: string
    dataBase64?: string
    workspaceRelativePath?: string
  }): Promise<DraftFileInspectionResult | null> => {
    if (!runtimeBridge.isElectronRuntimeAvailable()) return null
    return runtimeBridge.invoke<DraftFileInspectionResult>({
      type: 'file:inspect-draft',
      sourcePath: params.sourcePath,
      name: params.name,
      dataBase64: params.dataBase64,
      workspaceRelativePath: params.workspaceRelativePath,
    })
  }

  /**
   * 读取草稿文件、已落盘消息附件或助手产物的结构化预览载荷
   */
  const resolveFilePreview = async (params: {
    sessionId?: string
    workspaceRoot?: string
    attachmentFileName?: string
    sourcePath?: string
    dataBase64?: string
    workspaceRelativePath?: string
    name?: string
    sheet?: string
    maxRows?: number
    maxLines?: number
  }): Promise<LocalFilePreviewPayload> => {
    if (!runtimeBridge.isElectronRuntimeAvailable()) {
      throw new Error('离线预览模式暂不支持解析本地文件内容')
    }
    const sid = params.sessionId || activeSessionId.value
    const storageRoot = resolveSessionStorageRootForUi(sid, params.workspaceRoot)
    return runtimeBridge.invoke<LocalFilePreviewPayload>({
      type: 'session:read-file-preview',
      workspaceRoot: storageRoot,
      sessionId: sid,
      attachmentFileName: params.attachmentFileName,
      sourcePath: params.sourcePath,
      dataBase64: params.dataBase64,
      workspaceRelativePath: params.workspaceRelativePath,
      name: params.name,
      sheet: params.sheet,
      maxRows: params.maxRows,
      maxLines: params.maxLines,
    })
  }

  /**
   * 将消息内已落盘文件元数据还原为输入舱可编辑草稿数组（撤回、编辑、复合复制共用）
   */
  const hydrateMessageFilesToDrafts = (
    files: LocalFileAttachmentMeta[] | undefined,
    sessionId?: string,
    workspaceRoot?: string,
  ): DraftFileAttachment[] => {
    if (!files || files.length === 0) return []
    const sid = sessionId || activeSessionId.value
    const storageRoot = resolveSessionStorageRootForUi(sid, workspaceRoot)
    return files.map((meta) =>
      createDraftFromPersistedFile(meta, { sessionId: sid, workspaceRoot: storageRoot }),
    )
  }

  /**
   * 撤回当前会话至目标消息之前，并按需逆序回滚受影响轮次的本地文件 Checkpoint（同时还原原消息图片与文件附件）
   */
  const rewindToMessage = async (
    targetMessageId: string,
    options: { revertFiles: boolean },
  ) => {
    if (isRunning.value || runStatus.value === 'awaiting_approval') {
      throw new Error('当前任务正在运行，请先停止生成后再撤回或编辑')
    }
    const sid = activeSessionId.value
    const bucket = sessionStates.value[sid]
    if (!bucket) return null

    const preview = getRewindPreview(targetMessageId)
    if (!preview) {
      throw new Error('目标消息不存在，无法撤回')
    }

    const storageRoot = resolveRewindStorageRoot(sid)
    const restoredImages = await hydrateMessageImagesToDrafts(
      preview.targetMessage.images,
      sid,
      storageRoot,
    )
    const restoredFiles = hydrateMessageFilesToDrafts(
      preview.targetMessage.files,
      sid,
      storageRoot,
    )

    const authStore = useAuthStore()
    const diffStore = useDiffReviewStore()
    if (options.revertFiles && preview.affectedTurnIds.length > 0) {
      for (const tid of preview.affectedTurnIds) {
        await diffStore.revertTurn(tid)
      }
    }

    const targetIdx = bucket.messages.findIndex((m) => m.id === targetMessageId)
    let nextMessages = bucket.messages.slice(0, Math.max(0, targetIdx))
    let localOnlyFallback = false
    if (!authStore.isUiPreviewMode) {
      try {
        const res = await runtimeBridge.invoke<{
          messages: LocalAgentMessage[]
          removedCount: number
        }>({
          type: 'agent:rewind-session',
          workspaceRoot: storageRoot,
          sessionId: sid,
          targetMessageId,
        })
        nextMessages = res.messages
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err)
        // 仅当内存态消息尚未落盘或与磁盘快照失步时，降级为本地视图撤回并回填草稿，避免报错轮次卡死
        if (
          errMsg.includes('目标消息不存在') ||
          errMsg.includes('目标会话不存在或尚未落盘')
        ) {
          localOnlyFallback = true
        } else {
          throw err
        }
      }
    }

    bucket.messages = nextMessages
    bucket.lastError = ''
    bucket.runStatus = 'idle'
    bucket.pendingApproval = null
    if (nextMessages.length === 0) {
      bucket.titleHint = ''
    }
    const now = Date.now()
    sessions.value = sessions.value.map((s) =>
      s.id === sid ? { ...s, messageCount: nextMessages.length, updatedAt: now } : s,
    )
    return {
      targetMessage: preview.targetMessage,
      restoredImages,
      restoredFiles,
      removedCount: preview.removedCount,
      localOnlyFallback,
    }
  }

  /**
   * 原地编辑已发送用户消息并从该节点重新发起对话（按需保留或筛选原有图片与文件附件）
   */
  const editMessageAndResend = async (
    targetMessageId: string,
    nextContent: string,
    options: { revertFiles: boolean; keptImageIds?: string[]; keptFileIds?: string[] },
  ) => {
    const cleanText = nextContent.trim()
    const sid = activeSessionId.value
    const preview = getRewindPreview(targetMessageId)
    if (!preview) {
      throw new Error('目标消息不存在，无法编辑')
    }
    const keptImageSet = Array.isArray(options.keptImageIds)
      ? new Set(options.keptImageIds)
      : null
    const sourceImages = (preview.targetMessage.images || []).filter(
      (meta) => !keptImageSet || keptImageSet.has(meta.id),
    )
    const keptFileSet = Array.isArray(options.keptFileIds)
      ? new Set(options.keptFileIds)
      : null
    const sourceFiles = (preview.targetMessage.files || []).filter(
      (meta) => !keptFileSet || keptFileSet.has(meta.id),
    )
    if (!cleanText && sourceImages.length === 0 && sourceFiles.length === 0) {
      throw new Error('消息内容不能为空')
    }

    const storageRoot = resolveRewindStorageRoot(sid)
    const restoredDrafts = await hydrateMessageImagesToDrafts(
      sourceImages,
      sid,
      storageRoot,
    )
    const restoredImages = restoredDrafts.map(toRuntimeImageInput)
    const restoredFileDrafts = hydrateMessageFilesToDrafts(sourceFiles, sid, storageRoot)
    const restoredFiles = restoredFileDrafts.map(toRuntimeFileInput)

    await rewindToMessage(targetMessageId, { revertFiles: options.revertFiles })
    await startTask(cleanText, [], {
      images: restoredImages.length > 0 ? restoredImages : undefined,
      files: restoredFiles.length > 0 ? restoredFiles : undefined,
    })
  }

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
        throw new Error('已启用自有 Key (BYOK)，请先在「模型与自有 Key」完善 Base URL、API Key 与模型 ID')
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

    // 若新会话尚未落盘，先乐观登记至侧栏对应分区（项目下或「会话」分区），便于切走后随时查看并发进度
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
      })
    } catch (err) {
      bucket.runStatus = 'idle'
      bucket.lastError = err instanceof Error ? err.message : String(err)
      throw err
    }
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
  ) => {
    const sid = targetSessionId || activeSessionId.value
    const bucket = ensureBucket(sid)
    const pending = bucket.pendingApproval
    if (!pending?.step.approvalId) return
    const effectiveTrustReadonly = decision === 'approved' && trustReadonly
    const effectiveTrustMcpServerId = decision === 'approved' ? trustMcpServerId : undefined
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
      case 'agent:reasoning-delta': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target) {
          target.reasoning = `${target.reasoning || ''}${event.delta}`
          target.reasoningStatus = 'thinking'
          target.segments = appendReasoningToSegments(
            target.segments || [],
            event.delta,
          )
        }
        break
      }
      case 'agent:reasoning-done': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
        if (target) {
          if (target.reasoning) {
            target.reasoningStatus = 'done'
          }
          target.segments = finishActiveReasoningSegments(
            target.segments || [],
            'done',
          )
        }
        break
      }
      case 'agent:answer-delta': {
        const target = bucket.messages.find((m) => m.id === event.messageId)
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
        const target = bucket.messages.find((m) => m.id === event.messageId)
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
          target.status =
            event.status === 'max_steps_reached' ? 'done' : event.status
          target.usage = event.usage ?? target.usage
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
        void refreshSessions().catch(() => undefined)
        break
      }
    }
  }

  return {
    models,
    selectedModelId,
    effectiveModelId,
    selectedModel,
    activeModelSupportsVision,
    recommendedVisionModel,
    switchToRecommendedVisionModel,
    resolveAttachmentPreview,
    inspectDraftFile,
    resolveFilePreview,
    hydrateMessageImagesToDrafts,
    hydrateMessageFilesToDrafts,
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
    sessionStates,
    pinnedSessions,
    archivedSessions,
    standaloneSessions,
    groupedSessionsByProject,
    activeSessionId,
    activeWorktree,
    isActiveSessionStandalone,
    setActiveSessionStandalone,
    messages,
    runStatus,
    currentStepIndex,
    pendingApproval,
    lastError,
    isRunning,
    getSessionBadgeStatus,
    concurrentMissions,
    backgroundRunningCount,
    pendingApprovalsCount,
    loadModels,
    refreshSessions,
    syncActiveRunsFromRuntime,
    handleRuntimeProcessCrashed,
    togglePinSession,
    renameSession,
    setSessionUnread,
    setSessionArchived,
    loadSessionDetail,
    getSessionFilePath,
    forkSession,
    createNewSession,
    createWorktreeSession,
    exitWorktreeToMainRepo,
    selectSession,
    deleteSession,
    getRewindPreview,
    rewindToMessage,
    editMessageAndResend,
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

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useAgentTaskStore, import.meta.hot))
}
