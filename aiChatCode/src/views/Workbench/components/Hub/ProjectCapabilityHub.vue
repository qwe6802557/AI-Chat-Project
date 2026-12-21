<template>
  <aside
    class="project-hub"
    :class="{ 'is-collapsed': layoutStore.leftHubCollapsed }"
    :style="panelStyle"
  >
    <div class="hub-new-wrap">
      <button
        type="button"
        :class="['new-session-btn', { 'is-active': agentStore.messages.length === 0 }]"
        :title="layoutStore.leftHubCollapsed ? '新建会话 (Ctrl+N)' : undefined"
        @click="handleNewTask"
      >
        <Plus :size="14" :stroke-width="1.5" />
        <span v-if="!layoutStore.leftHubCollapsed" class="new-session-label">新建会话</span>
        <kbd v-if="!layoutStore.leftHubCollapsed" class="new-session-kbd mono-num">Ctrl+N</kbd>
      </button>
    </div>

    <div class="hub-scroll">
      <nav class="nav-list" aria-label="工作区能力入口">
        <button
          type="button"
          :class="['nav-row', { 'is-active': layoutStore.viewMode === 'plugins' }]"
          :title="
            layoutStore.leftHubCollapsed
              ? `插件（${pluginsStore.pluginSummaryTooltip}）`
              : pluginsStore.pluginSummaryTooltip
          "
          @click="layoutStore.openPluginsView({ manageTab: null })"
        >
          <Blocks :size="14" :stroke-width="1.5" class="nav-icon" />
          <span v-if="!layoutStore.leftHubCollapsed" class="nav-label">插件</span>
          <span
            v-if="!layoutStore.leftHubCollapsed && pluginsStore.activePluginBadgeCount > 0"
            class="eco-count mono-num"
          >
            {{ pluginsStore.activePluginBadgeCount }}
          </span>
        </button>

        <button
          type="button"
          class="nav-row"
          :title="layoutStore.leftHubCollapsed ? '模型与自有 Key' : undefined"
          @click="appearanceStore.openSettings('models')"
        >
          <KeyRound :size="14" :stroke-width="1.5" class="nav-icon" />
          <span v-if="!layoutStore.leftHubCollapsed" class="nav-label">模型配置</span>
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
            <Pin :size="13" :stroke-width="1.6" class="section-pin" />
          </div>
          <div class="session-list">
            <div
              v-for="item in agentStore.pinnedSessions"
              :key="`pin-${item.id}`"
              :class="[
                'session-row',
                { active: agentStore.messages.length > 0 && item.id === agentStore.activeSessionId },
              ]"
              @click="handleSelectSession(item)"
            >
              <span
                v-if="agentStore.getSessionBadgeStatus(item.id) !== 'idle'"
                :class="['session-live-dot', `st-${agentStore.getSessionBadgeStatus(item.id)}`]"
                :title="sessionBadgeTitle(item.id)"
              />
              <span class="session-title" :title="item.title">{{ item.title }}</span>
              <span
                v-if="item.worktree"
                :class="['wt-session-tag', 'mono-num', { cleaned: Boolean(item.worktree.cleanedAt) }]"
                :title="`隔离分支 ${item.worktree.branch} (${item.worktree.worktreePath})`"
              >
                {{ item.worktree.cleanedAt ? '已合并' : 'WT' }}
              </span>
              <span class="session-time mono-num">{{ formatAge(item.updatedAt) }}</span>
              <div class="hover-acts">
                <button
                  type="button"
                  class="hover-act"
                  title="取消置顶"
                  @click.stop="handleTogglePin(item)"
                >
                  <PinOff :size="13.5" :stroke-width="1.65" />
                </button>
                <button
                  type="button"
                  class="hover-act danger"
                  title="删除会话记录"
                  @click.stop="handleDeleteSession(item)"
                >
                  <Trash2 :size="13.5" :stroke-width="1.65" />
                </button>
              </div>
            </div>
          </div>
        </section>

        <section class="rail-section">
          <div class="section-head">
            <span class="section-title">项目</span>
            <ErjPopover placement="bottom-end" :min-width="196">
              <template #trigger>
                <button
                  type="button"
                  class="section-plus"
                  title="打开本地项目或连接 SSH 远程主机"
                >
                  <Plus :size="14" :stroke-width="1.5" />
                </button>
              </template>
              <button
                type="button"
                class="erj-pop-item"
                role="menuitem"
                @click="handlePickWorkspace"
              >
                <Folder :size="13.5" :stroke-width="1.5" class="nav-icon" />
                <span>打开本地项目目录...</span>
              </button>
              <button
                type="button"
                class="erj-pop-item"
                role="menuitem"
                @click="handleOpenSshModal"
              >
                <Server :size="13.5" :stroke-width="1.5" class="nav-icon" />
                <span>连接 SSH 远程主机...</span>
              </button>
            </ErjPopover>
          </div>

          <div
            v-for="group in displayProjectGroups"
            :key="group.workspaceRoot"
            class="project-group"
          >
            <button
              type="button"
              class="project-head"
              @click="handleProjectHeadClick(group.workspaceRoot, group.sessions.length > 0)"
            >
              <Server
                v-if="group.remote"
                :size="14.5"
                :stroke-width="1.6"
                class="folder-icon"
              />
              <Folder v-else :size="15" :stroke-width="1.6" class="folder-icon" />
              <span class="project-name" :title="group.workspaceRoot">
                {{ group.projectName }}
              </span>
              <span
                v-if="group.remote"
                class="ssh-host-tag mono-num"
                :title="`SSH 主机：${group.remote.label}（${group.remote.connected ? '已连接' : '未连接'}）`"
              >
                <span
                  :class="['ssh-host-dot', { online: group.remote.connected }]"
                  aria-hidden="true"
                />
                {{ group.remote.label }}
              </span>
            </button>

            <div
              v-if="group.sessions.length > 0 && !collapsedGroups[group.workspaceRoot]"
              class="session-list nested"
            >
              <div
                v-for="item in getVisibleProjectSessions(group)"
                :key="`proj-${item.id}`"
                :class="[
                  'session-row',
                  { active: agentStore.messages.length > 0 && item.id === agentStore.activeSessionId },
                ]"
                @click="handleSelectSession(item)"
              >
                <span
                v-if="agentStore.getSessionBadgeStatus(item.id) !== 'idle'"
                :class="['session-live-dot', `st-${agentStore.getSessionBadgeStatus(item.id)}`]"
                :title="sessionBadgeTitle(item.id)"
              />
              <span class="session-title" :title="item.title">{{ item.title }}</span>
                <span
                  v-if="item.worktree"
                  :class="['wt-session-tag', 'mono-num', { cleaned: Boolean(item.worktree.cleanedAt) }]"
                  :title="`隔离分支 ${item.worktree.branch} (${item.worktree.worktreePath})`"
                >
                  {{ item.worktree.cleanedAt ? '已合并' : 'WT' }}
                </span>
                <span class="session-time mono-num">{{ formatAge(item.updatedAt) }}</span>
                <div class="hover-acts">
                  <button
                    type="button"
                    class="hover-act"
                    title="置顶此会话"
                    @click.stop="handleTogglePin(item)"
                  >
                    <Pin :size="13.5" :stroke-width="1.65" />
                  </button>
                  <button
                    type="button"
                    class="hover-act danger"
                    title="删除会话记录"
                    @click.stop="handleDeleteSession(item)"
                  >
                    <Trash2 :size="13.5" :stroke-width="1.65" />
                  </button>
                </div>
              </div>

              <button
                v-if="group.sessions.length > DEFAULT_PROJECT_SESSION_LIMIT"
                type="button"
                class="expand-more-btn"
                @click="toggleExpandAll(group.workspaceRoot)"
              >
                {{
                  expandedGroups[group.workspaceRoot]
                    ? '收起历史会话'
                    : `显示全部 (${group.sessions.length})`
                }}
              </button>
            </div>
          </div>

          <div
            v-if="displayProjectGroups.length === 0"
            class="empty-sessions"
          >
            点击右侧 + 打开项目
          </div>
        </section>

        <!-- 独立自由会话分区（不关联本地项目的对话，对齐 Antigravity 左侧「会话 +」） -->
        <section class="rail-section standalone-section">
          <div class="section-head">
            <span class="section-title">会话</span>
            <button
              type="button"
              class="section-plus is-standalone-plus"
              title="新建不关联项目会话"
              @click="handleNewStandaloneTask"
            >
              <Plus :size="14" :stroke-width="1.75" />
            </button>
          </div>

          <div v-if="agentStore.standaloneSessions.length > 0" class="session-list">
            <div
              v-for="item in visibleStandaloneSessions"
              :key="`free-${item.id}`"
              :class="[
                'session-row',
                { active: agentStore.messages.length > 0 && item.id === agentStore.activeSessionId },
              ]"
              @click="handleSelectSession(item)"
            >
              <span
                v-if="agentStore.getSessionBadgeStatus(item.id) !== 'idle'"
                :class="['session-live-dot', `st-${agentStore.getSessionBadgeStatus(item.id)}`]"
                :title="sessionBadgeTitle(item.id)"
              />
              <span class="session-title" :title="item.title">{{ item.title }}</span>
              <span class="session-time mono-num">{{ formatAge(item.updatedAt) }}</span>
              <div class="hover-acts">
                <button
                  type="button"
                  class="hover-act"
                  title="置顶此会话"
                  @click.stop="handleTogglePin(item)"
                >
                  <Pin :size="13.5" :stroke-width="1.65" />
                </button>
                <button
                  type="button"
                  class="hover-act danger"
                  title="删除会话记录"
                  @click.stop="handleDeleteSession(item)"
                >
                  <Trash2 :size="13.5" :stroke-width="1.65" />
                </button>
              </div>
            </div>

            <button
              v-if="agentStore.standaloneSessions.length > DEFAULT_PROJECT_SESSION_LIMIT"
              type="button"
              class="expand-more-btn"
              @click="standaloneExpanded = !standaloneExpanded"
            >
              {{
                standaloneExpanded
                  ? '收起历史会话'
                  : `显示全部 (${agentStore.standaloneSessions.length})`
              }}
            </button>
          </div>

          <div
            v-else-if="displayProjectGroups.length === 0 && agentStore.sessions.length === 0"
            class="empty-sessions"
          >
            暂无历史会话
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
        <Settings :size="15" :stroke-width="1.6" />
        <span v-if="!layoutStore.leftHubCollapsed">设置</span>
      </button>

      <div v-if="!layoutStore.leftHubCollapsed" class="footer-right">
        <ErjPopover placement="top-end" :min-width="216">
          <template #trigger>
            <button
              type="button"
              class="credits-ghost mono-num"
              :title="`账户 ${authStore.user?.username || 'developer'} · 可用积分 ${formattedCredits} · 点击切换节点或刷新余额`"
            >
              <span class="account-dot" aria-hidden="true">{{ accountInitial }}</span>
              <span>{{ compactCredits }} cr</span>
            </button>
          </template>
          <div class="erj-pop-section-label">
            {{ authStore.user?.username || 'developer' }} · {{ formattedCredits }} 积分
          </div>
          <button
            type="button"
            :class="['erj-pop-item', { 'is-active': isCloud }]"
            role="menuitem"
            @click="switchNode(DEFAULT_CLOUD_API_BASE)"
          >
            <span>节点：线上云端</span>
          </button>
          <button
            type="button"
            :class="['erj-pop-item', { 'is-active': isLocal }]"
            role="menuitem"
            @click="switchNode(DEFAULT_LOCAL_API_BASE)"
          >
            <span>节点：本地 :3000</span>
          </button>
          <div class="erj-pop-divider" />
          <button
            v-if="!authStore.isUiPreviewMode"
            type="button"
            class="erj-pop-item"
            role="menuitem"
            @click="authStore.refreshAccount()"
          >
            <span>刷新账户余额</span>
          </button>
          <button
            v-if="authStore.isUiPreviewMode"
            type="button"
            class="erj-pop-item"
            role="menuitem"
            @click="handleExitPreview"
          >
            <span>退出离线预览，返回登录</span>
          </button>
          <button
            v-else
            type="button"
            class="erj-pop-item is-danger"
            role="menuitem"
            @click="authStore.logout()"
          >
            <span>退出登录</span>
          </button>
        </ErjPopover>

        <button
          v-if="authStore.isUiPreviewMode"
          type="button"
          class="ghost-icon"
          title="退出离线预览返回登录"
          @click="handleExitPreview"
        >
          <LogOut :size="14" :stroke-width="1.5" />
        </button>
      </div>
    </footer>
  </aside>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import {
  Blocks,
  Folder,
  KeyRound,
  LogOut,
  Pin,
  PinOff,
  Plus,
  Server,
  Settings,
  Trash2,
} from 'lucide-vue-next'
import ErjPopover from '@/components/ErjPopover.vue'
import type { LocalSessionSummary } from '../../../../../electron/ipc/protocol'
import {
  isSshWorkspaceUri,
  normalizeWorkspaceKey as normalizeCanonicalWorkspaceKey,
  parseSshWorkspaceUri,
} from '../../../../../electron/ipc/workspace-uri'
import { DEFAULT_CLOUD_API_BASE, DEFAULT_LOCAL_API_BASE } from '@/api/request'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useEcosystemStore } from '@/stores/ecosystem'
import { usePluginsStore } from '@/stores/plugins'
import { useSshStore } from '@/stores/ssh'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

const props = defineProps<{
  width?: number
}>()

const authStore = useAuthStore()
const appearanceStore = useAppearanceStore()
const agentStore = useAgentTaskStore()
const ecosystemStore = useEcosystemStore()
const pluginsStore = usePluginsStore()
const sshStore = useSshStore()
const workspaceStore = useWorkspaceStore()
const layoutStore = useWorkbenchLayoutStore()

const DEFAULT_PROJECT_SESSION_LIMIT = 8
const collapsedGroups = reactive<Record<string, boolean>>({})
const expandedGroups = reactive<Record<string, boolean>>({})
const standaloneExpanded = ref(false)

const panelStyle = computed(() => {
  if (layoutStore.leftHubCollapsed) return { width: '48px' }
  if (props.width) return { width: `${props.width}px` }
  return undefined
})

const accountInitial = computed(() => {
  const name = (authStore.user?.username || 'ERJ').trim()
  return name.charAt(0).toUpperCase() || 'E'
})

const isCloud = computed(() => authStore.apiBaseUrl === DEFAULT_CLOUD_API_BASE)
const isLocal = computed(() => authStore.apiBaseUrl === DEFAULT_LOCAL_API_BASE)

const formattedCredits = computed(() =>
  Number(authStore.credits.remaining || 0).toLocaleString('en-US'),
)

const compactCredits = computed(() => {
  const n = Number(authStore.credits.remaining || 0)
  if (n >= 1_000_000) return `${(Math.floor(n / 100_000) / 10).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 10_000) return `${(Math.floor(n / 100) / 10).toFixed(1).replace(/\.0$/, '')}K`
  return n.toLocaleString('en-US')
})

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

const normalizeWorkspaceKey = (raw: string): string =>
  normalizeCanonicalWorkspaceKey(raw, { caseInsensitiveLocal: true })

const resolveRemoteMeta = (workspaceRoot: string) => {
  if (!isSshWorkspaceUri(workspaceRoot)) return null
  try {
    const parsed = parseSshWorkspaceUri(workspaceRoot)
    if (!parsed) return null
    return {
      hostId: parsed.hostId,
      label: sshStore.getHostLabel(parsed.hostId),
      connected: sshStore.isHostConnected(parsed.hostId),
    }
  } catch {
    return null
  }
}

const isCurrentWorkspace = (workspaceRoot: string): boolean => {
  const current = workspaceStore.primaryProjectRoot || workspaceStore.workspaceRoot
  return (
    Boolean(current) &&
    normalizeWorkspaceKey(workspaceRoot) === normalizeWorkspaceKey(current)
  )
}

const displayProjectGroups = computed(() => {
  const seen = new Set<string>()
  const groups = agentStore.groupedSessionsByProject.map((group) => {
    seen.add(normalizeWorkspaceKey(group.workspaceRoot))
    // 已置顶会话固定展示在顶部「已置顶」分区，避免跨区重复与双重高亮
    return {
      ...group,
      remote: resolveRemoteMeta(group.workspaceRoot),
      sessions: group.sessions.filter((item) => !item.pinned),
    }
  })
  for (const ws of workspaceStore.knownWorkspaces) {
    const key = normalizeWorkspaceKey(ws.rootPath)
    if (seen.has(key)) continue
    seen.add(key)
    groups.push({
      projectName: ws.name,
      workspaceRoot: ws.rootPath,
      remote: resolveRemoteMeta(ws.rootPath),
      sessions: [],
    })
  }
  return groups
})

const visibleStandaloneSessions = computed<LocalSessionSummary[]>(() => {
  if (standaloneExpanded.value) return agentStore.standaloneSessions
  return agentStore.standaloneSessions.slice(0, DEFAULT_PROJECT_SESSION_LIMIT)
})

const getVisibleProjectSessions = (group: {
  workspaceRoot: string
  sessions: LocalSessionSummary[]
}): LocalSessionSummary[] => {
  if (expandedGroups[group.workspaceRoot]) return group.sessions
  return group.sessions.slice(0, DEFAULT_PROJECT_SESSION_LIMIT)
}

const toggleExpandAll = (workspaceRoot: string) => {
  expandedGroups[workspaceRoot] = !expandedGroups[workspaceRoot]
}

const handleTogglePin = async (item: LocalSessionSummary) => {
  try {
    await agentStore.togglePinSession(item)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '更新置顶状态失败')
  }
}

const handleDeleteSession = async (item: LocalSessionSummary) => {
  try {
    await agentStore.deleteSession(item.id, item.workspaceRoot)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '删除会话失败')
  }
}

const handleProjectHeadClick = async (workspaceRoot: string, hasSessions: boolean) => {
  if (hasSessions) {
    toggleGroup(workspaceRoot)
  }
  if (agentStore.messages.length === 0) {
    agentStore.setActiveSessionStandalone(false)
  }
  if (!isCurrentWorkspace(workspaceRoot)) {
    const remote = resolveRemoteMeta(workspaceRoot)
    if (remote && !remote.connected) {
      workspaceStore.setPendingRemoteWorkspace(workspaceRoot)
      await agentStore.refreshSessions().catch(() => undefined)
      return
    }
    try {
      await workspaceStore.switchWorkspaceProject(workspaceRoot)
      await agentStore.refreshSessions()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切换项目工作区失败')
    }
  }
}

const handleNewTask = () => {
  agentStore.createNewSession()
  layoutStore.switchToOverview()
}

const handleNewStandaloneTask = () => {
  agentStore.createNewSession({ standalone: true })
  layoutStore.switchToOverview()
}

const sessionBadgeTitle = (sessionId: string): string => {
  const st = agentStore.getSessionBadgeStatus(sessionId)
  if (st === 'awaiting_approval') return '等待工具授权审批'
  if (st === 'running') return '后台任务运行中'
  if (st === 'unread') return '后台任务已完成'
  return ''
}

const handleSelectSession = async (item: LocalSessionSummary) => {
  try {
    await agentStore.selectSession(item.id, item.workspaceRoot)
    if (layoutStore.viewMode === 'plugins') {
      layoutStore.switchToOverview()
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '加载任务会话失败')
  }
}

const handleOpenSshModal = () => {
  layoutStore.openSshModal({ tab: 'browse' })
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
  ecosystemStore.resetPreviewEcosystem()
  authStore.exitUiPreview()
}
</script>

<style scoped>
.project-hub {
  width: 236px;
  min-width: 200px;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--erj-bg-chrome);
  border-right: 1px solid var(--erj-border-subtle);
  flex-shrink: 0;
  transition: width 0.15s var(--erj-ease-fast);
  overflow: hidden;
}

.project-hub.is-collapsed {
  min-width: 48px;
}

.hub-new-wrap {
  padding: 10px 10px 6px;
  flex-shrink: 0;
}

.new-session-btn {
  width: 100%;
  height: 32px;
  padding: 0 9px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-bg-elevated);
  box-shadow: var(--erj-shadow-subtle);
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 7px;
  cursor: pointer;
  transition:
    background-color 0.11s var(--erj-ease-fast),
    border-color 0.11s var(--erj-ease-fast);
}

.new-session-label {
  flex: 1;
  text-align: left;
  white-space: nowrap;
}

.new-session-kbd {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.project-hub.is-collapsed .new-session-btn {
  padding: 0;
  justify-content: center;
}

.new-session-btn:hover:not(:disabled),
.new-session-btn.is-active {
  border-color: var(--erj-border-strong);
  background: var(--erj-bg-elevated);
}

.new-session-btn.is-active {
  font-weight: 600;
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
  gap: 12px;
}

.nav-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.nav-row {
  min-height: 30px;
  padding: 4px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  font-weight: 400;
  display: flex;
  align-items: center;
  gap: 8px;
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

.nav-row.is-active {
  background: var(--erj-bg-active);
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.nav-row.is-active .nav-icon {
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
  font-size: 11.5px;
  color: var(--erj-accent);
  font-weight: 600;
}

.eco-count {
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.rail-section {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.section-head {
  min-height: 24px;
  padding: 2px 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.section-title {
  font-family: var(--erj-font-body);
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  line-height: 1.4;
  color: var(--erj-ink-subtle);
}

.section-pin {
  color: var(--erj-ink-subtle);
}

.section-plus {
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.section-plus:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.project-group {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin-bottom: 2px;
}

.project-head {
  min-height: 30px;
  padding: 4px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 7px;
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
  padding-left: 12px;
}

.session-row {
  position: relative;
  min-height: 30px;
  padding: 4px 8px;
  border-radius: 6px;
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
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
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
  font-size: 12px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.wt-session-tag {
  padding: 0 4px;
  height: 15px;
  line-height: 13px;
  border-radius: 4px;
  border: 1px solid var(--erj-accent);
  color: var(--erj-accent);
  font-size: 9.5px;
  font-weight: 600;
  flex-shrink: 0;
}

.wt-session-tag.cleaned {
  border-color: var(--erj-border);
  color: var(--erj-ink-subtle);
}

.ssh-host-tag {
  max-width: 72px;
  padding: 0 5px;
  height: 16px;
  border-radius: 4px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
  font-size: 9.5px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ssh-host-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.ssh-host-dot.online {
  background: var(--erj-mint);
}

.session-live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.session-live-dot.st-running {
  background: var(--erj-accent);
  animation: hub-live-pulse 1.5s ease-in-out infinite;
}

.session-live-dot.st-awaiting_approval {
  background: var(--erj-amber);
  animation: hub-live-pulse 1.15s ease-in-out infinite;
}

.session-live-dot.st-unread {
  background: var(--erj-mint);
}

@keyframes hub-live-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.42;
    transform: scale(0.84);
  }
}

.session-row:hover .session-time {
  display: none;
}

.hover-acts {
  display: none;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}

.session-row:hover .hover-acts {
  display: inline-flex;
}

.hover-act {
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: none;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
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

.expand-more-btn {
  margin-top: 2px;
  padding: 4px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-subtle);
  font-family: var(--erj-font-body);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.13s ease, color 0.13s ease;
}

.expand-more-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.empty-sessions {
  padding: 8px 8px;
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  color: var(--erj-ink-subtle);
}

.hub-footer {
  height: 40px;
  padding: 0 10px;
  border-top: 1px solid var(--erj-border-subtle);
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
  min-height: 28px;
  padding: 2px 7px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  font-weight: 400;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
  flex-shrink: 0;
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
  min-width: 0;
  overflow: hidden;
}

.credits-ghost {
  height: 26px;
  padding: 0 7px 0 4px;
  border: 1px solid transparent;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.account-dot {
  width: 18px;
  height: 18px;
  border-radius: var(--erj-radius-pill);
  background: var(--erj-bg-well);
  border: 1px solid var(--erj-border-default);
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-display);
  font-size: 10px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.credits-ghost:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.ghost-icon {
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.ghost-icon:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}
</style>
