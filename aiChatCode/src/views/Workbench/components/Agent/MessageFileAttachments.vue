<template>
  <div v-if="files.length > 0" class="msg-file-list" role="list" aria-label="消息附带文件">
    <button
      v-for="file in files"
      :key="file.id"
      type="button"
      class="msg-file-card"
      role="listitem"
      :title="buildFileTooltip(file)"
      @click="emit('preview-file', file)"
    >
      <span :class="['file-icon-box', `cat-${file.category}`]">
        <component :is="resolveCategoryIcon(file.category)" :size="15" :stroke-width="1.75" />
      </span>
      <span class="file-info">
        <span class="file-title">{{ file.name }}</span>
        <span class="file-desc mono-num">
          {{ file.summaryLabel }} · {{ formatByteSize(file.sizeBytes) }}
        </span>
      </span>
      <Eye :size="13" :stroke-width="1.7" class="preview-cue" />
    </button>
  </div>

  <div v-if="artifacts.length > 0" class="artifact-list" role="list" aria-label="生成的文件产物">
    <div
      v-for="art in artifacts"
      :key="art.id"
      class="artifact-card"
      role="listitem"
    >
      <button
        type="button"
        class="artifact-main"
        :title="`预览 ${art.name}`"
        @click="emit('preview-artifact', art)"
      >
        <span :class="['file-icon-box', `cat-${art.category}`]">
          <component :is="resolveCategoryIcon(art.category)" :size="16" :stroke-width="1.75" />
        </span>
        <span class="file-info">
          <span class="file-title">{{ art.name }}</span>
          <span class="file-desc mono-num">
            {{ art.summaryLabel }} · {{ formatByteSize(art.sizeBytes) }}
            <template v-if="art.relativePath"> · {{ art.relativePath }}</template>
          </span>
        </span>
      </button>

      <div class="artifact-actions">
        <button
          type="button"
          class="art-action-btn"
          title="预览内容"
          aria-label="预览文件内容"
          @click="emit('preview-artifact', art)"
        >
          <Eye :size="13" :stroke-width="1.7" />
          <span>预览</span>
        </button>
        <button
          v-if="hasDesktopApi"
          type="button"
          class="art-action-btn"
          title="使用系统默认应用打开"
          aria-label="打开文件"
          @click="handleOpenArtifact(art)"
        >
          <ExternalLink :size="13" :stroke-width="1.7" />
          <span>打开</span>
        </button>
        <button
          v-if="hasDesktopApi"
          type="button"
          class="art-action-btn"
          title="另存为到指定位置"
          aria-label="另存为"
          @click="handleSaveArtifact(art)"
        >
          <Check v-if="savedArtifactId === art.id" :size="13" :stroke-width="1.9" class="is-done" />
          <Download v-else :size="13" :stroke-width="1.7" />
          <span>{{ savedArtifactId === art.id ? '已保存' : '另存为' }}</span>
        </button>
        <button
          v-if="hasDesktopApi"
          type="button"
          class="art-action-btn is-icon-only"
          title="在文件夹中显示"
          aria-label="在文件夹中显示"
          @click="handleRevealArtifact(art)"
        >
          <FolderOpen :size="13" :stroke-width="1.7" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { message } from 'ant-design-vue'
import {
  Check,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileJson2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Presentation,
} from 'lucide-vue-next'
import type {
  LocalFileAttachmentMeta,
  LocalFileCategory,
  LocalGeneratedArtifact,
} from '../../../../../electron/ipc/protocol'
import { formatByteSize } from '@/utils/image-attachment'

withDefaults(
  defineProps<{
    files?: LocalFileAttachmentMeta[]
    artifacts?: LocalGeneratedArtifact[]
  }>(),
  {
    files: () => [],
    artifacts: () => [],
  },
)

const emit = defineEmits<{
  'preview-file': [file: LocalFileAttachmentMeta]
  'preview-artifact': [artifact: LocalGeneratedArtifact]
}>()

const hasDesktopApi = computed(() => Boolean(typeof window !== 'undefined' && window.erjCodeAPI))
const savedArtifactId = ref<string | null>(null)
let savedTimer: ReturnType<typeof setTimeout> | null = null

const resolveCategoryIcon = (category: LocalFileCategory) => {
  if (category === 'spreadsheet') return FileSpreadsheet
  if (category === 'presentation') return Presentation
  if (category === 'code') return FileCode2
  if (category === 'data') return FileJson2
  return FileText
}

const buildFileTooltip = (file: LocalFileAttachmentMeta): string => {
  return [file.name, file.summaryLabel, formatByteSize(file.sizeBytes)].filter(Boolean).join(' · ')
}

const handleOpenArtifact = async (art: LocalGeneratedArtifact) => {
  const res = await window.erjCodeAPI?.openLocalFile(art.absolutePath)
  if (res && !res.opened) {
    message.error(res.error || '无法打开该文件')
  }
}

const handleSaveArtifact = async (art: LocalGeneratedArtifact) => {
  const res = await window.erjCodeAPI?.saveArtifactAs({
    sourcePath: art.absolutePath,
    defaultFileName: art.name,
  })
  if (res?.saved) {
    savedArtifactId.value = art.id
    if (savedTimer) clearTimeout(savedTimer)
    savedTimer = setTimeout(() => {
      savedArtifactId.value = null
      savedTimer = null
    }, 1800)
  } else if (res?.error) {
    message.error(res.error)
  }
}

const handleRevealArtifact = async (art: LocalGeneratedArtifact) => {
  const res = await window.erjCodeAPI?.revealInFolder(art.absolutePath)
  if (res && !res.opened) {
    message.error(res.error || '无法定位文件所在目录')
  }
}

onBeforeUnmount(() => {
  if (savedTimer) {
    clearTimeout(savedTimer)
    savedTimer = null
  }
})
</script>

<style scoped>
.msg-file-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.msg-file-card {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 280px;
  padding: 6px 10px 6px 7px;
  border: 1px solid var(--erj-border);
  border-radius: 9px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  text-align: left;
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease;
}

.msg-file-card:hover {
  border-color: var(--erj-accent-border);
  background: var(--erj-surface-elevated);
}

.preview-cue {
  color: var(--erj-ink-muted);
  opacity: 0.65;
  flex-shrink: 0;
  transition: opacity 140ms ease, color 140ms ease;
}

.msg-file-card:hover .preview-cue {
  opacity: 1;
  color: var(--erj-ink-primary);
}

.artifact-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}

.artifact-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 9px 12px;
  border: 1px solid var(--erj-border);
  border-radius: 10px;
  background: var(--erj-surface-subtle);
}

.artifact-main {
  flex: 1;
  min-width: 180px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--erj-ink-primary);
  text-align: left;
  cursor: pointer;
}

.artifact-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.art-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--erj-border);
  border-radius: 7px;
  background: var(--erj-surface-elevated);
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  cursor: pointer;
  transition: border-color 130ms ease, color 130ms ease, background-color 130ms ease;
}

.art-action-btn.is-icon-only {
  width: 26px;
  padding: 0;
  justify-content: center;
}

.art-action-btn:hover {
  border-color: var(--erj-border-strong);
  color: var(--erj-ink-primary);
  background: var(--erj-bg-hover);
}

.art-action-btn .is-done {
  color: var(--erj-mint-bright);
}

.file-icon-box {
  width: 30px;
  height: 30px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: var(--erj-surface-code);
  color: var(--erj-ink-secondary);
}

.file-icon-box.cat-spreadsheet {
  background: rgba(16, 185, 129, 0.14);
  color: #10b981;
}

.file-icon-box.cat-pdf {
  background: rgba(239, 68, 68, 0.14);
  color: #ef4444;
}

.file-icon-box.cat-word {
  background: rgba(59, 130, 246, 0.14);
  color: #3b82f6;
}

.file-icon-box.cat-presentation {
  background: rgba(245, 158, 11, 0.14);
  color: #f59e0b;
}

.file-icon-box.cat-code,
.file-icon-box.cat-data {
  background: rgba(99, 102, 241, 0.14);
  color: #818cf8;
}

.file-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.file-title {
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.3;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-desc {
  font-size: 11px;
  line-height: 1.25;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
