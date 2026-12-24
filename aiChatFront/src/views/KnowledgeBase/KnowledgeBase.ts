import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  reactive,
  ref,
} from 'vue'
import { storeToRefs } from 'pinia'
import { message, Modal } from 'ant-design-vue'
import {
  createKnowledgeBase,
  deleteKnowledgeBase,
  deleteKnowledgeDocument,
  getKnowledgeDocuments,
  retryKnowledgeDocument,
  subscribeKnowledgeDocumentEvents,
  uploadKnowledgeDocument,
} from '@/api/knowledge'
import { useKnowledgeStore } from '@/stores'
import type {
  DocumentProgressStreamEvent,
  HighlightSpan,
  KnowledgeBaseItem,
  KnowledgeDocumentItem,
  RagSearchResultItem,
} from '@/interface/knowledge'
import {
  getKbErrorMessage,
  type CreateKnowledgeBaseForm,
  type KnowledgeBaseTab,
} from './KnowledgeBase.types'

/**
 * 知识库工作台状态、文档 SSE 进度订阅与 CRUD 交互逻辑
 */
export function useKnowledgeBaseWorkbench() {
  const knowledgeStore = useKnowledgeStore()
  const { knowledgeBases, loading: loadingBases, isRefreshing } = storeToRefs(knowledgeStore)
  const currentKb = ref<KnowledgeBaseItem | null>(null)
  const kbSearchQuery = ref('')

  // 按名称与描述实时过滤左侧知识库目录
  const filteredKnowledgeBases = computed(() => {
    const kw = kbSearchQuery.value.trim().toLowerCase()
    if (!kw) return knowledgeBases.value
    return knowledgeBases.value.filter(
      (kb) =>
        kb.name.toLowerCase().includes(kw) ||
        (kb.description || '').toLowerCase().includes(kw),
    )
  })

  const activeTab = ref<KnowledgeBaseTab>('documents')
  const loadingDocs = ref(false)
  const currentDocuments = ref<KnowledgeDocumentItem[]>([])

  const isDragging = ref(false)
  const isUploading = ref(false)
  const docFileInputRef = ref<HTMLInputElement | null>(null)

  const showCreateModal = ref(false)
  const creating = ref(false)
  const createForm = reactive<CreateKnowledgeBaseForm>({
    name: '',
    description: '',
  })

  // 切片预览 / 上下文抽屉状态
  const showChunkDrawer = ref(false)
  const drawerMode = ref<'context' | 'document'>('document')
  const drawerChunkId = ref<string | null>(null)
  const drawerHighlights = ref<HighlightSpan[] | undefined>(undefined)
  const previewDoc = ref<KnowledgeDocumentItem | null>(null)

  let documentEventHandle: { abort: () => void } | null = null

  const stopDocumentEventStream = () => {
    if (documentEventHandle) {
      documentEventHandle.abort()
      documentEventHandle = null
    }
  }

  const fetchDocuments = async (kbId: string) => {
    loadingDocs.value = true
    try {
      const res = await getKnowledgeDocuments(kbId)
      currentDocuments.value = res.data || []
    } catch (err: unknown) {
      message.error(getKbErrorMessage(err, '加载文档列表失败'))
    } finally {
      loadingDocs.value = false
    }
  }

  const applyDocumentEvent = (event: DocumentProgressStreamEvent) => {
    if (event.type === 'error') return

    if (event.type === 'snapshot') {
      if (currentKb.value?.id !== event.knowledgeBaseId) return
      const snapshotMap = new Map(event.documents.map((d) => [d.documentId, d]))
      currentDocuments.value = currentDocuments.value.map((doc) => {
        const snap = snapshotMap.get(doc.id)
        if (!snap) return doc
        return {
          ...doc,
          status: snap.status,
          stage: snap.stage,
          progress: snap.progress,
          chunkCount: snap.chunkCount ?? doc.chunkCount,
          charCount: snap.charCount ?? doc.charCount,
          errorMessage: snap.errorMessage ?? undefined,
        }
      })
      return
    }

    if (currentKb.value?.id !== event.knowledgeBaseId) return

    const targetIdx = currentDocuments.value.findIndex((d) => d.id === event.documentId)
    if (targetIdx === -1) {
      void fetchDocuments(event.knowledgeBaseId)
    } else {
      const existing = currentDocuments.value[targetIdx]
      if (existing) {
        currentDocuments.value[targetIdx] = {
          ...existing,
          status: event.status,
          stage: event.stage,
          progress: event.progress,
          processedChunks: event.processedChunks,
          totalChunks: event.totalChunks,
          processedVisuals: event.processedVisuals,
          totalVisuals: event.totalVisuals,
          chunkCount: event.chunkCount ?? existing.chunkCount,
          charCount: event.charCount ?? existing.charCount,
          errorMessage: event.errorMessage ?? undefined,
        }
      }
    }

    if (event.type === 'completed') {
      void fetchKnowledgeBases(true, true)
    }
  }

  const startDocumentEventStream = (kbId: string) => {
    stopDocumentEventStream()
    documentEventHandle = subscribeKnowledgeDocumentEvents(kbId, {
      onEvent: applyDocumentEvent,
    })
  }

  const selectKnowledgeBase = (kb: KnowledgeBaseItem) => {
    if (currentKb.value?.id !== kb.id) {
      currentDocuments.value = []
    }
    currentKb.value = kb
    void fetchDocuments(kb.id)
    startDocumentEventStream(kb.id)
  }

  const fetchKnowledgeBases = async (force = false, silent = true) => {
    if (knowledgeBases.value.length > 0 && !currentKb.value) {
      const firstKb = knowledgeBases.value[0]
      if (firstKb) {
        selectKnowledgeBase(firstKb)
      }
    }
    const list = await knowledgeStore.fetchKnowledgeBases(force, silent)
    if (list && list.length > 0) {
      if (!currentKb.value || !list.some((b) => b.id === currentKb.value?.id)) {
        const firstKb = list[0]
        if (firstKb) {
          selectKnowledgeBase(firstKb)
        }
      } else {
        const updated = list.find((b) => b.id === currentKb.value?.id)
        if (updated) currentKb.value = updated
      }
    } else if (!list || list.length === 0) {
      currentKb.value = null
    }
  }

  const handleManualRefresh = async () => {
    await fetchKnowledgeBases(true, false)
  }

  const handleOpenCreateModal = () => {
    createForm.name = ''
    createForm.description = ''
    showCreateModal.value = true
  }

  const handleConfirmCreate = async () => {
    if (!createForm.name.trim()) {
      message.warning('请输入知识库名称')
      return
    }
    creating.value = true
    try {
      const res = await createKnowledgeBase({
        name: createForm.name.trim(),
        description: createForm.description.trim(),
      })
      message.success('知识库创建成功')
      showCreateModal.value = false
      await fetchKnowledgeBases(true, true)
      if (res.data) {
        selectKnowledgeBase(res.data)
      }
    } catch (err: unknown) {
      message.error(getKbErrorMessage(err, '创建失败'))
    } finally {
      creating.value = false
    }
  }

  const handleDeleteKnowledgeBase = (kb: KnowledgeBaseItem) => {
    Modal.confirm({
      title: '确认删除知识库',
      content: `删除知识库 "${kb.name}" 将同时清空其下所有文档和向量切片，且不可恢复。确认继续？`,
      okText: '确认删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        try {
          await deleteKnowledgeBase(kb.id)
          message.success('知识库删除成功')
          if (currentKb.value?.id === kb.id) {
            currentKb.value = null
          }
          await fetchKnowledgeBases(true, true)
        } catch (err: unknown) {
          message.error(getKbErrorMessage(err, '删除失败'))
        }
      },
    })
  }

  const triggerDocUpload = () => {
    if (isUploading.value) return
    docFileInputRef.value?.click()
  }

  const uploadDocFile = async (file: File) => {
    if (!currentKb.value) {
      message.warning('请先选择知识库')
      return
    }
    const targetKbId = currentKb.value.id
    isUploading.value = true
    try {
      const res = await uploadKnowledgeDocument(targetKbId, file)
      if (res.data && currentKb.value?.id === targetKbId) {
        const idx = currentDocuments.value.findIndex((d) => d.id === res.data.id)
        if (idx >= 0) {
          currentDocuments.value[idx] = res.data
        } else {
          currentDocuments.value = [res.data, ...currentDocuments.value]
        }
      }
      message.success(`文档 "${file.name}" 已上传，正在后台排队解析`)
    } catch (err: unknown) {
      message.error(getKbErrorMessage(err, '上传失败'))
    } finally {
      isUploading.value = false
    }
  }

  const handleFileInputChange = (e: Event) => {
    const target = e.target as HTMLInputElement
    const file = target.files?.[0]
    if (file) {
      void uploadDocFile(file)
      target.value = ''
    }
  }

  const handleFileDrop = (e: DragEvent) => {
    isDragging.value = false
    const file = e.dataTransfer?.files?.[0]
    if (file) {
      void uploadDocFile(file)
    }
  }

  const handleRetryDocument = async (doc: KnowledgeDocumentItem) => {
    try {
      const res = await retryKnowledgeDocument(doc.id)
      if (res.data) {
        const idx = currentDocuments.value.findIndex((d) => d.id === doc.id)
        if (idx >= 0) {
          currentDocuments.value[idx] = res.data
        }
      }
      message.success(`已重新加入解析队列: ${doc.title}`)
    } catch (err: unknown) {
      message.error(getKbErrorMessage(err, '重试失败'))
    }
  }

  const handleDeleteDocument = (doc: KnowledgeDocumentItem) => {
    Modal.confirm({
      title: '删除文档',
      content: `确认删除文档 "${doc.title}" 及其所有切片？`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        try {
          await deleteKnowledgeDocument(doc.id)
          message.success('文档删除成功')
          if (currentKb.value) {
            await fetchDocuments(currentKb.value.id)
            await fetchKnowledgeBases(true, true)
          }
        } catch (err: unknown) {
          message.error(getKbErrorMessage(err, '删除失败'))
        }
      },
    })
  }

  const handlePreviewChunks = (doc: KnowledgeDocumentItem) => {
    if (doc.status !== 'completed') return
    drawerMode.value = 'document'
    drawerChunkId.value = null
    drawerHighlights.value = undefined
    previewDoc.value = doc
    showChunkDrawer.value = true
  }

  const handleOpenHitContext = (item: RagSearchResultItem) => {
    drawerMode.value = 'context'
    drawerChunkId.value = item.chunkId
    drawerHighlights.value = item.highlights
    previewDoc.value = null
    showChunkDrawer.value = true
  }

  const handleChunkUpdated = async () => {
    if (currentKb.value) {
      await fetchDocuments(currentKb.value.id)
    }
  }

  onMounted(() => {
    void fetchKnowledgeBases()
  })

  onActivated(() => {
    void fetchKnowledgeBases()
    if (currentKb.value && !documentEventHandle) {
      startDocumentEventStream(currentKb.value.id)
    }
  })

  onDeactivated(() => {
    stopDocumentEventStream()
  })

  onBeforeUnmount(() => {
    stopDocumentEventStream()
  })

  return {
    knowledgeBases,
    loadingBases,
    isRefreshing,
    currentKb,
    kbSearchQuery,
    filteredKnowledgeBases,
    activeTab,
    loadingDocs,
    currentDocuments,
    isDragging,
    isUploading,
    docFileInputRef,
    showCreateModal,
    creating,
    createForm,
    showChunkDrawer,
    drawerMode,
    drawerChunkId,
    drawerHighlights,
    previewDoc,
    selectKnowledgeBase,
    handleManualRefresh,
    handleOpenCreateModal,
    handleConfirmCreate,
    handleDeleteKnowledgeBase,
    triggerDocUpload,
    handleFileInputChange,
    handleFileDrop,
    handleRetryDocument,
    handleDeleteDocument,
    handlePreviewChunks,
    handleOpenHitContext,
    handleChunkUpdated,
  }
}
