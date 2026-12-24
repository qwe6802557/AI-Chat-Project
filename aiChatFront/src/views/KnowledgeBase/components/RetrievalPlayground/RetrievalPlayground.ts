import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { searchKnowledgeBase } from '@/api/knowledge'
import type {
  KnowledgeDocumentItem,
  RagHitSource,
  RagSearchResultItem,
  RetrievalMode,
} from '@/interface/knowledge'

export interface RetrievalPlaygroundProps {
  knowledgeBaseId: string
  documents: KnowledgeDocumentItem[]
  compact?: boolean
}

export const RETRIEVAL_MODE_OPTIONS: ReadonlyArray<{ value: RetrievalMode; label: string }> = [
  { value: 'hybrid', label: '混合' },
  { value: 'dense', label: '向量' },
  { value: 'sparse', label: '关键词' },
]

/**
 * 知识库检索召回评测面板状态、调参与结果指标格式化逻辑
 */
export function useRetrievalPlayground(props: RetrievalPlaygroundProps) {
  const query = ref('')
  const lastExecutedQuery = ref('')
  const mode = ref<RetrievalMode>('hybrid')
  const limit = ref(6)
  const minScore = ref(0)
  const enableRerank = ref(true)
  const selectedDocIds = ref<string[]>([])

  const isSearching = ref(false)
  const hasSearched = ref(false)
  const results = ref<RagSearchResultItem[]>([])

  const completedDocuments = computed(() =>
    props.documents.filter((doc) => doc.status === 'completed'),
  )

  watch(
    () => props.knowledgeBaseId,
    () => {
      results.value = []
      hasSearched.value = false
      selectedDocIds.value = []
      lastExecutedQuery.value = ''
    },
  )

  const handleSearch = async () => {
    const cleanQuery = query.value.trim()
    if (!cleanQuery || !props.knowledgeBaseId) return

    isSearching.value = true
    hasSearched.value = true
    lastExecutedQuery.value = cleanQuery

    try {
      const res = await searchKnowledgeBase({
        query: cleanQuery,
        knowledgeBaseIds: [props.knowledgeBaseId],
        documentIds: selectedDocIds.value.length > 0 ? selectedDocIds.value : undefined,
        limit: limit.value,
        mode: mode.value,
        minScore: minScore.value > 0 ? minScore.value : undefined,
        enableRerank: enableRerank.value,
      })
      results.value = res.data || []
    } catch (err: unknown) {
      message.error(err instanceof Error && err.message ? err.message : '检索评测失败')
    } finally {
      isSearching.value = false
    }
  }

  const getHitSourceLabel = (source: RagHitSource): string => {
    switch (source) {
      case 'hybrid':
        return '双路共振'
      case 'dense':
        return '向量召回'
      case 'sparse':
        return '字面匹配'
    }
  }

  const formatSubMetrics = (item: RagSearchResultItem): string => {
    const parts: string[] = []
    if (item.rerankApplied && typeof item.rerankScore === 'number') {
      parts.push(`Rerank ${(item.rerankScore * 100).toFixed(0)}%`)
    }
    if (typeof item.denseScore === 'number') {
      parts.push(`Dense ${(item.denseScore * 100).toFixed(0)}% (#${item.denseRank ?? '-'})`)
    }
    if (typeof item.sparseRank === 'number') {
      parts.push(`Sparse (#${item.sparseRank})`)
    }
    return parts.join(' · ')
  }

  return {
    query,
    lastExecutedQuery,
    mode,
    limit,
    minScore,
    enableRerank,
    selectedDocIds,
    isSearching,
    hasSearched,
    results,
    completedDocuments,
    handleSearch,
    getHitSourceLabel,
    formatSubMetrics,
  }
}
