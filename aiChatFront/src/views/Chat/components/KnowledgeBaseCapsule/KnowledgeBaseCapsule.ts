import { computed, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useKnowledgeStore } from '@/stores'

/** 知识库挂载胶囊 Props */
export interface KnowledgeBaseCapsuleProps {
  selectedIds: string[]
  disabled?: boolean
}

/** 知识库挂载胶囊事件发射器 */
export interface KnowledgeBaseCapsuleEmit {
  (e: 'update:selectedIds', ids: string[]): void
}

/** 知识库混合 RAG 挂载筛选与静默刷新逻辑 */
export function useKnowledgeBaseCapsule(
  props: KnowledgeBaseCapsuleProps,
  emit: KnowledgeBaseCapsuleEmit,
) {
  const isOpen = ref(false)
  const searchQuery = ref('')
  const knowledgeStore = useKnowledgeStore()
  const { activeBases, loading, isRefreshing } = storeToRefs(knowledgeStore)

  const filteredBases = computed(() => {
    const kw = searchQuery.value.trim().toLowerCase()
    if (!kw) return activeBases.value
    return activeBases.value.filter(
      (kb) =>
        kb.name.toLowerCase().includes(kw) ||
        (kb.description || '').toLowerCase().includes(kw),
    )
  })

  const triggerTooltip = computed(() => {
    if (props.disabled) return '当前不可配置知识库'
    if (props.selectedIds.length > 0) {
      return `已挂载 ${props.selectedIds.length} 个知识库 (点击管理混合 RAG 检索)`
    }
    return '选择知识库 (开启混合 RAG 检索)'
  })

  const toggleSelect = (id: string) => {
    const current = [...props.selectedIds]
    const idx = current.indexOf(id)
    if (idx >= 0) {
      current.splice(idx, 1)
    } else {
      current.push(id)
    }
    emit('update:selectedIds', current)
  }

  const clearSelected = () => {
    emit('update:selectedIds', [])
  }

  // 展开时仅进行静默后台校验（Silent Revalidate），绝不重置已有 DOM 导致抖动
  watch(isOpen, (open) => {
    if (open) {
      searchQuery.value = ''
      knowledgeStore.fetchKnowledgeBases(false, true)
    }
  })

  onMounted(() => {
    knowledgeStore.fetchKnowledgeBases(false, true)
  })

  return {
    isOpen,
    searchQuery,
    activeBases,
    loading,
    isRefreshing,
    filteredBases,
    triggerTooltip,
    toggleSelect,
    clearSelected,
  }
}
