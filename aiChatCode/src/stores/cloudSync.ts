import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  SharedCoreProfile,
  SharedKnowledgeBaseSummary,
  SharedKnowledgeChunkContext,
  SharedKnowledgeDocumentSummary,
  SharedMemoryCategory,
  SharedMemoryItem,
  SharedRagChunkHit,
} from '@erj/shared'
import type {
  CloudRagCitationItem,
  RuntimeEvent,
  WorkspaceCloudPrefs,
} from '../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from './agentTask'
import { useAuthStore } from './auth'
import { useWorkbenchLayoutStore } from './workbenchLayout'
import { useWorkspaceStore } from './workspace'

export type CloudMemoryScopeMode = 'workspace' | 'code' | 'all'

export interface KnowledgePreviewState {
  chunkId: string
  title: string
  kbName: string
  knowledgeBaseId?: string
  score?: number
  loading: boolean
  error?: string
  context?: SharedKnowledgeChunkContext
  fallbackContent?: string
}

const DEFAULT_PREFS: WorkspaceCloudPrefs = {
  workspaceRoot: '',
  boundKnowledgeBaseIds: [],
  memoryAutoRecall: true,
  memoryAutoExtract: true,
  includeGlobalChatMemory: false,
  updatedAt: 0,
}

const PREVIEW_KNOWLEDGE_BASES: SharedKnowledgeBaseSummary[] = [
  {
    id: 'preview-kb-arch',
    name: 'aiChatProjects 架构规范库',
    description: 'TypeORM 迁移约束、API 契约与 Prompt Cache 最佳实践',
    documentCount: 4,
    chunkCount: 68,
    isActive: true,
  },
  {
    id: 'preview-kb-ui',
    name: 'Stitch 视觉设计规范',
    description: 'Light / Dark 极简工作台色彩 Tokens 与字号阶梯指南',
    documentCount: 2,
    chunkCount: 31,
    isActive: true,
  },
]

const PREVIEW_DOCUMENTS_BY_KB: Record<string, SharedKnowledgeDocumentSummary[]> = {
  'preview-kb-arch': [
    {
      id: 'preview-doc-1',
      knowledgeBaseId: 'preview-kb-arch',
      title: 'aiChatNode 混合 RAG 与记忆分层契约.md',
      fileName: 'aiChatNode-hybrid-rag-contract.md',
      fileType: 'md',
      status: 'completed',
      chunkCount: 24,
    },
    {
      id: 'preview-doc-2',
      knowledgeBaseId: 'preview-kb-arch',
      title: 'Electron IPC 安全隔离与权限分级规范.md',
      fileName: 'electron-ipc-security.md',
      fileType: 'md',
      status: 'completed',
      chunkCount: 19,
    },
  ],
  'preview-kb-ui': [
    {
      id: 'preview-doc-3',
      knowledgeBaseId: 'preview-kb-ui',
      title: 'tokens.css 语义色板与 Bento 密度标准.md',
      fileName: 'tokens-bento-spec.md',
      fileType: 'md',
      status: 'completed',
      chunkCount: 15,
    },
  ],
}

const PREVIEW_CORE_PROFILE: SharedCoreProfile = {
  id: 'preview-profile-1',
  userId: 'preview-user',
  rawSummary: '全栈工程师，偏好 TypeScript 严格模式、Karpathy 最小外科式重构以及中文技术沟通。',
  preferences: {
    language: 'zh-CN',
    codeStyle: 'minimal-surgical-diff',
  },
  facts: {
    migrationRule: 'aiChatNode 禁止 synchronize: true，数据库变更统一使用显式 TypeORM Migration',
    uiRule: 'ERJ Code 同时支持 Light (#FFFFFF) 与 Dark (#070708) 主题且避免使用旋转图标加载器',
  },
  version: 1,
}

const PREVIEW_MEMORIES: SharedMemoryItem[] = [
  {
    id: 'preview-mem-1',
    userId: 'preview-user',
    category: 'preference',
    content: '前端弹窗与列表统一使用 JetBrains Mono 等宽数字（tabular-nums）呈现相似度与分块序号',
    dateKey: '2026-12-17',
    source: 'code',
    workspaceKey: 'preview-ws',
  },
  {
    id: 'preview-mem-2',
    userId: 'preview-user',
    category: 'decision',
    content: '云端 RAG 检索默认启用 Hybrid 向量+BM25 重排，并支持通过分屏区只读查看前后相邻切片',
    dateKey: '2026-12-17',
    source: 'code',
    workspaceKey: 'preview-ws',
  },
]

export const useCloudSyncStore = defineStore('cloudSync', () => {
  const authStore = useAuthStore()
  const workspaceStore = useWorkspaceStore()
  const agentStore = useAgentTaskStore()
  const layoutStore = useWorkbenchLayoutStore()

  const authSynced = ref(false)
  const loadingKnowledgeBases = ref(false)
  const loadingDocsByKb = ref<Record<string, boolean>>({})
  const loadingPrefs = ref(false)
  const loadingProfile = ref(false)
  const loadingMemories = ref(false)
  const extractingSession = ref(false)
  const distillingProfile = ref(false)
  const lastError = ref('')

  const knowledgeBases = ref<SharedKnowledgeBaseSummary[]>([])
  const documentsByKb = ref<Record<string, SharedKnowledgeDocumentSummary[]>>({})
  const workspacePrefs = ref<WorkspaceCloudPrefs>({ ...DEFAULT_PREFS })

  const coreProfile = ref<SharedCoreProfile | null>(null)
  const dailyMemories = ref<SharedMemoryItem[]>([])
  const memoryTotal = ref(0)
  const memoryPage = ref(1)
  const memoryTotalPages = ref(1)
  const memoryScopeMode = ref<CloudMemoryScopeMode>('workspace')

  const lastExtractedNotice = ref<{
    sessionId: string
    extractedCount: number
    at: number
  } | null>(null)

  const activeKnowledgePreview = ref<KnowledgePreviewState | null>(null)
  let previewRequestSeq = 0

  const isStandalone = computed(() => agentStore.isActiveSessionStandalone)

  const effectiveWorkspaceRoot = computed(() => {
    if (isStandalone.value) return undefined
    const root = workspaceStore.primaryProjectRoot || workspaceStore.workspaceRoot
    return root ? root : undefined
  })

  const isOfflineOrPreview = computed(
    () => authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable(),
  )

  const hasCloudCredentials = computed(
    () => !isOfflineOrPreview.value && Boolean(authStore.token),
  )

  const boundKbIds = computed(() => workspacePrefs.value.boundKnowledgeBaseIds)

  const boundKnowledgeBases = computed(() => {
    const idSet = new Set(workspacePrefs.value.boundKnowledgeBaseIds)
    return knowledgeBases.value.filter((kb) => idSet.has(kb.id))
  })

  const hydratePreviewCloud = () => {
    knowledgeBases.value = [...PREVIEW_KNOWLEDGE_BASES]
    documentsByKb.value = { ...PREVIEW_DOCUMENTS_BY_KB }
    workspacePrefs.value = {
      workspaceRoot: effectiveWorkspaceRoot.value || '__standalone__',
      boundKnowledgeBaseIds: ['preview-kb-arch'],
      memoryAutoRecall: true,
      memoryAutoExtract: true,
      includeGlobalChatMemory: false,
      updatedAt: Date.now(),
    }
    coreProfile.value = { ...PREVIEW_CORE_PROFILE }
    dailyMemories.value = [...PREVIEW_MEMORIES]
    memoryTotal.value = PREVIEW_MEMORIES.length
    memoryPage.value = 1
    memoryTotalPages.value = 1
    authSynced.value = true
  }

  /** 将当前登录态同步给本地 Agent Runtime 进程内的 CloudSyncClient */
  const syncAuth = async (): Promise<boolean> => {
    if (isOfflineOrPreview.value) {
      hydratePreviewCloud()
      return false
    }
    try {
      const res = await runtimeBridge.invoke<{ authenticated: boolean }>({
        type: 'cloud:set-auth',
        apiBaseUrl: authStore.apiBaseUrl,
        jwtToken: authStore.token || '',
      })
      authSynced.value = Boolean(res.authenticated)
      lastError.value = ''
      return authSynced.value
    } catch (err) {
      authSynced.value = false
      lastError.value = err instanceof Error ? err.message : String(err)
      return false
    }
  }

  const loadWorkspacePrefs = async (): Promise<WorkspaceCloudPrefs> => {
    if (isOfflineOrPreview.value) {
      return workspacePrefs.value
    }
    loadingPrefs.value = true
    try {
      const prefs = await runtimeBridge.invoke<WorkspaceCloudPrefs>({
        type: 'cloud:get-workspace-prefs',
        workspaceRoot: effectiveWorkspaceRoot.value,
      })
      workspacePrefs.value = prefs
      return prefs
    } finally {
      loadingPrefs.value = false
    }
  }

  const updateWorkspacePrefs = async (
    patch: Partial<Omit<WorkspaceCloudPrefs, 'workspaceRoot' | 'updatedAt'>>,
  ): Promise<WorkspaceCloudPrefs> => {
    if (isOfflineOrPreview.value) {
      workspacePrefs.value = {
        ...workspacePrefs.value,
        ...patch,
        updatedAt: Date.now(),
      }
      return workspacePrefs.value
    }
    const updated = await runtimeBridge.invoke<WorkspaceCloudPrefs>({
      type: 'cloud:update-workspace-prefs',
      workspaceRoot: effectiveWorkspaceRoot.value,
      patch,
    })
    workspacePrefs.value = updated
    return updated
  }

  const toggleBoundKb = async (kbId: string): Promise<WorkspaceCloudPrefs> => {
    const clean = kbId.trim()
    if (!clean) return workspacePrefs.value
    const current = workspacePrefs.value.boundKnowledgeBaseIds
    const exists = current.includes(clean)
    const nextIds = exists
      ? current.filter((id) => id !== clean)
      : [...current, clean]
    return updateWorkspacePrefs({ boundKnowledgeBaseIds: nextIds })
  }

  const loadKnowledgeBases = async (
    force = false,
  ): Promise<SharedKnowledgeBaseSummary[]> => {
    if (!force && knowledgeBases.value.length > 0) {
      return knowledgeBases.value
    }
    if (isOfflineOrPreview.value) {
      hydratePreviewCloud()
      return knowledgeBases.value
    }
    if (!authStore.token) {
      knowledgeBases.value = []
      return []
    }
    loadingKnowledgeBases.value = true
    try {
      await syncAuth()
      const list = await runtimeBridge.invoke<SharedKnowledgeBaseSummary[]>({
        type: 'cloud:list-knowledge-bases',
      })
      knowledgeBases.value = Array.isArray(list) ? list : []
      lastError.value = ''
      return knowledgeBases.value
    } catch (err) {
      lastError.value = err instanceof Error ? err.message : String(err)
      throw err
    } finally {
      loadingKnowledgeBases.value = false
    }
  }

  const loadKnowledgeDocuments = async (
    kbId: string,
    force = false,
  ): Promise<SharedKnowledgeDocumentSummary[]> => {
    const cleanId = kbId.trim()
    if (!cleanId) return []
    if (!force && documentsByKb.value[cleanId]) {
      return documentsByKb.value[cleanId]
    }
    if (isOfflineOrPreview.value) {
      return documentsByKb.value[cleanId] || []
    }
    loadingDocsByKb.value = { ...loadingDocsByKb.value, [cleanId]: true }
    try {
      await syncAuth()
      const docs = await runtimeBridge.invoke<SharedKnowledgeDocumentSummary[]>({
        type: 'cloud:list-knowledge-documents',
        kbId: cleanId,
      })
      documentsByKb.value = {
        ...documentsByKb.value,
        [cleanId]: Array.isArray(docs) ? docs : [],
      }
      return documentsByKb.value[cleanId]
    } finally {
      loadingDocsByKb.value = { ...loadingDocsByKb.value, [cleanId]: false }
    }
  }

  const searchKnowledgeBases = async (params: {
    query: string
    knowledgeBaseIds?: string[]
    documentIds?: string[]
    limit?: number
    mode?: 'hybrid' | 'dense' | 'sparse'
  }): Promise<SharedRagChunkHit[]> => {
    if (isOfflineOrPreview.value) {
      const q = params.query.trim().toLowerCase()
      return [
        {
          chunkId: 'preview-chunk-1',
          documentId: 'preview-doc-1',
          documentTitle: 'aiChatNode 混合 RAG 与记忆分层契约.md',
          knowledgeBaseId: params.knowledgeBaseIds?.[0] || 'preview-kb-arch',
          knowledgeBaseName: 'aiChatProjects 架构规范库',
          content: `匹配查询「${params.query}」：aiChatNode /memory/code/recall 返回 promptAddition 与 recalledMemories，本地仅在首次用户轮注入并保持 Prompt Prefix 缓存稳定。`,
          chunkIndex: 4,
          score: 0.912,
          hitSource: 'hybrid',
          rerankApplied: true,
        },
        ...(q.includes('css') || q.includes('ui')
          ? []
          : [
              {
                chunkId: 'preview-chunk-2',
                documentId: 'preview-doc-2',
                documentTitle: 'Electron IPC 安全隔离与权限分级规范.md',
                knowledgeBaseId: 'preview-kb-arch',
                knowledgeBaseName: 'aiChatProjects 架构规范库',
                content: 'search_knowledge_base 与 recall_cloud_memory 属于只读工具，Ask/Agent 模式下自动放行；save_coding_memory 在非极速模式下触发审批。',
                chunkIndex: 9,
                score: 0.846,
                hitSource: 'hybrid',
                rerankApplied: true,
              },
            ]),
      ]
    }
    await syncAuth()
    return runtimeBridge.invoke<SharedRagChunkHit[]>({
      type: 'cloud:search-knowledge-bases',
      query: params.query,
      knowledgeBaseIds: params.knowledgeBaseIds,
      documentIds: params.documentIds,
      limit: params.limit,
      mode: params.mode,
    })
  }

  /** 在中间 SplitReviewStage 中以只读方式展开知识库片段及其前后邻接切片 */
  const openChunkPreview = async (citation: CloudRagCitationItem): Promise<void> => {
    previewRequestSeq += 1
    const seq = previewRequestSeq

    activeKnowledgePreview.value = {
      chunkId: citation.chunkId,
      title: citation.documentTitle,
      kbName: citation.knowledgeBaseName || '云端知识库',
      knowledgeBaseId: citation.knowledgeBaseId,
      score: citation.score,
      loading: true,
      fallbackContent: citation.content,
    }
    layoutStore.switchToSplit('editor')

    if (isOfflineOrPreview.value || !citation.chunkId) {
      if (seq !== previewRequestSeq) return
      const targetContent = citation.content || '暂无片段正文'
      activeKnowledgePreview.value = {
        chunkId: citation.chunkId,
        title: citation.documentTitle,
        kbName: citation.knowledgeBaseName || '云端知识库',
        knowledgeBaseId: citation.knowledgeBaseId,
        score: citation.score,
        loading: false,
        context: {
          document: {
            id: citation.documentId,
            knowledgeBaseId: citation.knowledgeBaseId,
            title: citation.documentTitle,
            fileName: citation.documentTitle,
            fileType: 'md',
            chunkCount: 24,
            charCount: targetContent.length,
          },
          targetChunk: {
            id: citation.chunkId,
            knowledgeBaseId: citation.knowledgeBaseId,
            documentId: citation.documentId,
            chunkIndex: citation.chunkIndex ?? 0,
            content: targetContent,
            charCount: targetContent.length,
            isEnabled: true,
          },
          prevChunks: [
            {
              id: `${citation.chunkId}-prev`,
              knowledgeBaseId: citation.knowledgeBaseId,
              documentId: citation.documentId,
              chunkIndex: Math.max(0, (citation.chunkIndex ?? 1) - 1),
              content: '[前置切片预览] 上文定义了本地 WorkspaceGuard 与云端只读 RAG 检索的职责边界。',
              charCount: 44,
              isEnabled: true,
            },
          ],
          nextChunks: [
            {
              id: `${citation.chunkId}-next`,
              knowledgeBaseId: citation.knowledgeBaseId,
              documentId: citation.documentId,
              chunkIndex: (citation.chunkIndex ?? 0) + 1,
              content: '[后续切片预览] 触发 save_coding_memory 或 180s 空闲脱敏摘要队列后，将按 workspaceKey 隔离落库。',
              charCount: 56,
              isEnabled: true,
            },
          ],
          window: 1,
        },
        fallbackContent: citation.content,
      }
      return
    }

    try {
      await syncAuth()
      const ctx = await runtimeBridge.invoke<SharedKnowledgeChunkContext>({
        type: 'cloud:get-chunk-context',
        chunkId: citation.chunkId,
        window: 2,
      })
      if (seq !== previewRequestSeq) return
      activeKnowledgePreview.value = {
        chunkId: citation.chunkId,
        title: citation.documentTitle,
        kbName: citation.knowledgeBaseName || '云端知识库',
        knowledgeBaseId: citation.knowledgeBaseId,
        score: citation.score,
        loading: false,
        context: ctx,
        fallbackContent: citation.content,
      }
    } catch (err) {
      if (seq !== previewRequestSeq) return
      activeKnowledgePreview.value = {
        chunkId: citation.chunkId,
        title: citation.documentTitle,
        kbName: citation.knowledgeBaseName || '云端知识库',
        knowledgeBaseId: citation.knowledgeBaseId,
        score: citation.score,
        loading: false,
        error: err instanceof Error ? err.message : String(err),
        fallbackContent: citation.content,
      }
    }
  }

  const clearKnowledgePreview = () => {
    previewRequestSeq += 1
    activeKnowledgePreview.value = null
  }

  const loadMemoryProfile = async (): Promise<SharedCoreProfile | null> => {
    if (isOfflineOrPreview.value) {
      coreProfile.value = coreProfile.value || { ...PREVIEW_CORE_PROFILE }
      return coreProfile.value
    }
    if (!authStore.token) {
      coreProfile.value = null
      return null
    }
    loadingProfile.value = true
    try {
      await syncAuth()
      const profile = await runtimeBridge.invoke<SharedCoreProfile>({
        type: 'cloud:get-memory-profile',
      })
      coreProfile.value = profile
      return profile
    } finally {
      loadingProfile.value = false
    }
  }

  const updateMemoryProfile = async (patch: {
    rawSummary?: string
    preferences?: Record<string, unknown>
    facts?: Record<string, unknown>
  }): Promise<SharedCoreProfile> => {
    if (isOfflineOrPreview.value) {
      coreProfile.value = {
        ...(coreProfile.value || PREVIEW_CORE_PROFILE),
        ...patch,
      }
      return coreProfile.value
    }
    await syncAuth()
    const updated = await runtimeBridge.invoke<SharedCoreProfile>({
      type: 'cloud:update-memory-profile',
      ...patch,
    })
    coreProfile.value = updated
    return updated
  }

  const distillMemoryProfile = async (): Promise<SharedCoreProfile | null> => {
    if (isOfflineOrPreview.value) {
      coreProfile.value = {
        ...(coreProfile.value || PREVIEW_CORE_PROFILE),
        rawSummary: `${coreProfile.value?.rawSummary || ''}`.trim(),
      }
      return coreProfile.value
    }
    distillingProfile.value = true
    try {
      await syncAuth()
      const profile = await runtimeBridge.invoke<SharedCoreProfile | null>({
        type: 'cloud:distill-memory',
      })
      if (profile) coreProfile.value = profile
      return profile
    } finally {
      distillingProfile.value = false
    }
  }

  const loadDailyMemories = async (options?: {
    scopeMode?: CloudMemoryScopeMode
    keyword?: string
    category?: SharedMemoryCategory
    page?: number
    limit?: number
  }): Promise<SharedMemoryItem[]> => {
    const scope = options?.scopeMode ?? memoryScopeMode.value
    memoryScopeMode.value = scope

    if (isOfflineOrPreview.value) {
      const kw = options?.keyword?.trim().toLowerCase() || ''
      const cat = options?.category
      const filtered = dailyMemories.value.length > 0 ? dailyMemories.value : PREVIEW_MEMORIES
      const out = filtered.filter((item) => {
        if (cat && item.category !== cat) return false
        if (kw && !item.content.toLowerCase().includes(kw)) return false
        return true
      })
      memoryTotal.value = out.length
      memoryPage.value = 1
      memoryTotalPages.value = 1
      return out
    }
    if (!authStore.token) {
      dailyMemories.value = []
      memoryTotal.value = 0
      return []
    }
    loadingMemories.value = true
    try {
      await syncAuth()
      const res = await runtimeBridge.invoke<{
        items: SharedMemoryItem[]
        total: number
        page: number
        totalPages: number
      }>({
        type: 'cloud:list-daily-memories',
        workspaceRoot: effectiveWorkspaceRoot.value,
        standalone: isStandalone.value,
        scopeMode: scope,
        keyword: options?.keyword,
        category: options?.category,
        page: options?.page ?? 1,
        limit: options?.limit ?? 20,
      })
      dailyMemories.value = Array.isArray(res.items) ? res.items : []
      memoryTotal.value = res.total ?? dailyMemories.value.length
      memoryPage.value = res.page ?? 1
      memoryTotalPages.value = res.totalPages ?? 1
      return dailyMemories.value
    } finally {
      loadingMemories.value = false
    }
  }

  const createDailyMemory = async (params: {
    category: SharedMemoryCategory
    content: string
  }): Promise<{ item: SharedMemoryItem; action: 'created' | 'merged'; similarity?: number }> => {
    const clean = params.content.trim()
    if (!clean) {
      throw new Error('记忆内容不能为空')
    }
    if (isOfflineOrPreview.value) {
      const item: SharedMemoryItem = {
        id: `preview-mem-${Date.now()}`,
        userId: 'preview-user',
        category: params.category,
        content: clean,
        dateKey: new Date().toISOString().slice(0, 10),
        source: 'code',
        workspaceKey: 'preview-ws',
      }
      dailyMemories.value = [item, ...dailyMemories.value]
      memoryTotal.value = dailyMemories.value.length
      return { item, action: 'created' }
    }
    await syncAuth()
    const result = await runtimeBridge.invoke<{
      item: SharedMemoryItem
      action: 'created' | 'merged'
      similarity?: number
    }>({
      type: 'cloud:create-daily-memory',
      workspaceRoot: effectiveWorkspaceRoot.value,
      standalone: isStandalone.value,
      category: params.category,
      content: clean,
      source: 'code',
    })
    await loadDailyMemories({ scopeMode: memoryScopeMode.value })
    return result
  }

  const deleteDailyMemory = async (memoryId: string): Promise<void> => {
    if (isOfflineOrPreview.value) {
      dailyMemories.value = dailyMemories.value.filter((item) => item.id !== memoryId)
      memoryTotal.value = dailyMemories.value.length
      return
    }
    await syncAuth()
    await runtimeBridge.invoke<{ success: boolean }>({
      type: 'cloud:delete-daily-memory',
      memoryId,
    })
    dailyMemories.value = dailyMemories.value.filter((item) => item.id !== memoryId)
    memoryTotal.value = Math.max(0, memoryTotal.value - 1)
  }

  const extractActiveSessionMemory = async (
    immediate = true,
  ): Promise<{ queued: boolean; mode: string; extractedCount?: number }> => {
    const sessionId = agentStore.activeSessionId
    if (!sessionId) {
      throw new Error('请先选择或发起一个会话')
    }
    if (isOfflineOrPreview.value) {
      const fake: SharedMemoryItem = {
        id: `preview-mem-ext-${Date.now()}`,
        userId: 'preview-user',
        category: 'decision',
        content: '从当前会话脱敏提炼：已确认混合 RAG 引用优先复用 SplitReviewStage 面板进行只读原文上下文校验',
        dateKey: new Date().toISOString().slice(0, 10),
        source: 'code',
        workspaceKey: 'preview-ws',
      }
      dailyMemories.value = [fake, ...dailyMemories.value]
      memoryTotal.value = dailyMemories.value.length
      lastExtractedNotice.value = { sessionId, extractedCount: 1, at: Date.now() }
      return { queued: false, mode: 'inline', extractedCount: 1 }
    }
    extractingSession.value = true
    try {
      await syncAuth()
      const res = await runtimeBridge.invoke<{
        queued: boolean
        mode: string
        extractedCount?: number
      }>({
        type: 'cloud:extract-session-memory',
        sessionId,
        workspaceRoot: effectiveWorkspaceRoot.value,
        standalone: isStandalone.value,
        immediate,
      })
      if (!res.queued) {
        await loadDailyMemories({ scopeMode: memoryScopeMode.value }).catch(() => undefined)
      }
      return res
    } finally {
      extractingSession.value = false
    }
  }

  const syncAll = async (force = false): Promise<void> => {
    if (isOfflineOrPreview.value) {
      hydratePreviewCloud()
      return
    }
    await syncAuth()
    await Promise.allSettled([
      loadWorkspacePrefs(),
      authStore.token ? loadKnowledgeBases(force) : Promise.resolve([]),
      authStore.token ? loadMemoryProfile() : Promise.resolve(null),
      authStore.token
        ? loadDailyMemories({ scopeMode: memoryScopeMode.value })
        : Promise.resolve([]),
    ])
  }

  const handleRuntimeEvent = (evt: RuntimeEvent) => {
    if (evt.type !== 'cloud:memory-extracted') return
    lastExtractedNotice.value = {
      sessionId: evt.sessionId,
      extractedCount: evt.extractedCount ?? 0,
      at: Date.now(),
    }
    if (hasCloudCredentials.value && !evt.queued) {
      void loadDailyMemories({ scopeMode: memoryScopeMode.value }).catch(() => undefined)
    }
  }

  return {
    authSynced,
    loadingKnowledgeBases,
    loadingDocsByKb,
    loadingPrefs,
    loadingProfile,
    loadingMemories,
    extractingSession,
    distillingProfile,
    lastError,
    knowledgeBases,
    documentsByKb,
    workspacePrefs,
    coreProfile,
    dailyMemories,
    memoryTotal,
    memoryPage,
    memoryTotalPages,
    memoryScopeMode,
    lastExtractedNotice,
    activeKnowledgePreview,
    isStandalone,
    effectiveWorkspaceRoot,
    isOfflineOrPreview,
    hasCloudCredentials,
    boundKbIds,
    boundKnowledgeBases,
    hydratePreviewCloud,
    syncAuth,
    loadWorkspacePrefs,
    updateWorkspacePrefs,
    toggleBoundKb,
    loadKnowledgeBases,
    loadKnowledgeDocuments,
    searchKnowledgeBases,
    openChunkPreview,
    clearKnowledgePreview,
    loadMemoryProfile,
    updateMemoryProfile,
    distillMemoryProfile,
    loadDailyMemories,
    createDailyMemory,
    deleteDailyMemory,
    extractActiveSessionMemory,
    syncAll,
    handleRuntimeEvent,
  }
})
