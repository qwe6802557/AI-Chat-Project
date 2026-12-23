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
            :placeholder="
              isCommandMode
                ? '输入命令关键字，例如 新建会话、主题、终端、缩放'
                : '输入文件名或代码关键字，键入 > 打开命令面板'
            "
            @keydown="handleInputKeydown"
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

        <div ref="resultsScrollRef" class="results-scroll">
          <section v-if="isCommandMode" class="result-group">
            <div class="group-title">
              <span>工作台命令 ({{ filteredCommands.length }})</span>
              <span class="mono-num">Command Palette</span>
            </div>

            <button
              v-for="(cmd, idx) in filteredCommands"
              :key="cmd.id"
              type="button"
              :class="['result-row', { 'is-active': activeIndex === idx }]"
              @mouseenter="activeIndex = idx"
              @click="runCommand(cmd)"
            >
              <Command :size="13.5" :stroke-width="1.6" class="row-icon" />
              <span class="row-path">{{ cmd.label }}</span>
              <span v-if="cmd.shortcut" class="row-action mono-num">{{ cmd.shortcut }}</span>
            </button>

            <div v-if="filteredCommands.length === 0" class="empty-hint">
              无匹配的工作台命令
            </div>
          </section>

          <template v-else>
            <section class="result-group">
              <div class="group-title">
                <span>匹配文件 ({{ matchedFiles.length }})</span>
                <span class="mono-num">{{ workspaceStore.workspaceName }}</span>
              </div>

              <button
                v-for="(file, idx) in matchedFiles"
                :key="file"
                type="button"
                :class="['result-row', { 'is-active': activeIndex === idx }]"
                @mouseenter="activeIndex = idx"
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
                <span>代码全文命中 ({{ visibleTextMatches.length }})</span>
              </div>

              <button
                v-for="(item, idx) in visibleTextMatches"
                :key="`${item.relativePath}:${item.line}:${idx}`"
                type="button"
                :class="[
                  'result-row',
                  'multiline',
                  { 'is-active': activeIndex === matchedFiles.length + idx },
                ]"
                @mouseenter="activeIndex = matchedFiles.length + idx"
                @click="openFileResult(item.relativePath, item.line)"
              >
                <div class="hit-head mono-num">
                  <span>{{ item.relativePath }}</span>
                  <span class="hit-line">:{{ item.line }}</span>
                </div>
                <div class="hit-preview mono-num">{{ item.preview }}</div>
              </button>

              <div v-if="!searching && visibleTextMatches.length === 0" class="empty-hint">
                未找到匹配的代码行
              </div>
            </section>
          </template>
        </div>

        <footer class="search-foot mono-num">
          <span><kbd>↑↓</kbd> 选择</span>
          <span><kbd>Enter</kbd> 打开</span>
          <span><kbd>&gt;</kbd> 命令模式</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { Command, FileCode2, Search, X } from 'lucide-vue-next'
import type { WorkspaceSearchMatch } from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useTerminalStore } from '@/stores/terminal'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

interface WorkbenchCommandItem {
  id: string
  label: string
  keywords: string
  shortcut?: string
  run: () => void | Promise<void>
}

const layoutStore = useWorkbenchLayoutStore()
const workspaceStore = useWorkspaceStore()
const diffStore = useDiffReviewStore()
const agentStore = useAgentTaskStore()
const appearanceStore = useAppearanceStore()
const authStore = useAuthStore()
const terminalStore = useTerminalStore()

const inputRef = ref<HTMLInputElement | null>(null)
const resultsScrollRef = ref<HTMLElement | null>(null)
const query = ref('')
const textMatches = ref<WorkspaceSearchMatch[]>([])
const searching = ref(false)
const activeIndex = ref(0)
let debounceTimer: ReturnType<typeof setTimeout> | null = null

const isCommandMode = computed(() => query.value.trimStart().startsWith('>'))

const workbenchCommands = computed<WorkbenchCommandItem[]>(() => [
  {
    id: 'new-session',
    label: '新建会话',
    keywords: 'new session chat 新建会话 对话',
    shortcut: 'Ctrl+N',
    run: () => {
      if (agentStore.isRunning && !authStore.isUiPreviewMode) {
        message.info('当前任务正在执行中，请先停止或等待完成')
        return
      }
      agentStore.createNewSession()
      layoutStore.switchToOverview()
    },
  },
  {
    id: 'open-project',
    label: '打开本地项目目录',
    keywords: 'open project workspace folder 打开 项目 工作区',
    shortcut: 'Ctrl+O',
    run: async () => {
      const ok = await workspaceStore.pickAndOpenWorkspace()
      if (ok) await agentStore.refreshSessions()
    },
  },
  {
    id: 'connect-ssh',
    label: '连接 SSH 远程主机...',
    keywords: 'ssh remote host connect server 远程 主机 连接',
    run: () => layoutStore.openSshModal({ tab: 'browse' }),
  },
  {
    id: 'manage-ssh',
    label: '管理 SSH 主机',
    keywords: 'ssh remote config manage hosts 管理 远程 主机 配置',
    run: () => layoutStore.openSshModal({ tab: 'config' }),
  },
  {
    id: 'toggle-theme',
    label: appearanceStore.isDark ? '切换为浅色主题' : '切换为深色主题',
    keywords: 'theme dark light 主题 浅色 深色 外观',
    run: () => {
      appearanceStore.setThemePreference(appearanceStore.isDark ? 'light' : 'dark')
    },
  },
  {
    id: 'switch-split',
    label: '切换至分屏代码审查视图',
    keywords: 'split diff review editor 分屏 代码 审查',
    shortcut: 'Alt+2',
    run: () => layoutStore.switchToSplit('editor'),
  },
  {
    id: 'switch-overview',
    label: '返回全景协作视图',
    keywords: 'overview 全景 概览 视图',
    shortcut: 'Alt+1',
    run: () => layoutStore.switchToOverview(),
  },
  {
    id: 'toggle-terminal',
    label: '显示 / 隐藏集成终端',
    keywords: 'terminal pty shell 终端',
    shortcut: 'Ctrl+J',
    run: () => terminalStore.toggleDock(),
  },
  {
    id: 'open-plugins',
    label: '打开插件与技能管理',
    keywords: 'mcp plugins skills 插件 技能',
    run: () => layoutStore.openMcpModal(),
  },
  {
    id: 'open-settings',
    label: '打开系统设置',
    keywords: 'settings appearance preferences 设置 外观 偏好',
    shortcut: 'Ctrl+,',
    run: () => appearanceStore.openSettings('general'),
  },
  {
    id: 'zoom-in',
    label: '放大界面',
    keywords: 'zoom in 放大 缩放',
    shortcut: 'Ctrl+=',
    run: async () => {
      const next = await layoutStore.zoomIn()
      message.info(`界面缩放：${Math.round(next * 100)}%`)
    },
  },
  {
    id: 'zoom-out',
    label: '缩小界面',
    keywords: 'zoom out 缩小 缩放',
    shortcut: 'Ctrl+-',
    run: async () => {
      const next = await layoutStore.zoomOut()
      message.info(`界面缩放：${Math.round(next * 100)}%`)
    },
  },
  {
    id: 'zoom-reset',
    label: '重置界面缩放',
    keywords: 'zoom reset 重置 缩放 100%',
    shortcut: 'Ctrl+0',
    run: async () => {
      await layoutStore.resetZoom()
      message.info('界面缩放已重置为 100%')
    },
  },
])

const filteredCommands = computed(() => {
  const needle = query.value.trimStart().slice(1).trim().toLowerCase()
  if (!needle) return workbenchCommands.value
  return workbenchCommands.value.filter(
    (cmd) =>
      cmd.label.toLowerCase().includes(needle) ||
      cmd.keywords.toLowerCase().includes(needle),
  )
})

const rankFileMatch = (relPath: string, needle: string): number => {
  const lower = relPath.toLowerCase()
  const slashIdx = lower.lastIndexOf('/')
  const base = slashIdx === -1 ? lower : lower.slice(slashIdx + 1)
  if (base.startsWith(needle)) return 0
  if (base.includes(needle)) return 1
  return 2
}

const matchedFiles = computed(() => {
  const q = query.value.trim().toLowerCase()
  const list = workspaceStore.flattenedFiles
  if (!q) return list.slice(0, 14)
  return list
    .filter((p) => p.toLowerCase().includes(q))
    .sort((a, b) => rankFileMatch(a, q) - rankFileMatch(b, q) || a.localeCompare(b))
    .slice(0, 18)
})

const visibleTextMatches = computed(() =>
  !isCommandMode.value && query.value.trim().length >= 2 ? textMatches.value : [],
)

const totalNavigableCount = computed(() =>
  isCommandMode.value
    ? filteredCommands.value.length
    : matchedFiles.value.length + visibleTextMatches.value.length,
)

const scrollActiveRowIntoView = async () => {
  await nextTick()
  resultsScrollRef.value
    ?.querySelector<HTMLElement>('.result-row.is-active')
    ?.scrollIntoView({ block: 'nearest' })
}

const clearDebounce = () => {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

const handleWindowKeydown = (e: KeyboardEvent) => {
  if (layoutStore.searchModalOpen && e.key === 'Escape') {
    e.preventDefault()
    layoutStore.closeSearchModal()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeydown)
})

onBeforeUnmount(() => {
  clearDebounce()
  window.removeEventListener('keydown', handleWindowKeydown)
})

watch(
  () => layoutStore.searchModalOpen,
  async (open) => {
    clearDebounce()
    if (open) {
      query.value = layoutStore.searchModalInitialQuery || ''
      textMatches.value = []
      searching.value = false
      activeIndex.value = 0
      await nextTick()
      inputRef.value?.focus()
      if (query.value === '>') {
        inputRef.value?.setSelectionRange(1, 1)
      } else {
        inputRef.value?.select()
      }
    } else {
      query.value = ''
      textMatches.value = []
      searching.value = false
      activeIndex.value = 0
    }
  },
)

watch([query, isCommandMode], () => {
  activeIndex.value = 0
})

watch(totalNavigableCount, (count) => {
  if (count <= 0) {
    activeIndex.value = 0
  } else if (activeIndex.value >= count) {
    activeIndex.value = count - 1
  }
})

watch(query, (val) => {
  clearDebounce()
  if (!layoutStore.searchModalOpen || val.trimStart().startsWith('>')) {
    textMatches.value = []
    searching.value = false
    return
  }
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

const runCommand = async (cmd: WorkbenchCommandItem) => {
  layoutStore.closeSearchModal()
  try {
    await cmd.run()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '执行命令失败')
  }
}

const openFileResult = async (relativePath: string, line?: number) => {
  try {
    const hasDiff = !line && Boolean(diffStore.getDiffByPath(relativePath))
    await workspaceStore.openFile(
      relativePath,
      hasDiff ? 'diff' : 'code',
      line ? { line } : undefined,
    )
    layoutStore.switchToSplit('editor')
    layoutStore.closeSearchModal()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开文件失败')
  }
}

const openActiveResult = () => {
  if (isCommandMode.value) {
    const picked = filteredCommands.value[activeIndex.value]
    if (picked) void runCommand(picked)
    return
  }
  if (activeIndex.value < matchedFiles.value.length) {
    const file = matchedFiles.value[activeIndex.value]
    if (file) void openFileResult(file)
    return
  }
  const textIdx = activeIndex.value - matchedFiles.value.length
  const hit = visibleTextMatches.value[textIdx]
  if (hit) {
    void openFileResult(hit.relativePath, hit.line)
  }
}

const handleInputKeydown = (e: KeyboardEvent) => {
  const count = totalNavigableCount.value
  if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
    if (count > 0) {
      e.preventDefault()
      activeIndex.value = (activeIndex.value + 1) % count
      void scrollActiveRowIntoView()
    }
    return
  }
  if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
    if (count > 0) {
      e.preventDefault()
      activeIndex.value = (activeIndex.value - 1 + count) % count
      void scrollActiveRowIntoView()
    }
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    openActiveResult()
  }
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1050;
  background: var(--erj-modal-backdrop);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 13vh 20px 24px;
}

.search-dialog {
  width: min(640px, 100%);
  max-height: min(540px, 74vh);
  border-radius: var(--erj-radius-lg);
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-bg-elevated);
  box-shadow: var(--erj-shadow-modal);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.search-bar {
  height: 46px;
  padding: 0 14px;
  border-bottom: 1px solid var(--erj-border-subtle);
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
  border-radius: var(--erj-radius-sm);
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
  border-radius: var(--erj-radius-sm);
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

.result-row:hover,
.result-row.is-active {
  background: var(--erj-bg-hover);
  border-color: var(--erj-border-subtle);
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

.search-foot {
  height: 30px;
  padding: 0 14px;
  border-top: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-chrome);
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 11px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.search-foot kbd {
  padding: 1px 4px;
  margin-right: 4px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-muted);
  font-family: inherit;
  font-size: 10px;
}
</style>
