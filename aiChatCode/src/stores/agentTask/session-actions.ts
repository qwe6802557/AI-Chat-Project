import type { ComputedRef, Ref, WritableComputedRef } from 'vue'
import type { SharedAiModel } from '@erj/shared'
import type {
  ActiveAgentRunSnapshot,
  ContextMentionPayload,
  FileDiffRecord,
  LocalAgentMessage,
  LocalFileAttachmentInput,
  LocalFileAttachmentMeta,
  LocalImageAttachmentInput,
  LocalImageAttachmentMeta,
  LocalSessionDetail,
  LocalSessionSummary,
  ProposedExecutionPlan,
  SessionWorktreeBinding,
} from '../../../electron/ipc/protocol'
import { isSshWorkspaceUri, parseSshWorkspaceUri } from '../../../electron/ipc/workspace-uri'
import {
  PREVIEW_DIFF_RECORD,
  PREVIEW_MODELS,
  PREVIEW_PENDING_APPROVAL_STEP,
  PREVIEW_SESSIONS,
  PREVIEW_SESSION_DETAILS,
} from '@/demo/preview-fixtures'
import { runtimeBridge } from '@/services/runtime-bridge'
import { toRuntimeFileInput, type DraftFileAttachment } from '@/utils/file-attachment'
import { toRuntimeImageInput, type DraftImageAttachment } from '@/utils/image-attachment'
import { useAuthStore } from '../auth'
import { useDiffReviewStore } from '../diffReview'
import { useSshStore } from '../ssh'
import { useWorkbenchLayoutStore } from '../workbenchLayout'
import { useWorkspaceStore } from '../workspace'
import {
  type SessionPendingApproval,
  type SessionRunStatus,
  type SessionRuntimeBucket,
  createEmptyBucket,
  createUuid,
  normalizeWorkspacePathKey,
  reconcileInterruptedBucket,
} from './types'

export interface AgentSessionActionsDeps {
  models: Ref<SharedAiModel[]>
  selectedModelId: Ref<string>
  sessions: Ref<LocalSessionSummary[]>
  activeSessionId: Ref<string>
  sessionStates: Ref<Record<string, SessionRuntimeBucket>>
  activeWorktree: WritableComputedRef<SessionWorktreeBinding | null>
  isActiveSessionStandalone: ComputedRef<boolean>
  messages: WritableComputedRef<LocalAgentMessage[]>
  runStatus: WritableComputedRef<SessionRunStatus>
  currentStepIndex: WritableComputedRef<number>
  pendingApproval: WritableComputedRef<SessionPendingApproval | null>
  isRunning: ComputedRef<boolean>
  ensureBucket: (sessionId: string) => SessionRuntimeBucket
  ensureDualModelDefaults: () => void
  clearSessionAttachmentCache: (sessionId: string) => void
  hydrateMessageImagesToDrafts: (
    images: LocalImageAttachmentMeta[] | undefined,
    sessionId?: string,
    workspaceRoot?: string,
  ) => Promise<DraftImageAttachment[]>
  hydrateMessageFilesToDrafts: (
    files: LocalFileAttachmentMeta[] | undefined,
    sessionId?: string,
    workspaceRoot?: string,
  ) => DraftFileAttachment[]
  stopTask: (targetSessionId?: string) => Promise<void>
  startTask: (
    prompt: string,
    mentionedFiles?: string[],
    options?: {
      contextMentions?: ContextMentionPayload[]
      images?: LocalImageAttachmentInput[]
      files?: LocalFileAttachmentInput[]
      activatedSkills?: string[]
      approvedPlan?: ProposedExecutionPlan
    },
  ) => Promise<void>
}

/**
 * 构建会话列表 CRUD、切换/Worktree 隔离、运行态对账、撤回编辑与离线预览动作集
 */
export function createAgentSessionActions(deps: AgentSessionActionsDeps) {
  const {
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
  } = deps

  const refreshSessions = async () => {
    if (!runtimeBridge.isElectronRuntimeAvailable()) return
    const workspaceStore = useWorkspaceStore()
    const roots = Array.from(
      new Set(
        [workspaceStore.primaryProjectRoot, ...workspaceStore.recentWorkspaces].filter(Boolean),
      ),
    )
    sessions.value = await runtimeBridge.invoke<LocalSessionSummary[]>({
      type: 'agent:list-all-sessions',
      workspaceRoots: roots,
    })
  }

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
      sessions.value = sessions.value.map((s) => (s.id === item.id ? { ...s, unread } : s))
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
        s.id === item.id ? { ...s, archived, pinned: archived ? false : s.pinned } : s,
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
      await deps.stopTask(sessionId).catch(() => undefined)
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
    deps.clearSessionAttachmentCache(sessionId)
    if (activeSessionId.value === sessionId) {
      createNewSession()
    }
    const layoutStore = useWorkbenchLayoutStore()
    if (layoutStore.secondarySessionPane?.sessionId === sessionId) {
      layoutStore.closeSecondarySessionPane()
    }
    await refreshSessions()
  }

  const handleRuntimeProcessCrashed = (
    reason = '本地 Runtime 进程异常退出，当前执行已中止',
  ): void => {
    for (const bucket of Object.values(sessionStates.value)) {
      reconcileInterruptedBucket(bucket, reason)
    }
  }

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
    const restoredImages = await deps.hydrateMessageImagesToDrafts(
      preview.targetMessage.images,
      sid,
      storageRoot,
    )
    const restoredFiles = deps.hydrateMessageFilesToDrafts(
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
    const restoredDrafts = await deps.hydrateMessageImagesToDrafts(
      sourceImages,
      sid,
      storageRoot,
    )
    const restoredImages = restoredDrafts.map(toRuntimeImageInput)
    const restoredFileDrafts = deps.hydrateMessageFilesToDrafts(sourceFiles, sid, storageRoot)
    const restoredFiles = restoredFileDrafts.map(toRuntimeFileInput)

    await rewindToMessage(targetMessageId, { revertFiles: options.revertFiles })
    await deps.startTask(cleanText, [], {
      images: restoredImages.length > 0 ? restoredImages : undefined,
      files: restoredFiles.length > 0 ? restoredFiles : undefined,
    })
  }

  const hydratePreviewSession = () => {
    const diffStore = useDiffReviewStore()
    models.value = [...PREVIEW_MODELS]
    selectedModelId.value = PREVIEW_MODELS[0]?.modelId || ''
    deps.ensureDualModelDefaults()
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

  return {
    refreshSessions,
    createNewSession,
    togglePinSession,
    renameSession,
    setSessionUnread,
    setSessionArchived,
    loadSessionDetail,
    getSessionFilePath,
    forkSession,
    createWorktreeSession,
    exitWorktreeToMainRepo,
    selectSession,
    deleteSession,
    handleRuntimeProcessCrashed,
    syncActiveRunsFromRuntime,
    getRewindPreview,
    rewindToMessage,
    editMessageAndResend,
    hydratePreviewSession,
    resetPreviewSession,
  }
}
