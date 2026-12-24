<template>
  <div class="session-ctx-bar-wrap">
    <button
      v-if="ctxHasLeftOverflow"
      type="button"
      class="ctx-scroll-cue is-left"
      title="向左滚动上下文配置"
      aria-label="向左滚动上下文配置"
      @click="scrollCtxBar(-160)"
    >
      <ChevronLeft :size="12" :stroke-width="1.75" />
    </button>

    <div
      ref="ctxBarRef"
      :class="[
        'session-ctx-bar',
        {
          'has-left-fade': ctxHasLeftOverflow,
          'has-right-fade': ctxHasRightOverflow,
        },
      ]"
      role="toolbar"
      aria-label="新建会话环境、工作区与分支配置"
      @scroll="syncCtxBarOverflow"
      @wheel="handleCtxBarWheel"
    >
    <!-- 1. 运行环境与主机选择器（对齐 Antigravity 本机 / 远程 / SSH / 新增工作区浮层） -->
    <a-dropdown
      v-model:open="envMenuOpen"
      :trigger="['click']"
      placement="topLeft"
    >
      <button
        type="button"
        class="ctx-pill is-host"
        :class="{ 'is-open': envMenuOpen, 'is-remote-host': isRemoteContext }"
        title="切换运行环境、SSH 主机或新增本地工作区"
      >
        <Server v-if="isRemoteContext" :size="12.5" :stroke-width="1.6" class="pill-icon" />
        <Monitor v-else :size="12.5" :stroke-width="1.6" class="pill-icon" />
        <span
          v-if="isRemoteContext"
          :class="['env-status-dot', { online: activeHostConnected }]"
          aria-hidden="true"
        />
        <span class="pill-label">{{ isRemoteContext ? activeHostLabel : '本机' }}</span>
        <ChevronDown :size="11" :stroke-width="1.6" class="pill-caret" />
      </button>

      <template #overlay>
        <div class="erj-ctx-panel is-env-panel" @click.stop>
          <button
            type="button"
            class="ctx-menu-item is-tall"
            :class="{ 'is-selected': !isRemoteContext }"
            @click="selectLocalEnvironment"
          >
            <Monitor :size="14" :stroke-width="1.5" class="item-icon" />
            <div class="item-body">
              <span class="item-title">本机</span>
              <span class="item-sub">在当前本机环境中运行</span>
            </div>
            <Check
              v-if="!isRemoteContext"
              :size="13"
              :stroke-width="1.5"
              class="item-check"
            />
          </button>

          <div class="ctx-menu-divider" />

          <div class="ctx-panel-head">SSH 远程主机</div>

          <div v-if="sshStore.hosts.length > 0" class="ctx-ssh-list">
            <button
              v-for="host in sshStore.hosts.slice(0, 6)"
              :key="host.config.id"
              type="button"
              class="ctx-menu-item"
              :class="{
                'is-selected': isRemoteContext && workspaceStore.activeSshHostId === host.config.id,
              }"
              @click="handlePickSshHost(host.config.id)"
            >
              <span
                :class="['env-status-dot', `st-${host.status}`]"
                aria-hidden="true"
              />
              <span class="item-title">{{ host.config.label }}</span>
              <span class="item-tag mono-num">
                {{ host.status === 'connected' ? '已连接' : '连接' }}
              </span>
            </button>
          </div>

          <button
            type="button"
            class="ctx-menu-item"
            @click="openSshManager('browse')"
          >
            <Server :size="13.5" :stroke-width="1.55" class="item-icon" />
            <span class="item-title">管理 SSH 主机...</span>
          </button>

          <button
            type="button"
            class="ctx-menu-item"
            @click="openSshManager('config', true)"
          >
            <Plus :size="13.5" :stroke-width="1.55" class="item-icon" />
            <span class="item-title">新增 SSH 主机...</span>
          </button>

          <div class="ctx-menu-divider" />

          <button
            type="button"
            class="ctx-menu-item"
            @click="handleAddWorkspaceFromEnv"
          >
            <FolderPlus :size="13.5" :stroke-width="1.55" class="item-icon" />
            <span class="item-title">打开本地项目目录...</span>
          </button>
        </div>
      </template>
    </a-dropdown>

    <!-- 2. 当前项目工作区切换 / 不关联项目 / 新增工作区目录 -->
    <a-dropdown
      v-model:open="projectMenuOpen"
      :trigger="['click']"
      placement="topLeft"
      @open-change="onProjectMenuOpenChange"
    >
      <button
        type="button"
        class="ctx-pill is-project"
        :class="{
          'is-open': projectMenuOpen,
          'is-standalone': isStandalone,
        }"
        :title="
          isStandalone
            ? '当前不关联本地项目，可直接发起对话或切换关联本地项目'
            : workspaceStore.workspaceRoot || '选择或新增本地工作区目录'
        "
      >
        <Folder
          v-if="!isStandalone"
          :size="12.5"
          :stroke-width="1.55"
          class="pill-icon"
        />
        <span class="pill-label">
          {{ isStandalone ? '不关联项目' : workspaceStore.workspaceName }}
        </span>
        <ChevronDown :size="11" :stroke-width="1.6" class="pill-caret" />
      </button>

      <template #overlay>
        <div class="erj-ctx-panel is-project-panel" @click.stop>
          <button
            type="button"
            class="ctx-menu-item is-tall is-standalone-opt"
            :class="{ 'is-selected': isStandalone }"
            @click="handleSelectStandalone"
          >
            <MessageSquare :size="13.5" :stroke-width="1.55" class="item-icon" />
            <div class="item-body">
              <span class="item-title">不关联项目</span>
              <span class="item-sub">直接对话、视觉看图、调用全局技能与 MCP</span>
            </div>
            <Check
              v-if="isStandalone"
              :size="13"
              :stroke-width="1.85"
              class="item-check"
            />
          </button>

          <div class="ctx-menu-divider" />

          <template v-if="isRemoteContext">
            <div class="ctx-panel-head">远端目录 · {{ activeHostLabel }}</div>
            <div v-if="activeHostRecentUris.length > 0" class="ctx-scroll-list">
              <button
                v-for="item in activeHostRecentUris"
                :key="item.uri"
                type="button"
                class="ctx-menu-item is-tall"
                :class="{ 'is-selected': !isStandalone && isCurrentProject(item.uri) }"
                @click="handleSelectProject(item.uri)"
              >
                <Folder :size="13.5" :stroke-width="1.55" class="item-icon" />
                <div class="item-body">
                  <span class="item-title">{{ item.name }}</span>
                  <span class="item-sub mono-num">{{ compactPath(item.remotePath) }}</span>
                </div>
                <Check
                  v-if="!isStandalone && isCurrentProject(item.uri)"
                  :size="13"
                  :stroke-width="1.85"
                  class="item-check"
                />
              </button>
            </div>
            <div v-else class="ctx-empty-hint">暂无历史远端目录</div>

            <div class="ctx-menu-divider" />

            <button
              type="button"
              class="ctx-menu-item is-action"
              @click="handleBrowseRemoteDir"
            >
              <FolderPlus :size="13.5" :stroke-width="1.6" class="item-icon" />
              <span class="item-title">浏览远程目录...</span>
            </button>
          </template>

          <template v-else>
            <div class="ctx-panel-head">工作区项目</div>

            <div v-if="workspaceStore.knownWorkspaces.length > 0" class="ctx-scroll-list">
              <button
                v-for="proj in workspaceStore.knownWorkspaces"
                :key="proj.rootPath"
                type="button"
                class="ctx-menu-item is-tall"
                :class="{ 'is-selected': !isStandalone && isCurrentProject(proj.rootPath) }"
                @click="handleSelectProject(proj.rootPath)"
              >
                <Server
                  v-if="isRemotePath(proj.rootPath)"
                  :size="13.5"
                  :stroke-width="1.55"
                  class="item-icon"
                />
                <Folder v-else :size="13.5" :stroke-width="1.55" class="item-icon" />
                <div class="item-body">
                  <span class="item-title">{{ proj.name }}</span>
                  <span class="item-sub">{{ compactPath(proj.rootPath) }}</span>
                </div>
                <Check
                  v-if="!isStandalone && isCurrentProject(proj.rootPath)"
                  :size="13"
                  :stroke-width="1.85"
                  class="item-check"
                />
              </button>
            </div>
            <div v-else class="ctx-empty-hint">尚未打开本地项目目录</div>

            <div class="ctx-menu-divider" />

            <div v-if="showManualPathInput" class="ctx-inline-form">
              <input
                ref="manualPathInputRef"
                v-model="manualWorkspacePath"
                type="text"
                class="ctx-inline-input mono-num"
                placeholder="输入项目路径，如 D:/projects/demo"
                @keydown.stop
                @keydown.enter.prevent="submitManualWorkspace"
              />
              <button
                type="button"
                class="ctx-inline-confirm"
                :disabled="!manualWorkspacePath.trim()"
                @click="submitManualWorkspace"
              >
                添加
              </button>
            </div>

            <button
              v-else
              type="button"
              class="ctx-menu-item is-action"
              @click="handleAddWorkspace"
            >
              <FolderPlus :size="13.5" :stroke-width="1.6" class="item-icon" />
              <span class="item-title">打开本地项目目录...</span>
            </button>
          </template>
        </div>
      </template>
    </a-dropdown>

    <!-- 3. 当前项目 Git 分支切换 / 新建分支（不关联项目时自动隐藏，对齐 Antigravity） -->
    <template v-if="!isStandalone && workspaceStore.workspaceRoot">
      <a-dropdown
        v-if="workspaceStore.gitSummary.isGitRepo"
        v-model:open="branchMenuOpen"
        :trigger="['click']"
        placement="topLeft"
        @open-change="onBranchMenuOpenChange"
      >
        <button
          type="button"
          class="ctx-pill is-branch"
          :class="{ 'is-open': branchMenuOpen }"
          title="切换或新建当前项目 Git 分支"
        >
          <GitBranch :size="12.5" :stroke-width="1.55" class="pill-icon" />
          <span class="pill-label mono-num">
            {{ workspaceStore.gitSummary.branch || 'HEAD' }}
          </span>
          <ChevronDown :size="11" :stroke-width="1.6" class="pill-caret" />
        </button>

        <template #overlay>
          <div class="erj-ctx-panel is-branch-panel" @click.stop>
            <div class="ctx-search-wrap">
              <input
                ref="branchInputRef"
                v-model="branchQuery"
                type="text"
                class="ctx-inline-input mono-num"
                placeholder="筛选或输入新分支名..."
                @keydown.stop
                @keydown.enter.prevent="handleBranchEnter"
              />
            </div>

            <button
              v-if="canCreateBranch"
              type="button"
              class="ctx-menu-item is-action"
              :disabled="branchBusy"
              @click="handleCheckoutBranch(trimmedBranchQuery, true)"
            >
              <Plus :size="13" :stroke-width="1.75" class="item-icon" />
              <span class="item-title mono-num">
                新建并切换至 "{{ trimmedBranchQuery }}"
              </span>
            </button>

            <div class="ctx-scroll-list">
              <button
                v-for="br in filteredBranches"
                :key="br"
                type="button"
                class="ctx-menu-item"
                :class="{ 'is-selected': br === workspaceStore.gitSummary.branch }"
                :disabled="branchBusy"
                @click="handleCheckoutBranch(br, false)"
              >
                <GitBranch :size="12.5" :stroke-width="1.55" class="item-icon" />
                <span class="item-title mono-num">{{ br }}</span>
                <Check
                  v-if="br === workspaceStore.gitSummary.branch"
                  :size="13"
                  :stroke-width="1.85"
                  class="item-check"
                />
              </button>
              <div v-if="filteredBranches.length === 0 && !canCreateBranch" class="ctx-empty-hint">
                未找到匹配分支
              </div>
            </div>
          </div>
        </template>
      </a-dropdown>

      <span
        v-else
        class="ctx-pill is-disabled"
        title="当前目录尚未初始化 Git 仓库"
      >
        <GitBranch :size="12" :stroke-width="1.5" class="pill-icon" />
        <span class="pill-label">非 Git 仓库</span>
      </span>

      <a-dropdown
        v-if="workspaceStore.gitSummary.isGitRepo && !workspaceStore.isPendingRemote"
        v-model:open="worktreeMenuOpen"
        :trigger="['click']"
        placement="topLeft"
        @open-change="onWorktreeMenuOpenChange"
      >
        <button
          type="button"
          class="ctx-pill is-worktree-pill"
          :class="{
            'is-open': worktreeMenuOpen,
            'is-active-wt': workspaceStore.gitSummary.isWorktree,
          }"
          :title="
            workspaceStore.gitSummary.isWorktree
              ? `当前位于隔离 Worktree：${workspaceStore.workspaceRoot}`
              : '创建或切换至独立 Git Worktree 隔离目录'
          "
        >
          <FolderGit2 :size="12.5" :stroke-width="1.6" class="pill-icon" />
          <span v-if="workspaceStore.gitSummary.isWorktree" class="ctx-active-dot" aria-hidden="true" />
          <span class="pill-label mono-num">
            {{
              workspaceStore.gitSummary.isWorktree
                ? `WT · ${workspaceStore.gitSummary.branch}`
                : 'Worktree 隔离'
            }}
          </span>
          <ChevronDown :size="11" :stroke-width="1.6" class="pill-caret" />
        </button>

        <template #overlay>
          <div class="erj-ctx-panel is-worktree-panel" @click.stop>
            <div class="ctx-panel-head">Git Worktree 隔离会话</div>

            <template v-if="workspaceStore.gitSummary.isWorktree">
              <div class="wt-current-info">
                <span class="wt-info-branch mono-num">{{ workspaceStore.gitSummary.branch }}</span>
                <span class="wt-info-path mono-num" :title="workspaceStore.workspaceRoot">
                  {{ compactPath(workspaceStore.workspaceRoot) }}
                </span>
              </div>
              <button
                type="button"
                class="ctx-menu-item is-action"
                :disabled="worktreeBusy"
                @click="handleExitWorktree"
              >
                <Folder :size="13" :stroke-width="1.6" class="item-icon" />
                <span class="item-title">切换回主仓库工作区</span>
              </button>
            </template>

            <template v-else>
              <div class="wt-create-form">
                <input
                  ref="wtBranchInputRef"
                  v-model="wtBranchInput"
                  type="text"
                  class="ctx-inline-input mono-num"
                  placeholder="新隔离分支名，例如 wt/feat-git"
                  @keydown.stop
                  @keydown.enter.prevent="handleCreateWorktree"
                />
                <label class="wt-env-check">
                  <input v-model="wtCopyEnv" type="checkbox" />
                  <span>复制主仓根目录 .env* 配置</span>
                </label>
                <button
                  type="button"
                  class="wt-create-submit"
                  :disabled="worktreeBusy || !wtBranchInput.trim()"
                  @click="handleCreateWorktree"
                >
                  {{ worktreeBusy ? '创建中...' : '创建并进入隔离 Worktree' }}
                </button>
              </div>
            </template>

            <template v-if="linkedWorktrees.length > 0">
              <div class="ctx-panel-head wt-subhead">已有隔离 Worktree</div>
              <div class="ctx-scroll-list">
                <button
                  v-for="wt in linkedWorktrees"
                  :key="wt.path"
                  type="button"
                  class="ctx-menu-item"
                  :class="{ 'is-selected': wt.isCurrent }"
                  :disabled="worktreeBusy"
                  @click="handleSwitchExistingWorktree(wt)"
                >
                  <FolderGit2 :size="12.5" :stroke-width="1.55" class="item-icon" />
                  <span class="item-title mono-num">{{ wt.branch }}</span>
                  <Check v-if="wt.isCurrent" :size="13" :stroke-width="1.85" class="item-check" />
                </button>
              </div>
            </template>
          </div>
        </template>
      </a-dropdown>
    </template>

    <!-- 5. 云端知识库快速挂载与状态胶囊 -->
    <a-dropdown
      v-model:open="kbMenuOpen"
      :trigger="['click']"
      placement="topLeft"
      destroy-popup-on-hide
      @open-change="onKbMenuOpenChange"
    >
      <button
        type="button"
        class="ctx-pill is-cloud-kb"
        :class="{
          'is-open': kbMenuOpen,
          'is-active-cloud': cloudSyncStore.boundKbIds.length > 0,
        }"
        title="配置当前作用域默认检索的云端知识库"
      >
        <Database :size="12.5" :stroke-width="1.55" class="pill-icon" />
        <span v-if="cloudSyncStore.boundKbIds.length > 0" class="ctx-active-dot" aria-hidden="true" />
        <span class="pill-label">
          {{
            cloudSyncStore.boundKbIds.length > 0
              ? `知识库 · ${cloudSyncStore.boundKbIds.length}`
              : '知识库'
          }}
        </span>
        <ChevronDown :size="11" :stroke-width="1.6" class="pill-caret" />
      </button>

      <template #overlay>
        <div class="erj-ctx-panel is-cloud-panel" @click.stop>
          <div class="ctx-panel-head">默认挂载云端知识库</div>

          <div v-if="cloudSyncStore.knowledgeBases.length === 0" class="ctx-empty-hint">
            {{
              cloudSyncStore.loadingKnowledgeBases
                ? '正在同步云端目录...'
                : '暂无可用知识库（可在「知识库挂载」面板同步）'
            }}
          </div>

          <div v-else class="ctx-scroll-list">
            <button
              v-for="kb in cloudSyncStore.knowledgeBases.slice(0, 8)"
              :key="kb.id"
              type="button"
              class="ctx-menu-item"
              :class="{ 'is-selected': cloudSyncStore.boundKbIds.includes(kb.id) }"
              @click="handleToggleKb(kb.id)"
            >
              <Database :size="12.5" :stroke-width="1.55" class="item-icon" />
              <span class="item-title">{{ kb.name }}</span>
              <Check
                v-if="cloudSyncStore.boundKbIds.includes(kb.id)"
                :size="13"
                :stroke-width="1.85"
                class="item-check"
              />
            </button>
          </div>

          <div class="ctx-menu-divider" />

          <button type="button" class="ctx-menu-item is-action" @click="openCloudModal('cloud-kb')">
            <Database :size="13" :stroke-width="1.6" class="item-icon" />
            <span class="item-title">管理知识库与 RAG 测试...</span>
          </button>
        </div>
      </template>
    </a-dropdown>

    <!-- 6. 跨会话长期记忆开关与一键沉淀胶囊 -->
    <a-dropdown
      v-model:open="memoryMenuOpen"
      :trigger="['click']"
      placement="topLeft"
      destroy-popup-on-hide
      @open-change="onMemoryMenuOpenChange"
    >
      <button
        type="button"
        class="ctx-pill is-cloud-memory"
        :class="{
          'is-open': memoryMenuOpen,
          'is-active-cloud': cloudSyncStore.workspacePrefs.memoryAutoRecall,
        }"
        title="配置云端跨会话记忆召回与脱敏提炼策略"
      >
        <Brain :size="12.5" :stroke-width="1.5" class="pill-icon" />
        <span v-if="cloudSyncStore.workspacePrefs.memoryAutoRecall" class="ctx-active-dot" aria-hidden="true" />
        <span class="pill-label">
          {{
            cloudSyncStore.workspacePrefs.memoryAutoRecall ? '记忆 · 自动' : '记忆 · 关闭'
          }}
        </span>
        <ChevronDown :size="11" :stroke-width="1.5" class="pill-caret" />
      </button>

      <template #overlay>
        <div class="erj-ctx-panel is-cloud-panel" @click.stop>
          <div class="ctx-panel-head">跨会话编码记忆策略</div>

          <button
            type="button"
            class="ctx-menu-item"
            :class="{ 'is-selected': cloudSyncStore.workspacePrefs.memoryAutoRecall }"
            @click="toggleMemoryPref('memoryAutoRecall')"
          >
            <Brain :size="12.5" :stroke-width="1.5" class="item-icon" />
            <span class="item-title">首轮自动召回历史编码记忆</span>
            <Check
              v-if="cloudSyncStore.workspacePrefs.memoryAutoRecall"
              :size="13"
              :stroke-width="1.5"
              class="item-check"
            />
          </button>

          <button
            type="button"
            class="ctx-menu-item"
            :class="{ 'is-selected': cloudSyncStore.workspacePrefs.memoryAutoExtract }"
            @click="toggleMemoryPref('memoryAutoExtract')"
          >
            <Cloud :size="12.5" :stroke-width="1.5" class="item-icon" />
            <span class="item-title">空闲 180s 自动脱敏沉淀记忆</span>
            <Check
              v-if="cloudSyncStore.workspacePrefs.memoryAutoExtract"
              :size="13"
              :stroke-width="1.5"
              class="item-check"
            />
          </button>

          <div class="ctx-menu-divider" />

          <button
            v-if="agentStore.activeSessionId"
            type="button"
            class="ctx-menu-item"
            :disabled="cloudSyncStore.extractingSession"
            @click="handleExtractSessionNow"
          >
            <Bookmark :size="13" :stroke-width="1.5" class="item-icon" />
            <span class="item-title">
              {{ cloudSyncStore.extractingSession ? '正在沉淀当前会话...' : '立即沉淀当前会话记忆' }}
            </span>
          </button>

          <button
            type="button"
            class="ctx-menu-item is-action"
            @click="openCloudModal('cloud-memory')"
          >
            <Brain :size="13" :stroke-width="1.5" class="item-icon" />
            <span class="item-title">管理记忆档案与作用域条目...</span>
          </button>
        </div>
      </template>
    </a-dropdown>
    </div>

    <button
      v-if="ctxHasRightOverflow"
      type="button"
      class="ctx-scroll-cue is-right"
      title="向右查看更多上下文配置"
      aria-label="向右查看更多上下文配置"
      @click="scrollCtxBar(160)"
    >
      <ChevronRight :size="12" :stroke-width="1.75" />
    </button>
  </div>
</template>

<script setup lang="ts">
import {
  Bookmark,
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Database,
  Folder,
  FolderGit2,
  FolderPlus,
  GitBranch,
  MessageSquare,
  Monitor,
  Plus,
  Server,
} from 'lucide-vue-next'
import { useNewSessionContextBar } from './NewSessionContextBar'

const {
  workspaceStore,
  agentStore,
  cloudSyncStore,
  sshStore,
  envMenuOpen,
  projectMenuOpen,
  branchMenuOpen,
  worktreeMenuOpen,
  kbMenuOpen,
  memoryMenuOpen,
  ctxBarRef,
  ctxHasLeftOverflow,
  ctxHasRightOverflow,
  wtBranchInput,
  wtCopyEnv,
  worktreeBusy,
  wtBranchInputRef,
  showManualPathInput,
  manualWorkspacePath,
  manualPathInputRef,
  branchQuery,
  branchBusy,
  branchInputRef,
  isStandalone,
  isRemoteContext,
  activeHostLabel,
  activeHostConnected,
  activeHostRecentUris,
  trimmedBranchQuery,
  filteredBranches,
  canCreateBranch,
  linkedWorktrees,
  syncCtxBarOverflow,
  scrollCtxBar,
  handleCtxBarWheel,
  isRemotePath,
  isCurrentProject,
  compactPath,
  selectLocalEnvironment,
  openSshManager,
  handlePickSshHost,
  handleBrowseRemoteDir,
  handleAddWorkspace,
  handleAddWorkspaceFromEnv,
  onProjectMenuOpenChange,
  handleSelectStandalone,
  handleSelectProject,
  submitManualWorkspace,
  onBranchMenuOpenChange,
  handleCheckoutBranch,
  handleBranchEnter,
  onWorktreeMenuOpenChange,
  handleCreateWorktree,
  handleSwitchExistingWorktree,
  handleExitWorktree,
  onKbMenuOpenChange,
  onMemoryMenuOpenChange,
  handleToggleKb,
  toggleMemoryPref,
  handleExtractSessionNow,
  openCloudModal,
} = useNewSessionContextBar()
</script>

<style scoped lang="scss" src="./NewSessionContextBar.scss"></style>
<style lang="scss" src="./NewSessionContextBar.global.scss"></style>
