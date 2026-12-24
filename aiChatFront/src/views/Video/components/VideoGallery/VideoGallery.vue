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
import {
  VIDEO_SAMPLE_PROMPTS as samplePrompts,
  formatVideoElapsedTime as formatTime,
  formatVideoModelName,
  resolveVideoMediaUrl as resolveMediaUrl,
  type VideoGalleryProps,
} from './VideoGallery.types'
import { useVideoGallery } from './VideoGallery'

defineOptions({
  name: 'VideoGallery',
})

const props = withDefaults(defineProps<VideoGalleryProps>(), {
  activeModelLabel: '',
  initialLoading: false,
})

const emit = defineEmits<{
  'reuse': [task: VideoGenerationTask]
  'apply-prompt': [prompt: string]
  'delete': [taskId: string]
  'select-video': [task: VideoGenerationTask]
}>()

const {
  pauseAllVideos,
  setVideoRef,
  handleMouseEnter,
  handleMouseLeave,
  handleCardClick,
  handleDownloadVideo,
} = useVideoGallery({
  onSelectVideo: (task) => emit('select-video', task),
})

defineExpose({
  pauseAllVideos,
})
</script>

<style scoped lang="scss" src="./VideoGallery.scss"></style>
