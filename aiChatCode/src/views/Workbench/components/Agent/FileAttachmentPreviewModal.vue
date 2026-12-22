<template>
  <ErjDialogShell
    :open="open"
    :title="preview?.name || title || '文件预览'"
    :subtitle="subtitleText"
    width="min(920px, calc(100vw - 36px))"
    max-height="min(84vh, 760px)"
    flush-body
    @close="emit('close')"
  >
    <div v-if="loading" class="preview-state">
      <Loader2 :size="18" :stroke-width="1.8" class="spin-icon" />
      <span>正在解析文件内容...</span>
    </div>

    <div v-else-if="error" class="preview-state is-error">
      <span>{{ error }}</span>
    </div>

    <template v-else-if="preview">
      <div
        v-if="preview.kind === 'spreadsheet' && preview.sheetNames && preview.sheetNames.length > 0"
        class="sheet-tabs"
        role="tablist"
        aria-label="工作表切换"
      >
        <button
          v-for="sheetName in preview.sheetNames"
          :key="sheetName"
          type="button"
          role="tab"
          :aria-selected="sheetName === preview.activeSheet"
          :class="['sheet-tab', { active: sheetName === preview.activeSheet }]"
          @click="emit('switch-sheet', sheetName)"
        >
          {{ sheetName }}
        </button>
      </div>

      <div v-if="preview.kind === 'spreadsheet'" class="sheet-table-wrap">
        <table v-if="(preview.headers?.length || 0) > 0 || (preview.rows?.length || 0) > 0" class="sheet-table">
          <thead>
            <tr>
              <th class="row-index-col">#</th>
              <th v-for="(header, idx) in preview.headers || []" :key="idx">
                {{ header || `Col${idx + 1}` }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, rIdx) in preview.rows || []" :key="rIdx">
              <td class="row-index-col mono-num">{{ rIdx + 2 }}</td>
              <td v-for="(cell, cIdx) in row" :key="cIdx">{{ cell }}</td>
            </tr>
          </tbody>
        </table>
        <div v-else class="preview-state">当前工作表暂无数据行</div>
      </div>

      <pre v-else class="text-preview-body"><code>{{ preview.textContent || '(空内容)' }}</code></pre>
    </template>

    <template #footer>
      <div class="preview-footer">
        <span class="footer-note mono-num">
          <template v-if="preview?.kind === 'spreadsheet' && preview.truncated">
            预览前 {{ preview.rows?.length || 0 }} 行 / 共 {{ preview.totalRows || 0 }} 行数据
          </template>
          <template v-else-if="preview?.kind === 'text' && preview.truncated">
            预览前 400 行 / 共 {{ preview.totalLines || 0 }} 行
          </template>
          <template v-else-if="preview?.encoding">
            编码：{{ preview.encoding }}
          </template>
        </span>

        <div class="footer-actions">
          <button
            v-if="preview"
            type="button"
            class="footer-btn"
            @click="handleCopyText"
          >
            <Check v-if="copied" :size="13" :stroke-width="1.9" class="is-done" />
            <Copy v-else :size="13" :stroke-width="1.7" />
            <span>{{ copied ? '已复制' : '复制内容' }}</span>
          </button>

          <button
            v-if="hasDesktopApi && preview?.absolutePath"
            type="button"
            class="footer-btn"
            @click="handleOpenFile"
          >
            <ExternalLink :size="13" :stroke-width="1.7" />
            <span>打开原文件</span>
          </button>

          <button
            v-if="hasDesktopApi && preview?.absolutePath"
            type="button"
            class="footer-btn"
            @click="handleRevealFile"
          >
            <FolderOpen :size="13" :stroke-width="1.7" />
            <span>定位目录</span>
          </button>

          <button type="button" class="footer-btn is-primary" @click="emit('close')">
            关闭
          </button>
        </div>
      </div>
    </template>
  </ErjDialogShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Check, Copy, ExternalLink, FolderOpen, Loader2 } from 'lucide-vue-next'
import type { LocalFilePreviewPayload } from '../../../../../electron/ipc/protocol'
import ErjDialogShell from '@/components/ErjDialogShell.vue'
import { formatByteSize } from '@/utils/image-attachment'

const props = defineProps<{
  open: boolean
  title?: string
  loading?: boolean
  error?: string
  preview: LocalFilePreviewPayload | null
}>()

const emit = defineEmits<{
  close: []
  'switch-sheet': [sheetName: string]
}>()

const hasDesktopApi = computed(() => Boolean(typeof window !== 'undefined' && window.erjCodeAPI))
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null

const subtitleText = computed(() => {
  if (!props.preview) return ''
  return [props.preview.summaryLabel, formatByteSize(props.preview.sizeBytes)]
    .filter(Boolean)
    .join(' · ')
})

const handleCopyText = async () => {
  if (!props.preview) return
  let text = ''
  if (props.preview.kind === 'spreadsheet') {
    const lines: string[] = []
    if (props.preview.headers?.length) {
      lines.push(props.preview.headers.join('\t'))
    }
    for (const row of props.preview.rows || []) {
      lines.push(row.join('\t'))
    }
    text = lines.join('\n')
  } else {
    text = props.preview.textContent || ''
  }
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      copied.value = false
      copiedTimer = null
    }, 1500)
  } catch {
    message.error('复制失败，请检查剪贴板权限')
  }
}

const handleOpenFile = async () => {
  if (!props.preview?.absolutePath) return
  const res = await window.erjCodeAPI?.openLocalFile(props.preview.absolutePath)
  if (res && !res.opened) {
    message.error(res.error || '无法打开该文件')
  }
}

const handleRevealFile = async () => {
  if (!props.preview?.absolutePath) return
  const res = await window.erjCodeAPI?.revealInFolder(props.preview.absolutePath)
  if (res && !res.opened) {
    message.error(res.error || '无法定位文件所在目录')
  }
}

onBeforeUnmount(() => {
  if (copiedTimer) {
    clearTimeout(copiedTimer)
    copiedTimer = null
  }
})
</script>

<style scoped>
.preview-state {
  min-height: 220px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  color: var(--erj-ink-muted);
  font-size: 13px;
}

.preview-state.is-error {
  color: #ef4444;
}

.sheet-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-chrome);
  overflow-x: auto;
  flex-shrink: 0;
}

.sheet-tab {
  padding: 4px 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}

.sheet-tab:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.sheet-tab.active {
  background: var(--erj-surface-elevated);
  border-color: var(--erj-border);
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.sheet-table-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.sheet-table {
  width: max-content;
  min-width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.sheet-table th,
.sheet-table td {
  padding: 6px 10px;
  border-right: 1px solid var(--erj-border-hairline);
  border-bottom: 1px solid var(--erj-border-hairline);
  text-align: left;
  max-width: 320px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sheet-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  font-weight: 600;
}

.sheet-table tbody tr:nth-child(even) {
  background: rgba(148, 163, 184, 0.04);
}

.row-index-col {
  width: 44px;
  color: var(--erj-ink-muted);
  text-align: right;
  user-select: none;
}

.text-preview-body {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 14px 16px;
  overflow: auto;
  background: var(--erj-surface-code);
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-mono);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

.preview-footer {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.footer-note {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.footer-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.footer-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--erj-border);
  border-radius: 7px;
  background: var(--erj-surface-elevated);
  color: var(--erj-ink-secondary);
  font-size: 12px;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}

.footer-btn:not(.is-primary):hover {
  border-color: var(--erj-border-strong);
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.footer-btn.is-primary {
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
  border-color: transparent;
}

.footer-btn.is-primary:hover {
  color: var(--erj-cta-ink);
  filter: brightness(0.94);
}

.footer-btn .is-done {
  color: var(--erj-mint-bright);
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
