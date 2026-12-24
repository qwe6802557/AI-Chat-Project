import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { SearchSource } from '@/interface/chat'
import { resolveApiAssetUrl } from '@/utils/common'

/** 检索参考来源画廊 Props */
export interface SearchSourceGalleryProps {
  sources?: SearchSource[]
  searchStatus?: 'searching' | 'done'
  searchQuery?: string
  compact?: boolean
}

/** 检索参考来源画廊事件发射器 */
export interface SearchSourceGalleryEmit {
  (e: 'open-source', source: SearchSource): void
}

/** 从来源 URL 或站点名提取可读域名 */
export function getDisplayDomain(url: string, sitename?: string): string {
  if (sitename && sitename.trim()) {
    return sitename
  }
  try {
    const parsed = new URL(url)
    return parsed.hostname.replace(/^www\./, '')
  } catch {
    return '网页来源'
  }
}

/** 检索来源卡片展示、知识库抽屉与引用高亮监听逻辑 */
export function useSearchSourceGallery(
  props: SearchSourceGalleryProps,
  emit: SearchSourceGalleryEmit,
) {
  const isCompactExpanded = ref(false)
  const failedIcons = ref<Set<number>>(new Set())
  const failedVisualAssets = ref<Set<number>>(new Set())
  const drawerOpen = ref(false)
  const selectedKbSource = ref<SearchSource | null>(null)
  const highlightedSourceId = ref<number | null>(null)

  const markIconFailed = (id: number) => {
    failedIcons.value.add(id)
  }

  /** 记录加载失败的视觉资产缩略图，避免展示破损图占位 */
  const markVisualAssetFailed = (id: number) => {
    failedVisualAssets.value.add(id)
  }

  const handleOpenKbDrawer = (source: SearchSource) => {
    selectedKbSource.value = source
    drawerOpen.value = true
    emit('open-source', source)
  }

  const onHighlightSource = (event: Event) => {
    const customEvent = event as CustomEvent<{ sourceId: number | null }>
    highlightedSourceId.value = customEvent.detail?.sourceId ?? null
  }

  onMounted(() => {
    if (typeof window !== 'undefined') {
      window.addEventListener('aichat:highlight-source', onHighlightSource)
    }
  })

  onBeforeUnmount(() => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('aichat:highlight-source', onHighlightSource)
    }
  })

  const normalizedSources = computed(() => props.sources ?? [])
  const isSearching = computed(() => props.searchStatus === 'searching')
  const shouldRender = computed(() => isSearching.value || normalizedSources.value.length > 0)

  const hasKnowledgeSources = computed(() =>
    normalizedSources.value.some((s) => s.isKnowledgeBase),
  )
  const hasWebSources = computed(() =>
    normalizedSources.value.some((s) => !s.isKnowledgeBase),
  )

  const headerTitleText = computed(() => {
    const count = normalizedSources.value.length
    if (hasKnowledgeSources.value && !hasWebSources.value) {
      return `参考了 ${count} 个知识库切片`
    }
    if (hasKnowledgeSources.value && hasWebSources.value) {
      return `参考了 ${count} 个来源 (含知识库切片与网页)`
    }
    return `参考了 ${count} 个网页来源`
  })

  return {
    isCompactExpanded,
    failedIcons,
    failedVisualAssets,
    drawerOpen,
    selectedKbSource,
    highlightedSourceId,
    markIconFailed,
    markVisualAssetFailed,
    handleOpenKbDrawer,
    isSearching,
    shouldRender,
    hasKnowledgeSources,
    hasWebSources,
    headerTitleText,
    getDisplayDomain,
    resolveApiAssetUrl,
  }
}
