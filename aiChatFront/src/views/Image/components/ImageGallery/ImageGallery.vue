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
import type { ImageGenerationTask } from '@/interface/image'
import {
  IMAGE_SAMPLE_PROMPTS as samplePrompts,
  formatImageElapsedTime as formatTime,
  formatImageModelDisplayName as formatModelDisplayName,
  formatImageTaskDate as formatDate,
  resolveImageMediaUrl as resolveImageUrl,
  type ImageGalleryProps,
} from './ImageGallery.types'
import { useImageGallery } from './ImageGallery'

defineOptions({
  name: 'ImageGallery',
})

const props = withDefaults(defineProps<ImageGalleryProps>(), {
  initialLoading: false,
})

const emit = defineEmits<{
  'reuse': [task: ImageGenerationTask]
  'apply-prompt': [prompt: string]
  'delete': [taskId: string]
}>()

const {
  shouldRenderTaskImages,
  observeCardVisibility,
  handleCopyPrompt,
  handleDownload,
} = useImageGallery()
</script>

<style scoped lang="scss" src="./ImageGallery.scss"></style>
