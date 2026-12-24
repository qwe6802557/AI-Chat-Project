import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { getKnowledgeChunkContext } from '@/api/knowledge'
import type { SearchSource } from '@/interface/chat'
import type { ChunkContextResponse } from '@/interface/knowledge'

/** 知识库引用切片详情抽屉 Props */
export interface KnowledgeSourceDrawerProps {
  open: boolean
  source: SearchSource | null
}

/** 知识库引用切片详情抽屉事件发射器 */
export interface KnowledgeSourceDrawerEmit {
  (e: 'update:open', val: boolean): void
}

/** 知识库引用切片前后文按需加载与复制逻辑 */
export function useKnowledgeSourceDrawer(
  props: KnowledgeSourceDrawerProps,
  emit: KnowledgeSourceDrawerEmit,
) {
  const visible = computed({
    get: () => props.open,
    set: (val) => emit('update:open', val),
  })

  const showContext = ref(false)
  const loadingContext = ref(false)
  const contextData = ref<ChunkContextResponse | null>(null)

  watch(
    () => [props.source?.chunkId, props.open],
    () => {
      showContext.value = false
      contextData.value = null
    },
  )

  const hitSourceLabel = computed(() => {
    switch (props.source?.hitSource) {
      case 'hybrid':
        return '双路共振'
      case 'dense':
        return '语义召回'
      case 'sparse':
        return '字面匹配'
      default:
        return ''
    }
  })

  const handleToggleContext = async () => {
    if (!props.source?.chunkId) return
    if (showContext.value) {
      showContext.value = false
      return
    }

    if (contextData.value) {
      showContext.value = true
      return
    }

    loadingContext.value = true
    try {
      const res = await getKnowledgeChunkContext(props.source.chunkId, 1)
      contextData.value = res.data
      showContext.value = true
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : '加载前后文切片失败'
      message.error(detail)
    } finally {
      loadingContext.value = false
    }
  }

  const handleCopySnippet = async () => {
    if (!props.source?.snippet) return
    try {
      await navigator.clipboard.writeText(props.source.snippet)
      message.success('切片内容已复制到剪贴板')
    } catch {
      message.error('复制失败')
    }
  }

  return {
    visible,
    showContext,
    loadingContext,
    contextData,
    hitSourceLabel,
    handleToggleContext,
    handleCopySnippet,
  }
}
