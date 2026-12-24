import { onDeactivated, onUnmounted, ref, type ComponentPublicInstance } from 'vue'
import { message } from 'ant-design-vue'
import type { VideoGenerationTask } from '@/interface/video'
import { resolveVideoMediaUrl, type VideoGalleryCallbacks } from './VideoGallery.types'

/**
 * 视频画廊悬停预播放节流、全量暂停与 MP4 原画下载逻辑
 */
export function useVideoGallery(callbacks: VideoGalleryCallbacks) {
  const videoRefs = ref<Record<string, HTMLVideoElement>>({})
  const hoverPlayTimers = new Map<string, ReturnType<typeof setTimeout>>()

  const clearHoverTimer = (id: string) => {
    const timer = hoverPlayTimers.get(id)
    if (timer) {
      clearTimeout(timer)
      hoverPlayTimers.delete(id)
    }
  }

  /** 暂停所有预览视频并清理未触发的悬停播放定时器，释放带宽与解码资源 */
  const pauseAllVideos = () => {
    for (const timer of hoverPlayTimers.values()) {
      clearTimeout(timer)
    }
    hoverPlayTimers.clear()
    for (const video of Object.values(videoRefs.value)) {
      if (video && !video.paused) {
        video.pause()
      }
    }
  }

  const setVideoRef = (id: string, el: Element | ComponentPublicInstance | null) => {
    if (el instanceof HTMLVideoElement) {
      videoRefs.value[id] = el
    } else {
      clearHoverTimer(id)
      delete videoRefs.value[id]
    }
  }

  const handleMouseEnter = (id: string) => {
    clearHoverTimer(id)
    // 延迟 160ms 再触发播放，防止鼠标划过卡片前往顶部菜单时误拉整段 MP4 视频流
    const timer = setTimeout(() => {
      hoverPlayTimers.delete(id)
      const video = videoRefs.value[id]
      if (video) {
        video.play().catch(() => {
          // 忽略因浏览器策略拦截的自动播放
        })
      }
    }, 160)
    hoverPlayTimers.set(id, timer)
  }

  const handleMouseLeave = (id: string) => {
    clearHoverTimer(id)
    const video = videoRefs.value[id]
    if (video) {
      video.pause()
      video.currentTime = 0
    }
  }

  const handleCardClick = (task: VideoGenerationTask) => {
    if (task.status === 'success' && task.videoUrl) {
      callbacks.onSelectVideo(task)
    }
  }

  const handleDownloadVideo = async (task: VideoGenerationTask) => {
    if (!task.videoUrl) return
    try {
      const directUrl = resolveVideoMediaUrl(task.videoUrl)
      const response = await fetch(directUrl)
      const blob = await response.blob()
      const blobUrl = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = `video-${task.id.slice(0, 8)}.mp4`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(blobUrl)
      message.success('视频下载成功')
    } catch {
      window.open(resolveVideoMediaUrl(task.videoUrl), '_blank')
    }
  }

  onDeactivated(() => {
    pauseAllVideos()
  })

  onUnmounted(() => {
    pauseAllVideos()
  })

  return {
    pauseAllVideos,
    setVideoRef,
    handleMouseEnter,
    handleMouseLeave,
    handleCardClick,
    handleDownloadVideo,
  }
}
