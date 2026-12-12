<template>
  <aside
    class="project-hub"
    :class="{ 'is-collapsed': layoutStore.leftHubCollapsed }"
    :style="panelStyle"
  >
    <div class="hub-top-bar">
      <ErjBrandLogo size="sm" :show-text="!layoutStore.leftHubCollapsed" />

      <div v-if="!layoutStore.leftHubCollapsed" class="top-icon-group">
        <button
          type="button"
          class="ghost-icon"
          title="工作区全局检索 (Ctrl+K)"
          @click="layoutStore.openSearchModal()"
        >
          <Search :size="14" :stroke-width="1.55" />
        </button>
        <button
          type="button"
          class="ghost-icon"
          title="收起左侧边栏"
          @click="layoutStore.toggleLeftHubCollapsed()"
        >
          <PanelLeftClose :size="14" :stroke-width="1.55" />
        </button>
      </div>
      <button
        v-else
        type="button"
        class="ghost-icon"
        title="展开左侧边栏"
        @click="layoutStore.toggleLeftHubCollapsed()"
      >
        <PanelLeftOpen :size="14" :stroke-width="1.55" />
      </button>
    </div>

    <div class="hub-new-wrap">
      <button
        type="button"
        class="new-session-btn"
        :disabled="agentStore.isRunning && !authStore.isUiPreviewMode"
        :title="layoutStore.leftHubCollapsed ? '新建编码任务' : undefined"
        @click="handleNewTask"
      >
        <Plus :size="14" :stroke-width="1.65" />
        <span v-if="!layoutStore.leftHubCollapsed">新建编码任务</span>
      </button>
    </div>

    <div class="hub-scroll">
      <nav class="nav-list" aria-label="能力入口">
        <button
          type="button"
          class="nav-row"
          :title="layoutStore.leftHubCollapsed ? '工作区检索 (Ctrl+K)' : undefined"
          @click="layoutStore.openSearchModal()"
        >
          <Search :size="14" :stroke-width="1.5" class="nav-icon" />
          <span v-if="!layoutStore.leftHubCollapsed" class="nav-label">工作区检索</span>
        </button>

        <button
          type="button"
          class="nav-row"
          :title="layoutStore.leftHubCollapsed ? 'MCP 与技能' : undefined"
          @click="layoutStore.openMcpModal()"
        >
          <Blocks :size="14" :stroke-width="1.5" class="nav-icon" />
          <span v-if="!layoutStore.leftHubCollapsed" class="nav-label">MCP 与技能</span>
        </button>

        <button
          type="button"
          class="nav-row"
          :title="layoutStore.leftHubCollapsed ? '模型与自有 Key' : undefined"
          @click="appearanceStore.openSettings('models')"
        >
          <KeyRound :size="14" :stroke-width="1.5" class="nav-icon" />
          <span v-if="!layoutStore.leftHubCollapsed" class="nav-label">模型与 Key</span>
          <span
            v-if="!layoutStore.leftHubCollapsed && layoutStore.isByokActive"
            class="byok-inline mono-num"
          >
            BYOK
          </span>
        </button>
      </nav>

      <template v-if="!layoutStore.leftHubCollapsed">
        <section v-if="agentStore.pinnedSessions.length > 0" class="rail-section">
          <div class="section-head">
            <span class="section-title">已置顶</span>
            <span class="section-meta mono-num">{{ agentStore.pinnedSessions.length }}</span>
          </div>
          <div class="session-list">
            <div
              v-for="item in agentStore.pinnedSessions"
              :key="`pin-${item.id}`"
              :class="['session-row', { active: item.id === agentStore.activeSessionId }]"
              @click="handleSelectSession(item)"
            >
              <span class="session-title" :title="item.title">{{ item.title }}</span>
              <span class="session-time mono-num">{{ formatAge(item.updatedAt) }}</span>
              <button
                type="button"
                class="hover-act"
                title="取消置顶"
                @click.stop="agentStore.togglePinSession(item)"
              >
                <PinOff :size="12" :stroke-width="1.55" />
              </button>
            </div>
          </div>
        </section>

        <section class="rail-section">
          <div class="section-head">
            <span class="section-title">项目</span>
            <button
              type="button"
              class="section-plus"
              title="打开本地项目目录"
              @click="handlePickWorkspace"
            >
              <Plus :size="12.5" :stroke-width="1.6" />
            </button>
          </div>

          <div
            v-for="group in agentStore.groupedSessionsByProject"
            :key="group.workspaceRoot"
            class="project-group"
          >
            <button
              type="button"
              class="project-head"
              @click="toggleGroup(group.workspaceRoot)"
            >
              <Folder :size="13" :stroke-width="1.5" class="folder-icon" />
              <span class="project-name" :title="group.workspaceRoot">
                {{ group.projectName }}
              </span>
            </button>

            <div v-if="!collapsedGroups[group.workspaceRoot]" class="session-list nested">
              <div
                v-for="item in group.sessions"
                :key="`proj-${item.id}`"
                :class="['session-row', { active: item.id === agentStore.activeSessionId }]"
                @click="handleSelectSession(item)"
              >
                <span class="session-title" :title="item.title">{{ item.title }}</span>
                <span class="session-time mono-num">{{ formatAge(item.updatedAt) }}</span>
                <div class="hover-acts">
                  <button
                    type="button"
                    class="hover-act"
                    :title="item.pinned ? '取消置顶' : '置顶此任务'"
                    @click.stop="agentStore.togglePinSession(item)"
                  >
                    <Pin :size="11.5" :stroke-width="1.55" />
                  </button>
                  <button
                    type="button"
                    class="hover-act danger"
                    title="删除任务记录"
                    @click.stop="agentStore.deleteSession(item.id)"
                  >
                    <Trash2 :size="11.5" :stroke-width="1.55" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div v-if="agentStore.sessions.length === 0" class="empty-sessions">
            暂无历史编码任务
          </div>
        </section>
      </template>
    </div>

    <footer class="hub-footer">
      <button
        type="button"
        class="footer-btn"
        title="外观与系统设置 (Ctrl+,)"
        aria-label="打开设置"
        @click="appearanceStore.openSettings('appearance')"
      >
        <Settings :size="14" :stroke-width="1.55" />
        <span v-if="!layoutStore.leftHubCollapsed">设置</span>
      </button>

      <div v-if="!layoutStore.leftHubCollapsed" class="footer-right">
        <a-dropdown :trigger="['click']" placement="topRight">
          <button
            type="button"
            class="credits-ghost mono-num"
            :title="`账户 ${authStore.user?.username || 'developer'} · 点击切换节点或刷新余额`"
          >
            {{ formattedCredits }} 积分
          </button>
          <template #overlay>
            <a-menu>
              <a-menu-item key="cloud" @click="switchNode(DEFAULT_CLOUD_API_BASE)">
                节点：线上云端 {{ isCloud ? '(当前)' : '' }}
              </a-menu-item>
              <a-menu-item key="local" @click="switchNode(DEFAULT_LOCAL_API_BASE)">
                节点：本地 :3000 {{ isLocal ? '(当前)' : '' }}
              </a-menu-item>
              <a-menu-divider />
              <a-menu-item
                v-if="!authStore.isUiPreviewMode"
                key="refresh"
                @click="authStore.refreshAccount()"
              >
                刷新账户余额
              </a-menu-item>
              <a-menu-item
                v-if="authStore.isUiPreviewMode"
                key="exit-preview"
                @click="handleExitPreview"
              >
                退出离线预览，返回登录
              </a-menu-item>
              <a-menu-item v-else key="logout" danger @click="authStore.logout()">
                退出登录
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>

        <button
          v-if="authStore.isUiPreviewMode"
          type="button"
          class="ghost-icon"
          title="退出离线预览返回登录"
          @click="handleExitPreview"
        >
          <LogOut :size="13" :stroke-width="1.55" />
        </button>
      </div>
    </footer>
  </aside>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue'
import { message } from 'ant-design-vue'
import {
  Blocks,
  Folder,
  KeyRound,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Trash2,
} from 'lucide-vue-next'
import type { LocalSessionSummary } from '../../../../../electron/ipc/protocol'
import { DEFAULT_CLOUD_API_BASE, DEFAULT_LOCAL_API_BASE } from '@/api/request'
import ErjBrandLogo from '@/components/ErjBrandLogo.vue'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

const props = defineProps<{
  width?: number
}>()

const authStore = useAuthStore()
const appearanceStore = useAppearanceStore()
const agentStore = useAgentTaskStore()
const workspaceStore = useWorkspaceStore()
const layoutStore = useWorkbenchLayoutStore()

const collapsedGroups = reactive<Record<string, boolean>>({})

const panelStyle = computed(() => {
  if (layoutStore.leftHubCollapsed) return { width: '54px' }
  if (props.width) return { width: `${props.width}px` }
  return undefined
})

const isCloud = computed(() => authStore.apiBaseUrl === DEFAULT_CLOUD_API_BASE)
const isLocal = computed(() => authStore.apiBaseUrl === DEFAULT_LOCAL_API_BASE)

const formattedCredits = computed(() =>
  Number(authStore.credits.remaining || 0).toLocaleString('en-US'),
)

const formatAge = (timestamp: number): string => {
  const diffMin = Math.max(1, Math.round((Date.now() - timestamp) / 60_000))
  if (diffMin < 60) return `${diffMin}m`
  const diffHr = Math.round(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h`
  return `${Math.round(diffHr / 24)}d`
}

const toggleGroup = (workspaceRoot: string) => {
  collapsedGroups[workspaceRoot] = !collapsedGroups[workspaceRoot]
}

const handleNewTask = () => {
  agentStore.createNewSession()
  layoutStore.switchToOverview()
}

const handleSelectSession = async (item: LocalSessionSummary) => {
  try {
    await agentStore.selectSession(item.id, item.workspaceRoot)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '加载任务会话失败')
  }
}

const handlePickWorkspace = async () => {
  try {
    const ok = await workspaceStore.pickAndOpenWorkspace()
    if (ok) {
      await agentStore.refreshSessions()
      message.success(`已打开工作区：${workspaceStore.workspaceName}`)
    } else if (authStore.isUiPreviewMode) {
      message.info('离线 UI 预览模式下展示模拟工作区；在桌面端可打开任意本地 Git 仓库')
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开本地目录失败')
  }
}

const switchNode = async (url: string) => {
  authStore.switchApiBaseUrl(url)
  message.success(`已切换后端节点：${url}`)
  await Promise.allSettled([authStore.refreshAccount(), agentStore.loadModels()])
}

const handleExitPreview = () => {
  workspaceStore.resetWorkspaceState()
  agentStore.resetPreviewSession()
  authStore.exitUiPreview()
}
</script>

<style scoped>
.project-hub {
  width: 224px;
  min-width: 184px;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--erj-rail-bg);
  border-right: 1px solid var(--erj-border-hairline);
  flex-shrink: 0;
  transition: width 0.16s var(--erj-ease-spring);
  overflow: hidden;
}

.project-hub.is-collapsed {
  min-width: 54px;
}

.hub-top-bar {
  height: 38px;
  padding: 0 8px 0 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  flex-shrink: 0;
}

.project-hub.is-collapsed .hub-top-bar {
  height: auto;
  padding: 10px 6px 6px;
  flex-direction: column;
  gap: 8px;
}

.top-icon-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.ghost-icon {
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

.ghost-icon:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.hub-new-wrap {
  padding: 4px 10px 8px;
  flex-shrink: 0;
}

.new-session-btn {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border: none;
  border-radius: 8px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  cursor: pointer;
  transition: background-color 0.14s ease;
}

.project-hub.is-collapsed .new-session-btn {
  padding: 0;
  justify-content: center;
}

.new-session-btn:hover:not(:disabled) {
  background: var(--erj-pill-active);
}

.new-session-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.hub-scroll {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  padding: 0 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.nav-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.nav-row {
  height: 30px;
  padding: 0 8px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  font-weight: 400;
  display: flex;
  align-items: center;
  gap: 9px;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.13s ease, color 0.13s ease;
}

.project-hub.is-collapsed .nav-row {
  padding: 0;
  justify-content: center;
}

.nav-row:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.nav-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.nav-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.byok-inline {
  font-size: 10px;
  color: var(--erj-accent);
  font-weight: 600;
}

.rail-section {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.section-head {
  height: 22px;
  padding: 0 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.section-title {
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-subtle);
}

.section-meta {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.section-plus {
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.section-plus:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.project-group {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin-bottom: 4px;
}

.project-head {
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  text-align: left;
}

.project-head:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.folder-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.project-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.session-list.nested {
  padding-left: 14px;
}

.session-row {
  position: relative;
  height: 28px;
  padding: 0 8px;
  border-radius: 7px;
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: background-color 0.13s ease;
}

.session-row:hover {
  background: var(--erj-surface-subtle);
}

.session-row.active {
  background: var(--erj-pill-active);
}

.session-title {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--erj-ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-row.active .session-title {
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.session-time {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.session-row:hover .session-time {
  display: none;
}

.hover-acts {
  display: none;
  align-items: center;
  gap: 2px;
}

.session-row:hover .hover-acts {
  display: inline-flex;
}

.hover-act {
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: none;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.session-row:hover .hover-act {
  display: inline-flex;
}

.hover-act:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.hover-act.danger:hover {
  color: var(--erj-coral);
}

.empty-sessions {
  padding: 12px 8px;
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
}

.hub-footer {
  height: 40px;
  padding: 0 8px;
  border-top: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  flex-shrink: 0;
}

.project-hub.is-collapsed .hub-footer {
  justify-content: center;
}

.footer-btn {
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
}

.footer-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.footer-right {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.credits-ghost {
  height: 24px;
  padding: 0 6px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-subtle);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}

.credits-ghost:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
}
</style>
