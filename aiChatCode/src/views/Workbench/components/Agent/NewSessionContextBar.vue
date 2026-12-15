<template>
  <div class="session-ctx-bar" role="toolbar" aria-label="新建会话环境、工作区与分支配置">
    <!-- 1. 运行环境与主机选择器（对齐 Antigravity 本机 / 远程 / SSH / 新增工作区浮层） -->
    <a-dropdown
      v-model:open="envMenuOpen"
      :trigger="['click']"
      placement="topLeft"
    >
      <button
        type="button"
        class="ctx-pill is-host"
        :class="{ 'is-open': envMenuOpen }"
        title="切换运行环境或新增本地工作区"
      >
        <Monitor :size="12.5" :stroke-width="1.6" class="pill-icon" />
        <span class="pill-label">本机</span>
        <ChevronDown :size="11" :stroke-width="1.6" class="pill-caret" />
      </button>

      <template #overlay>
        <div class="erj-ctx-panel is-env-panel" @click.stop>
          <button
            type="button"
            class="ctx-menu-item is-tall is-selected"
            @click="selectLocalEnvironment"
          >
            <Monitor :size="14" :stroke-width="1.55" class="item-icon" />
            <div class="item-body">
              <span class="item-title">本机</span>
              <span class="item-sub">在当前本机环境中运行</span>
            </div>
            <Check :size="13" :stroke-width="1.85" class="item-check" />
          </button>

          <button
            type="button"
            class="ctx-menu-item is-tall"
            @click="handleRemotePlaceholder"
          >
            <Cloud :size="14" :stroke-width="1.55" class="item-icon" />
            <div class="item-body">
              <span class="item-title">远程</span>
              <span class="item-sub">在云端沙箱环境中运行</span>
            </div>
            <span class="item-tag">即将开放</span>
          </button>

          <div class="ctx-menu-divider" />

          <button
            type="button"
            class="ctx-menu-item"
            @click="handleSshPlaceholder"
          >
            <Terminal :size="13.5" :stroke-width="1.55" class="item-icon" />
            <span class="item-title">SSH 远程主机</span>
            <ChevronRight :size="12.5" :stroke-width="1.6" class="item-trailing" />
          </button>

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

    <!-- 2. 当前项目工作区切换 / 新增工作区目录 -->
    <a-dropdown
      v-model:open="projectMenuOpen"
      :trigger="['click']"
      placement="topLeft"
      @open-change="onProjectMenuOpenChange"
    >
      <button
        type="button"
        class="ctx-pill is-project"
        :class="{ 'is-open': projectMenuOpen, 'is-empty': !workspaceStore.workspaceRoot }"
        :title="workspaceStore.workspaceRoot || '选择或新增本地工作区目录'"
      >
        <Folder :size="12.5" :stroke-width="1.55" class="pill-icon" />
        <span class="pill-label">
          {{ workspaceStore.workspaceRoot ? workspaceStore.workspaceName : '打开项目' }}
        </span>
        <ChevronDown :size="11" :stroke-width="1.6" class="pill-caret" />
      </button>

      <template #overlay>
        <div class="erj-ctx-panel is-project-panel" @click.stop>
          <div class="ctx-panel-head">工作区项目</div>

          <div v-if="workspaceStore.knownWorkspaces.length > 0" class="ctx-scroll-list">
            <button
              v-for="proj in workspaceStore.knownWorkspaces"
              :key="proj.rootPath"
              type="button"
              class="ctx-menu-item is-tall"
              :class="{ 'is-selected': isCurrentProject(proj.rootPath) }"
              @click="handleSelectProject(proj.rootPath)"
            >
              <Folder :size="13.5" :stroke-width="1.55" class="item-icon" />
              <div class="item-body">
                <span class="item-title">{{ proj.name }}</span>
                <span class="item-sub">{{ compactPath(proj.rootPath) }}</span>
              </div>
              <Check
                v-if="isCurrentProject(proj.rootPath)"
                :size="13"
                :stroke-width="1.85"
                class="item-check"
              />
            </button>
          </div>
          <div v-else class="ctx-empty-hint">尚未打开工作区目录</div>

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
        </div>
      </template>
    </a-dropdown>

    <!-- 3. 当前项目 Git 分支切换 / 新建分支 -->
    <template v-if="workspaceStore.workspaceRoot">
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
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { message } from 'ant-design-vue'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Folder,
  FolderPlus,
  GitBranch,
  Monitor,
  Plus,
  Terminal,
} from 'lucide-vue-next'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useWorkspaceStore } from '@/stores/workspace'

const workspaceStore = useWorkspaceStore()
const agentStore = useAgentTaskStore()

const envMenuOpen = ref(false)
const projectMenuOpen = ref(false)
const branchMenuOpen = ref(false)

const showManualPathInput = ref(false)
const manualWorkspacePath = ref('')
const manualPathInputRef = ref<HTMLInputElement | null>(null)

const branchQuery = ref('')
const branchBusy = ref(false)
const branchInputRef = ref<HTMLInputElement | null>(null)

const normalizeKey = (raw: string): string =>
  raw.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

const isCurrentProject = (rootPath: string): boolean =>
  normalizeKey(rootPath) === normalizeKey(workspaceStore.workspaceRoot)

const compactPath = (rootPath: string): string => {
  const norm = rootPath.replace(/\\/g, '/').replace(/\/+$/, '')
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

const selectLocalEnvironment = () => {
  envMenuOpen.value = false
}

const handleRemotePlaceholder = () => {
  envMenuOpen.value = false
  message.info('远程云端沙箱环境即将开放，当前使用本机工作区运行')
}

const handleSshPlaceholder = () => {
  envMenuOpen.value = false
  message.info('SSH 远程主机连接即将开放')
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

const handleSelectProject = async (rootPath: string) => {
  projectMenuOpen.value = false
  if (isCurrentProject(rootPath)) return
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
</script>

<style scoped>
.session-ctx-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 5px 6px;
  min-height: 28px;
  flex-wrap: wrap;
}

.ctx-pill {
  min-height: 26px;
  padding: 3px 9px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  line-height: 1.35;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  max-width: 240px;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.ctx-pill:hover,
.ctx-pill.is-open {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ctx-pill.is-host {
  padding: 3px 10px;
  border-radius: 9999px;
  background: var(--erj-pill-active);
  border-color: var(--erj-border);
  color: var(--erj-ink-primary);
}

.ctx-pill.is-host:hover,
.ctx-pill.is-host.is-open {
  border-color: var(--erj-border-strong);
}

.ctx-pill.is-empty {
  color: var(--erj-ink-primary);
}

.ctx-pill.is-disabled {
  cursor: default;
  opacity: 0.58;
}

.ctx-pill.is-disabled:hover {
  background: transparent;
  color: var(--erj-ink-muted);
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
  padding: 6px;
  border-radius: 12px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  box-shadow: var(--erj-shadow-floating);
  font-family: var(--erj-font-body);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.erj-ctx-panel.is-project-panel {
  min-width: 256px;
  max-width: 310px;
}

.erj-ctx-panel.is-branch-panel {
  min-width: 236px;
  max-width: 288px;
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
</style>
