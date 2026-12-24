import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  getKnowledgeChunkContext,
  getKnowledgeChunks,
  updateKnowledgeChunk,
} from '@/api/knowledge'
import type { ChunkContextResponse, KnowledgeChunkItem } from '@/interface/knowledge'
import {
  getChunkErrorMessage,
  isChunkEnabled,
  type ChunkContextDrawerCallbacks,
  type ChunkContextDrawerMode,
  type ChunkContextDrawerProps,
  type DocTargetSummary,
} from './ChunkContextDrawer.types'

/**
 * 切片上下文预览与全文切片治理抽屉状态逻辑
 */
export function useChunkContextDrawer(
  props: ChunkContextDrawerProps,
  callbacks: ChunkContextDrawerCallbacks,
) {
  const visible = computed({
    get: () => props.open,
    set: (val: boolean) => callbacks.onUpdateOpen(val),
  })

  const activeMode = ref<ChunkContextDrawerMode>('document')

  // 上下文预览状态
  const contextData = ref<ChunkContextResponse | null>(null)
  const loadingContext = ref(false)
  const contextWindow = ref(1)
  const targetCardRef = ref<HTMLElement | null>(null)

  // 文档切片列表状态
  const docTarget = ref<DocTargetSummary | null>(null)
  const chunks = ref<KnowledgeChunkItem[]>([])
  const totalChunks = ref(0)
  const page = ref(1)
  const pageSize = ref(20)
  const keywordInput = ref('')
  const enabledOnly = ref(false)
  const loadingDocChunks = ref(false)

  // 就地编辑与启停状态
  const editingChunkId = ref<string | null>(null)
  const editingContent = ref('')
  const savingChunkId = ref<string | null>(null)
  const togglingChunkId = ref<string | null>(null)

  let filterTimer: number | null = null

  const drawerHeaderMetaTag = computed(() => {
    if (activeMode.value === 'context' && contextData.value) {
      return `窗口 ±${contextData.value.window}`
    }
    if (docTarget.value) {
      return `${docTarget.value.chunkCount} 切片`
    }
    return ''
  })

  const drawerHeaderSubtitle = computed(() =>
    activeMode.value === 'context'
      ? '邻接上下文窗口溯源 · 命中片段与就地修订'
      : '全文语义切片检索 · 启停治理与向量重算',
  )

  const canExpandPrev = computed(() => {
    if (!contextData.value) return false
    const firstIdx =
      contextData.value.prevChunks[0]?.chunkIndex ?? contextData.value.targetChunk.chunkIndex
    return firstIdx > 0 && contextData.value.window < 5
  })

  const canExpandNext = computed(() => {
    if (!contextData.value) return false
    const lastChunk =
      contextData.value.nextChunks[contextData.value.nextChunks.length - 1] ??
      contextData.value.targetChunk
    return (
      lastChunk.chunkIndex < contextData.value.document.chunkCount - 1 &&
      contextData.value.window < 5
    )
  })

  const fetchContext = async (scrollToTarget = false) => {
    if (!props.chunkId) return
    loadingContext.value = true
    try {
      const res = await getKnowledgeChunkContext(props.chunkId, contextWindow.value)
      contextData.value = res.data
      if (scrollToTarget) {
        await nextTick()
        targetCardRef.value?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      }
    } catch (err: unknown) {
      message.error(getChunkErrorMessage(err, '加载切片上下文失败'))
    } finally {
      loadingContext.value = false
    }
  }

  const fetchDocChunks = async () => {
    if (!docTarget.value?.id) return
    loadingDocChunks.value = true
    try {
      const res = await getKnowledgeChunks(docTarget.value.id, page.value, pageSize.value, {
        keyword: keywordInput.value.trim() || undefined,
        enabledOnly: enabledOnly.value,
      })
      chunks.value = res.data?.items || []
      totalChunks.value = res.data?.total ?? chunks.value.length
    } catch (err: unknown) {
      message.error(getChunkErrorMessage(err, '获取切片列表失败'))
    } finally {
      loadingDocChunks.value = false
    }
  }

  const initializeDrawer = () => {
    editingChunkId.value = null
    contextWindow.value = 1
    activeMode.value = props.mode

    if (props.mode === 'context' && props.chunkId) {
      contextData.value = null
      void fetchContext(true)
      return
    }

    if (props.document) {
      docTarget.value = {
        id: props.document.id,
        title: props.document.title,
        chunkCount: props.document.chunkCount,
        charCount: props.document.charCount,
      }
      page.value = 1
      keywordInput.value = ''
      enabledOnly.value = false
      void fetchDocChunks()
    }
  }

  watch(
    () => [props.open, props.mode, props.chunkId, props.document?.id] as const,
    ([isOpen]) => {
      if (isOpen) {
        initializeDrawer()
      }
    },
  )

  watch(keywordInput, () => {
    if (!visible.value || activeMode.value !== 'document') return
    if (filterTimer) window.clearTimeout(filterTimer)
    filterTimer = window.setTimeout(() => {
      page.value = 1
      void fetchDocChunks()
    }, 300)
  })

  watch(enabledOnly, () => {
    if (!visible.value || activeMode.value !== 'document') return
    page.value = 1
    void fetchDocChunks()
  })

  onBeforeUnmount(() => {
    if (filterTimer) window.clearTimeout(filterTimer)
  })

  const expandWindow = () => {
    if (contextWindow.value >= 5) return
    contextWindow.value += 1
    void fetchContext(false)
  }

  const switchToFullDocument = () => {
    if (!contextData.value) return
    const doc = contextData.value.document
    docTarget.value = {
      id: doc.id,
      title: doc.title,
      chunkCount: doc.chunkCount,
      charCount: doc.charCount,
    }
    page.value = Math.floor(contextData.value.targetChunk.chunkIndex / pageSize.value) + 1
    keywordInput.value = ''
    enabledOnly.value = false
    activeMode.value = 'document'
    void fetchDocChunks()
  }

  const syncUpdatedChunk = (updated: KnowledgeChunkItem) => {
    chunks.value = chunks.value.map((c) => (c.id === updated.id ? updated : c))
    if (contextData.value) {
      if (contextData.value.targetChunk.id === updated.id) {
        contextData.value.targetChunk = updated
      }
      contextData.value.prevChunks = contextData.value.prevChunks.map((c) =>
        c.id === updated.id ? updated : c,
      )
      contextData.value.nextChunks = contextData.value.nextChunks.map((c) =>
        c.id === updated.id ? updated : c,
      )
    }
  }

  const handleToggleEnabled = async (chunk: KnowledgeChunkItem) => {
    togglingChunkId.value = chunk.id
    const nextEnabled = !isChunkEnabled(chunk)
    try {
      const res = await updateKnowledgeChunk(chunk.id, { isEnabled: nextEnabled })
      syncUpdatedChunk(res.data)
      message.success(nextEnabled ? '切片已恢复参与召回' : '切片已停用')
      callbacks.onChunkUpdated()
    } catch (err: unknown) {
      message.error(getChunkErrorMessage(err, '更新切片状态失败'))
    } finally {
      togglingChunkId.value = null
    }
  }

  const startEdit = (chunk: KnowledgeChunkItem) => {
    editingChunkId.value = chunk.id
    editingContent.value = chunk.content
  }

  const cancelEdit = () => {
    editingChunkId.value = null
    editingContent.value = ''
  }

  const saveEdit = async (chunk: KnowledgeChunkItem) => {
    const trimmed = editingContent.value.trim()
    if (!trimmed) {
      message.warning('切片正文不能为空')
      return
    }

    savingChunkId.value = chunk.id
    try {
      const res = await updateKnowledgeChunk(chunk.id, { content: trimmed })
      syncUpdatedChunk(res.data)
      editingChunkId.value = null
      message.success('切片正文已更新并重算向量')
      callbacks.onChunkUpdated()
    } catch (err: unknown) {
      message.error(getChunkErrorMessage(err, '保存切片失败'))
    } finally {
      savingChunkId.value = null
    }
  }

  return {
    visible,
    activeMode,
    contextData,
    loadingContext,
    targetCardRef,
    docTarget,
    drawerHeaderMetaTag,
    drawerHeaderSubtitle,
    chunks,
    totalChunks,
    page,
    pageSize,
    keywordInput,
    enabledOnly,
    loadingDocChunks,
    editingChunkId,
    editingContent,
    savingChunkId,
    togglingChunkId,
    canExpandPrev,
    canExpandNext,
    isChunkEnabled,
    fetchDocChunks,
    expandWindow,
    switchToFullDocument,
    handleToggleEnabled,
    startEdit,
    cancelEdit,
    saveEdit,
  }
}
