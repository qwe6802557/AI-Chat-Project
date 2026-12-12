<template>
  <header class="stage-top-header">
    <div class="header-left">
      <a-dropdown :trigger="['click']">
        <button type="button" class="breadcrumb-btn" title="切换或打开本地工作区目录">
          <span class="crumb-root">{{ workspaceStore.workspaceName }}</span>
          <span v-if="activeContextLabel" class="crumb-sep">/</span>
          <span v-if="activeContextLabel" class="crumb-leaf">{{ activeContextLabel }}</span>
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

      <span
        v-if="workspaceStore.gitSummary.isGitRepo"
        class="branch-inline mono-num"
        :title="`当前分支 ${workspaceStore.gitSummary.branch}（${workspaceStore.gitSummary.dirtyCount} 处变更）`"
      >
        {{ workspaceStore.gitSummary.branch }}{{ workspaceStore.gitSummary.dirtyCount > 0 ? '*' : '' }}
      </span>
    </div>

    <div class="header-right">
      <div class="view-mode-ghost" role="tablist" aria-label="工作台视图形态">
        <button
          type="button"
          role="tab"
          :aria-selected="layoutStore.viewMode === 'overview'"
          :class="['ghost-seg-btn', { active: layoutStore.viewMode === 'overview' }]"
          title="全景 Agent 协同 (Alt+1)"
          @click="layoutStore.switchToOverview()"
        >
          <LayoutDashboard :size="13" :stroke-width="1.6" />
          <span>全景协同</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="layoutStore.viewMode === 'split'"
          :class="['ghost-seg-btn', { active: layoutStore.viewMode === 'split' }]"
          title="分屏代码审查与 Git 交付 (Alt+2)"
          @click="layoutStore.switchToSplit('editor')"
        >
          <Columns2 :size="13" :stroke-width="1.6" />
          <span>分屏审查</span>
          <span v-if="diffStore.changedFiles.length > 0" class="diff-count mono-num">
            {{ diffStore.changedFiles.length }}
          </span>
        </button>
      </div>

      <span class="header-divider" aria-hidden="true" />

      <ThemeModeSegment ghost tooltip-placement="bottom" />

      <button
        v-if="layoutStore.viewMode === 'overview'"
        type="button"
        :class="['ghost-icon-btn', { active: layoutStore.rightOverviewVisible }]"
        title="显示 / 隐藏右侧概览面板"
        @click="layoutStore.toggleRightOverview()"
      >
        <PanelRight :size="14" :stroke-width="1.55" />
      </button>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { message } from 'ant-design-vue'
import { Columns2, LayoutDashboard, PanelRight } from 'lucide-vue-next'
import ThemeModeSegment from '@/components/ThemeModeSegment.vue'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAuthStore } from '@/stores/auth'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

const authStore = useAuthStore()
const workspaceStore = useWorkspaceStore()
const agentStore = useAgentTaskStore()
const diffStore = useDiffReviewStore()
const layoutStore = useWorkbenchLayoutStore()

const activeContextLabel = computed(() => {
  const activeSession = agentStore.sessions.find(
    (s) => s.id === agentStore.activeSessionId,
  )
  if (activeSession?.title) {
    return activeSession.title
  }
  return workspaceStore.activeTab?.name || ''
})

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
  height: 38px;
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: var(--erj-stage-bg);
  flex-shrink: 0;
  overflow: hidden;
}

.header-left {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  overflow: hidden;
}

.breadcrumb-btn {
  height: 26px;
  padding: 0 6px;
  margin-left: -6px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  min-width: 0;
  max-width: 420px;
  overflow: hidden;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.breadcrumb-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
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

.branch-inline {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  white-space: nowrap;
  flex-shrink: 0;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.view-mode-ghost {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.ghost-seg-btn {
  height: 24px;
  padding: 0 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.ghost-seg-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ghost-seg-btn.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
}

.diff-count {
  font-size: 10.5px;
  color: var(--erj-ink-muted);
}

.header-divider {
  width: 1px;
  height: 14px;
  background: var(--erj-border);
  margin: 0 2px;
}

.ghost-icon-btn {
  width: 24px;
  height: 24px;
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

.ghost-icon-btn:hover,
.ghost-icon-btn.active {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}
</style>
