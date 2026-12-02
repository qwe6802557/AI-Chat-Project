<template>
  <a-modal
    :open="props.open"
    :footer="null"
    :centered="true"
    :closable="false"
    :width="960"
    wrap-class-name="video-preview-modal-wrap"
    @cancel="handleClose"
  >
    <div v-if="props.task" class="theater-preview-container">
      <!-- 左侧深灰蓝视频视口 -->
      <div class="theater-video-box" :class="`aspect-${props.task.aspectRatio.replace(':', '-')}`">
        <video
          v-if="props.task.videoUrl"
          ref="videoElementRef"
          :src="resolveMediaUrl(props.task.videoUrl)"
          class="theater-video"
          controls
          autoplay
          loop
          playsinline
        />
        <div v-else class="theater-video-placeholder">
          <span>暂无视频流</span>
        </div>
      </div>

      <!-- 右侧浅色提示词与元信息控制栏 -->
      <aside class="theater-info-panel">
        <div class="theater-panel-header">
          <h4 class="theater-section-title">画面描述 / 提示词</h4>
          <button
            type="button"
            class="theater-close-btn"
            title="关闭预览"
            aria-label="关闭预览"
            @click="handleClose"
          >
            <CloseOutlined />
          </button>
        </div>

        <div class="theater-prompt-box">
          <p class="theater-prompt-text">{{ props.task.prompt }}</p>
        </div>

        <div class="theater-meta-tags">
          <span class="theater-badge model-badge">{{ props.task.modelId }}</span>
          <span class="theater-badge">{{ props.task.aspectRatio }}</span>
          <span class="theater-badge">{{ props.task.duration }}s</span>
          <span class="theater-badge cost-badge">消耗 {{ props.task.costCredits }} 积分</span>
        </div>

        <div class="theater-time">{{ formatDate(props.task.createdAt) }}</div>

        <div class="theater-actions">
          <button
            v-if="props.task.videoUrl"
            type="button"
            class="theater-btn primary-btn"
            :disabled="downloading"
            @click="handleDownloadVideo"
          >
            <LoadingOutlined v-if="downloading" />
            <DownloadOutlined v-else />
            <span>下载 MP4</span>
          </button>

          <button
            type="button"
            class="theater-btn"
            @click="handleReuse"
          >
            <RedoOutlined />
            <span>复用参数</span>
          </button>

          <button
            type="button"
            class="theater-btn"
            @click="handleCopyPrompt"
          >
            <CopyOutlined />
            <span>复制提示词</span>
          </button>
        </div>
      </aside>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { message } from 'ant-design-vue'
import {
  CopyOutlined,
  RedoOutlined,
  DownloadOutlined,
  LoadingOutlined,
  CloseOutlined,
} from '@ant-design/icons-vue'
import type { VideoGenerationTask } from '@/interface/video'
import { getApiBaseUrl } from '@/utils/common'

const props = defineProps<{
  open: boolean
  task: VideoGenerationTask | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'reuse': [task: VideoGenerationTask]
}>()

const videoElementRef = ref<HTMLVideoElement | null>(null)
const downloading = ref(false)

const handleClose = () => {
  if (videoElementRef.value) {
    videoElementRef.value.pause()
  }
  emit('update:open', false)
}

const resolveMediaUrl = (url?: string | null): string => {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url
  }
  const baseURL = getApiBaseUrl()
  if (!baseURL) {
    return url.startsWith('/') ? url : `/${url}`
  }
  return `${baseURL.replace(/\/+$/, '')}${url.startsWith('/') ? '' : '/'}${url}`
}

const formatDate = (dateStr: string): string => {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleString([], {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const handleCopyPrompt = async () => {
  if (!props.task?.prompt) return
  try {
    await navigator.clipboard.writeText(props.task.prompt)
    message.success('提示词已复制到剪贴板')
  } catch {
    message.error('复制失败')
  }
}

const handleReuse = () => {
  if (!props.task) return
  emit('reuse', props.task)
  handleClose()
}

const handleDownloadVideo = async () => {
  if (!props.task?.videoUrl) return
  downloading.value = true
  try {
    const directUrl = resolveMediaUrl(props.task.videoUrl)
    const response = await fetch(directUrl)
    const blob = await response.blob()
    const blobUrl = window.URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = `video-${props.task.id.slice(0, 8)}.mp4`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.URL.revokeObjectURL(blobUrl)
    message.success('视频下载成功')
  } catch (error) {
    // 降级为直接打开
    window.open(resolveMediaUrl(props.task.videoUrl), '_blank')
  } finally {
    downloading.value = false
  }
}
</script>

<style scoped lang="scss">
.theater-preview-container {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  background: var(--erj-surface);
  border-radius: var(--erj-radius-xl);
  overflow: hidden;
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);

  @media (max-width: 768px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.theater-video-box {
  position: relative;
  width: 100%;
  max-height: 70vh;
  min-height: 360px;
  background: var(--erj-ink-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;

  &.aspect-16-9 {
    aspect-ratio: 16 / 9;
  }
  &.aspect-9-16 {
    max-height: 68vh;
    aspect-ratio: 9 / 16;
  }
  &.aspect-1-1 {
    aspect-ratio: 1 / 1;
  }
}

.theater-video {
  width: 100%;
  height: 100%;
  max-height: 70vh;
  object-fit: contain;
  background: var(--erj-ink-primary);
}

.theater-video-placeholder {
  color: var(--erj-ink-subtle);
  font-size: 14px;
}

.theater-info-panel {
  padding: 18px 20px;
  background: var(--erj-surface);
  border-left: 1px solid var(--erj-border);
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;

  @media (max-width: 768px) {
    border-left: none;
    border-top: 1px solid var(--erj-border);
  }
}

.theater-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.theater-section-title {
  font-family: var(--erj-font-display);
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-muted);
  letter-spacing: 0.02em;
  margin: 0;
}

.theater-close-btn {
  width: 30px;
  height: 30px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-canvas);
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.15s var(--erj-ease-spring);

  &:hover {
    background: var(--erj-surface-subtle);
    border-color: var(--erj-border-strong);
    color: var(--erj-ink-primary);
  }
}

.theater-prompt-box {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-md);
}

.theater-prompt-text {
  font-size: 13px;
  line-height: 1.65;
  color: var(--erj-ink-secondary);
  margin: 0;
  word-break: break-word;
}

.theater-meta-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.theater-badge {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  padding: 2px 8px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  color: var(--erj-ink-secondary);

  &.model-badge {
    background: var(--erj-accent-soft);
    color: var(--erj-accent-hover);
    border-color: var(--erj-accent-border);
  }

  &.cost-badge {
    background: var(--erj-amber-soft);
    color: #92400e;
    border-color: #fde68a;
  }
}

.theater-time {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.theater-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--erj-surface-subtle);
}

.theater-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 500;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  cursor: pointer;
  transition: all 0.15s var(--erj-ease-spring);

  &:hover:not(:disabled) {
    background: var(--erj-canvas);
    border-color: var(--erj-accent);
    color: var(--erj-accent);
  }

  &.primary-btn {
    background: var(--erj-accent);
    border-color: var(--erj-accent);
    color: var(--erj-surface);
    font-weight: 600;

    &:hover:not(:disabled) {
      background: var(--erj-accent-hover);
      border-color: var(--erj-accent-hover);
      color: var(--erj-surface);
    }
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}
</style>

<style lang="scss">
.video-preview-modal-wrap {
  .ant-modal-content {
    padding: 0 !important;
    border-radius: 16px !important;
    overflow: hidden !important;
    background: var(--erj-surface) !important;
    border: 1px solid var(--erj-border) !important;
    box-shadow: 0 20px 44px -12px rgba(15, 23, 42, 0.22) !important;
  }
  .ant-modal-body {
    padding: 0 !important;
  }
}
</style>
