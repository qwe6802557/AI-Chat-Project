<template>
  <div class="video-gallery-container">
    <!-- 首次历史加载中展示 16:9 骨架卡片，防止首次切换 Tab 短暂闪出空状态欢迎页 -->
    <div v-if="props.initialLoading && props.tasks.length === 0" class="video-masonry-grid video-skeleton-grid" aria-busy="true">
      <div v-for="idx in 2" :key="idx" class="video-task-card video-skeleton-card">
        <div class="video-skeleton-media" />
        <div class="video-skeleton-info">
          <div class="video-skeleton-line wide" />
          <div class="video-skeleton-line narrow" />
        </div>
      </div>
    </div>

    <!-- 任务卡片流 -->
    <div v-else-if="props.tasks.length > 0" class="video-masonry-grid">
      <div
        v-for="(task, index) in props.tasks"
        :key="task.id"
        class="video-task-card"
        :class="{
          'is-failed': task.status === 'failed',
          'is-processing': task.status === 'processing' || task.status === 'pending',
        }"
      >
        <!-- 视频主体画面区 -->
        <div
          class="video-media-wrapper"
          :class="`aspect-${task.aspectRatio.replace(':', '-')}`"
          @click="handleCardClick(task)"
        >
          <!-- 成功且有视频流 -->
          <template v-if="task.status === 'success' && task.videoUrl">
            <video
              :ref="(el) => setVideoRef(task.id, el)"
              :src="resolveMediaUrl(task.videoUrl)"
              class="preview-video"
              muted
              loop
              playsinline
              preload="metadata"
              @mouseenter="handleMouseEnter(task.id)"
              @mouseleave="handleMouseLeave(task.id)"
            />
            <div class="video-hover-scrim">
              <div class="play-indicator-btn">
                <CaretRightOutlined />
              </div>
              <div class="hover-tip-badge">点击全屏沉浸播放</div>
            </div>
            <!-- 左上角比例标签，右上角时长标签 -->
            <div class="media-corner-badge top-left">{{ task.aspectRatio }}</div>
            <div class="media-corner-badge top-right">{{ task.duration || 5 }}s</div>
          </template>

          <!-- 异步生成排队中：原地流式卡片 -->
          <template v-else-if="task.status === 'processing' || task.status === 'pending'">
            <div class="processing-placeholder">
              <div class="shimmer-effect"></div>
              <div class="breathing-ring">
                <LoadingOutlined class="spinner-icon" />
              </div>
              <span class="processing-title">
                {{ props.isGenerating && index === 0
                  ? `万相视频渲染中 · ${formatTime(props.generatingElapsedSeconds)}`
                  : '万相视频渲染中...' }}
              </span>
              <span class="processing-desc">上游正在计算扩散帧序列 (通常需 30~90s)</span>
            </div>
          </template>

          <!-- 失败状态 -->
          <template v-else>
            <div class="failed-placeholder">
              <CloseCircleOutlined class="failed-icon" />
              <span class="failed-title">生成未能完成</span>
              <span class="failed-reason">{{ task.errorMessage || '未知异常' }}</span>
              <span class="failed-refund-tag">200 积分已全额退还</span>
            </div>
          </template>
        </div>

        <!-- 任务信息与控制脚标 -->
        <div class="task-info-bar">
          <a-tooltip :title="task.prompt" placement="topLeft" :mouse-enter-delay="0.1">
            <div class="prompt-text-container">
              <span class="task-prompt">{{ task.prompt }}</span>
            </div>
          </a-tooltip>

          <div class="task-meta-and-actions">
            <div class="meta-tags-list">
              <span class="meta-tag model-tag">{{ task.modelId }}</span>
              <span class="meta-tag cost-tag">消耗 {{ task.costCredits }} 积分</span>
              <span class="task-timestamp">{{ formatDate(task.createdAt) }}</span>
            </div>

            <div class="action-buttons-group">
              <a-tooltip v-if="task.status === 'success' && task.videoUrl" title="播放预览">
                <button
                  type="button"
                  class="action-icon-btn"
                  @click.stop="emit('select-video', task)"
                >
                  <EyeOutlined />
                </button>
              </a-tooltip>

              <a-tooltip v-if="task.status === 'success' && task.videoUrl" title="下载 MP4 原画">
                <button
                  type="button"
                  class="action-icon-btn"
                  @click.stop="handleDownloadVideo(task)"
                >
                  <DownloadOutlined />
                </button>
              </a-tooltip>

              <a-tooltip title="复制提示词">
                <button
                  type="button"
                  class="action-icon-btn"
                  @click.stop="handleCopyPrompt(task.prompt)"
                >
                  <CopyOutlined />
                </button>
              </a-tooltip>

              <a-tooltip title="复用参数">
                <button
                  type="button"
                  class="action-icon-btn"
                  @click.stop="emit('reuse', task)"
                >
                  <RedoOutlined />
                </button>
              </a-tooltip>

              <a-popconfirm
                title="确定要删除该条视频记录及本地视频文件吗？此操作不可恢复。"
                ok-text="删除"
                cancel-text="取消"
                ok-type="danger"
                :disabled="props.deletingTaskId === task.id"
                @confirm="emit('delete', task.id)"
              >
                <button
                  type="button"
                  class="action-icon-btn danger-btn"
                  :disabled="props.deletingTaskId === task.id"
                  @click.stop
                >
                  <LoadingOutlined v-if="props.deletingTaskId === task.id" />
                  <DeleteOutlined v-else />
                </button>
              </a-popconfirm>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 空状态提示与灵感引导 -->
    <div v-else class="empty-video-gallery">
      <div class="empty-icon-wrapper">
        <VideoCameraOutlined class="empty-icon" />
      </div>
      <h3 class="empty-headline">开启你的 AI 视频创意工坊</h3>
      <p class="empty-subtext">
        支持基于万相 14B 大模型生成高清电影质感视频，可输入镜头语言或上传参考图进行动态演绎
      </p>

      <div class="sample-prompts-container">
        <span class="sample-title">灵感示例，点击快速填入：</span>
        <div class="prompts-grid">
          <div
            v-for="(sample, index) in samplePrompts"
            :key="index"
            class="sample-prompt-pill"
            @click="emit('apply-prompt', sample)"
          >
            <span class="pill-text">{{ sample }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onDeactivated, onUnmounted, ref } from 'vue'
import { message } from 'ant-design-vue'
import {
  LoadingOutlined,
  CaretRightOutlined,
  CloseCircleOutlined,
  EyeOutlined,
  DownloadOutlined,
  CopyOutlined,
  RedoOutlined,
  DeleteOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons-vue'
import type { VideoGenerationTask } from '@/interface/video'
import { getApiBaseUrl } from '@/utils/common'

const props = withDefaults(
  defineProps<{
    tasks: VideoGenerationTask[]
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
  'reuse': [task: VideoGenerationTask]
  'apply-prompt': [prompt: string]
  'delete': [taskId: string]
  'select-video': [task: VideoGenerationTask]
}>()

const videoRefs = ref<Record<string, HTMLVideoElement>>({})
const hoverPlayTimers = new Map<string, ReturnType<typeof setTimeout>>()

const clearHoverTimer = (id: string) => {
  const timer = hoverPlayTimers.get(id)
  if (timer) {
    clearTimeout(timer)
    hoverPlayTimers.delete(id)
  }
}

/**
 * 暂停所有预览视频并清理未触发的悬停播放定时器，释放带宽与解码资源
 */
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

const setVideoRef = (id: string, el: any) => {
  if (el) {
    videoRefs.value[id] = el as HTMLVideoElement
  } else {
    clearHoverTimer(id)
    delete videoRefs.value[id]
  }
}

const samplePrompts = [
  'A cinematic drone shot through foggy pine mountains at sunrise, 4k ultra-realistic',
  '赛博朋克雨夜街道，霓虹灯光在积水路面上泛起倒影，行人撑伞穿梭',
  '一滴晶莹露珠从清晨翠绿的叶尖滑落，超微距慢动作特写，清澈透亮',
  '宇航员在荒芜火星表面缓缓行走，红色尘埃随脚步微扬，宏伟苍凉',
]

const formatTime = (seconds: number = 0): string => {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}s`
}

const formatDate = (dateStr: string): string => {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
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

onDeactivated(() => {
  pauseAllVideos()
})

onUnmounted(() => {
  pauseAllVideos()
})

defineExpose({
  pauseAllVideos,
})

const handleCardClick = (task: VideoGenerationTask) => {
  if (task.status === 'success' && task.videoUrl) {
    emit('select-video', task)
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

const handleDownloadVideo = async (task: VideoGenerationTask) => {
  if (!task.videoUrl) return
  try {
    const directUrl = resolveMediaUrl(task.videoUrl)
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
  } catch (error) {
    window.open(resolveMediaUrl(task.videoUrl), '_blank')
  }
}
</script>

<style scoped lang="scss">
.video-gallery-container {
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: 24px 24px 100px;
  box-sizing: border-box;
  font-family: var(--erj-font-body);
}

.video-skeleton-card {
  pointer-events: none;
}

.video-skeleton-media {
  width: 100%;
  aspect-ratio: 16 / 9;
  background: linear-gradient(90deg, #f1f5f9 25%, #e8eef5 50%, #f1f5f9 75%);
  background-size: 200% 100%;
  animation: video-sk-pulse 1.4s ease-in-out infinite;
}

.video-skeleton-info {
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.video-skeleton-line {
  height: 12px;
  border-radius: 6px;
  background: #f1f5f9;

  &.wide {
    width: 72%;
  }

  &.narrow {
    width: 42%;
  }
}

@keyframes video-sk-pulse {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

.shimmer-effect {
  position: absolute;
  inset: 0;
  background: var(--erj-surface-subtle);
  animation: vg-pulse 2s infinite ease-in-out;
}

@keyframes vg-pulse {
  0%, 100% { opacity: 0.45; }
  50% { opacity: 0.85; }
}

@keyframes pulse-ring {
  0%, 100% { transform: scale(1); opacity: 0.85; }
  50% { transform: scale(1.06); opacity: 1; }
}

.video-masonry-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;

  @media (max-width: 900px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.video-task-card {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 14px;
  overflow: hidden;
  transition: box-shadow 0.25s var(--erj-ease-spring), border-color 0.25s ease;
  display: flex;
  flex-direction: column;

  &:hover {
    box-shadow: 0 10px 24px -6px rgba(15, 23, 42, 0.08);
    border-color: var(--erj-border-strong);
  }

  &.is-failed {
    border-color: #fecaca;
    background: var(--erj-coral-soft);
  }

  &.is-processing {
    border-color: var(--erj-accent-border);
    box-shadow: 0 4px 16px rgba(37, 99, 235, 0.08);
  }
}

.video-media-wrapper {
  position: relative;
  width: 100%;
  background: var(--erj-ink-primary);
  overflow: hidden;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;

  &.aspect-16-9 {
    aspect-ratio: 16 / 9;
  }
  &.aspect-9-16 {
    aspect-ratio: 9 / 16;
    max-height: 460px;
  }
  &.aspect-1-1 {
    aspect-ratio: 1 / 1;
  }
}

.preview-video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: var(--erj-ink-primary);
}

.video-hover-scrim {
  position: absolute;
  inset: 0;
  background: rgba(15, 23, 42, 0.36);
  opacity: 0;
  transition: opacity 0.2s var(--erj-ease-spring);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;

  .video-media-wrapper:hover & {
    opacity: 1;
  }
}

.play-indicator-btn {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.94);
  color: var(--erj-ink-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.2);
  transition: transform 0.2s ease;

  .video-media-wrapper:hover & {
    transform: scale(1.06);
  }
}

.hover-tip-badge {
  font-size: 11px;
  color: var(--erj-surface);
  background: rgba(15, 23, 42, 0.72);
  padding: 2px 8px;
  border-radius: 4px;
}

.media-corner-badge {
  position: absolute;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.72);
  color: var(--erj-surface);
  backdrop-filter: blur(4px);

  &.top-left {
    top: 10px;
    left: 10px;
  }

  &.top-right {
    top: 10px;
    right: 10px;
  }
}

.processing-placeholder {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 220px;
  background: var(--erj-canvas);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--erj-ink-primary);
  padding: 20px 16px;
  box-sizing: border-box;

  .breathing-ring {
    position: relative;
    z-index: 2;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: var(--erj-accent-soft);
    border: 1px solid var(--erj-accent-border);
    display: flex;
    align-items: center;
    justify-content: center;
    animation: pulse-ring 2.4s infinite ease-in-out;

    .spinner-icon {
      font-size: 20px;
      color: var(--erj-accent);
    }
  }

  .processing-title {
    position: relative;
    z-index: 2;
    font-family: var(--erj-font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 13px;
    font-weight: 600;
    color: var(--erj-ink-primary);
  }

  .processing-desc {
    position: relative;
    z-index: 2;
    font-size: 12px;
    color: var(--erj-ink-muted);
    text-align: center;
  }
}

.failed-placeholder {
  width: 100%;
  height: 100%;
  min-height: 200px;
  background: var(--erj-coral-soft);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 16px;
  box-sizing: border-box;

  .failed-icon {
    font-size: 26px;
    color: var(--erj-coral);
  }
  .failed-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--erj-error);
  }
  .failed-reason {
    font-size: 12px;
    color: var(--erj-ink-muted);
    text-align: center;
  }
  .failed-refund-tag {
    font-family: var(--erj-font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    font-weight: 500;
    background: var(--erj-mint-soft);
    border: 1px solid #a7f3d0;
    color: var(--erj-mint-ink);
    padding: 2px 8px;
    border-radius: var(--erj-radius-full);
    margin-top: 4px;
  }
}

.task-info-bar {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
}

.prompt-text-container {
  width: 100%;
  cursor: default;
}

.task-prompt {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 13px;
  line-height: 1.5;
  color: var(--erj-ink-primary);
  word-break: break-word;
}

.task-meta-and-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--erj-surface-subtle);
}

.meta-tags-list {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.meta-tag {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);

  &.model-tag {
    background: var(--erj-accent-soft);
    color: var(--erj-accent-hover);
    border: 1px solid var(--erj-accent-border);
  }

  &.cost-tag {
    background: var(--erj-amber-soft);
    color: #92400e;
    border: 1px solid #fde68a;
  }
}

.task-timestamp {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.action-buttons-group {
  display: flex;
  align-items: center;
  gap: 4px;
}

.action-icon-btn {
  width: 28px;
  height: 28px;
  border-radius: var(--erj-radius-sm);
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.15s ease;

  &:hover {
    background: var(--erj-surface-subtle);
    color: var(--erj-ink-primary);
  }

  &.danger-btn:hover {
    background: var(--erj-coral-soft);
    color: var(--erj-coral);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.empty-video-gallery {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 20px 40px;
  text-align: center;
}

.empty-icon-wrapper {
  width: 64px;
  height: 64px;
  border-radius: var(--erj-radius-xl);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 16px;

  .empty-icon {
    font-size: 28px;
    color: var(--erj-accent);
  }
}

.empty-headline {
  font-family: var(--erj-font-display);
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
  margin: 0 0 8px 0;
}

.empty-subtext {
  font-size: 13.5px;
  color: var(--erj-ink-muted);
  max-width: 520px;
  margin: 0 0 28px 0;
  line-height: 1.5;
}

.sample-prompts-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  max-width: 720px;
  width: 100%;
}

.sample-title {
  font-size: 12px;
  color: var(--erj-ink-subtle);
  font-weight: 500;
}

.prompts-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}

.sample-prompt-pill {
  padding: 6px 14px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-full);
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover {
    border-color: var(--erj-accent);
    color: var(--erj-accent-hover);
    background: var(--erj-accent-soft);
    transform: translateY(-1px);
  }

  .pill-text {
    font-size: 12.5px;
    color: var(--erj-ink-secondary);
  }
}
</style>
