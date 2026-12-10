<template>
  <div class="image-gallery-container">
    <header class="studio-page-header">
      <h1 class="studio-title">灵感生图</h1>
      <span class="studio-subtitle">已生成 {{ props.tasks.length }} 组作品</span>
    </header>

    <!-- 首次历史加载中展示同构骨架屏，防止首次切换 Tab 短暂闪出空状态欢迎页 -->
    <div v-if="props.initialLoading && !props.isGenerating && props.tasks.length === 0" class="tasks-list gallery-skeleton-grid" aria-busy="true">
      <div v-for="idx in 4" :key="idx" class="task-card gallery-skeleton-card">
        <div class="gallery-skeleton-media" />
        <div class="gallery-skeleton-footer">
          <div class="gallery-skeleton-line wide" />
          <div class="gallery-skeleton-line narrow" />
        </div>
      </div>
    </div>

    <!-- 2 列建筑画廊主栅格：生成中占位与历史作品卡片同列排布 -->
    <div v-else-if="props.isGenerating || props.tasks.length > 0" class="tasks-list">
      <div v-if="props.isGenerating" class="generating-card">
        <div class="skeleton-image-wrapper">
          <div class="shimmer-effect"></div>
          <div class="generating-overlay">
            <Loader2 class="spinner-icon is-spinning" :size="28" :stroke-width="1.65" />
            <span class="timer-text">正在绘制中 · 已耗时 {{ formatTime(props.generatingElapsedSeconds) }}</span>
          </div>
        </div>
        <div class="generating-prompt-box">
          <span class="prompt-label">当前提示词：</span>
          <span class="prompt-text">{{ props.generatingPrompt }}</span>
        </div>
      </div>

      <div
        v-for="(task, taskIndex) in props.tasks"
        :key="task.id"
        :ref="(el) => observeCardVisibility(task.id, taskIndex, el)"
        class="task-card"
      >
        <!-- 图片栅格展示区 -->
        <div
          v-if="task.imageUrls && task.imageUrls.length > 0"
          class="image-grid"
          :class="[
            `grid-count-${Math.min(task.imageUrls.length || 1, 4)}`,
            `aspect-${task.aspectRatio.replace(':', '-')}`
          ]"
        >
          <a-image-preview-group v-if="shouldRenderTaskImages(task.id, taskIndex)">
            <div
              v-for="(url, idx) in task.imageUrls"
              :key="idx"
              class="image-item-wrapper"
            >
              <a-image
                :src="resolveImageUrl(url)"
                :alt="task.prompt"
                decoding="async"
                class="generated-img"
              >
                <template #previewMask>
                  <div class="custom-preview-mask">
                    <Eye :size="15" :stroke-width="1.65" />
                    <span>预览</span>
                  </div>
                </template>
              </a-image>
              <div class="image-hover-actions">
                <a-tooltip title="下载原图">
                  <button
                    type="button"
                    class="action-icon-btn"
                    @click.stop="handleDownload(resolveImageUrl(url), task.prompt, idx)"
                  >
                    <Download :size="14" :stroke-width="1.7" />
                  </button>
                </a-tooltip>
              </div>
            </div>
          </a-image-preview-group>
          <div
            v-else
            v-for="(_, idx) in task.imageUrls"
            :key="idx"
            class="image-item-wrapper lazy-image-placeholder"
            aria-hidden="true"
          />
        </div>

        <!-- 失败状态占位卡片 -->
        <div
          v-else-if="task.status === 'failed'"
          class="failed-placeholder"
          :class="`aspect-${task.aspectRatio.replace(':', '-')}`"
        >
          <XCircle class="failed-icon" :size="28" :stroke-width="1.5" />
          <span class="failed-title">生成未能完成</span>
          <span class="failed-reason">{{ task.errorMessage || '未知异常' }}</span>
          <span class="failed-refund-tag">{{ task.costCredits }} 积分已全额退还</span>
        </div>

        <!-- 任务信息与快捷操作 -->
        <div class="task-footer">
          <div class="footer-copy">
            <span class="task-prompt" :title="task.prompt">{{ task.prompt }}</span>
            <div class="meta-line">
              <span v-if="task.status === 'failed'" class="failed-inline-tag">生成失败</span>
              <span class="meta-model" :title="task.modelId">{{ formatModelDisplayName(task.modelId) }}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span class="meta-spec">{{ task.aspectRatio }} · {{ task.resolution }}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span class="meta-spec">{{ task.costCredits }} 积分</span>
              <span v-if="task.createdAt" class="meta-sep" aria-hidden="true">·</span>
              <span v-if="task.createdAt" class="task-time">{{ formatDate(task.createdAt) }}</span>
            </div>
          </div>

          <div class="action-buttons">
            <a-tooltip title="复用参数">
              <button
                type="button"
                class="action-text-btn"
                aria-label="复用参数"
                @click="emit('reuse', task)"
              >
                <RotateCcw :size="14" :stroke-width="1.6" />
                <span class="sr-only">复用参数</span>
              </button>
            </a-tooltip>

            <a-tooltip title="复制提示词">
              <button
                type="button"
                class="action-text-btn"
                aria-label="复制提示词"
                @click="handleCopyPrompt(task.prompt)"
              >
                <Copy :size="14" :stroke-width="1.6" />
                <span class="sr-only">复制词</span>
              </button>
            </a-tooltip>

            <a-popconfirm
              title="确定要删除该条生图记录及生成的图片资源吗？此操作不可恢复。"
              ok-text="删除"
              cancel-text="取消"
              ok-type="danger"
              :disabled="props.deletingTaskId === task.id"
              @confirm="emit('delete', task.id)"
            >
              <a-tooltip title="删除记录">
                <button
                  type="button"
                  class="action-text-btn danger-btn"
                  aria-label="删除记录"
                  :disabled="props.deletingTaskId === task.id"
                >
                  <Loader2 v-if="props.deletingTaskId === task.id" class="is-spinning" :size="14" :stroke-width="1.7" />
                  <Trash2 v-else :size="14" :stroke-width="1.6" />
                  <span class="sr-only">删除记录</span>
                </button>
              </a-tooltip>
            </a-popconfirm>
          </div>
        </div>
      </div>
    </div>

    <!-- 空状态 -->
    <div v-else class="empty-gallery">
      <div class="empty-icon-box">
        <ImageIcon class="empty-icon" :size="28" :stroke-width="1.5" />
      </div>
      <h3 class="empty-title">开启你的创意画作</h3>
      <p class="empty-desc">
        在下方输入描述词并选择分辨率与比例，点击发送即可开始生成
      </p>
      <div class="prompt-suggestions">
        <button
          v-for="s in samplePrompts"
          :key="s"
          type="button"
          class="suggestion-pill"
          @click="emit('apply-prompt', s)"
        >
          {{ s }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, reactive } from 'vue'
import {
  Copy,
  Download,
  Eye,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-vue-next'
import { message } from 'ant-design-vue'
import { getApiBaseUrl } from '@/utils/common'
import type { ImageGenerationTask } from '@/interface/image'

defineOptions({
  name: 'ImageGallery',
})

const props = withDefaults(
  defineProps<{
    tasks: ImageGenerationTask[]
    initialLoading?: boolean
    isGenerating?: boolean
    generatingPrompt?: string
    generatingElapsedSeconds?: number
    deletingTaskId?: string | null
  }>(),
  {
    initialLoading: false,
  },
)

const emit = defineEmits<{
  'reuse': [task: ImageGenerationTask]
  'apply-prompt': [prompt: string]
  'delete': [taskId: string]
}>()

// 首屏前 4 组生图卡片即刻加载，其余卡片滚至距视口 240px 内再加载图片，避免一次性并发抢占带宽
const EAGER_CARD_COUNT = 4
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

const shouldRenderTaskImages = (taskId: string, index: number): boolean => {
  return !hasIntersectionObserver || index < EAGER_CARD_COUNT || visibleTaskIds.has(taskId)
}

const observeCardVisibility = (taskId: string, index: number, el: unknown) => {
  if (!cardObserver || index < EAGER_CARD_COUNT || visibleTaskIds.has(taskId)) {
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

onBeforeUnmount(() => {
  cardObserver?.disconnect()
  observedElements.clear()
})

const samplePrompts = [
  '亮白影棚中的极简红色设计椅，柔和自然漫反射光影，建筑摄影质感',
  '赛博朋克风格的雨夜霓虹街头，超高清细节，电影光影',
  '山间清晨的云雾缭绕，水墨意境，东方美学',
  '可爱的毛茸茸小橘猫坐在窗台晒太阳，微距特写',
]

const formatTime = (seconds: number = 0): string => {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}s`
}

/**
 * 将生图模型 ID 格式化为友好的界面展示名称
 */
const IMAGE_MODEL_DISPLAY_NAME_MAP: Record<string, string> = {
  'cogview-3-flash': 'CogView-3 Flash (智谱)',
  'Kwai-Kolors/Kolors': 'Kolors 可图 (硅基流动)',
  'gemini-2.5-flash-image': 'Gemini 2.5 Flash Image (七牛)',
  'gemini-3.0-pro-image-preview': 'Gemini 3.0 Pro Image (七牛)',
  'grok-imagine-image-lite': 'Grok Imagine Image Lite',
  'grok-imagine-image-2.0': 'Grok Imagine Image 2.0',
}

const formatModelDisplayName = (modelId?: string): string => {
  if (!modelId) return ''
  return IMAGE_MODEL_DISPLAY_NAME_MAP[modelId] || modelId
}

const formatDate = (dateStr: string): string => {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/**
 * 确保图片路径无论本地转存还是外链都能正常渲染
 */
const resolveImageUrl = (url: string): string => {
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
</script>

<style scoped>
.image-gallery-container {
  width: 100%;
  max-width: 960px;
  margin: 0 auto;
  padding: 28px 28px 136px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.studio-page-header {
  display: flex;
  align-items: baseline;
  gap: 12px;
}

.studio-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: var(--erj-ink-primary);
  line-height: 1.25;
}

.studio-subtitle {
  font-size: 13px;
  color: var(--erj-ink-muted);
  font-variant-numeric: tabular-nums;
}

/* 生成中卡片 */
.generating-card {
  background: var(--erj-surface);
  border-radius: 14px;
  border: 1px solid var(--erj-accent-border);
  box-shadow: 0 4px 16px rgba(37, 99, 235, 0.06);
  overflow: hidden;
  animation: fadeIn 0.3s ease-out;
}

.skeleton-image-wrapper {
  position: relative;
  width: 100%;
  height: 280px;
  background: var(--erj-surface-subtle);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.shimmer-effect {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0) 0%,
    rgba(255, 255, 255, 0.72) 50%,
    rgba(255, 255, 255, 0) 100%
  );
  animation: shimmer 1.8s infinite;
}

@keyframes shimmer {
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(100%);
  }
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.generating-overlay {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: var(--erj-ink-primary);
}

.spinner-icon {
  font-size: 28px;
  color: var(--erj-accent);
}

.timer-text {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid var(--erj-border);
  padding: 6px 14px;
  border-radius: var(--erj-radius-full);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
}

.generating-prompt-box {
  padding: 14px 16px;
  font-size: 13.5px;
  background: var(--erj-surface);
  border-top: 1px solid var(--erj-border);
}

.prompt-label {
  color: var(--erj-ink-muted);
}

.prompt-text {
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.is-spinning {
  animation: studio-spin 1s linear infinite;
}

@keyframes studio-spin {
  to {
    transform: rotate(360deg);
  }
}

/* 2 列建筑画廊 */
.tasks-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 20px;
  row-gap: 26px;
  align-items: start;
}

@media (max-width: 960px) {
  .tasks-list {
    grid-template-columns: 1fr;
  }
}

.task-card {
  background: var(--erj-surface);
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 8px 24px -8px rgba(15, 23, 42, 0.08), var(--erj-highlight-inset);
  transition: transform 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring), border-color 0.2s ease;
}

.task-card:hover {
  border-color: var(--erj-border-strong);
  box-shadow: var(--erj-shadow-card-hover);
}

.image-grid {
  background: var(--erj-surface-subtle);
  padding: 0;
  border-bottom: 1px solid var(--erj-border);
  transition: all 0.2s ease;
}

/* 单张图片：无框通栏铺满画廊卡片顶部 */
.grid-count-1 {
  display: block;
  padding: 0;
}

.grid-count-1 .image-item-wrapper {
  position: relative;
  display: flex;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 0;
  overflow: hidden;
  background: var(--erj-surface-subtle);
  box-shadow: none;
  border: none;
}

.grid-count-1 :deep(.ant-image) {
  display: flex;
  width: 100%;
  height: 100%;
}

.grid-count-1 :deep(.ant-image-img) {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 0;
}

/* 多张图片（2x, 3x, 4x 紧致分格） */
.grid-count-2,
.grid-count-3,
.grid-count-4 {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 2px;
  background: var(--erj-border);
}

.grid-count-2 .image-item-wrapper,
.grid-count-3 .image-item-wrapper,
.grid-count-4 .image-item-wrapper {
  position: relative;
  width: 100%;
  border-radius: 0;
  overflow: hidden;
  background: var(--erj-surface-subtle);
  box-shadow: none;
  border: none;
}

.lazy-image-placeholder {
  width: 100%;
  min-height: 220px;
  background: #f1f5f9;
}

.gallery-skeleton-card {
  pointer-events: none;
}

.gallery-skeleton-media {
  width: 100%;
  aspect-ratio: 1 / 1;
  border-radius: 10px;
  background: linear-gradient(90deg, #f1f5f9 25%, #e8eef5 50%, #f1f5f9 75%);
  background-size: 200% 100%;
  animation: gallery-sk-pulse 1.4s ease-in-out infinite;
}

.gallery-skeleton-footer {
  padding-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.gallery-skeleton-line {
  height: 12px;
  border-radius: 6px;
  background: #f1f5f9;

  &.wide {
    width: 78%;
  }

  &.narrow {
    width: 46%;
  }
}

@keyframes gallery-sk-pulse {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

.grid-count-2 :deep(.ant-image),
.grid-count-3 :deep(.ant-image),
.grid-count-4 :deep(.ant-image) {
  width: 100%;
  height: 100%;
  display: flex;
}

.grid-count-2 :deep(.ant-image-img),
.grid-count-3 :deep(.ant-image-img),
.grid-count-4 :deep(.ant-image-img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 0;
}

/* 比例规则 */
.aspect-1-1 .image-item-wrapper {
  aspect-ratio: 1 / 1;
}
.aspect-16-9 .image-item-wrapper {
  aspect-ratio: 16 / 9;
}
.aspect-9-16 .image-item-wrapper {
  aspect-ratio: 4 / 3;
}
.aspect-2-3 .image-item-wrapper {
  aspect-ratio: 4 / 3;
}
.aspect-3-2 .image-item-wrapper {
  aspect-ratio: 3 / 2;
}
.aspect-4-3 .image-item-wrapper {
  aspect-ratio: 4 / 3;
}
.aspect-3-4 .image-item-wrapper {
  aspect-ratio: 4 / 3;
}

.grid-count-1.aspect-1-1 .image-item-wrapper,
.grid-count-1.aspect-16-9 .image-item-wrapper,
.grid-count-1.aspect-9-16 .image-item-wrapper,
.grid-count-1.aspect-2-3 .image-item-wrapper,
.grid-count-1.aspect-3-2 .image-item-wrapper,
.grid-count-1.aspect-4-3 .image-item-wrapper,
.grid-count-1.aspect-3-4 .image-item-wrapper {
  aspect-ratio: 16 / 9;
}

.custom-preview-mask {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  color: #ffffff;
  pointer-events: none;
}

.image-hover-actions {
  position: absolute;
  top: 10px;
  right: 10px;
  opacity: 0;
  transition: opacity 0.2s ease;
  z-index: 5;
}

.image-item-wrapper:hover .image-hover-actions {
  opacity: 1;
}

.action-icon-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.72);
  color: var(--erj-surface);
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  backdrop-filter: blur(4px);
  transition: background 0.2s ease;
}

.action-icon-btn:hover {
  background: rgba(15, 23, 42, 0.9);
}

.failed-placeholder {
  width: 100%;
  min-height: 188px;
  background: var(--erj-coral-soft);
  border-bottom: 1px solid var(--erj-border);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 20px 16px;
  box-sizing: border-box;

  .failed-icon {
    font-size: 28px;
    color: var(--erj-error);
  }
  .failed-title {
    font-size: 14px;
    font-weight: 600;
    color: #991b1b;
  }
  .failed-reason {
    font-size: 12px;
    color: var(--erj-error);
    text-align: center;
    max-width: 90%;
  }
  .failed-refund-tag {
    font-family: var(--erj-font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    font-weight: 600;
    background: var(--erj-mint-soft);
    border: 1px solid #a7f3d0;
    color: var(--erj-mint-ink);
    padding: 3px 10px;
    border-radius: var(--erj-radius-full);
    margin-top: 4px;
  }
}

.task-footer {
  padding: 13px 16px;
  background: var(--erj-surface);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.footer-copy {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.task-prompt {
  font-size: 13.5px;
  color: var(--erj-ink-primary);
  line-height: 1.4;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.meta-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
  overflow: hidden;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.meta-model {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  min-width: 0;
  flex: 0 1 auto;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.meta-spec {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
  white-space: nowrap;
}

.meta-sep {
  color: var(--erj-border-strong);
  flex-shrink: 0;
}

.failed-inline-tag {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--erj-coral-soft);
  color: #991b1b;
  flex-shrink: 0;
}

.task-time {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.action-buttons {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.action-text-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  font-size: 15px;
  color: var(--erj-ink-secondary);
  background: transparent;
  border: none;
  padding: 0;
  border-radius: 7px;
  cursor: pointer;
  transition: color 0.16s ease, background-color 0.16s ease;
}

.action-text-btn:hover {
  color: var(--erj-ink-primary);
  background: var(--erj-surface-subtle);
}

.action-text-btn.danger-btn:hover:not(:disabled) {
  color: var(--erj-error);
  background: var(--erj-coral-soft);
}

.action-text-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* 空状态 */
.empty-gallery {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
  text-align: center;
}

.empty-icon-box {
  width: 64px;
  height: 64px;
  border-radius: var(--erj-radius-xl);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 16px;
}

.empty-icon {
  font-size: 30px;
  color: var(--erj-accent);
}

.empty-title {
  font-family: var(--erj-font-display);
  font-size: 18px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  margin-bottom: 8px;
}

.empty-desc {
  font-size: 14px;
  color: var(--erj-ink-muted);
  max-width: 440px;
  margin-bottom: 24px;
}

.prompt-suggestions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: 1fr;
  gap: 10px;
  width: 100%;
  max-width: 720px;
}

.suggestion-pill {
  font-size: 13px;
  color: var(--erj-ink-secondary);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  padding: 10px 16px;
  border-radius: 12px;
  text-align: left;
  cursor: pointer;
  box-shadow: var(--erj-shadow-subtle);
  transition: all 0.2s var(--erj-ease-spring);
}

.suggestion-pill:hover {
  background: var(--erj-accent-soft);
  border-color: var(--erj-accent-border);
  color: var(--erj-accent);
  box-shadow: 0 2px 8px rgba(37, 99, 235, 0.1);
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
