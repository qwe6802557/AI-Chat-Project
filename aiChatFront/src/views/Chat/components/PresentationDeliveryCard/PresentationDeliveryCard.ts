import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import type { ToolCallItem } from '@/interface/chat'
import { resolveApiAssetUrl } from '@/utils/common'
import { useArtifactStore } from '../../stores/useArtifactStore'
import {
  extractPresentationDeliveries,
  fetchPresentationPreviewHtml,
  type PresentationDeliveryItem,
} from '../../utils/presentationPayload'

/** 演示文稿交付卡片 Props */
export interface PresentationDeliveryCardProps {
  messageId: string
  toolCalls?: ToolCallItem[] | null
}

/** 演示文稿交付卡片预览、换肤、文案编辑与配图精修联动逻辑 */
export function usePresentationDeliveryCard(props: PresentationDeliveryCardProps) {
  const loadingPreviewKey = ref<string | null>(null)
  const rethemedOverrides = ref<Record<string, PresentationDeliveryItem>>({})
  const studioOpen = ref(false)
  const studioTargetKey = ref<string | null>(null)
  const studioInitialSlide = ref<number | undefined>(undefined)
  const editorOpen = ref(false)
  const editorTargetKey = ref<string | null>(null)
  const editorInitialSlide = ref<number | undefined>(undefined)

  const deliveries = computed(() =>
    extractPresentationDeliveries(props.toolCalls).map(
      (item) => rethemedOverrides.value[item.key] || item,
    ),
  )

  const studioTargetItem = computed(() => {
    if (!studioTargetKey.value) return null
    return deliveries.value.find((item) => item.key === studioTargetKey.value) || null
  })

  const editorTargetItem = computed(() => {
    if (!editorTargetKey.value) return null
    return deliveries.value.find((item) => item.key === editorTargetKey.value) || null
  })

  const openVisualStudio = (item: PresentationDeliveryItem, slideIndex?: number) => {
    studioTargetKey.value = item.key
    studioInitialSlide.value = slideIndex
    studioOpen.value = true
  }

  const openContentEditor = (item: PresentationDeliveryItem, slideIndex?: number) => {
    editorTargetKey.value = item.key
    editorInitialSlide.value = slideIndex
    editorOpen.value = true
  }

  // 监听 16:9 放映器 iframe 底部“精修配图”与“微调此页”按钮发出的联动请求
  const artifactStoreRef = getActivePinia() ? useArtifactStore() : null
  if (artifactStoreRef) {
    watch(
      () => artifactStoreRef.pendingRevisualRequest,
      (req) => {
        if (!req) return
        const matched = deliveries.value.find(
          (d) =>
            d.status === 'success' &&
            (d.presentationId === req.presentationId ||
              (d.artifactId && d.artifactId === req.artifactId)),
        )
        if (!matched) return
        artifactStoreRef.consumePresentationRevisual()
        openVisualStudio(matched, req.slideIndex)
      },
    )

    watch(
      () => artifactStoreRef.pendingEditRequest,
      (req) => {
        if (!req) return
        const matched = deliveries.value.find(
          (d) =>
            d.status === 'success' &&
            (d.presentationId === req.presentationId ||
              (d.artifactId && d.artifactId === req.artifactId)),
        )
        if (!matched) return
        artifactStoreRef.consumePresentationEdit()
        openContentEditor(matched, req.slideIndex)
      },
    )
  }

  const handlePreview = async (item: PresentationDeliveryItem, jumpToSlide?: number) => {
    if (!item.previewUrl || loadingPreviewKey.value === item.key) return
    loadingPreviewKey.value = item.key

    try {
      const html = await fetchPresentationPreviewHtml(item.previewUrl)
      if (getActivePinia()) {
        const artifactStore = useArtifactStore()
        artifactStore.registerOrUpdateArtifact({
          identifier: item.artifactId || item.presentationId,
          type: 'text/html',
          title: item.title,
          language: 'html',
          content: html,
          presentationId: item.presentationId,
          messageId: item.version > 1 ? `${props.messageId}:v${item.version}` : props.messageId,
          autoOpen: true,
        })
        if (typeof jumpToSlide === 'number') {
          artifactStore.requestPresentationSlideJump(jumpToSlide)
        }
      }
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '加载演示稿预览失败')
    } finally {
      loadingPreviewKey.value = null
    }
  }

  const handleRethemed = async (updated: PresentationDeliveryItem, msg: string) => {
    rethemedOverrides.value = {
      ...rethemedOverrides.value,
      [updated.key]: updated,
    }
    message.success(msg || '已免费切换演示文稿主题')
    await handlePreview(updated)
  }

  const handleRevisualUpdated = async (
    updated: PresentationDeliveryItem,
    msg: string,
    slideIndex: number,
  ) => {
    rethemedOverrides.value = {
      ...rethemedOverrides.value,
      [updated.key]: updated,
    }
    message.success(msg || '单页配图精修已完成')
    await handlePreview(updated, slideIndex)
  }

  const handleContentEdited = async (
    updated: PresentationDeliveryItem,
    msg: string,
    slideIndex: number,
  ) => {
    rethemedOverrides.value = {
      ...rethemedOverrides.value,
      [updated.key]: updated,
    }
    message.success(msg || '已免费保存页面文案与讲稿微调')
    await handlePreview(updated, slideIndex)
  }

  return {
    loadingPreviewKey,
    studioOpen,
    studioInitialSlide,
    editorOpen,
    editorInitialSlide,
    deliveries,
    studioTargetItem,
    editorTargetItem,
    openVisualStudio,
    openContentEditor,
    handleRethemed,
    handleRevisualUpdated,
    handleContentEdited,
    handlePreview,
    resolveApiAssetUrl,
  }
}
