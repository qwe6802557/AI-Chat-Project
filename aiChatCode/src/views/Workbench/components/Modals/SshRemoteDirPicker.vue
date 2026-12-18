<template>
  <div class="dir-picker">
    <div class="path-toolbar">
      <button
        type="button"
        class="tool-btn"
        :disabled="loading || !dirList?.parentPath"
        title="返回上一级目录"
        @click="dirList?.parentPath && loadPath(dirList.parentPath)"
      >
        <ArrowUp :size="14" :stroke-width="1.65" />
      </button>

      <input
        v-model="pathInput"
        type="text"
        class="path-input mono-num"
        placeholder="输入远端路径（支持 ~），回车跳转"
        :disabled="loading"
        @keydown.enter.prevent="loadPath(pathInput.trim() || '~')"
      />

      <button
        type="button"
        class="tool-btn"
        :class="{ active: includeHidden }"
        :disabled="loading"
        :title="includeHidden ? '隐藏以 . 开头的目录' : '显示隐藏目录'"
        @click="toggleHidden"
      >
        <Eye v-if="includeHidden" :size="14" :stroke-width="1.65" />
        <EyeOff v-else :size="14" :stroke-width="1.65" />
      </button>

      <button
        type="button"
        class="tool-btn"
        :disabled="loading"
        title="刷新当前目录"
        @click="loadPath(dirList?.currentPath || pathInput.trim() || '~')"
      >
        <RefreshCw :size="13.5" :stroke-width="1.65" />
      </button>
    </div>

    <div v-if="recentPaths.length > 0" class="recent-strip">
      <span class="recent-label">最近</span>
      <div class="recent-chips">
        <button
          v-for="item in recentPaths.slice(0, 4)"
          :key="item"
          type="button"
          class="recent-chip mono-num"
          :title="item"
          @click="loadPath(item)"
        >
          {{ compactTail(item) }}
        </button>
      </div>
    </div>

    <div
      class="dir-list-box"
      tabindex="0"
      role="listbox"
      aria-label="远端目录列表"
      @keydown="handleListKeydown"
    >
      <div v-if="loading" class="skeleton-stack" aria-busy="true">
        <div v-for="idx in 6" :key="idx" class="skeleton-row">
          <span class="sk-icon" />
          <span class="sk-bar" :style="{ width: `${42 + ((idx * 17) % 38)}%` }" />
        </div>
      </div>

      <div v-else-if="error" class="list-state is-error">
        <span>{{ error }}</span>
        <button
          type="button"
          class="retry-link"
          @click="loadPath(pathInput.trim() || '~')"
        >
          重试
        </button>
      </div>

      <template v-else-if="entries.length > 0">
        <button
          v-for="(entry, idx) in entries"
          :key="entry.path"
          type="button"
          role="option"
          :aria-selected="idx === selectedIndex"
          :class="['dir-row', { selected: idx === selectedIndex, hidden: entry.isHidden }]"
          @click="selectedIndex = idx"
          @dblclick="loadPath(entry.path)"
        >
          <FolderSymlink
            v-if="entry.isSymlink"
            :size="14"
            :stroke-width="1.6"
            class="row-icon"
          />
          <Folder v-else :size="14" :stroke-width="1.6" class="row-icon" />
          <span class="row-name mono-num" :title="entry.path">{{ entry.name }}</span>
          <ChevronRight :size="12.5" :stroke-width="1.5" class="row-enter" />
        </button>
      </template>

      <div v-else class="list-state">
        当前目录下暂无子目录，可直接打开此目录
      </div>
    </div>

    <footer class="picker-footer">
      <div class="selected-preview mono-num" :title="targetOpenPath">
        {{ targetOpenPath || '~' }}
      </div>
      <button
        type="button"
        class="open-btn"
        :disabled="opening || !targetOpenPath"
        @click="emit('open', targetOpenPath)"
      >
        {{ opening ? '正在打开...' : '打开此目录' }}
      </button>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ArrowUp,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderSymlink,
  RefreshCw,
} from 'lucide-vue-next'
import type { SshRemoteDirListResult } from '../../../../../electron/ipc/protocol'

const props = defineProps<{
  dirList: SshRemoteDirListResult | null
  loading: boolean
  error: string
  recentPaths: string[]
  opening?: boolean
}>()

const emit = defineEmits<{
  navigate: [targetPath: string, includeHidden: boolean]
  open: [remotePath: string]
}>()

const pathInput = ref('~')
const includeHidden = ref(false)
const selectedIndex = ref(-1)

const entries = computed(() => props.dirList?.entries ?? [])

const targetOpenPath = computed(() => {
  if (selectedIndex.value >= 0 && selectedIndex.value < entries.value.length) {
    return entries.value[selectedIndex.value].path
  }
  return props.dirList?.currentPath || pathInput.value.trim()
})

watch(
  () => props.dirList?.currentPath,
  (nextPath) => {
    if (nextPath) {
      pathInput.value = nextPath
    }
    selectedIndex.value = -1
  },
  { immediate: true },
)

const loadPath = (target: string) => {
  const clean = target.trim() || '~'
  pathInput.value = clean
  emit('navigate', clean, includeHidden.value)
}

const toggleHidden = () => {
  includeHidden.value = !includeHidden.value
  loadPath(props.dirList?.currentPath || pathInput.value.trim() || '~')
}

const compactTail = (raw: string): string =>
  raw.length > 26 ? `...${raw.slice(-23)}` : raw

const handleListKeydown = (e: KeyboardEvent) => {
  if (entries.value.length === 0) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    selectedIndex.value = Math.min(entries.value.length - 1, selectedIndex.value + 1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    selectedIndex.value = Math.max(-1, selectedIndex.value - 1)
  } else if (e.key === 'Enter' && selectedIndex.value >= 0) {
    e.preventDefault()
    loadPath(entries.value[selectedIndex.value].path)
  } else if (e.key === 'Backspace' && props.dirList?.parentPath) {
    e.preventDefault()
    loadPath(props.dirList.parentPath)
  }
}
</script>

<style scoped>
.dir-picker {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.path-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
}

.path-input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
  transition: border-color 0.14s ease;
}

.path-input:focus {
  border-color: var(--erj-accent);
}

.tool-btn {
  width: 30px;
  height: 30px;
  flex-shrink: 0;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.tool-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.tool-btn.active {
  border-color: var(--erj-accent-border);
  background: var(--erj-accent-soft);
  color: var(--erj-link-ink);
}

.tool-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.recent-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.recent-label {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.recent-chips {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
}

.recent-chip {
  flex-shrink: 0;
  height: 22px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  font-size: 11px;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.recent-chip:hover {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
}

.dir-list-box {
  flex: 1;
  min-height: 180px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  overflow-y: auto;
  padding: 4px;
  outline: none;
}

.dir-list-box:focus-visible {
  border-color: var(--erj-accent);
}

.dir-row {
  width: 100%;
  height: 32px;
  padding: 0 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-primary);
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.dir-row:hover {
  background: var(--erj-surface-subtle);
}

.dir-row.selected {
  background: var(--erj-accent-soft);
  color: var(--erj-link-ink);
}

.dir-row.hidden {
  opacity: 0.72;
}

.row-icon {
  flex-shrink: 0;
  color: var(--erj-ink-muted);
}

.dir-row.selected .row-icon {
  color: var(--erj-link-ink);
}

.row-name {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-enter {
  flex-shrink: 0;
  opacity: 0;
  color: var(--erj-ink-subtle);
  transition: opacity 0.12s ease;
}

.dir-row:hover .row-enter,
.dir-row.selected .row-enter {
  opacity: 1;
}

.skeleton-stack {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
}

.skeleton-row {
  height: 30px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 6px;
}

.sk-icon,
.sk-bar {
  display: block;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  animation: ssh-shimmer 1.3s ease-in-out infinite;
}

.sk-icon {
  width: 14px;
  height: 14px;
}

.sk-bar {
  height: 11px;
}

@keyframes ssh-shimmer {
  0%,
  100% {
    opacity: 0.45;
  }
  50% {
    opacity: 0.9;
  }
}

.list-state {
  height: 100%;
  min-height: 140px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px;
  font-size: 12px;
  color: var(--erj-ink-muted);
  text-align: center;
}

.list-state.is-error {
  color: var(--erj-diff-del-ink);
}

.retry-link {
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  border-radius: 5px;
  padding: 3px 10px;
  font-size: 12px;
  cursor: pointer;
}

.picker-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 2px;
}

.selected-preview {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.open-btn {
  flex-shrink: 0;
  height: 30px;
  padding: 0 14px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-accent);
  color: var(--erj-on-accent, #ffffff);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, opacity 0.14s ease;
}

.open-btn:hover:not(:disabled) {
  background: var(--erj-accent-hover);
}

.open-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
