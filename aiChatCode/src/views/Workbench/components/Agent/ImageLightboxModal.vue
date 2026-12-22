<template>
  <Teleport to="body">
    <div
      v-if="open && activeItem"
      class="lightbox-overlay"
      role="dialog"
      aria-modal="true"
      :aria-label="`图片灯箱预览：${activeItem.name}`"
      @click.self="emit('close')"
      @wheel.prevent="handleWheel"
    >
      <header class="lightbox-topbar">
        <div class="topbar-meta">
          <span class="meta-name" :title="activeItem.workspaceRelativePath || activeItem.name">
            {{ activeItem.name }}
          </span>
          <span v-if="metaBadgeText" class="meta-detail mono-num">
            {{ metaBadgeText }}
          </span>
          <span v-if="items.length > 1" class="meta-counter mono-num">
            {{ currentIndex + 1 }} / {{ items.length }}
          </span>
        </div>

        <button
          type="button"
          class="lightbox-icon-btn"
          title="关闭预览 (Esc)"
          aria-label="关闭灯箱"
          @click="emit('close')"
        >
          <X :size="16" :stroke-width="1.8" />
        </button>
      </header>

      <div
        ref="stageRef"
        class="lightbox-stage"
        :class="{ 'is-dragging': dragging, 'is-zoomed': zoom > 1 || isPixelMode }"
        @pointerdown="handlePointerDown"
        @pointermove="handlePointerMove"
        @pointerup="handlePointerUp"
        @pointercancel="handlePointerUp"
        @dblclick="togglePixelMode"
      >
        <img
          ref="imgRef"
          :src="activeItem.src"
          :alt="activeItem.name"
          :class="['lightbox-img', { 'pixel-mode': isPixelMode }]"
          :style="imageTransformStyle"
          draggable="false"
        />
      </div>

      <footer class="lightbox-toolbar">
        <template v-if="items.length > 1">
          <button
            type="button"
            class="tool-btn"
            title="上一张 (←)"
            aria-label="上一张图片"
            @click="goPrev"
          >
            <ChevronLeft :size="15" :stroke-width="1.8" />
          </button>
          <button
            type="button"
            class="tool-btn"
            title="下一张 (→)"
            aria-label="下一张图片"
            @click="goNext"
          >
            <ChevronRight :size="15" :stroke-width="1.8" />
          </button>
          <span class="tool-sep" aria-hidden="true" />
        </template>

        <button
          type="button"
          class="tool-btn"
          title="缩小 (-)"
          aria-label="缩小"
          :disabled="zoom <= MIN_ZOOM"
          @click="adjustZoom(-0.25)"
        >
          <ZoomOut :size="15" :stroke-width="1.7" />
        </button>

        <button
          type="button"
          class="zoom-readout mono-num"
          title="重置为适配窗口 (0)"
          @click="resetView"
        >
          {{ Math.round(zoom * 100) }}%
        </button>

        <button
          type="button"
          class="tool-btn"
          title="放大 (+)"
          aria-label="放大"
          :disabled="zoom >= MAX_ZOOM"
          @click="adjustZoom(0.25)"
        >
          <ZoomIn :size="15" :stroke-width="1.7" />
        </button>

        <span class="tool-sep" aria-hidden="true" />

        <button
          type="button"
          :class="['mode-pill mono-num', { active: isPixelMode }]"
          title="按 1:1 原始像素查看报错与代码细节"
          @click="togglePixelMode"
        >
          1:1
        </button>

        <button
          type="button"
          :class="['mode-pill', { active: !isPixelMode && zoom === 1 && panX === 0 && panY === 0 }]"
          title="重置适配窗口"
          @click="resetView"
        >
          <Maximize2 :size="13" :stroke-width="1.7" />
          <span>适配</span>
        </button>

        <span class="tool-sep" aria-hidden="true" />

        <button
          type="button"
          class="mode-pill"
          title="复制当前图片到剪贴板"
          aria-label="复制当前图片"
          @click="handleCopyActiveImage"
        >
          <Check v-if="copied" :size="13" :stroke-width="1.9" />
          <Copy v-else :size="13" :stroke-width="1.7" />
          <span>{{ copied ? '已复制' : '复制图片' }}</span>
        </button>
      </footer>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { Check, ChevronLeft, ChevronRight, Copy, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-vue-next'
import { formatByteSize } from '@/utils/image-attachment'
import { writeSingleImageToClipboard } from '@/utils/message-clipboard'
import type { LightboxImageItem } from './MessageImageGallery.vue'

const MIN_ZOOM = 0.25
const MAX_ZOOM = 4

const props = defineProps<{
  open: boolean
  items: LightboxImageItem[]
  initialIndex?: number
}>()

const emit = defineEmits<{
  close: []
}>()

const currentIndex = ref(0)
const zoom = ref(1)
const isPixelMode = ref(false)
const panX = ref(0)
const panY = ref(0)
const dragging = ref(false)
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null
const stageRef = ref<HTMLElement | null>(null)
const imgRef = ref<HTMLImageElement | null>(null)

let dragStartX = 0
let dragStartY = 0
let dragOriginPanX = 0
let dragOriginPanY = 0

const activeItem = computed<LightboxImageItem | null>(
  () => props.items[currentIndex.value] ?? props.items[0] ?? null,
)

const metaBadgeText = computed(() => {
  const item = activeItem.value
  if (!item) return ''
  const parts: string[] = []
  if (item.width > 0 && item.height > 0) {
    parts.push(`${item.width}×${item.height}`)
  }
  if (item.sizeBytes > 0) {
    parts.push(formatByteSize(item.sizeBytes))
  }
  return parts.join(' · ')
})

const imageTransformStyle = computed(() => ({
  transform: `translate3d(${panX.value}px, ${panY.value}px, 0) scale(${zoom.value})`,
}))

const resetView = () => {
  zoom.value = 1
  isPixelMode.value = false
  panX.value = 0
  panY.value = 0
}

const handleCopyActiveImage = async () => {
  const item = activeItem.value
  if (!item?.src) return
  try {
    await writeSingleImageToClipboard(item.src)
    copied.value = true
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      copied.value = false
      copiedTimer = null
    }, 1500)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '复制图片失败')
  }
}

const clampZoom = (val: number): number =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(val * 100) / 100))

const adjustZoom = (delta: number) => {
  zoom.value = clampZoom(zoom.value + delta)
  if (zoom.value <= 1 && !isPixelMode.value) {
    panX.value = 0
    panY.value = 0
  }
}

const togglePixelMode = () => {
  isPixelMode.value = !isPixelMode.value
  zoom.value = 1
  panX.value = 0
  panY.value = 0
}

const goPrev = () => {
  if (props.items.length <= 1) return
  currentIndex.value = (currentIndex.value - 1 + props.items.length) % props.items.length
  resetView()
}

const goNext = () => {
  if (props.items.length <= 1) return
  currentIndex.value = (currentIndex.value + 1) % props.items.length
  resetView()
}

const handleWheel = (event: WheelEvent) => {
  const delta = event.deltaY < 0 ? 0.2 : -0.2
  adjustZoom(delta)
}

const handlePointerDown = (event: PointerEvent) => {
  if (event.button !== 0) return
  if (zoom.value <= 1 && !isPixelMode.value) return
  dragging.value = true
  dragStartX = event.clientX
  dragStartY = event.clientY
  dragOriginPanX = panX.value
  dragOriginPanY = panY.value
  const target = event.currentTarget as HTMLElement | null
  target?.setPointerCapture?.(event.pointerId)
}

const handlePointerMove = (event: PointerEvent) => {
  if (!dragging.value) return
  panX.value = dragOriginPanX + (event.clientX - dragStartX)
  panY.value = dragOriginPanY + (event.clientY - dragStartY)
}

const handlePointerUp = () => {
  dragging.value = false
}

const handleKeydown = (event: KeyboardEvent) => {
  if (!props.open) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    emit('close')
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    goPrev()
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    goNext()
  } else if (event.key === '+' || event.key === '=') {
    event.preventDefault()
    adjustZoom(0.25)
  } else if (event.key === '-') {
    event.preventDefault()
    adjustZoom(-0.25)
  } else if (event.key === '0') {
    event.preventDefault()
    resetView()
  }
}

watch(
  () => [props.open, props.initialIndex, props.items.length] as const,
  ([isOpen, initIdx]) => {
    if (isOpen) {
      const safeIdx = Math.max(0, Math.min(initIdx ?? 0, Math.max(0, props.items.length - 1)))
      currentIndex.value = safeIdx
      resetView()
      window.addEventListener('keydown', handleKeydown, true)
    } else {
      window.removeEventListener('keydown', handleKeydown, true)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown, true)
  if (copiedTimer) {
    clearTimeout(copiedTimer)
    copiedTimer = null
  }
})
</script>

<style scoped>
.lightbox-overlay {
  position: fixed;
  inset: 0;
  z-index: 2600;
  background: rgba(7, 8, 10, 0.86);
  backdrop-filter: blur(12px);
  display: flex;
  flex-direction: column;
  user-select: none;
  animation: lightboxFadeIn 160ms var(--erj-ease-spring);
}

.lightbox-topbar {
  height: 52px;
  padding: 0 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(17, 20, 27, 0.78);
  color: #eceef2;
  flex-shrink: 0;
}

.topbar-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.meta-name {
  font-size: 13px;
  font-weight: 500;
  color: #f8fafc;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 420px;
}

.meta-detail,
.meta-counter {
  font-size: 11.5px;
  color: #94a3b8;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.07);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.lightbox-icon-btn {
  width: 32px;
  height: 32px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.06);
  color: #e2e8f0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 150ms ease, transform 150ms var(--erj-ease-spring);
}

.lightbox-icon-btn:hover {
  background: rgba(255, 255, 255, 0.14);
}

.lightbox-icon-btn:active {
  transform: translateY(1px);
}

.lightbox-stage {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.lightbox-stage.is-zoomed {
  cursor: grab;
}

.lightbox-stage.is-dragging {
  cursor: grabbing;
}

.lightbox-img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background-color: #16181f;
  background-image:
    linear-gradient(45deg, rgba(255, 255, 255, 0.045) 25%, transparent 25%),
    linear-gradient(-45deg, rgba(255, 255, 255, 0.045) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, rgba(255, 255, 255, 0.045) 75%),
    linear-gradient(-45deg, transparent 75%, rgba(255, 255, 255, 0.045) 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
  box-shadow: 0 24px 64px -12px rgba(0, 0, 0, 0.72);
  transition: transform 90ms ease-out;
  will-change: transform;
}

.lightbox-stage.is-dragging .lightbox-img {
  transition: none;
}

.lightbox-img.pixel-mode {
  max-width: none;
  max-height: none;
}

.lightbox-toolbar {
  position: fixed;
  left: 50%;
  bottom: 22px;
  transform: translateX(-50%);
  padding: 6px 10px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(17, 20, 27, 0.88);
  box-shadow: 0 16px 40px -10px rgba(0, 0, 0, 0.68);
  backdrop-filter: blur(12px);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.tool-btn,
.zoom-readout,
.mode-pill {
  height: 28px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: #e2e8f0;
  font-size: 12px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  transition:
    background 140ms ease,
    border-color 140ms ease,
    transform 140ms var(--erj-ease-spring);
}

.tool-btn {
  width: 28px;
  padding: 0;
}

.zoom-readout {
  min-width: 48px;
  padding: 0 6px;
  font-variant-numeric: tabular-nums;
}

.mode-pill {
  padding: 0 9px;
}

.tool-btn:hover:not(:disabled),
.zoom-readout:hover,
.mode-pill:hover {
  background: rgba(255, 255, 255, 0.1);
}

.tool-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.mode-pill.active {
  background: rgba(47, 113, 227, 0.24);
  border-color: rgba(47, 113, 227, 0.55);
  color: #ffffff;
}

.tool-sep {
  width: 1px;
  height: 16px;
  background: rgba(255, 255, 255, 0.12);
  margin: 0 2px;
}

@keyframes lightboxFadeIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
</style>
