<template>
  <header class="stage-top-header">
    <div class="header-left">
      <div class="nav-cluster">
        <a-dropdown :trigger="['click']">
          <button type="button" class="brand-menu-btn" title="切换或打开本地工作区目录">
            <ErjBrandLogo compact :show-text="false" />
            <ChevronDown :size="11" :stroke-width="1.65" class="brand-caret" />
          </button>
          <template #overlay>
            <a-menu>
              <a-menu-item key="pick" @click="handlePickWorkspace">
                打开本地项目目录...
              </a-menu-item>
              <a-menu-divider v-if="workspaceStore.recentWorkspaces.length > 0" />
              <a-menu-item
                v-for="dir in workspaceStore.recentWorkspaces"
                :key="dir"
                @click="handleOpenRecent(dir)"
              >
                <span class="mono-num">{{ dir }}</span>
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>

        <button
          type="button"
          :class="['ghost-icon-btn', { active: !layoutStore.leftHubCollapsed }]"
          title="展开 / 收起左侧边栏"
          @click="layoutStore.toggleLeftHubCollapsed()"
        >
          <PanelLeft :size="14" :stroke-width="1.5" />
        </button>

        <button
          type="button"
          class="ghost-icon-btn"
          :disabled="!canGoPrevSession"
          title="上一个会话"
          @click="stepSession(-1)"
        >
          <ArrowLeft :size="13.5" :stroke-width="1.5" />
        </button>

        <button
          type="button"
          class="ghost-icon-btn"
          :disabled="!canGoNextSession"
          title="下一个会话"
          @click="stepSession(1)"
        >
          <ArrowRight :size="13.5" :stroke-width="1.5" />
        </button>

        <button
          type="button"
          class="ghost-icon-btn"
          title="工作区全局检索 (Ctrl+K)"
          @click="layoutStore.openSearchModal()"
        >
          <Search :size="13.5" :stroke-width="1.5" />
        </button>
      </div>

      <div class="breadcrumb-line" :title="`${workspaceStore.workspaceName} / ${activeContextLabel}`">
        <span class="crumb-root">{{ workspaceStore.workspaceName }}</span>
        <span v-if="activeContextLabel" class="crumb-sep">/</span>
        <span v-if="activeContextLabel" class="crumb-leaf">{{ activeContextLabel }}</span>
      </div>
    </div>

    <div class="header-right">
      <button
        v-if="activeSession"
        type="button"
        :class="['ghost-icon-btn', { active: Boolean(activeSession.pinned) }]"
        :title="activeSession.pinned ? '取消置顶当前会话' : '置顶当前会话'"
        @click="handleToggleActivePin"
      >
        <PinOff v-if="activeSession.pinned" :size="14" :stroke-width="1.5" />
        <Pin v-else :size="14" :stroke-width="1.5" />
      </button>

      <button
        type="button"
        :class="['ghost-icon-btn', { active: terminalStore.dockVisible }]"
        title="显示 / 隐藏集成终端 (Ctrl+J)"
        @click="terminalStore.toggleDock()"
      >
        <SquareTerminal :size="14" :stroke-width="1.5" />
      </button>

      <button
        type="button"
        :class="['ghost-icon-btn', { active: layoutStore.viewMode === 'split' }]"
        :title="layoutStore.viewMode === 'split' ? '返回全景视图 (Alt+1)' : '分屏代码审查与 Git 交付 (Alt+2)'"
        @click="toggleSplitMode"
      >
        <Columns2 :size="14" :stroke-width="1.5" />
        <span
          v-if="diffStore.changedFiles.length > 0 && layoutStore.viewMode !== 'split'"
          class="icon-dot"
          aria-hidden="true"
        />
      </button>

      <button
        v-if="layoutStore.viewMode === 'overview'"
        type="button"
        :class="['ghost-icon-btn', { active: layoutStore.rightOverviewVisible }]"
        title="显示 / 隐藏右侧概览栏"
        @click="layoutStore.toggleRightOverview()"
      >
        <PanelRight :size="14" :stroke-width="1.5" />
      </button>

      <button
        type="button"
        class="ghost-icon-btn"
        :title="appearanceStore.isDark ? '切换为浅色主题（完整外观设置 Ctrl+,）' : '切换为深色主题（完整外观设置 Ctrl+,）'"
        @click="toggleQuickTheme"
      >
        <Sun v-if="appearanceStore.isDark" :size="13.5" :stroke-width="1.55" />
        <Moon v-else :size="13.5" :stroke-width="1.55" />
      </button>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { message } from 'ant-design-vue'
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Columns2,
  Moon,
  PanelLeft,
  PanelRight,
  Pin,
  PinOff,
  Search,
  SquareTerminal,
  Sun,
} from 'lucide-vue-next'
import ErjBrandLogo from '@/components/ErjBrandLogo.vue'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useTerminalStore } from '@/stores/terminal'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

const authStore = useAuthStore()
const appearanceStore = useAppearanceStore()
const workspaceStore = useWorkspaceStore()
const agentStore = useAgentTaskStore()
const diffStore = useDiffReviewStore()
const terminalStore = useTerminalStore()
const layoutStore = useWorkbenchLayoutStore()

const activeSession = computed(
  () => agentStore.sessions.find((s) => s.id === agentStore.activeSessionId) || null,
)

const activeContextLabel = computed(() => {
  if (activeSession.value?.title) {
    return activeSession.value.title
  }
  return workspaceStore.activeTab?.name || ''
})

const handleToggleActivePin = async () => {
  if (!activeSession.value) return
  try {
    await agentStore.togglePinSession(activeSession.value)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '更新置顶状态失败')
  }
}

const currentSessionIndex = computed(() =>
  agentStore.sessions.findIndex((s) => s.id === agentStore.activeSessionId),
)

const canGoPrevSession = computed(
  () => currentSessionIndex.value >= 0 && currentSessionIndex.value < agentStore.sessions.length - 1,
)

const canGoNextSession = computed(() => currentSessionIndex.value > 0)

const stepSession = async (direction: -1 | 1) => {
  const idx = currentSessionIndex.value
  if (idx < 0) return
  const target = agentStore.sessions[idx - direction]
  if (!target) return
  try {
    await agentStore.selectSession(target.id, target.workspaceRoot)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换会话失败')
  }
}

const toggleSplitMode = () => {
  if (layoutStore.viewMode === 'split') {
    layoutStore.switchToOverview()
  } else {
    layoutStore.switchToSplit('editor')
  }
}

const toggleQuickTheme = () => {
  appearanceStore.setThemePreference(appearanceStore.isDark ? 'light' : 'dark')
}

const handlePickWorkspace = async () => {
  try {
    const ok = await workspaceStore.pickAndOpenWorkspace()
    if (ok) {
      await agentStore.refreshSessions()
    } else if (authStore.isUiPreviewMode) {
      message.info('当前处于离线 UI 预览模式，在 Electron 桌面端可切换任意本地仓库')
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开工作区失败')
  }
}

const handleOpenRecent = async (dir: string) => {
  try {
    await workspaceStore.openWorkspace(dir)
    await agentStore.refreshSessions()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开历史工作区失败')
  }
}
</script>

<style scoped>
.stage-top-header {
  width: 100%;
  height: 36px;
  padding: 0 10px 0 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: var(--erj-stage-bg);
  border-bottom: 1px solid var(--erj-border-hairline);
  flex-shrink: 0;
  overflow: hidden;
  user-select: none;
}

.header-left {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 14px;
  overflow: hidden;
}

.nav-cluster {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.brand-menu-btn {
  height: 26px;
  padding: 0 5px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.brand-menu-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.brand-caret {
  opacity: 0.72;
}

.breadcrumb-line {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 480px;
  font-size: 12px;
  overflow: hidden;
}

.crumb-root {
  color: var(--erj-ink-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.crumb-sep {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.crumb-leaf {
  color: var(--erj-ink-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-right {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.ghost-icon-btn {
  position: relative;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.ghost-icon-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ghost-icon-btn.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
}

.ghost-icon-btn:disabled {
  opacity: 0.32;
  cursor: default;
}

.icon-dot {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--erj-accent);
}
</style>
