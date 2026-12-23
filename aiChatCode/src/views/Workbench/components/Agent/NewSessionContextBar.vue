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
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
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
import type { GitWorktreeInfo } from '../../../../../electron/ipc/protocol'
import {
  extractWorkspaceDisplayInfo,
  formatSshWorkspaceUri,
  isSshWorkspaceUri,
  normalizeWorkspaceKey,
  parseSshWorkspaceUri,
} from '../../../../../electron/ipc/workspace-uri'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useSshStore } from '@/stores/ssh'
import { type McpModalTab, useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

const workspaceStore = useWorkspaceStore()
const agentStore = useAgentTaskStore()
const cloudSyncStore = useCloudSyncStore()
const sshStore = useSshStore()
const layoutStore = useWorkbenchLayoutStore()

const envMenuOpen = ref(false)
const projectMenuOpen = ref(false)
const branchMenuOpen = ref(false)
const worktreeMenuOpen = ref(false)
const ctxBarRef = ref<HTMLElement | null>(null)
const ctxHasLeftOverflow = ref(false)
const ctxHasRightOverflow = ref(false)
const kbMenuOpen = ref(false)
let ctxBarResizeObserver: ResizeObserver | null = null

const syncCtxBarOverflow = () => {
  const el = ctxBarRef.value
  if (!el) return
  ctxHasLeftOverflow.value = el.scrollLeft > 2
  ctxHasRightOverflow.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
}

const scrollCtxBar = (delta: number) => {
  ctxBarRef.value?.scrollBy({ left: delta, behavior: 'smooth' })
}

const handleCtxBarWheel = (e: WheelEvent) => {
  const el = ctxBarRef.value
  if (!el || el.scrollWidth <= el.clientWidth || e.deltaY === 0) return
  el.scrollLeft += e.deltaY
  syncCtxBarOverflow()
  e.preventDefault()
}

watch(
  () => [
    workspaceStore.workspaceRoot,
    workspaceStore.gitSummary.isGitRepo,
    workspaceStore.gitSummary.branch,
    agentStore.isActiveSessionStandalone,
  ],
  () => {
    syncCtxBarOverflow()
  },
  { flush: 'post' },
)

onMounted(() => {
  syncCtxBarOverflow()
  requestAnimationFrame(syncCtxBarOverflow)
  if (ctxBarRef.value && typeof ResizeObserver !== 'undefined') {
    ctxBarResizeObserver = new ResizeObserver(syncCtxBarOverflow)
    ctxBarResizeObserver.observe(ctxBarRef.value)
  }
})

onBeforeUnmount(() => {
  ctxBarResizeObserver?.disconnect()
  ctxBarResizeObserver = null
})
const memoryMenuOpen = ref(false)

const wtBranchInput = ref('')
const wtCopyEnv = ref(false)
const worktreeBusy = ref(false)
const wtBranchInputRef = ref<HTMLInputElement | null>(null)

const showManualPathInput = ref(false)
const manualWorkspacePath = ref('')
const manualPathInputRef = ref<HTMLInputElement | null>(null)

const branchQuery = ref('')
const branchBusy = ref(false)
const branchInputRef = ref<HTMLInputElement | null>(null)

const normalizeKey = (raw: string): string =>
  normalizeWorkspaceKey(raw, { caseInsensitiveLocal: true })

const isRemotePath = (raw: string): boolean => isSshWorkspaceUri(raw)

const isStandalone = computed(() => agentStore.isActiveSessionStandalone)

const isRemoteContext = computed(
  () => workspaceStore.isRemoteWorkspace && !isStandalone.value,
)

const activeHostLabel = computed(
  () => sshStore.getHostLabel(workspaceStore.activeSshHostId) || 'SSH',
)

const activeHostConnected = computed(() =>
  sshStore.isHostConnected(workspaceStore.activeSshHostId),
)

const activeHostRecentUris = computed(() => {
  const hostId = workspaceStore.activeSshHostId
  if (!hostId) return []
  const host = sshStore.getHostById(hostId)
  const paths = [
    ...(workspaceStore.activeRemotePath ? [workspaceStore.activeRemotePath] : []),
    ...(host?.config.recentPaths ?? []),
  ]
  const seen = new Set<string>()
  const out: { uri: string; name: string; remotePath: string }[] = []
  for (const p of paths) {
    try {
      const uri = formatSshWorkspaceUri(hostId, p)
      const key = normalizeKey(uri)
      if (seen.has(key)) continue
      seen.add(key)
      const info = extractWorkspaceDisplayInfo(uri)
      out.push({ uri, name: info.name, remotePath: info.compactPath })
    } catch {
      // 跳过格式异常的历史路径
    }
  }
  return out
})

const isCurrentProject = (rootPath: string): boolean =>
  normalizeKey(rootPath) === normalizeKey(workspaceStore.workspaceRoot)

const compactPath = (rootPath: string): string => {
  const info = extractWorkspaceDisplayInfo(rootPath)
  const norm = info.isRemote && info.hostId
    ? `${sshStore.getHostLabel(info.hostId)}:${info.compactPath}`
    : info.compactPath
  return norm.length > 34 ? `...${norm.slice(-31)}` : norm
}

const trimmedBranchQuery = computed(() => branchQuery.value.trim())

const filteredBranches = computed(() => {
  const q = trimmedBranchQuery.value.toLowerCase()
  const list = workspaceStore.gitBranches
  if (!q) return list
  return list.filter((b) => b.toLowerCase().includes(q))
})

const canCreateBranch = computed(() => {
  const q = trimmedBranchQuery.value
  if (!q) return false
  return !workspaceStore.gitBranches.some((b) => b === q)
})

const selectLocalEnvironment = async () => {
  envMenuOpen.value = false
  if (!workspaceStore.isRemoteWorkspace) return
  const localRecent = workspaceStore.recentWorkspaces.find((dir) => !isSshWorkspaceUri(dir))
  if (localRecent) {
    try {
      await workspaceStore.switchWorkspaceProject(localRecent)
      await agentStore.refreshSessions()
      message.success(`已切换回本机工作区：${workspaceStore.workspaceName}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切换回本机工作区失败')
    }
    return
  }
  await handleAddWorkspace()
}

const openSshManager = (tab: 'browse' | 'config' | 'logs', create = false) => {
  envMenuOpen.value = false
  layoutStore.openSshModal({ tab, create })
}

const handlePickSshHost = (hostId: string) => {
  envMenuOpen.value = false
  layoutStore.openSshModal({ hostId, tab: 'browse' })
}

const handleBrowseRemoteDir = () => {
  projectMenuOpen.value = false
  layoutStore.openSshModal({ hostId: workspaceStore.activeSshHostId, tab: 'browse' })
}

const openManualWorkspaceInput = async () => {
  projectMenuOpen.value = true
  showManualPathInput.value = true
  manualWorkspacePath.value = ''
  await nextTick()
  manualPathInputRef.value?.focus()
}

const handleAddWorkspace = async () => {
  if (typeof window !== 'undefined' && window.erjCodeAPI) {
    projectMenuOpen.value = false
    try {
      const ok = await workspaceStore.pickAndOpenWorkspace()
      if (ok) {
        agentStore.setActiveSessionStandalone(false)
        await agentStore.refreshSessions()
        message.success(`已打开工作区：${workspaceStore.workspaceName}`)
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '打开本地目录失败')
    }
    return
  }
  await openManualWorkspaceInput()
}

const handleAddWorkspaceFromEnv = async () => {
  envMenuOpen.value = false
  await handleAddWorkspace()
}

const onProjectMenuOpenChange = (open: boolean) => {
  if (!open) {
    showManualPathInput.value = false
    manualWorkspacePath.value = ''
  }
}

const handleSelectStandalone = () => {
  projectMenuOpen.value = false
  agentStore.setActiveSessionStandalone(true)
}

const handleSelectProject = async (rootPath: string) => {
  projectMenuOpen.value = false
  const wasStandalone = isStandalone.value
  agentStore.setActiveSessionStandalone(false)
  if (!wasStandalone && isCurrentProject(rootPath)) return
  if (isCurrentProject(rootPath)) {
    message.success(`已关联项目：${workspaceStore.workspaceName}`)
    return
  }
  if (isSshWorkspaceUri(rootPath)) {
    const parsed = parseSshWorkspaceUri(rootPath)
    if (parsed && !sshStore.isHostConnected(parsed.hostId)) {
      workspaceStore.setPendingRemoteWorkspace(rootPath)
      await agentStore.refreshSessions().catch(() => undefined)
      return
    }
  }
  try {
    await workspaceStore.switchWorkspaceProject(rootPath)
    await agentStore.refreshSessions()
    message.success(`已切换项目：${workspaceStore.workspaceName}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换工作区项目失败')
  }
}

const submitManualWorkspace = async () => {
  const target = manualWorkspacePath.value.trim()
  if (!target) return
  try {
    await workspaceStore.switchWorkspaceProject(target)
    agentStore.setActiveSessionStandalone(false)
    await agentStore.refreshSessions()
    showManualPathInput.value = false
    manualWorkspacePath.value = ''
    projectMenuOpen.value = false
    message.success(`已新增并切换工作区：${workspaceStore.workspaceName}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '新增工作区失败')
  }
}

const onBranchMenuOpenChange = async (open: boolean) => {
  if (!open) {
    branchQuery.value = ''
    return
  }
  void workspaceStore.refreshGitBranches().catch(() => undefined)
  await nextTick()
  branchInputRef.value?.focus()
}

const handleCheckoutBranch = async (branch: string, create: boolean) => {
  if (branchBusy.value) return
  if (!create && branch === workspaceStore.gitSummary.branch) {
    branchMenuOpen.value = false
    return
  }
  branchBusy.value = true
  try {
    await workspaceStore.checkoutGitBranch(branch, create)
    branchMenuOpen.value = false
    branchQuery.value = ''
    message.success(create ? `已新建并切换至分支 ${branch}` : `已切换至分支 ${branch}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换 Git 分支失败')
  } finally {
    branchBusy.value = false
  }
}

const handleBranchEnter = () => {
  if (filteredBranches.value.length === 1) {
    void handleCheckoutBranch(filteredBranches.value[0], false)
  } else if (canCreateBranch.value) {
    void handleCheckoutBranch(trimmedBranchQuery.value, true)
  }
}

const linkedWorktrees = computed(() =>
  workspaceStore.gitWorktrees.filter((item) => !item.isMain),
)

const buildSuggestedWorktreeBranch = (): string => {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `wt/task-${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
}

const onWorktreeMenuOpenChange = async (open: boolean) => {
  if (!open) return
  void workspaceStore.refreshWorktrees().catch(() => undefined)
  if (!workspaceStore.gitSummary.isWorktree && !wtBranchInput.value.trim()) {
    wtBranchInput.value = buildSuggestedWorktreeBranch()
  }
  await nextTick()
  wtBranchInputRef.value?.focus()
  wtBranchInputRef.value?.select()
}

const handleCreateWorktree = async () => {
  const branch = wtBranchInput.value.trim()
  if (!branch || worktreeBusy.value) return
  worktreeBusy.value = true
  try {
    const binding = await agentStore.createWorktreeSession({
      branch,
      baseBranch: workspaceStore.gitSummary.branch || undefined,
      copyEnvFiles: wtCopyEnv.value,
    })
    worktreeMenuOpen.value = false
    wtBranchInput.value = ''
    message.success(`已创建并进入隔离 Worktree：${binding.branch}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '创建 Worktree 失败')
  } finally {
    worktreeBusy.value = false
  }
}

const handleSwitchExistingWorktree = async (wt: GitWorktreeInfo) => {
  if (wt.isCurrent || worktreeBusy.value) {
    worktreeMenuOpen.value = false
    return
  }
  worktreeBusy.value = true
  try {
    const parentRoot = workspaceStore.primaryProjectRoot || workspaceStore.workspaceRoot
    await workspaceStore.openWorkspace(wt.path, {
      recordRecent: false,
      parentRepoRoot: parentRoot,
    })
    agentStore.activeWorktree = {
      worktreePath: wt.path,
      parentWorkspaceRoot: parentRoot,
      branch: wt.branch,
      baseBranch: workspaceStore.gitBranches[0] || 'master',
      createdAt: Date.now(),
    }
    worktreeMenuOpen.value = false
    message.success(`已切换至隔离 Worktree：${wt.branch}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换 Worktree 失败')
  } finally {
    worktreeBusy.value = false
  }
}

const handleExitWorktree = async () => {
  if (worktreeBusy.value) return
  worktreeBusy.value = true
  try {
    await agentStore.exitWorktreeToMainRepo()
    worktreeMenuOpen.value = false
    message.success('已切换回主仓库工作区')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切回主仓库失败')
  } finally {
    worktreeBusy.value = false
  }
}

const onKbMenuOpenChange = (open: boolean) => {
  if (!open) return
  void cloudSyncStore.loadWorkspacePrefs().catch(() => undefined)
  void cloudSyncStore.loadKnowledgeBases().catch(() => undefined)
}

const onMemoryMenuOpenChange = (open: boolean) => {
  if (!open) return
  void cloudSyncStore.loadWorkspacePrefs().catch(() => undefined)
}

const handleToggleKb = async (kbId: string) => {
  try {
    await cloudSyncStore.toggleBoundKb(kbId)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换默认知识库失败')
  }
}

const toggleMemoryPref = async (
  key: 'memoryAutoRecall' | 'memoryAutoExtract',
) => {
  try {
    await cloudSyncStore.updateWorkspacePrefs({
      [key]: !cloudSyncStore.workspacePrefs[key],
    })
  } catch (err) {
    message.error(err instanceof Error ? err.message : '更新云端记忆策略失败')
  }
}

const handleExtractSessionNow = async () => {
  memoryMenuOpen.value = false
  try {
    const res = await cloudSyncStore.extractActiveSessionMemory(true)
    if (res.queued) {
      message.success('已提交脱敏记忆沉淀任务')
    } else {
      message.success(`已沉淀 ${res.extractedCount ?? 0} 条云端编码记忆`)
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '沉淀会话记忆失败')
  }
}

const openCloudModal = (tab: McpModalTab) => {
  kbMenuOpen.value = false
  memoryMenuOpen.value = false
  layoutStore.openMcpModal(tab)
}

watch(
  () => layoutStore.viewMode,
  (mode) => {
    if (mode !== 'plugins') return
    kbMenuOpen.value = false
    memoryMenuOpen.value = false
    envMenuOpen.value = false
    projectMenuOpen.value = false
    branchMenuOpen.value = false
    worktreeMenuOpen.value = false
  },
)
</script>

<style scoped>
.session-ctx-bar-wrap {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 32px;
  border-bottom: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
}

.session-ctx-bar {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 5px 8px;
  min-height: 32px;
  border-bottom: none;
  background: transparent;
  flex-wrap: nowrap;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.ctx-scroll-cue {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 4;
  width: 22px;
  height: 22px;
  border: 1px solid var(--erj-border-default);
  border-radius: 999px;
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-secondary);
  box-shadow: var(--erj-shadow-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.ctx-scroll-cue:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.ctx-scroll-cue.is-left {
  left: 4px;
}

.ctx-scroll-cue.is-right {
  right: 4px;
}

.session-ctx-bar::-webkit-scrollbar {
  display: none;
}

.session-ctx-bar.has-right-fade {
  -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 44px), transparent 100%);
  mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 44px), transparent 100%);
}

.session-ctx-bar.has-left-fade {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 28px, #000 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 28px, #000 100%);
}

.session-ctx-bar.has-left-fade.has-right-fade {
  -webkit-mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 28px,
    #000 calc(100% - 44px),
    transparent 100%
  );
  mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 28px,
    #000 calc(100% - 44px),
    transparent 100%
  );
}

.ctx-pill {
  height: 23px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  font-size: 11.5px;
  line-height: 1.3;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  max-width: 196px;
  flex-shrink: 0;
  transition:
    background-color 0.11s var(--erj-ease-fast),
    color 0.11s var(--erj-ease-fast),
    border-color 0.11s var(--erj-ease-fast);
}

.ctx-pill:hover,
.ctx-pill.is-open {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.ctx-pill.is-host {
  color: var(--erj-ink-primary);
}

.ctx-pill.is-standalone {
  color: var(--erj-ink-secondary);
}

.ctx-pill.is-disabled {
  cursor: default;
  opacity: 0.58;
}

.ctx-pill.is-disabled:hover {
  background: transparent;
  color: var(--erj-ink-muted);
}

.ctx-pill.is-active-wt {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.ctx-pill.is-active-cloud {
  color: var(--erj-ink-primary);
}

.ctx-active-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-accent);
  flex-shrink: 0;
}

.pill-icon {
  flex-shrink: 0;
  opacity: 0.85;
}

.pill-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pill-caret {
  flex-shrink: 0;
  opacity: 0.55;
}
</style>

<style>
.erj-ctx-panel {
  min-width: 228px;
  padding: 5px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-strong);
  box-shadow: var(--erj-shadow-popover);
  font-family: var(--erj-font-body);
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.erj-ctx-panel.is-cloud-panel {
  min-width: 252px;
  max-width: 312px;
}

.erj-ctx-panel.is-project-panel {
  min-width: 256px;
  max-width: 310px;
}

.erj-ctx-panel.is-branch-panel {
  min-width: 236px;
  max-width: 288px;
}

.erj-ctx-panel.is-worktree-panel {
  min-width: 268px;
  max-width: 316px;
}

.wt-create-form {
  padding: 4px 6px 6px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.wt-env-check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
  cursor: pointer;
}

.wt-create-submit {
  height: 28px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-accent);
  color: var(--erj-on-accent);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.wt-create-submit:hover:not(:disabled) {
  background: var(--erj-accent-hover);
}

.wt-create-submit:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.wt-current-info {
  margin: 2px 6px 4px;
  padding: 7px 8px;
  border-radius: 7px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-stage-bg);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.wt-info-branch {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-accent);
}

.wt-info-path {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.wt-subhead {
  margin-top: 4px;
  border-top: 1px solid var(--erj-border-hairline);
  padding-top: 6px;
}

.ctx-panel-head {
  padding: 3px 8px 4px;
  font-size: var(--erj-font-size-sm, 12.5px);
  font-weight: 500;
  color: var(--erj-ink-subtle);
}

.ctx-scroll-list {
  max-height: 192px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ctx-menu-item {
  width: 100%;
  border: none;
  border-radius: 8px;
  background: transparent;
  padding: 6px 8px;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  text-align: left;
  display: flex;
  align-items: center;
  gap: 9px;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.ctx-menu-item.is-tall {
  padding: 7px 9px;
}

.ctx-menu-item:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ctx-menu-item.is-selected {
  color: var(--erj-ink-primary);
}

.ctx-menu-item.is-action {
  color: var(--erj-ink-primary);
}

.ctx-menu-item:disabled {
  opacity: 0.55;
  cursor: wait;
}

.ctx-menu-item .item-icon {
  flex-shrink: 0;
  color: var(--erj-ink-muted);
}

.ctx-menu-item.is-action .item-icon {
  color: var(--erj-ink-secondary);
}

.ctx-menu-item.is-action:hover .item-icon {
  color: var(--erj-ink-primary);
}

.ctx-menu-item .item-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.ctx-menu-item .item-title {
  font-weight: 500;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ctx-menu-item .item-sub {
  font-size: var(--erj-font-size-sm, 12.5px);
  color: var(--erj-ink-subtle);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ctx-menu-item .item-check {
  margin-left: auto;
  flex-shrink: 0;
  color: var(--erj-ink-primary);
}

.ctx-menu-item .item-trailing {
  margin-left: auto;
  flex-shrink: 0;
  color: var(--erj-ink-subtle);
}

.ctx-menu-item .item-tag {
  margin-left: auto;
  flex-shrink: 0;
  font-size: 10.5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-subtle);
}

.ctx-menu-divider {
  height: 1px;
  margin: 4px 2px;
  background: var(--erj-border-hairline);
}

.ctx-empty-hint {
  padding: 8px 10px;
  font-size: var(--erj-font-size-sm, 12.5px);
  color: var(--erj-ink-subtle);
}

.ctx-search-wrap {
  padding: 2px 2px 4px;
}

.ctx-inline-form {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 2px;
}

.ctx-inline-input {
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size-sm, 12.5px);
  outline: none;
}

.ctx-inline-input:focus {
  border-color: var(--erj-accent);
}

.ctx-inline-confirm {
  height: 30px;
  padding: 0 10px;
  border: none;
  border-radius: 7px;
  background: var(--erj-accent);
  color: #ffffff;
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size-sm, 12.5px);
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
}

.ctx-inline-confirm:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.env-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--erj-ink-subtle);
}

.env-status-dot.online,
.env-status-dot.st-connected {
  background: var(--erj-mint);
}

.env-status-dot.st-connecting,
.env-status-dot.st-disconnected {
  background: var(--erj-amber);
}

.env-status-dot.st-error {
  background: var(--erj-coral);
}

.ctx-ssh-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-height: 180px;
  overflow-y: auto;
}
</style>
