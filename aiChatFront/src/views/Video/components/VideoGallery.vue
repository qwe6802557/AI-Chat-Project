<template>
  <div class="video-gallery-container">
    <header class="studio-page-header">
      <div class="studio-title-group">
        <h1 class="studio-title">视频创作</h1>
        <span class="studio-subtitle">文生视频 · 图生视频动态引擎</span>
      </div>
      <div v-if="props.activeModelLabel" class="studio-engine-status">
        <span class="engine-status-dot" aria-hidden="true" />
        <span>已就绪 · {{ props.activeModelLabel }} 视频引擎</span>
      </div>
    </header>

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
          <!-- 成功且有视频流：对齐 flow_10 16:9 全出血白瓷外框影院卡 -->
          <template v-if="task.status === 'success' && task.videoUrl">
            <video
              :ref="(el) => setVideoRef(task.id, el)"
              :src="resolveMediaUrl(task.videoUrl)"
              :poster="task.imageUrl ? resolveMediaUrl(task.imageUrl) : undefined"
              class="preview-video"
              muted
              loop
              playsinline
              preload="metadata"
              @mouseenter="handleMouseEnter(task.id)"
              @mouseleave="handleMouseLeave(task.id)"
            />
            <div class="video-play-center">
              <div class="play-indicator-btn">
                <Play class="play-caret-icon" :size="20" :stroke-width="1.8" fill="currentColor" />
              </div>
            </div>
            <!-- 左上角浅白毛玻璃 + 翠绿圆点状态签 -->
            <div class="media-status-pill is-done">
              <span class="status-pill-dot" aria-hidden="true" />
              <span>已完成 · {{ formatVideoModelName(task.modelId) }}</span>
            </div>
            <!-- 右上角悬停快捷操作（复用 / 删除） -->
            <div class="media-top-actions" @click.stop>
              <a-tooltip title="复用参数">
                <button
                  type="button"
                  class="overlay-glass-btn"
                  aria-label="复用参数"
                  @click.stop="emit('reuse', task)"
                >
                  <RotateCcw :size="13" :stroke-width="1.75" />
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
                <a-tooltip title="删除记录">
                  <button
                    type="button"
                    class="overlay-glass-btn danger-btn"
                    aria-label="删除记录"
                    :disabled="props.deletingTaskId === task.id"
                    @click.stop
                  >
                    <Loader2 v-if="props.deletingTaskId === task.id" class="is-spinning" :size="13" :stroke-width="1.75" />
                    <Trash2 v-else :size="13" :stroke-width="1.75" />
                  </button>
                </a-tooltip>
              </a-popconfirm>
            </div>
            <!-- 底部全出血暗角叠字与下载/全屏控制栏 -->
            <div class="video-cinema-overlay" @click.stop>
              <div class="cinema-meta-copy" @click="handleCardClick(task)">
                <a-tooltip :title="task.prompt" placement="topLeft" :mouse-enter-delay="0.1">
                  <span class="cinema-title">{{ task.prompt }}</span>
                </a-tooltip>
                <span class="cinema-subtitle">
                  {{ formatVideoModelName(task.modelId) }} · {{ task.aspectRatio }} · {{ task.duration || 5 }}s
                </span>
              </div>
              <div class="cinema-actions">
                <a-tooltip title="下载 MP4 原画">
                  <button
                    type="button"
                    class="cinema-icon-btn"
                    aria-label="下载 MP4 原画"
                    @click.stop="handleDownloadVideo(task)"
                  >
                    <Download :size="15" :stroke-width="1.75" />
                  </button>
                </a-tooltip>
                <a-tooltip title="全屏预览">
                  <button
                    type="button"
                    class="cinema-icon-btn"
                    aria-label="全屏预览"
                    @click.stop="handleCardClick(task)"
                  >
                    <Maximize2 :size="14" :stroke-width="1.75" />
                  </button>
                </a-tooltip>
              </div>
            </div>
          </template>

          <!-- 异步生成排队中：原地流式卡片 -->
          <template v-else-if="task.status === 'processing' || task.status === 'pending'">
            <div class="processing-placeholder">
              <div class="media-status-pill is-rendering">
                <Loader2 class="pill-spin-icon is-spinning" :size="12" :stroke-width="1.8" />
                <span>渲染中</span>
              </div>
              <div class="shimmer-effect"></div>
              <div class="breathing-ring">
                <Loader2 class="spinner-icon is-spinning" :size="20" :stroke-width="1.8" />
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
              <XCircle class="failed-icon" :size="28" :stroke-width="1.5" />
              <span class="failed-title">生成未能完成</span>
              <span class="failed-reason">{{ task.errorMessage || '未知异常' }}</span>
              <span class="failed-refund-tag">200 积分已全额退还</span>
            </div>
          </template>
        </div>

        <!-- 渲染中或失败状态的底部信息栏 -->
        <div v-if="!(task.status === 'success' && task.videoUrl)" class="task-info-bar">
          <a-tooltip :title="task.prompt" placement="topLeft" :mouse-enter-delay="0.1">
            <div class="prompt-text-container">
              <span class="task-prompt">{{ task.prompt }}</span>
            </div>
          </a-tooltip>

          <div class="task-meta-and-actions">
            <div class="meta-tags-list">
              <span class="meta-tag model-ratio-pill">{{ task.modelId }} · {{ task.aspectRatio }}</span>
            </div>

            <div class="action-buttons-group">
              <a-tooltip v-if="task.status === 'success' && task.videoUrl" title="下载 MP4 原画">
                <button
                  type="button"
                  class="action-icon-btn"
                  @click.stop="handleDownloadVideo(task)"
                >
                  <Download :size="14" :stroke-width="1.65" />
                </button>
              </a-tooltip>

              <a-tooltip title="复用参数">
                <button
                  type="button"
                  class="action-icon-btn"
                  @click.stop="emit('reuse', task)"
                >
                  <RotateCcw :size="14" :stroke-width="1.65" />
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
                <a-tooltip title="删除记录">
                  <button
                    type="button"
                    class="action-icon-btn danger-btn"
                    :disabled="props.deletingTaskId === task.id"
                    @click.stop
                  >
                    <Loader2 v-if="props.deletingTaskId === task.id" class="is-spinning" :size="14" :stroke-width="1.75" />
                    <Trash2 v-else :size="14" :stroke-width="1.65" />
                  </button>
                </a-tooltip>
              </a-popconfirm>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 空状态提示与灵感引导 -->
    <div v-else class="empty-video-gallery">
      <div class="empty-icon-wrapper">
        <Film class="empty-icon" :size="28" :stroke-width="1.5" />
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
  Download,
  Film,
  Loader2,
  Maximize2,
  Play,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-vue-next'
import type { VideoGenerationTask } from '@/interface/video'
import { getApiBaseUrl } from '@/utils/common'

const props = withDefaults(
  defineProps<{
    tasks: VideoGenerationTask[]
    activeModelLabel?: string
    initialLoading?: boolean
    isGenerating?: boolean
    generatingPrompt?: string
    generatingElapsedSeconds?: number
    deletingTaskId?: string | null
  }>(),
  {
    activeModelLabel: '',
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
  '清晨薄雾松林航拍穿越，金色丁达尔光束洒落山谷，电影级 4K 质感',
  '赛博朋克雨夜街道，霓虹灯光在积水路面上泛起倒影，行人撑伞穿梭',
  '一滴晶莹露珠从清晨翠绿的叶尖滑落，超微距慢动作特写，清澈透亮',
  '宇航员在荒芜火星表面缓缓行走，红色尘埃随脚步微扬，宏伟苍凉',
]

const formatVideoModelName = (modelId?: string): string => {
  if (!modelId) return 'Wan 2.2'
  if (/wan[\w.-]*2\.2/i.test(modelId)) return 'Wan 2.2'
  if (/wan[\w.-]*2\.1/i.test(modelId)) return 'Wan 2.1'
  return modelId.replace(/^Wan-AI\//i, '')
}

const formatTime = (seconds: number = 0): string => {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}s`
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
  max-width: 950px;
  margin: 0 auto;
  padding: 40px 28px 190px;
  box-sizing: border-box;
  font-family: var(--erj-font-body);
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.studio-page-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
}

.studio-title-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.studio-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: #0b1220;
  line-height: 1.2;
}

.studio-subtitle {
  font-size: 13px;
  color: #64748b;
  line-height: 1.4;
}

.studio-engine-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  font-weight: 500;
  color: #475569;
  white-space: nowrap;
  padding-bottom: 2px;

  .engine-status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #10b981;
    flex-shrink: 0;
  }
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
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 14px;
  overflow: hidden;
  box-shadow:
    0 2px 6px rgba(15, 23, 42, 0.05),
    0 12px 28px -10px rgba(15, 23, 42, 0.12);
  transition: box-shadow 0.22s var(--erj-ease-spring), border-color 0.2s ease, transform 0.2s var(--erj-ease-spring);
  display: flex;
  flex-direction: column;

  &:hover {
    box-shadow: 0 16px 34px -10px rgba(15, 23, 42, 0.16);
    border-color: rgba(15, 23, 42, 0.14);
    transform: translateY(-2px);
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

.video-play-center {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(11, 18, 32, 0.06);
  transition: background-color 0.2s ease;

  .video-media-wrapper:hover & {
    background: rgba(11, 18, 32, 0.2);
  }
}

.play-indicator-btn {
  width: 54px;
  height: 54px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.3);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1.5px solid rgba(255, 255, 255, 0.84);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 8px 24px rgba(11, 18, 32, 0.22);
  transition: transform 0.2s var(--erj-ease-spring), background-color 0.2s ease;

  .play-caret-icon {
    margin-left: 2px;
  }

  .video-media-wrapper:hover & {
    background: rgba(255, 255, 255, 0.42);
    transform: scale(1.06);
  }
}

.media-status-pill {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 11px;
  border-radius: var(--erj-radius-full);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.2;
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);

  &.is-done {
    background: rgba(15, 23, 42, 0.48);
    border: 1px solid rgba(255, 255, 255, 0.24);
    color: #ffffff;
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.18);

    .status-pill-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #dcfce7;
      box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.2);
    }
  }

  &.is-rendering {
    background: rgba(255, 255, 255, 0.92);
    color: #1e40af;

    .pill-spin-icon {
      color: var(--erj-accent);
    }
  }
}

.media-top-actions {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 4;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.18s ease;

  .video-media-wrapper:hover &,
  &:focus-within {
    opacity: 1;
    pointer-events: auto;
  }

  @media (hover: none) {
    opacity: 1;
    pointer-events: auto;
  }
}

.overlay-glass-btn {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.55);
  background: rgba(15, 23, 42, 0.48);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.16s ease, transform 0.16s ease;

  &:hover:not(:disabled) {
    background: rgba(15, 23, 42, 0.72);
    transform: translateY(-1px);
  }

  &.danger-btn:hover:not(:disabled) {
    background: rgba(220, 38, 38, 0.85);
  }
}

.video-cinema-overlay {
  position: absolute;
  inset: auto 0 0 0;
  z-index: 3;
  padding: 28px 14px 12px;
  background: linear-gradient(
    to top,
    rgba(11, 18, 32, 0.72) 0%,
    rgba(11, 18, 32, 0.24) 55%,
    rgba(11, 18, 32, 0) 100%
  );
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
}

.cinema-meta-copy {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  cursor: pointer;
  transition: padding-right 0.18s ease;
}

.cinema-title {
  display: block;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.35;
  color: #ffffff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
}

.cinema-subtitle {
  font-family: var(--erj-font-body);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.78);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-height: 0;
  opacity: 0;
  transition: max-height 0.18s ease, opacity 0.18s ease;
}

.cinema-actions {
  position: absolute;
  right: 14px;
  bottom: 10px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.18s ease;
}

/* 桌面端静息态保持通栏单行文案，悬停或键盘聚焦时平滑展开元信息与快捷操作 */
.video-media-wrapper:hover,
.video-media-wrapper:focus-within {
  .cinema-meta-copy {
    padding-right: 74px;
  }

  .cinema-subtitle {
    max-height: 18px;
    opacity: 1;
  }

  .cinema-actions {
    opacity: 1;
    pointer-events: auto;
  }
}

@media (hover: none) {
  .cinema-meta-copy {
    padding-right: 74px;
  }

  .cinema-subtitle {
    max-height: 18px;
    opacity: 1;
  }

  .cinema-actions {
    opacity: 1;
    pointer-events: auto;
  }
}

.cinema-icon-btn {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  background: rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.16s ease, border-color 0.16s ease;

  &:hover {
    background: rgba(255, 255, 255, 0.26);
    border-color: rgba(255, 255, 255, 0.45);
  }
}

.is-spinning {
  animation: video-lucide-spin 1s linear infinite;
}

@keyframes video-lucide-spin {
  to {
    transform: rotate(360deg);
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
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
}

.prompt-text-container {
  width: 100%;
  cursor: default;
}

.task-prompt {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.45;
  color: var(--erj-ink-primary);
}

.task-meta-and-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.meta-tags-list {
  display: flex;
  align-items: center;
  min-width: 0;
}

.meta-tag.model-ratio-pill {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
  padding: 3px 9px;
  border-radius: 6px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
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
  max-width: 580px;
  margin: 0 0 28px 0;
  line-height: 1.55;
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
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  width: 100%;
}

.sample-prompt-pill {
  padding: 10px 16px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 12px;
  text-align: left;
  cursor: pointer;
  box-shadow: var(--erj-shadow-subtle);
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
