import { onBeforeUnmount, reactive } from 'vue'
import { message } from 'ant-design-vue'
import { IMAGE_EAGER_CARD_COUNT } from './ImageGallery.types'

/**
 * 生图画廊视口懒加载、提示词复制与原图下载逻辑
 */
export function useImageGallery() {
  // 首屏前 4 组生图卡片即刻加载，其余卡片滚至距视口 240px 内再加载图片，避免一次性并发抢占带宽
  const visibleTaskIds = reactive(new Set<string>())
  const observedElements = new Map<string, Element>()
  const hasIntersectionObserver =
    typeof window !== 'undefined' && typeof window.IntersectionObserver === 'function'

  const cardObserver = hasIntersectionObserver
    ? new window.IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue
            const taskId = (entry.target as HTMLElement).dataset.lazyTaskId
            if (taskId) {
              visibleTaskIds.add(taskId)
            }
            cardObserver?.unobserve(entry.target)
          }
        },
        { rootMargin: '240px 0px' },
      )
    : null

  const shouldRenderTaskImages = (taskId: string, index: number): boolean =>
    !hasIntersectionObserver || index < IMAGE_EAGER_CARD_COUNT || visibleTaskIds.has(taskId)

  const observeCardVisibility = (taskId: string, index: number, el: unknown) => {
    if (!cardObserver || index < IMAGE_EAGER_CARD_COUNT || visibleTaskIds.has(taskId)) {
      return
    }
    const prevEl = observedElements.get(taskId)
    if (prevEl && prevEl !== el) {
      cardObserver.unobserve(prevEl)
      observedElements.delete(taskId)
    }
    if (el instanceof HTMLElement) {
      el.dataset.lazyTaskId = taskId
      observedElements.set(taskId, el)
      cardObserver.observe(el)
    }
  }

  const handleCopyPrompt = async (prompt: string) => {
    try {
      await navigator.clipboard.writeText(prompt)
      message.success('提示词已复制到剪贴板')
    } catch {
      message.error('复制失败')
    }
  }

  const handleDownload = async (url: string, prompt: string, index: number) => {
    try {
      const res = await fetch(url)
      const blob = await res.blob()
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = `${prompt.slice(0, 20).trim() || 'image'}_${index + 1}.png`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(blobUrl)
    } catch {
      window.open(url, '_blank')
    }
  }

  onBeforeUnmount(() => {
    cardObserver?.disconnect()
    observedElements.clear()
  })

  return {
    shouldRenderTaskImages,
    observeCardVisibility,
    handleCopyPrompt,
    handleDownload,
  }
}
