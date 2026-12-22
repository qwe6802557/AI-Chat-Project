<template>
  <div v-if="files.length > 0" class="file-strip" role="list" aria-label="已附加文件列表">
    <div
      v-for="item in files"
      :key="item.id"
      :class="['file-chip', `cat-${item.category}`, { 'has-error': Boolean(item.parseError) }]"
      role="listitem"
      :title="buildTooltip(item)"
    >
      <button
        type="button"
        class="file-trigger"
        :aria-label="`预览文件 ${item.name}`"
        @click="emit('preview', item)"
      >
        <span :class="['file-badge', `cat-${item.category}`]">
          <Loader2 v-if="item.inspecting" :size="14" :stroke-width="1.8" class="spin-icon" />
          <component v-else :is="resolveCategoryIcon(item.category)" :size="14" :stroke-width="1.75" />
        </span>

        <span class="file-meta">
          <span class="file-name">{{ item.name }}</span>
          <span class="file-sub mono-num">
            {{ item.parseError ? item.parseError : formatSubLabel(item) }}
          </span>
        </span>
      </button>

      <button
        v-if="!readonly"
        type="button"
        class="remove-btn"
        :aria-label="`移除文件 ${item.name}`"
        title="移除文件"
        @click.stop="emit('remove', item.id)"
      >
        <X :size="11" :stroke-width="2" />
      </button>
    </div>

    <div
      v-if="!readonly"
      class="quota-pill mono-num"
      :title="`单轮最多附加 ${maxCount} 个文件`"
    >
      {{ files.length }}/{{ maxCount }}
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  FileCode2,
  FileJson2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Presentation,
  X,
} from 'lucide-vue-next'
import type { LocalFileCategory } from '../../../../../electron/ipc/protocol'
import { MAX_FILES_PER_TURN, type DraftFileAttachment } from '@/utils/file-attachment'
import { formatByteSize } from '@/utils/image-attachment'

withDefaults(
  defineProps<{
    files: DraftFileAttachment[]
    maxCount?: number
    readonly?: boolean
  }>(),
  {
    maxCount: MAX_FILES_PER_TURN,
    readonly: false,
  },
)

const emit = defineEmits<{
  remove: [id: string]
  preview: [item: DraftFileAttachment]
}>()

const resolveCategoryIcon = (category: LocalFileCategory) => {
  if (category === 'spreadsheet') return FileSpreadsheet
  if (category === 'presentation') return Presentation
  if (category === 'code') return FileCode2
  if (category === 'data') return FileJson2
  return FileText
}

const formatSubLabel = (item: DraftFileAttachment): string => {
  if (item.inspecting) return '解析中...'
  const parts: string[] = []
  if (item.summaryLabel) parts.push(item.summaryLabel)
  if (item.sizeBytes > 0 && !item.summaryLabel.includes('KB') && !item.summaryLabel.includes('MB') && !item.summaryLabel.includes('B')) {
    parts.push(formatByteSize(item.sizeBytes))
  }
  return parts.join(' · ') || item.ext.replace(/^\./, '').toUpperCase()
}

const buildTooltip = (item: DraftFileAttachment): string => {
  const parts = [item.name]
  if (item.summaryLabel) parts.push(item.summaryLabel)
  if (item.sizeBytes > 0) parts.push(formatByteSize(item.sizeBytes))
  if (item.parseError) parts.push(`错误: ${item.parseError}`)
  return parts.join(' · ')
}
</script>

<style scoped>
.file-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 2px 2px 8px;
}

.file-chip {
  position: relative;
  max-width: 236px;
  min-width: 132px;
  flex-shrink: 0;
}

.file-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px 6px 8px;
  border: 1px solid var(--erj-border);
  border-radius: 9px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  text-align: left;
  cursor: pointer;
  transition:
    transform 160ms var(--erj-ease-spring),
    border-color 150ms ease,
    background-color 150ms ease;
}

.file-trigger:hover {
  border-color: var(--erj-accent-border);
  background: var(--erj-surface-elevated);
  transform: translateY(-1px);
}

.file-chip.has-error .file-trigger {
  border-color: rgba(239, 68, 68, 0.45);
}

.file-badge {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: var(--erj-surface-code);
  color: var(--erj-ink-secondary);
}

.file-badge.cat-spreadsheet {
  background: rgba(16, 185, 129, 0.14);
  color: #10b981;
}

.file-badge.cat-pdf {
  background: rgba(239, 68, 68, 0.14);
  color: #ef4444;
}

.file-badge.cat-word {
  background: rgba(59, 130, 246, 0.14);
  color: #3b82f6;
}

.file-badge.cat-presentation {
  background: rgba(245, 158, 11, 0.14);
  color: #f59e0b;
}

.file-badge.cat-code,
.file-badge.cat-data {
  background: rgba(99, 102, 241, 0.14);
  color: #818cf8;
}

.file-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.file-name {
  font-size: 12px;
  font-weight: 500;
  line-height: 1.3;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-sub {
  font-size: 10.5px;
  line-height: 1.25;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-chip.has-error .file-sub {
  color: #ef4444;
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

.spin-icon {
  animation: erjSpin 1s linear infinite;
}

@keyframes erjSpin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
