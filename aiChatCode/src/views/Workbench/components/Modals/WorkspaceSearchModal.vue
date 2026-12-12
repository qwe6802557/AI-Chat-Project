<template>
  <Teleport to="body">
    <div
      v-if="layoutStore.searchModalOpen"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="工作区全局检索"
      @click.self="layoutStore.closeSearchModal()"
    >
      <div class="search-dialog">
        <div class="search-bar">
          <Search :size="15" :stroke-width="1.7" class="bar-icon" />
          <input
            ref="inputRef"
            v-model="query"
            type="text"
            class="bar-input"
            placeholder="输入文件名或代码关键字进行全局检索（Esc 关闭）..."
            @keydown.esc="layoutStore.closeSearchModal()"
            @keydown.enter.prevent="openFirstResult"
          />
          <span v-if="searching" class="searching-tag">检索中...</span>
          <button
            type="button"
            class="close-btn"
            title="关闭"
            @click="layoutStore.closeSearchModal()"
          >
            <X :size="14" :stroke-width="1.7" />
          </button>
        </div>

        <div class="results-scroll">
          <section class="result-group">
            <div class="group-title">
              <span>匹配文件 ({{ matchedFiles.length }})</span>
              <span class="mono-num">{{ workspaceStore.workspaceName }}</span>
            </div>

            <button
              v-for="file in matchedFiles"
              :key="file"
              type="button"
              class="result-row"
              @click="openFileResult(file)"
            >
              <FileCode2 :size="13.5" :stroke-width="1.6" class="row-icon" />
              <span class="row-path mono-num">{{ file }}</span>
              <span class="row-action">分屏打开</span>
            </button>

            <div v-if="matchedFiles.length === 0" class="empty-hint">
              无匹配文件名
            </div>
          </section>

          <section v-if="query.trim().length >= 2" class="result-group">
            <div class="group-title">
              <span>代码全文命中 ({{ textMatches.length }})</span>
            </div>

            <button
              v-for="(item, idx) in textMatches"
              :key="`${item.relativePath}:${item.line}:${idx}`"
              type="button"
              class="result-row multiline"
              @click="openFileResult(item.relativePath)"
            >
              <div class="hit-head mono-num">
                <span>{{ item.relativePath }}</span>
                <span class="hit-line">:{{ item.line }}</span>
              </div>
              <div class="hit-preview mono-num">{{ item.preview }}</div>
            </button>

            <div v-if="!searching && textMatches.length === 0" class="empty-hint">
              未找到匹配的代码行
            </div>
          </section>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { FileCode2, Search, X } from 'lucide-vue-next'
import type { WorkspaceSearchMatch } from '../../../../../electron/ipc/protocol'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

const layoutStore = useWorkbenchLayoutStore()
const workspaceStore = useWorkspaceStore()
const diffStore = useDiffReviewStore()

const inputRef = ref<HTMLInputElement | null>(null)
const query = ref('')
const textMatches = ref<WorkspaceSearchMatch[]>([])
const searching = ref(false)
let debounceTimer: ReturnType<typeof setTimeout> | null = null

const matchedFiles = computed(() => {
  const q = query.value.trim().toLowerCase()
  const list = workspaceStore.flattenedFiles
  if (!q) return list.slice(0, 14)
  return list.filter((p) => p.toLowerCase().includes(q)).slice(0, 18)
})

watch(
  () => layoutStore.searchModalOpen,
  async (open) => {
    if (open) {
      await nextTick()
      inputRef.value?.focus()
      inputRef.value?.select()
    } else {
      textMatches.value = []
      searching.value = false
    }
  },
)

watch(query, (val) => {
  if (debounceTimer) clearTimeout(debounceTimer)
  const trimmed = val.trim()
  if (trimmed.length < 2) {
    textMatches.value = []
    searching.value = false
    return
  }
  searching.value = true
  debounceTimer = setTimeout(async () => {
    try {
      textMatches.value = await workspaceStore.searchWorkspaceText(trimmed, 24)
    } catch {
      textMatches.value = []
    } finally {
      searching.value = false
    }
  }, 180)
})

const openFileResult = async (relativePath: string) => {
  try {
    const hasDiff = Boolean(diffStore.getDiffByPath(relativePath))
    await workspaceStore.openFile(relativePath, hasDiff ? 'diff' : 'code')
    layoutStore.switchToSplit('editor')
    layoutStore.closeSearchModal()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开文件失败')
  }
}

const openFirstResult = () => {
  const firstFile = matchedFiles.value[0] || textMatches.value[0]?.relativePath
  if (firstFile) {
    void openFileResult(firstFile)
  }
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1050;
  background: var(--erj-modal-backdrop);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 72px 24px 24px;
}

.search-dialog {
  width: min(680px, 100%);
  max-height: min(560px, 80vh);
  border-radius: 16px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  box-shadow: var(--erj-shadow-modal);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.search-bar {
  height: 48px;
  padding: 0 14px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.bar-icon {
  color: var(--erj-accent);
  flex-shrink: 0;
}

.bar-input {
  flex: 1;
  border: none;
  background: transparent;
  outline: none;
  font-size: 13.5px;
  color: var(--erj-ink-primary);
}

.searching-tag {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.close-btn {
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.close-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.results-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.result-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.group-title {
  padding: 2px 6px 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.result-row {
  width: 100%;
  padding: 7px 10px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--erj-ink-primary);
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  cursor: pointer;
}

.result-row.multiline {
  flex-direction: column;
  align-items: stretch;
  gap: 3px;
}

.result-row:hover {
  background: var(--erj-surface-subtle);
  border-color: var(--erj-border);
}

.row-icon {
  color: var(--erj-accent);
  flex-shrink: 0;
}

.row-path {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-action {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.result-row:hover .row-action {
  color: var(--erj-accent);
}

.hit-head {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.hit-line {
  color: var(--erj-accent);
}

.hit-preview {
  font-size: 11px;
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.empty-hint {
  padding: 10px 8px;
  font-size: 12px;
  color: var(--erj-ink-subtle);
}
</style>
