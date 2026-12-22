<template>
  <div
    v-if="images.length > 0"
    :class="['msg-image-gallery', `count-${Math.min(images.length, 4)}`]"
    role="list"
    aria-label="消息附带图片"
  >
    <div
      v-for="(img, idx) in images"
      :key="img.id"
      class="gallery-cell"
      role="listitem"
    >
      <button
        v-if="resolvedSrc(img)"
        type="button"
        class="gallery-card"
        :title="buildTooltip(img)"
        :aria-label="`放大查看 ${img.name}`"
        @click="handleOpen(idx)"
      >
        <img
          :src="resolvedSrc(img)!"
          :alt="img.name"
          class="gallery-img"
          draggable="false"
        />
        <span class="hover-zoom-badge" aria-hidden="true">
          <Maximize2 :size="12" :stroke-width="1.7" />
        </span>
        <span class="gallery-caption mono-num">
          {{ formatCaption(img) }}
        </span>
      </button>

      <button
        v-if="resolvedSrc(img)"
        type="button"
        class="hover-copy-btn"
        :title="copiedImageId === img.id ? '已复制图片' : '复制图片'"
        :aria-label="`复制图片 ${img.name}`"
        @click.stop="handleCopySingleImage(img)"
      >
        <Check v-if="copiedImageId === img.id" :size="12" :stroke-width="1.9" class="is-copied" />
        <Copy v-else :size="12" :stroke-width="1.7" />
      </button>

      <div
        v-else-if="loadingMap[img.id]"
        class="gallery-skeleton"
        aria-label="正在加载图片预览"
      />

      <div v-else class="gallery-missing" :title="`本地图片附件已不可用：${img.name}`">
        <ImageOff :size="16" :stroke-width="1.5" class="missing-icon" />
        <span class="missing-name">{{ img.name }}</span>
        <span v-if="img.width > 0 && img.height > 0" class="missing-dim mono-num">
          {{ img.width }}×{{ img.height }}
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { Check, Copy, ImageOff, Maximize2 } from 'lucide-vue-next'
import type { LocalImageAttachmentMeta } from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { formatByteSize } from '@/utils/image-attachment'
import { writeSingleImageToClipboard } from '@/utils/message-clipboard'

export interface LightboxImageItem {
  id: string
  name: string
  src: string
  width: number
  height: number
  sizeBytes: number
  workspaceRelativePath?: string
}

const props = defineProps<{
  images: LocalImageAttachmentMeta[]
  sessionId?: string
}>()

const emit = defineEmits<{
  'open-lightbox': [items: LightboxImageItem[], activeIndex: number]
}>()

const agentStore = useAgentTaskStore()
const hydratedMap = reactive<Record<string, string | null>>({})
const loadingMap = reactive<Record<string, boolean>>({})
const copiedImageId = ref<string | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | null = null

const handleCopySingleImage = async (img: LocalImageAttachmentMeta) => {
  const src = resolvedSrc(img)
  if (!src) return
  try {
    await writeSingleImageToClipboard(src, img.mimeType)
    copiedImageId.value = img.id
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      copiedImageId.value = null
      copiedTimer = null
    }, 1500)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '复制图片失败')
  }
}

onBeforeUnmount(() => {
  if (copiedTimer) {
    clearTimeout(copiedTimer)
    copiedTimer = null
  }
})

const resolvedSrc = (img: LocalImageAttachmentMeta): string | null => {
  if (img.previewDataUrl) return img.previewDataUrl
  return hydratedMap[img.id] ?? null
}

const hydrateMissingImages = async (list: LocalImageAttachmentMeta[]) => {
  for (const img of list) {
    if (img.previewDataUrl || img.id in hydratedMap || loadingMap[img.id]) continue
    loadingMap[img.id] = true
    try {
      const dataUrl = await agentStore.resolveAttachmentPreview(img, {
        sessionId: props.sessionId,
      })
      hydratedMap[img.id] = dataUrl
    } finally {
      loadingMap[img.id] = false
    }
  }
}

watch(
  () => props.images,
  (list) => {
    if (list && list.length > 0) {
      void hydrateMissingImages(list)
    }
  },
  { immediate: true },
)

const formatCaption = (img: LocalImageAttachmentMeta): string => {
  if (img.width > 0 && img.height > 0) {
    return `${img.width}×${img.height} · ${formatByteSize(img.sizeBytes)}`
  }
  return formatByteSize(img.sizeBytes)
}

const buildTooltip = (img: LocalImageAttachmentMeta): string => {
  const parts = [img.name, formatCaption(img)]
  if (img.workspaceRelativePath) {
    parts.push(img.workspaceRelativePath)
  }
  return parts.join(' · ')
}

const handleOpen = (clickedIdx: number) => {
  const readyItems: LightboxImageItem[] = []
  let targetIndex = 0
  props.images.forEach((img, idx) => {
    const src = resolvedSrc(img)
    if (!src) return
    if (idx === clickedIdx) {
      targetIndex = readyItems.length
    }
    readyItems.push({
      id: img.id,
      name: img.name,
      src,
      width: img.width,
      height: img.height,
      sizeBytes: img.sizeBytes,
      workspaceRelativePath: img.workspaceRelativePath,
    })
  })
  if (readyItems.length > 0) {
    emit('open-lightbox', readyItems, targetIndex)
  }
}
</script>

<style scoped>
.msg-image-gallery {
  display: grid;
  gap: 6px;
  margin-bottom: 8px;
}

.msg-image-gallery.count-1 {
  grid-template-columns: minmax(0, 280px);
}

.msg-image-gallery.count-2 {
  grid-template-columns: repeat(2, minmax(0, 160px));
}

.msg-image-gallery.count-3,
.msg-image-gallery.count-4 {
  grid-template-columns: repeat(2, minmax(0, 164px));
}

.gallery-cell {
  position: relative;
  min-width: 0;
}

.gallery-card {
  position: relative;
  width: 100%;
  padding: 0;
  border: 1px solid var(--erj-border);
  border-radius: 10px;
  background: var(--erj-surface-code);
  overflow: hidden;
  cursor: zoom-in;
  display: block;
  transition:
    transform 180ms var(--erj-ease-spring),
    border-color 160ms ease;
}

.gallery-card:hover {
  border-color: var(--erj-accent-border);
  transform: translateY(-1px);
}

.count-1 .gallery-img {
  width: 100%;
  max-height: 204px;
  object-fit: cover;
  display: block;
}

.count-2 .gallery-img,
.count-3 .gallery-img,
.count-4 .gallery-img {
  width: 100%;
  height: 112px;
  object-fit: cover;
  display: block;
}

.hover-zoom-badge {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.72);
  color: #f8fafc;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 150ms ease;
  backdrop-filter: blur(6px);
}

.gallery-caption {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 4px 8px;
  background: linear-gradient(to top, rgba(15, 23, 42, 0.76), rgba(15, 23, 42, 0));
  color: #f8fafc;
  font-size: 10.5px;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0;
  transition: opacity 150ms ease;
}

.hover-copy-btn {
  position: absolute;
  top: 7px;
  right: 35px;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.72);
  color: #f8fafc;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  transition: opacity 150ms ease, background-color 140ms ease;
  backdrop-filter: blur(6px);
  z-index: 2;
}

.hover-copy-btn:hover {
  background: rgba(15, 23, 42, 0.9);
}

.hover-copy-btn .is-copied {
  color: var(--erj-mint-bright);
}

.gallery-cell:hover .hover-copy-btn,
.gallery-cell:focus-within .hover-copy-btn,
.gallery-card:hover .hover-zoom-badge,
.gallery-card:hover .gallery-caption,
.gallery-card:focus-visible .hover-zoom-badge,
.gallery-card:focus-visible .gallery-caption {
  opacity: 1;
}

.gallery-skeleton {
  width: 100%;
  height: 112px;
  border-radius: 10px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-subtle);
  animation: erjPulse 1.4s ease-in-out infinite;
}

.gallery-missing {
  min-height: 76px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px dashed var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  text-align: center;
}

.missing-icon {
  color: var(--erj-ink-subtle);
}

.missing-name {
  max-width: 100%;
  font-size: 11.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.missing-dim {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

@keyframes erjPulse {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 0.9;
  }
}
</style>
