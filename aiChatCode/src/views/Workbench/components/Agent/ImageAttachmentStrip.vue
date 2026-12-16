<template>
  <div v-if="images.length > 0" class="image-strip" role="list" aria-label="已附加图片列表">
    <div
      v-for="(item, index) in images"
      :key="item.id"
      class="thumb-tile"
      role="listitem"
      :title="buildTileTitle(item)"
    >
      <button
        type="button"
        class="thumb-trigger"
        :aria-label="`预览图片 ${item.name}`"
        @click="emit('preview', index)"
      >
        <img
          :src="item.previewDataUrl"
          :alt="item.name"
          class="thumb-img"
          draggable="false"
        />
        <span
          v-if="item.source === 'workspace'"
          class="source-badge"
          :title="`来自工作区：${item.workspaceRelativePath || item.name}`"
        >
          <Folder :size="10" :stroke-width="1.8" />
        </span>
        <span class="meta-bar mono-num">
          {{ formatMetaLabel(item) }}
        </span>
      </button>

      <button
        type="button"
        class="remove-btn"
        :aria-label="`移除图片 ${item.name}`"
        title="移除图片"
        @click.stop="emit('remove', item.id)"
      >
        <X :size="11" :stroke-width="2" />
      </button>
    </div>

    <div class="quota-pill mono-num" :title="`单轮最多附加 ${maxCount} 张图片`">
      {{ images.length }}/{{ maxCount }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { Folder, X } from 'lucide-vue-next'
import {
  formatByteSize,
  MAX_IMAGES_PER_TURN,
  type DraftImageAttachment,
} from '@/utils/image-attachment'

withDefaults(
  defineProps<{
    images: DraftImageAttachment[]
    maxCount?: number
  }>(),
  {
    maxCount: MAX_IMAGES_PER_TURN,
  },
)

const emit = defineEmits<{
  remove: [id: string]
  preview: [index: number]
}>()

const formatMetaLabel = (item: DraftImageAttachment): string => {
  if (item.width > 0 && item.height > 0) {
    return `${item.width}×${item.height}`
  }
  return formatByteSize(item.sizeBytes)
}

const buildTileTitle = (item: DraftImageAttachment): string => {
  const parts = [item.name]
  if (item.width > 0 && item.height > 0) {
    parts.push(`${item.width}×${item.height}`)
  }
  parts.push(formatByteSize(item.sizeBytes))
  if (item.workspaceRelativePath) {
    parts.push(`工作区: ${item.workspaceRelativePath}`)
  }
  return parts.join(' · ')
}
</script>

<style scoped>
.image-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 2px 2px 8px;
}

.thumb-tile {
  position: relative;
  width: 56px;
  height: 56px;
  border-radius: 9px;
  flex-shrink: 0;
}

.thumb-trigger {
  position: relative;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 1px solid var(--erj-border);
  border-radius: 9px;
  background: var(--erj-surface-code);
  overflow: hidden;
  cursor: pointer;
  display: block;
  transition:
    transform 180ms var(--erj-ease-spring),
    border-color 160ms ease;
}

.thumb-trigger:hover {
  border-color: var(--erj-accent-border);
  transform: translateY(-1px);
}

.thumb-trigger:active {
  transform: translateY(0);
}

.thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.source-badge {
  position: absolute;
  top: 4px;
  left: 4px;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.72);
  color: #f8fafc;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(4px);
}

.meta-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 2px 4px;
  background: rgba(15, 23, 42, 0.72);
  color: #f8fafc;
  font-size: 9.5px;
  line-height: 1.2;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0;
  transition: opacity 150ms ease;
}

.thumb-tile:hover .meta-bar,
.thumb-trigger:focus-visible .meta-bar {
  opacity: 1;
}

.remove-btn {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--erj-border);
  border-radius: 9999px;
  background: var(--erj-surface-elevated);
  color: var(--erj-ink-secondary);
  box-shadow: var(--erj-shadow-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0.92;
  transition:
    transform 150ms var(--erj-ease-spring),
    background 150ms ease,
    color 150ms ease;
}

.remove-btn:hover {
  background: var(--erj-ink-primary);
  color: var(--erj-canvas);
  border-color: transparent;
  transform: scale(1.06);
}

.quota-pill {
  margin-left: auto;
  padding: 2px 7px;
  border-radius: 9999px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
</style>
