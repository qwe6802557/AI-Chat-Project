import { computed, ref } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import type { SharedAiModel } from '@erj/shared'
import type {
  AgentExecutionMode,
  ExecutionPermissionMode,
  LocalAgentMessage,
  LocalSessionSummary,
  SandboxExecutionMode,
  SessionWorktreeBinding,
} from '../../electron/ipc/protocol'
import { createAgentContextMetrics } from './agentTask/context-metrics'
import { createAgentSessionActions } from './agentTask/session-actions'
import { createAgentRunAndEventActions } from './agentTask/stream-events'
import {
  PERMISSION_POLICY_STORAGE_KEY,
  type ActiveTaskStepsSummary,
  type ConcurrentSessionMissionItem,
  type ContextWindowBreakdown,
  type LatestCommandVerification,
  type ProjectSessionGroup,
  type SessionPendingApproval,
  type SessionRunStatus,
  type SessionRuntimeBucket,
  createEmptyBucket,
  createUuid,
  extractProjectName,
  loadPermissionPolicy,
  normalizeWorkspacePathKey,
} from './agentTask/types'
import { useWorkspaceStore } from './workspace'

export type {
  ActiveTaskStepsSummary,
  ConcurrentSessionMissionItem,
  ContextWindowBreakdown,
  LatestCommandVerification,
  ProjectSessionGroup,
  SessionPendingApproval,
  SessionRunStatus,
  SessionRuntimeBucket,
}

export const useAgentTaskStore = defineStore('agentTask', () => {
  const initialPolicy = loadPermissionPolicy()
  const models = ref<SharedAiModel[]>([])
  const selectedModelId = ref<string>('')
  const mode = ref<AgentExecutionMode>('agent')
  const permissionMode = ref<ExecutionPermissionMode>(initialPolicy.permissionMode)
  const requireEditApproval = ref(initialPolicy.requireEditApproval)
  const trustReadonlyCommands = ref(initialPolicy.trustReadonlyCommands)
  const secretRedactionEnabled = ref(initialPolicy.secretRedactionEnabled)
  const sandboxMode = ref<SandboxExecutionMode>(initialPolicy.sandboxMode)
  const sandboxAllowNetwork = ref(initialPolicy.sandboxAllowNetwork)
  const sandboxDockerImage = ref(initialPolicy.sandboxDockerImage)

  const persistPermissionPolicy = () => {
    try {
      localStorage.setItem(
        PERMISSION_POLICY_STORAGE_KEY,
        JSON.stringify({
          permissionMode: permissionMode.value,
          requireEditApproval: requireEditApproval.value,
          trustReadonlyCommands: trustReadonlyCommands.value,
          secretRedactionEnabled: secretRedactionEnabled.value,
          sandboxMode: sandboxMode.value,
          sandboxAllowNetwork: sandboxAllowNetwork.value,
          sandboxDockerImage: sandboxDockerImage.value,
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

  const setSecretRedactionEnabled = (enabled: boolean) => {
    secretRedactionEnabled.value = enabled
    persistPermissionPolicy()
  }

  const setSandboxMode = (nextMode: SandboxExecutionMode) => {
    sandboxMode.value = nextMode
    persistPermissionPolicy()
  }

  const setSandboxAllowNetwork = (enabled: boolean) => {
    sandboxAllowNetwork.value = enabled
    persistPermissionPolicy()
  }

  const setSandboxDockerImage = (image: string) => {
    sandboxDockerImage.value = image.trim() || 'node:22-alpine'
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

  const pinnedSessions = computed(() =>
    sessions.value.filter((s) => Boolean(s.pinned) && !s.archived),
  )

  const archivedSessions = computed<LocalSessionSummary[]>(() =>
    sessions.value.filter((s) => Boolean(s.archived)),
  )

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

  const contextMetrics = createAgentContextMetrics({
    models,
    selectedModelId,
    mode,
    sessions,
    activeSessionId,
    sessionStates,
    isActiveSessionStandalone,
    messages,
  })

  const runActions = createAgentRunAndEventActions({
    selectedModelId,
    effectiveModelId: contextMetrics.effectiveModelId,
    selectedModel: contextMetrics.selectedModel,
    activeModelSupportsVision: contextMetrics.activeModelSupportsVision,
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
    refreshSessions: () => sessionActions.refreshSessions(),
  })

  const sessionActions = createAgentSessionActions({
    models,
    selectedModelId,
    sessions,
    activeSessionId,
    sessionStates,
    activeWorktree,
    isActiveSessionStandalone,
    messages,
    runStatus,
    currentStepIndex,
    pendingApproval,
    isRunning,
    ensureBucket,
    ensureDualModelDefaults: contextMetrics.ensureDualModelDefaults,
    clearSessionAttachmentCache: contextMetrics.clearSessionAttachmentCache,
    hydrateMessageImagesToDrafts: contextMetrics.hydrateMessageImagesToDrafts,
    hydrateMessageFilesToDrafts: contextMetrics.hydrateMessageFilesToDrafts,
    stopTask: runActions.stopTask,
    startTask: runActions.startTask,
  })

  return {
    models,
    selectedModelId,
    effectiveModelId: contextMetrics.effectiveModelId,
    selectedModel: contextMetrics.selectedModel,
    activeModelSupportsVision: contextMetrics.activeModelSupportsVision,
    recommendedVisionModel: contextMetrics.recommendedVisionModel,
    switchToRecommendedVisionModel: contextMetrics.switchToRecommendedVisionModel,
    resolveAttachmentPreview: contextMetrics.resolveAttachmentPreview,
    inspectDraftFile: contextMetrics.inspectDraftFile,
    resolveFilePreview: contextMetrics.resolveFilePreview,
    hydrateMessageImagesToDrafts: contextMetrics.hydrateMessageImagesToDrafts,
    hydrateMessageFilesToDrafts: contextMetrics.hydrateMessageFilesToDrafts,
    maxContextWindow: contextMetrics.maxContextWindow,
    contextBreakdown: contextMetrics.contextBreakdown,
    estimatedContextTokens: contextMetrics.estimatedContextTokens,
    contextUsagePercent: contextMetrics.contextUsagePercent,
    latestTurnTelemetry: contextMetrics.latestTurnTelemetry,
    activeTaskSteps: contextMetrics.activeTaskSteps,
    latestCommandVerification: contextMetrics.latestCommandVerification,
    mode,
    permissionMode,
    requireEditApproval,
    trustReadonlyCommands,
    secretRedactionEnabled,
    sandboxMode,
    sandboxAllowNetwork,
    sandboxDockerImage,
    setPermissionMode,
    setRequireEditApproval,
    setTrustReadonlyCommands,
    setSecretRedactionEnabled,
    setSandboxMode,
    setSandboxAllowNetwork,
    setSandboxDockerImage,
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
    loadModels: contextMetrics.loadModels,
    ...sessionActions,
    ...runActions,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useAgentTaskStore, import.meta.hot))
}
