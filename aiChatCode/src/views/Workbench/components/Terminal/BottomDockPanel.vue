<template>
  <section
    v-if="hasMountedDock"
    v-show="terminalStore.dockVisible"
    class="bottom-dock"
    :style="{ height: `${terminalStore.dockHeight}px` }"
  >
    <div
      class="sash-h"
      :class="{ active: resizing }"
      title="拖拽调节底栏高度"
      @pointerdown="startResize"
    />
    <div class="dock-header">
      <div class="dock-tabs">
        <button
          type="button"
          :class="['dock-tab', { active: terminalStore.activeTab === 'terminal' }]"
          @click="terminalStore.setActiveTab('terminal')"
        >
          <SquareTerminal :size="13" :stroke-width="1.6" />
          <span>集成终端</span>
          <span v-if="remoteTerminalLabel" class="backend-tag is-ssh mono-num">
            SSH · {{ remoteTerminalLabel }}
          </span>
          <span v-else-if="terminalStore.backendLabel" class="backend-tag mono-num">
            {{ terminalStore.backendLabel }}
          </span>
        </button>

        <button
          type="button"
          :class="['dock-tab', { active: terminalStore.activeTab === 'changes' }]"
          @click="terminalStore.setActiveTab('changes')"
        >
          <GitCompare :size="13" :stroke-width="1.6" />
          <span>变更文件 ({{ diffStore.changedFiles.length }})</span>
        </button>
      </div>

      <div class="dock-tools">
        <template v-if="terminalStore.activeTab === 'terminal'">
          <button
            v-if="showReconnectTermBtn"
            type="button"
            class="term-reconnect-btn"
            @click="xtermRef?.restartSession()"
          >
            连接已断开 · 重新连接
          </button>
          <button
            type="button"
            class="dock-icon-btn"
            :title="terminalStore.themeMode === 'ceramic-light' ? '切换深色终端配色' : '切换浅色终端配色'"
            @click="terminalStore.toggleTheme"
          >
            <Moon v-if="terminalStore.themeMode === 'ceramic-light'" :size="13" :stroke-width="1.5" />
            <Sun v-else :size="13" :stroke-width="1.5" />
          </button>
          <button
            type="button"
            class="dock-icon-btn"
            title="清屏"
            @click="xtermRef?.clearTerminal()"
          >
            <Eraser :size="13" :stroke-width="1.5" />
          </button>
          <button
            type="button"
            class="dock-icon-btn"
            title="重启终端会话"
            @click="xtermRef?.restartSession()"
          >
            <RotateCw :size="13" :stroke-width="1.5" />
          </button>
        </template>

        <button
          type="button"
          class="dock-icon-btn"
          title="折叠底栏"
          @click="terminalStore.toggleDock"
        >
          <ChevronDown :size="14" :stroke-width="1.6" />
        </button>
      </div>
    </div>

    <div class="dock-body">
      <XtermTerminalPane
        v-show="terminalStore.activeTab === 'terminal'"
        ref="xtermRef"
      />

      <div v-if="terminalStore.activeTab === 'changes'" class="changes-list">
        <div
          v-for="item in diffStore.changedFiles"
          :key="item.relativePath"
          class="change-row"
          @click="openDiffFile(item.relativePath)"
        >
          <span class="change-path mono-num" :title="item.relativePath">{{ item.relativePath }}</span>
          <span class="change-stats mono-num">
            <span class="add">+{{ item.additions }}</span>
            <span class="del">-{{ item.deletions }}</span>
          </span>
          <button
            type="button"
            class="row-revert-btn"
            @click.stop="handleRevertFile(item.relativePath)"
          >
            撤回
          </button>
        </div>

        <div v-if="diffStore.changedFiles.length === 0" class="empty-changes">
          当前会话暂无待审阅的磁盘改动
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  ChevronDown,
  Eraser,
  GitCompare,
  Moon,
  RotateCw,
  SquareTerminal,
  Sun,
} from 'lucide-vue-next'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useSshStore } from '@/stores/ssh'
import { useTerminalStore } from '@/stores/terminal'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import XtermTerminalPane from './XtermTerminalPane.vue'

const terminalStore = useTerminalStore()
const sshStore = useSshStore()
const diffStore = useDiffReviewStore()
const workspaceStore = useWorkspaceStore()
const layoutStore = useWorkbenchLayoutStore()

const xtermRef = ref<InstanceType<typeof XtermTerminalPane> | null>(null)
const hasMountedDock = ref(terminalStore.dockVisible)
const resizing = ref(false)

const remoteTerminalLabel = computed(() =>
  terminalStore.sshHostId ? sshStore.getHostLabel(terminalStore.sshHostId) : '',
)

const showReconnectTermBtn = computed(
  () =>
    terminalStore.exited &&
    Boolean(terminalStore.sshHostId || workspaceStore.isRemoteWorkspace),
)

watch(
  () => terminalStore.dockVisible,
  (visible) => {
    if (visible) hasMountedDock.value = true
  },
)
let startY = 0
let startHeight = 220

const onPointerMove = (e: PointerEvent) => {
  if (!resizing.value) return
  const nextHeight = startHeight - (e.clientY - startY)
  terminalStore.dockHeight = Math.min(420, Math.max(136, nextHeight))
}

const stopResize = () => {
  resizing.value = false
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', stopResize)
}

const startResize = (e: PointerEvent) => {
  e.preventDefault()
  resizing.value = true
  startY = e.clientY
  startHeight = terminalStore.dockHeight
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopResize)
}

onBeforeUnmount(() => {
  stopResize()
})

const openDiffFile = async (relativePath: string) => {
  try {
    await workspaceStore.openFile(relativePath, 'diff')
    layoutStore.switchToSplit('editor')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开变更文件失败')
  }
}

const handleRevertFile = async (relativePath: string) => {
  try {
    await diffStore.revertFile(relativePath)
    message.success(`已撤回 ${relativePath} 的改动`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '撤回改动失败')
  }
}
</script>

<style scoped>
.bottom-dock {
  position: relative;
  display: flex;
  flex-direction: column;
  background: var(--erj-surface);
  border-top: 1px solid var(--erj-border);
  flex-shrink: 0;
}

.sash-h {
  position: absolute;
  top: -3px;
  left: 0;
  right: 0;
  height: 6px;
  cursor: row-resize;
  z-index: 10;
}

.sash-h::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 0;
  right: 0;
  height: 2px;
  background: transparent;
  transition: background-color 0.14s ease;
}

.sash-h:hover::after,
.sash-h.active::after {
  background: var(--erj-accent);
}

.dock-header {
  height: 34px;
  padding: 0 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface);
}

.dock-tabs,
.dock-tools {
  display: flex;
  align-items: center;
  gap: 6px;
}

.dock-tab {
  height: 24px;
  padding: 0 9px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}

.dock-tab.active {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.backend-tag {
  font-size: 10px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
}

.backend-tag.is-ssh {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
}

.term-reconnect-btn {
  height: 22px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--erj-amber-border);
  background: var(--erj-amber-soft);
  color: var(--erj-amber-ink);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  margin-right: 4px;
}

.dock-icon-btn {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  opacity: 0.72;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: opacity 0.14s ease, background-color 0.14s ease;
}

.dock-icon-btn:hover {
  opacity: 1;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.dock-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.changes-list {
  height: 100%;
  overflow-y: auto;
  padding: 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.change-row {
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}

.change-path {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.change-stats {
  display: inline-flex;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
}

.change-stats .add {
  color: var(--erj-diff-add-ink);
}

.change-stats .del {
  color: var(--erj-diff-del-ink);
}

.row-revert-btn {
  height: 22px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--erj-diff-del-border);
  background: var(--erj-surface);
  color: var(--erj-coral);
  font-size: 11px;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.row-revert-btn:hover {
  background: var(--erj-coral-soft);
  border-color: var(--erj-coral);
}

.empty-changes {
  padding: 36px 16px;
  text-align: center;
  color: var(--erj-ink-subtle);
  font-size: 12px;
}
</style>
