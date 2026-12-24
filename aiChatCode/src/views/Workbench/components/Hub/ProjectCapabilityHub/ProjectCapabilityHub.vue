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

    <div class="hub-scroll" @scroll="hideProjectPlusTooltip">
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
                {
                  active: agentStore.messages.length > 0 && item.id === agentStore.activeSessionId,
                  'is-unread': Boolean(item.unread),
                  'is-menu-target': contextMenu.open && contextMenu.session?.id === item.id,
                },
              ]"
              @click="handleSessionRowClick(item)"
              @contextmenu.prevent="openSessionMenu($event, item)"
            >
              <span
                v-if="agentStore.getSessionBadgeStatus(item.id) !== 'idle'"
                :class="['session-live-dot', `st-${agentStore.getSessionBadgeStatus(item.id)}`]"
                :title="sessionBadgeTitle(item.id)"
              />
              <span
                v-else-if="item.unread"
                class="session-unread-dot"
                title="未读会话"
              />
              <input
                v-if="renamingSessionId === item.id"
                ref="renameInputRef"
                v-model="renamingTitle"
                type="text"
                class="session-rename-input"
                maxlength="120"
                @click.stop
                @keydown.enter.prevent="commitRename(item)"
                @keydown.escape.prevent="cancelRename"
                @blur="commitRename(item)"
              />
              <span v-else class="session-title" :title="item.title">{{ item.title }}</span>
              <span
                v-if="item.worktree && renamingSessionId !== item.id"
                :class="['wt-session-tag', 'mono-num', { cleaned: Boolean(item.worktree.cleanedAt) }]"
                :title="`隔离分支 ${item.worktree.branch} (${item.worktree.worktreePath})`"
              >
                {{ item.worktree.cleanedAt ? '已合并' : 'WT' }}
              </span>
              <span v-if="renamingSessionId !== item.id" class="session-time mono-num">
                {{ formatAge(item.updatedAt) }}
              </span>
              <div v-if="renamingSessionId !== item.id" class="hover-acts">
                <button
                  type="button"
                  class="hover-act"
                  title="归档会话 (Ctrl+Alt+A)"
                  @click.stop="handleArchiveToggle(item)"
                >
                  <Archive :size="13.5" :stroke-width="1.65" />
                </button>
                <button
                  type="button"
                  class="hover-act"
                  title="更多操作"
                  @click.stop="openSessionMenuFromButton($event, item)"
                >
                  <MoreHorizontal :size="13.5" :stroke-width="1.65" />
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
            <div
              :class="[
                'project-head',
                {
                  'is-menu-target':
                    projectMenu.open &&
                    projectMenu.project?.workspaceRoot === group.workspaceRoot,
                },
              ]"
              @contextmenu.prevent="openProjectMenu($event, group)"
            >
              <button
                type="button"
                class="project-head-main"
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
                <Pin
                  v-if="group.pinned"
                  :size="11.5"
                  :stroke-width="1.65"
                  class="project-pin-icon"
                  title="已置顶项目"
                />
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
              <div class="project-hover-acts">
                <button
                  type="button"
                  :class="[
                    'project-act-btn is-project-menu',
                    {
                      'is-open':
                        projectMenu.open &&
                        projectMenu.project?.workspaceRoot === group.workspaceRoot,
                    },
                  ]"
                  aria-label="更多项目操作"
                  aria-haspopup="menu"
                  @click.stop="openProjectMenuFromButton($event, group)"
                >
                  <MoreVertical :size="13.5" :stroke-width="1.7" />
                </button>
                <button
                  type="button"
                  class="project-act-btn is-project-new"
                  aria-label="在项目中新建会话"
                  @click.stop="handleNewSessionInProject(group)"
                  @mouseenter="showProjectPlusTooltip($event)"
                  @mouseleave="hideProjectPlusTooltip"
                  @focus="showProjectPlusTooltip($event)"
                  @blur="hideProjectPlusTooltip"
                >
                  <Plus :size="14" :stroke-width="1.7" />
                </button>
              </div>
            </div>

            <div
              v-if="group.sessions.length > 0 && !collapsedGroups[group.workspaceRoot]"
              class="session-list nested"
            >
              <div
                v-for="item in getVisibleProjectSessions(group)"
                :key="`proj-${item.id}`"
                :class="[
                  'session-row',
                  {
                    active: agentStore.messages.length > 0 && item.id === agentStore.activeSessionId,
                    'is-unread': Boolean(item.unread),
                    'is-menu-target': contextMenu.open && contextMenu.session?.id === item.id,
                  },
                ]"
                @click="handleSessionRowClick(item)"
                @contextmenu.prevent="openSessionMenu($event, item)"
              >
                <span
                  v-if="agentStore.getSessionBadgeStatus(item.id) !== 'idle'"
                  :class="['session-live-dot', `st-${agentStore.getSessionBadgeStatus(item.id)}`]"
                  :title="sessionBadgeTitle(item.id)"
                />
                <span
                  v-else-if="item.unread"
                  class="session-unread-dot"
                  title="未读会话"
                />
                <input
                  v-if="renamingSessionId === item.id"
                  ref="renameInputRef"
                  v-model="renamingTitle"
                  type="text"
                  class="session-rename-input"
                  maxlength="120"
                  @click.stop
                  @keydown.enter.prevent="commitRename(item)"
                  @keydown.escape.prevent="cancelRename"
                  @blur="commitRename(item)"
                />
                <span v-else class="session-title" :title="item.title">{{ item.title }}</span>
                <span
                  v-if="item.worktree && renamingSessionId !== item.id"
                  :class="['wt-session-tag', 'mono-num', { cleaned: Boolean(item.worktree.cleanedAt) }]"
                  :title="`隔离分支 ${item.worktree.branch} (${item.worktree.worktreePath})`"
                >
                  {{ item.worktree.cleanedAt ? '已合并' : 'WT' }}
                </span>
                <span v-if="renamingSessionId !== item.id" class="session-time mono-num">
                  {{ formatAge(item.updatedAt) }}
                </span>
                <div v-if="renamingSessionId !== item.id" class="hover-acts">
                  <button
                    type="button"
                    class="hover-act"
                    title="归档会话 (Ctrl+Alt+A)"
                    @click.stop="handleArchiveToggle(item)"
                  >
                    <Archive :size="13.5" :stroke-width="1.65" />
                  </button>
                  <button
                    type="button"
                    class="hover-act"
                    title="更多操作"
                    @click.stop="openSessionMenuFromButton($event, item)"
                  >
                    <MoreHorizontal :size="13.5" :stroke-width="1.65" />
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
                {
                  active: agentStore.messages.length > 0 && item.id === agentStore.activeSessionId,
                  'is-unread': Boolean(item.unread),
                  'is-menu-target': contextMenu.open && contextMenu.session?.id === item.id,
                },
              ]"
              @click="handleSessionRowClick(item)"
              @contextmenu.prevent="openSessionMenu($event, item)"
            >
              <span
                v-if="agentStore.getSessionBadgeStatus(item.id) !== 'idle'"
                :class="['session-live-dot', `st-${agentStore.getSessionBadgeStatus(item.id)}`]"
                :title="sessionBadgeTitle(item.id)"
              />
              <span
                v-else-if="item.unread"
                class="session-unread-dot"
                title="未读会话"
              />
              <input
                v-if="renamingSessionId === item.id"
                ref="renameInputRef"
                v-model="renamingTitle"
                type="text"
                class="session-rename-input"
                maxlength="120"
                @click.stop
                @keydown.enter.prevent="commitRename(item)"
                @keydown.escape.prevent="cancelRename"
                @blur="commitRename(item)"
              />
              <span v-else class="session-title" :title="item.title">{{ item.title }}</span>
              <span v-if="renamingSessionId !== item.id" class="session-time mono-num">
                {{ formatAge(item.updatedAt) }}
              </span>
              <div v-if="renamingSessionId !== item.id" class="hover-acts">
                <button
                  type="button"
                  class="hover-act"
                  title="归档会话 (Ctrl+Alt+A)"
                  @click.stop="handleArchiveToggle(item)"
                >
                  <Archive :size="13.5" :stroke-width="1.65" />
                </button>
                <button
                  type="button"
                  class="hover-act"
                  title="更多操作"
                  @click.stop="openSessionMenuFromButton($event, item)"
                >
                  <MoreHorizontal :size="13.5" :stroke-width="1.65" />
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

        <section v-if="agentStore.archivedSessions.length > 0" class="rail-section archived-section">
          <button
            type="button"
            class="section-head archive-toggle-head"
            @click="archivedSectionExpanded = !archivedSectionExpanded"
          >
            <span class="section-title">
              已归档 ({{ agentStore.archivedSessions.length }})
            </span>
            <ChevronRight
              :size="13"
              :stroke-width="1.6"
              :class="['archive-chevron', { rotated: archivedSectionExpanded }]"
            />
          </button>

          <div v-if="archivedSectionExpanded" class="session-list">
            <div
              v-for="item in agentStore.archivedSessions"
              :key="`arch-${item.id}`"
              :class="[
                'session-row',
                'is-archived',
                {
                  active: agentStore.messages.length > 0 && item.id === agentStore.activeSessionId,
                  'is-menu-target': contextMenu.open && contextMenu.session?.id === item.id,
                },
              ]"
              @click="handleSessionRowClick(item)"
              @contextmenu.prevent="openSessionMenu($event, item)"
            >
              <input
                v-if="renamingSessionId === item.id"
                ref="renameInputRef"
                v-model="renamingTitle"
                type="text"
                class="session-rename-input"
                maxlength="120"
                @click.stop
                @keydown.enter.prevent="commitRename(item)"
                @keydown.escape.prevent="cancelRename"
                @blur="commitRename(item)"
              />
              <span v-else class="session-title" :title="item.title">{{ item.title }}</span>
              <span v-if="renamingSessionId !== item.id" class="session-time mono-num">
                {{ formatAge(item.updatedAt) }}
              </span>
              <div v-if="renamingSessionId !== item.id" class="hover-acts">
                <button
                  type="button"
                  class="hover-act"
                  title="取消归档"
                  @click.stop="handleArchiveToggle(item)"
                >
                  <ArchiveRestore :size="13.5" :stroke-width="1.65" />
                </button>
                <button
                  type="button"
                  class="hover-act"
                  title="更多操作"
                  @click.stop="openSessionMenuFromButton($event, item)"
                >
                  <MoreHorizontal :size="13.5" :stroke-width="1.65" />
                </button>
              </div>
            </div>
          </div>
        </section>
      </template>
    </div>

    <SessionContextMenu
      :open="contextMenu.open"
      :x="contextMenu.x"
      :y="contextMenu.y"
      :session="contextMenu.session"
      :project-pinned="contextMenuProjectPinned"
      :can-fork-worktree="contextMenuCanForkWorktree"
      :trigger-el="contextMenu.triggerEl"
      @close="closeSessionMenu"
      @action="handleContextMenuAction"
    />

    <ProjectContextMenu
      :open="projectMenu.open"
      :x="projectMenu.x"
      :y="projectMenu.y"
      :project="projectMenu.project"
      :trigger-el="projectMenu.triggerEl"
      @close="closeProjectMenu"
      @action="handleProjectMenuAction"
    />

    <!-- 独立挂载至 body，防止被侧栏滚动容器裁切 -->
    <Teleport to="body">
      <Transition name="project-tooltip-fade">
        <div
          v-if="projectPlusTooltip.visible"
          class="project-float-tooltip"
          role="tooltip"
          :style="{ left: `${projectPlusTooltip.left}px`, top: `${projectPlusTooltip.top}px` }"
        >
          在项目中新建会话
        </div>
      </Transition>
    </Teleport>

    <ErjDialogShell
      :open="Boolean(pendingRemoveProject)"
      title="删除项目"
      width="min(420px, calc(100vw - 32px))"
      @close="pendingRemoveProject = null"
    >
      <p class="remove-proj-desc">
        确定将项目「{{ pendingRemoveProject?.projectName }}」从左侧项目栏移除吗？此操作仅从列表隐藏，不会删除本地磁盘源码或历史对话文件，后续重新打开该目录即可恢复。
      </p>
      <template #footer>
        <button type="button" class="remove-proj-btn" @click="pendingRemoveProject = null">
          取消
        </button>
        <button
          type="button"
          class="remove-proj-btn is-danger"
          @click="confirmRemoveProject"
        >
          确认移除
        </button>
      </template>
    </ErjDialogShell>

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
            type="button"
            class="erj-pop-item"
            role="menuitem"
            @click="telemetryStore.openPanel('credits')"
          >
            <span>积分换算与最近流水</span>
          </button>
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
import {
  Archive,
  ArchiveRestore,
  Blocks,
  ChevronRight,
  Folder,
  KeyRound,
  LogOut,
  MoreHorizontal,
  MoreVertical,
  Pin,
  Plus,
  Server,
  Settings,
} from 'lucide-vue-next'
import ErjDialogShell from '@/components/ErjDialogShell.vue'
import ErjPopover from '@/components/ErjPopover.vue'
import ProjectContextMenu from '../ProjectContextMenu.vue'
import SessionContextMenu from '../SessionContextMenu.vue'
import { useProjectCapabilityHub } from './ProjectCapabilityHub'

const props = defineProps<{
  width?: number
}>()

const {
  DEFAULT_PROJECT_SESSION_LIMIT,
  DEFAULT_CLOUD_API_BASE,
  DEFAULT_LOCAL_API_BASE,
  authStore,
  appearanceStore,
  agentStore,
  pluginsStore,
  telemetryStore,
  layoutStore,
  collapsedGroups,
  expandedGroups,
  standaloneExpanded,
  archivedSectionExpanded,
  renamingSessionId,
  renamingTitle,
  renameInputRef,
  contextMenu,
  projectMenu,
  pendingRemoveProject,
  projectPlusTooltip,
  panelStyle,
  accountInitial,
  isCloud,
  isLocal,
  formattedCredits,
  compactCredits,
  displayProjectGroups,
  contextMenuProjectPinned,
  contextMenuCanForkWorktree,
  visibleStandaloneSessions,
  formatAge,
  getVisibleProjectSessions,
  toggleExpandAll,
  handleArchiveToggle,
  openSessionMenu,
  openSessionMenuFromButton,
  closeSessionMenu,
  showProjectPlusTooltip,
  hideProjectPlusTooltip,
  openProjectMenu,
  openProjectMenuFromButton,
  closeProjectMenu,
  confirmRemoveProject,
  handleNewSessionInProject,
  handleProjectMenuAction,
  cancelRename,
  commitRename,
  handleSessionRowClick,
  handleContextMenuAction,
  handleProjectHeadClick,
  handleNewTask,
  handleNewStandaloneTask,
  sessionBadgeTitle,
  handleOpenSshModal,
  handlePickWorkspace,
  switchNode,
  handleExitPreview,
} = useProjectCapabilityHub(props)
</script>

<style scoped lang="scss" src="./ProjectCapabilityHub.scss"></style>
