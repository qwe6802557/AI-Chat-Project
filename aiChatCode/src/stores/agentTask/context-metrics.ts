import { computed, type ComputedRef, type Ref, type WritableComputedRef } from 'vue'
import type { SharedAiModel } from '@erj/shared'
import type {
  AgentExecutionMode,
  DraftFileInspectionResult,
  LocalAgentMessage,
  LocalFileAttachmentMeta,
  LocalFilePreviewPayload,
  LocalImageAttachmentMeta,
  LocalSessionSummary,
} from '../../../electron/ipc/protocol'
import { getActiveChatModels } from '@/api/model'
import { runtimeBridge } from '@/services/runtime-bridge'
import {
  createDraftFromPersistedFile,
  type DraftFileAttachment,
} from '@/utils/file-attachment'
import {
  createDraftFromResolvedAttachment,
  type DraftImageAttachment,
} from '@/utils/image-attachment'
import { useEcosystemStore } from '../ecosystem'
import { useWorkbenchLayoutStore } from '../workbenchLayout'
import { useWorkspaceStore } from '../workspace'
import {
  type ActiveTaskStepsSummary,
  type ContextWindowBreakdown,
  type LatestCommandVerification,
  type SessionRuntimeBucket,
  normalizeWorkspacePathKey,
} from './types'

export interface AgentContextMetricsDeps {
  models: Ref<SharedAiModel[]>
  selectedModelId: Ref<string>
  mode: Ref<AgentExecutionMode>
  sessions: Ref<LocalSessionSummary[]>
  activeSessionId: Ref<string>
  sessionStates: Ref<Record<string, SessionRuntimeBucket>>
  isActiveSessionStandalone: ComputedRef<boolean>
  messages: WritableComputedRef<LocalAgentMessage[]>
}

/**
 * 构建模型路由、视觉能力、上下文 Token 占用估算、任务遥测与附件预览水合逻辑
 */
export function createAgentContextMetrics(deps: AgentContextMetricsDeps) {
  const {
    models,
    selectedModelId,
    mode,
    sessions,
    activeSessionId,
    sessionStates,
    isActiveSessionStandalone,
    messages,
  } = deps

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

  const activeModelSupportsVision = computed(() => {
    const layoutStore = useWorkbenchLayoutStore()
    if (layoutStore.isByokActive) return true
    return Boolean(selectedModel.value?.supportsVision)
  })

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

  const attachmentPreviewCache = new Map<string, string | null>()

  const buildAttachmentCacheKey = (
    workspaceRoot: string,
    sessionId: string,
    attachmentFileName: string,
  ): string =>
    `${workspaceRoot.trim() ? normalizeWorkspacePathKey(workspaceRoot) : '__standalone__'}::${sessionId}::${attachmentFileName}`

  const clearSessionAttachmentCache = (sessionId: string) => {
    for (const key of attachmentPreviewCache.keys()) {
      if (key.includes(`::${sessionId}::`)) {
        attachmentPreviewCache.delete(key)
      }
    }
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

  const resolveAttachmentPreview = async (
    meta: LocalImageAttachmentMeta,
    options?: { sessionId?: string; workspaceRoot?: string },
  ): Promise<string | null> => {
    if (meta.previewDataUrl) return meta.previewDataUrl
    if (!meta.attachmentFileName) return null

    const sid = options?.sessionId || activeSessionId.value
    const storageRoot = resolveSessionStorageRootForUi(sid, options?.workspaceRoot)
    const cacheKey = buildAttachmentCacheKey(storageRoot, sid, meta.attachmentFileName)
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

  const hydrateMessageImagesToDrafts = async (
    images: LocalImageAttachmentMeta[] | undefined,
    sessionId: string = activeSessionId.value,
    workspaceRoot?: string,
  ): Promise<DraftImageAttachment[]> => {
    if (!images || images.length === 0) return []
    const resolvedRoot =
      workspaceRoot !== undefined
        ? workspaceRoot
        : resolveSessionStorageRootForUi(sessionId)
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

  const maxContextWindow = computed(() => selectedModel.value?.contextLength || 128_000)

  const instructionsContextTokens = computed(() => {
    const ecosystemStore = useEcosystemStore()
    const builtinToolCount = isActiveSessionStandalone.value ? 0 : mode.value === 'agent' ? 8 : 4
    let total = (isActiveSessionStandalone.value ? 320 : 480) + builtinToolCount * 165

    for (const srv of ecosystemStore.mcpServers) {
      if (srv.status !== 'connected') continue
      for (const tool of srv.tools) {
        const schemaChars = JSON.stringify(tool.inputSchema || {}).length
        const chars = tool.qualifiedName.length + (tool.description?.length || 0) + schemaChars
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
            rawCmd === 'syntax-skip' ? step.summary || '无适用静态检查器，跳过门禁' : rawCmd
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

  return {
    effectiveModelId,
    selectedModel,
    activeModelSupportsVision,
    recommendedVisionModel,
    switchToRecommendedVisionModel,
    ensureDualModelDefaults,
    loadModels,
    resolveAttachmentPreview,
    clearSessionAttachmentCache,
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
  }
}
