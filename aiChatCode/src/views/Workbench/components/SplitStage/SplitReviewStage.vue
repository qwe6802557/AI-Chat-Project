<template>
  <section class="split-review-island">
    <!-- 行 1：极简多文件标签栏（去除冗余 Diff 胶囊） -->
    <header class="split-top-bar">
      <div class="split-tabs-scroll">
        <div
          v-for="tab in workspaceStore.openTabs"
          :key="tab.relativePath"
          :class="[
            'stage-tab',
            {
              active:
                layoutStore.splitCenterMode === 'editor' &&
                tab.relativePath === workspaceStore.activeTabPath,
            },
          ]"
          @click="selectEditorTab(tab.relativePath)"
        >
          <span :class="['ft-tag', 'mono-num', fileTypeBadge(tab.relativePath).cls]">
            {{ fileTypeBadge(tab.relativePath).label }}
          </span>
          <span class="tab-name">{{ tab.name }}</span>
          <span v-if="tab.isDirty" class="dirty-dot" title="存在未保存修改" />
          <button
            type="button"
            class="tab-close"
            title="关闭标签"
            @click.stop="workspaceStore.closeTab(tab.relativePath)"
          >
            <X :size="11" :stroke-width="1.6" />
          </button>
        </div>

        <button
          type="button"
          :class="['stage-tab terminal-tab', { active: layoutStore.splitCenterMode === 'terminal' }]"
          @click="layoutStore.splitCenterMode = 'terminal'"
        >
          <SquareTerminal :size="12" :stroke-width="1.55" />
          <span>终端</span>
        </button>
      </div>
    </header>

    <!-- 行 2：Antigravity 极简 Uncommitted + Commit 栏 -->
    <div class="git-delivery-bar">
      <div class="git-bar-left">
        <span class="git-summary-text mono-num">
          <span class="summary-label">未提交更改</span>
          <span class="add">+{{ diffStore.totalAdditions }}</span>
          <span class="del">-{{ diffStore.totalDeletions }}</span>
        </span>

        <button
          v-if="diffStore.changedFiles.length > 0"
          type="button"
          class="bar-icon-btn"
          title="回滚本轮 Checkpoint 快照改动"
          @click="handleRevertTurn"
        >
          <RotateCcw :size="12.5" :stroke-width="1.55" />
        </button>

        <button
          v-if="activeTab && activeDiff && layoutStore.splitCenterMode === 'editor'"
          type="button"
          class="bar-text-btn"
          @click="toggleActiveTabMode"
        >
          {{ activeTab.viewMode === 'diff' ? '源码' : 'Diff' }}
        </button>

        <button
          v-if="activeTab?.isDirty && layoutStore.splitCenterMode === 'editor'"
          type="button"
          class="bar-text-btn"
          @click="handleSave"
        >
          保存
        </button>
      </div>

      <div class="git-bar-right">
        <button
          type="button"
          class="commit-primary-btn"
          @click="toggleCommitDrawer"
        >
          提交
        </button>

        <button
          type="button"
          class="bar-icon-btn"
          :class="{ active: filterOpen }"
          title="过滤变更文件"
          @click="toggleFilterBox"
        >
          <Search :size="13" :stroke-width="1.55" />
        </button>

        <button
          type="button"
          class="bar-icon-btn"
          :title="rightColumnOpen ? '折叠右侧文件栏' : '展开右侧文件栏'"
          @click="rightColumnOpen = !rightColumnOpen"
        >
          <PanelRightClose v-if="rightColumnOpen" :size="13.5" :stroke-width="1.55" />
          <PanelRightOpen v-else :size="13.5" :stroke-width="1.55" />
        </button>
      </div>
    </div>

    <!-- 可展开的内联 Git Commit 输入栏（AI 拟稿低调内嵌于此） -->
    <div v-if="commitDrawerOpen" class="commit-composer-bar">
      <input
        v-model="commitMessageInput"
        type="text"
        class="commit-input mono-num"
        placeholder="输入 Conventional Commit 说明，例如 fix(code-gateway): 释放异常流预扣积分"
        @keydown.enter.prevent="handleCommitSubmit"
      />
      <button
        type="button"
        class="bar-text-btn"
        title="根据变更自动生成提交说明草稿"
        @click="handleGenerateCommitMsg"
      >
        AI 拟稿
      </button>
      <button
        type="button"
        class="commit-primary-btn"
        :disabled="committing || !commitMessageInput.trim()"
        @click="handleCommitSubmit"
      >
        {{ committing ? '提交中...' : '确认提交' }}
      </button>
      <button
        type="button"
        class="bar-text-btn"
        @click="commitDrawerOpen = false"
      >
        取消
      </button>
    </div>

    <!-- 主审阅区域：左侧代码/Diff | 右侧紧凑变更树 -->
    <div class="split-main-body">
      <div class="code-column">
        <div v-if="layoutStore.splitCenterMode === 'terminal'" class="full-terminal-host">
          <XtermTerminalPane />
        </div>

        <template v-else>
          <div v-if="activeTab?.diskConflict" class="conflict-banner">
            <span>Agent 已更新磁盘上的 {{ activeTab.relativePath }}，你当前存在未保存手改。</span>
            <div class="conflict-btns">
              <button
                type="button"
                class="conflict-btn primary"
                @click="workspaceStore.acceptDiskConflict(activeTab.relativePath)"
              >
                加载磁盘变更并查看 Diff
              </button>
              <button
                type="button"
                class="conflict-btn"
                @click="workspaceStore.dismissDiskConflict(activeTab.relativePath)"
              >
                保留当前手改
              </button>
            </div>
          </div>

          <div class="code-viewport">
            <template v-if="activeTab">
              <DiffReviewEditor
                v-if="activeTab.viewMode === 'diff' && activeDiff"
                :diff="activeDiff"
                :current-content="activeTab.content"
                :reveal-target="activeRevealTarget"
                @update:content="(val) => workspaceStore.updateTabContent(activeTab!.relativePath, val)"
                @accept-file="handleAcceptFile"
                @revert-file="handleRevertFile"
                @save="handleSave"
              />
              <CodeMirrorEditor
                v-else
                :model-value="activeTab.content"
                :file-path="activeTab.relativePath"
                :reveal-target="activeRevealTarget"
                @update:model-value="(val) => workspaceStore.updateTabContent(activeTab!.relativePath, val)"
                @save="handleSave"
              />
            </template>

            <div v-else class="code-empty">
              <Code2 :size="22" :stroke-width="1.4" class="empty-icon" />
              <div class="empty-title">分屏审查已就绪</div>
              <div class="empty-sub">在右侧列表点选变更文件即可检视 Diff 并微调代码。</div>
            </div>
          </div>

          <BottomDockPanel />

          <!-- 仅在存在真实命令校验记录时按需展示底部状态条，空闲时隐藏释放代码高度 -->
          <footer v-if="verification" class="verification-strip">
            <div class="strip-left mono-num">
              <span :class="['verify-dot', verificationStatusClass]" />
              <span class="verify-badge">{{ verificationBadgeText }}</span>
              <span class="verify-cmd" :title="verificationDetailText">
                {{ verificationDetailText }}
              </span>
            </div>
            <div class="strip-right">
              <button
                type="button"
                class="strip-btn"
                @click="terminalStore.toggleDock()"
              >
                {{ terminalStore.dockVisible ? '收起终端' : '展开终端' }}
              </button>
            </div>
          </footer>
        </template>
      </div>

      <!-- 最右侧紧凑 Git 变更索引 / 目录树栏（对齐 Antigravity 文件类型前标 + 右侧纯色 M/A） -->
      <aside v-if="rightColumnOpen" class="git-side-column">
        <div class="side-mode-tabs">
          <button
            type="button"
            :class="['side-tab', { active: layoutStore.splitRightTab === 'changes' }]"
            @click="layoutStore.splitRightTab = 'changes'"
          >
            更改
          </button>
          <button
            type="button"
            :class="['side-tab', { active: layoutStore.splitRightTab === 'files' }]"
            @click="layoutStore.splitRightTab = 'files'"
          >
            文件
          </button>
        </div>

        <template v-if="layoutStore.splitRightTab === 'changes'">
          <div v-if="filterOpen || fileFilter" class="side-filter-box">
            <Search :size="11.5" :stroke-width="1.55" class="filter-icon" />
            <input
              v-model="fileFilter"
              type="text"
              class="side-filter-input"
              placeholder="过滤文件..."
            />
          </div>

          <div class="changes-scroll">
            <div v-if="filteredStaged.length > 0" class="change-group">
              <div class="group-head">
                <span>已暂存更改</span>
                <span class="group-count mono-num">{{ filteredStaged.length }}</span>
              </div>
              <div
                v-for="relPath in filteredStaged"
                :key="`staged-${relPath}`"
                :class="['git-file-row', { active: workspaceStore.activeTabPath === relPath }]"
                :title="relPath"
                @click="openChangedPath(relPath)"
              >
                <span :class="['ft-tag', 'mono-num', fileTypeBadge(relPath).cls]">
                  {{ fileTypeBadge(relPath).label }}
                </span>
                <span class="file-label-wrap">
                  <span class="file-short">{{ shortName(relPath) }}</span>
                  <span v-if="parentDir(relPath)" class="file-dir">{{ parentDir(relPath) }}</span>
                </span>
                <button
                  type="button"
                  class="file-act-btn"
                  title="取消暂存"
                  @click.stop="handleStage([relPath], false)"
                >
                  <Minus :size="11" :stroke-width="1.7" />
                </button>
                <span :class="['git-letter', 'mono-num', `gl-${gitStatusOf(relPath)}`]">
                  {{ gitStatusOf(relPath) }}
                </span>
              </div>
            </div>

            <div class="change-group">
              <div class="group-head">
                <span>更改</span>
                <button
                  v-if="filteredUnstaged.length > 0"
                  type="button"
                  class="stage-all-btn"
                  title="全部暂存"
                  @click="handleStage(filteredUnstaged, true)"
                >
                  全部暂存
                </button>
              </div>
              <div
                v-for="relPath in filteredUnstaged"
                :key="`unstaged-${relPath}`"
                :class="['git-file-row', { active: workspaceStore.activeTabPath === relPath }]"
                :title="relPath"
                @click="openChangedPath(relPath)"
              >
                <span :class="['ft-tag', 'mono-num', fileTypeBadge(relPath).cls]">
                  {{ fileTypeBadge(relPath).label }}
                </span>
                <span class="file-label-wrap">
                  <span class="file-short">{{ shortName(relPath) }}</span>
                  <span v-if="parentDir(relPath)" class="file-dir">{{ parentDir(relPath) }}</span>
                </span>
                <button
                  type="button"
                  class="file-act-btn"
                  title="暂存此文件"
                  @click.stop="handleStage([relPath], true)"
                >
                  <Plus :size="11" :stroke-width="1.7" />
                </button>
                <span :class="['git-letter', 'mono-num', `gl-${gitStatusOf(relPath)}`]">
                  {{ gitStatusOf(relPath) }}
                </span>
              </div>
              <div v-if="filteredUnstaged.length === 0 && filteredStaged.length === 0" class="group-empty">
                工作区干净
              </div>
            </div>
          </div>
        </template>

        <div v-else class="side-tree-host">
          <FileTreePanel />
        </div>
      </aside>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import {
  Code2,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  SquareTerminal,
  X,
} from 'lucide-vue-next'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useTerminalStore } from '@/stores/terminal'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import CodeMirrorEditor from '../Editor/CodeMirrorEditor.vue'
import DiffReviewEditor from '../Editor/DiffReviewEditor.vue'
import FileTreePanel from '../Explorer/FileTreePanel.vue'
import BottomDockPanel from '../Terminal/BottomDockPanel.vue'
import XtermTerminalPane from '../Terminal/XtermTerminalPane.vue'

const workspaceStore = useWorkspaceStore()
const diffStore = useDiffReviewStore()
const agentStore = useAgentTaskStore()
const terminalStore = useTerminalStore()
const layoutStore = useWorkbenchLayoutStore()

const rightColumnOpen = ref(true)
const filterOpen = ref(false)
const fileFilter = ref('')
const commitDrawerOpen = ref(false)
const commitMessageInput = ref('')
const committing = ref(false)

const activeTab = computed(() => workspaceStore.activeTab)
const activeDiff = computed(() =>
  activeTab.value ? diffStore.getDiffByPath(activeTab.value.relativePath) : null,
)
const activeRevealTarget = computed(() => {
  const reveal = workspaceStore.pendingReveal
  if (!reveal || !activeTab.value) return null
  return reveal.relativePath === activeTab.value.relativePath ? reveal : null
})

const stagedPaths = computed(() => workspaceStore.gitSummary.stagedPaths || [])

const unstagedPaths = computed(() => {
  const fromGit = workspaceStore.gitSummary.unstagedPaths || []
  const stagedSet = new Set(stagedPaths.value)
  const merged = new Set<string>(fromGit)
  for (const item of diffStore.changedFiles) {
    if (!stagedSet.has(item.relativePath)) {
      merged.add(item.relativePath)
    }
  }
  return Array.from(merged)
})

const filteredStaged = computed(() => {
  const q = fileFilter.value.trim().toLowerCase()
  return q ? stagedPaths.value.filter((p) => p.toLowerCase().includes(q)) : stagedPaths.value
})

const filteredUnstaged = computed(() => {
  const q = fileFilter.value.trim().toLowerCase()
  return q
    ? unstagedPaths.value.filter((p) => p.toLowerCase().includes(q))
    : unstagedPaths.value
})

const verification = computed(() => agentStore.latestCommandVerification)

const verificationStatusClass = computed(() => {
  const st = verification.value?.status
  if (st === 'success') return 'ok'
  if (st === 'pending_approval' || st === 'executing' || st === 'calling') return 'warn'
  if (st === 'error' || st === 'rejected') return 'err'
  return 'idle'
})

const verificationBadgeText = computed(() => {
  const st = verification.value?.status
  if (st === 'success') return '通过'
  if (st === 'pending_approval') return '待授权'
  if (st === 'executing' || st === 'calling') return '运行中'
  if (st === 'error' || st === 'rejected') return '未通过'
  return '就绪'
})

const verificationDetailText = computed(() => {
  const v = verification.value
  if (!v) return ''
  const dur = v.durationMs !== undefined ? ` · ${v.durationMs}ms` : ''
  return `${v.outputPreview || v.command}${dur}`
})

const gitStatusOf = (relPath: string) =>
  workspaceStore.gitSummary.fileStatuses[relPath] || 'M'

const shortName = (relPath: string) => relPath.split('/').pop() || relPath

const parentDir = (relPath: string): string => {
  const parts = relPath.split('/')
  if (parts.length <= 1) return ''
  return parts.slice(0, -1).slice(-2).join('/')
}

const fileTypeBadge = (relPath: string): { label: string; cls: string } => {
  const lower = relPath.toLowerCase()
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return { label: 'TS', cls: 'ft-ts' }
  if (lower.endsWith('.vue')) return { label: 'VUE', cls: 'ft-vue' }
  if (lower.endsWith('.json')) return { label: '{}', cls: 'ft-json' }
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return { label: 'CSS', cls: 'ft-css' }
  if (lower.endsWith('.md')) return { label: 'MD', cls: 'ft-md' }
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return { label: 'JS', cls: 'ft-js' }
  }
  return { label: '·', cls: 'ft-other' }
}

const toggleFilterBox = () => {
  if (!rightColumnOpen.value || layoutStore.splitRightTab !== 'changes') {
    rightColumnOpen.value = true
    layoutStore.splitRightTab = 'changes'
    filterOpen.value = true
    return
  }
  filterOpen.value = !filterOpen.value
  if (!filterOpen.value) fileFilter.value = ''
}

const selectEditorTab = (relPath: string) => {
  layoutStore.splitCenterMode = 'editor'
  workspaceStore.activeTabPath = relPath
}

const openChangedPath = async (relPath: string) => {
  layoutStore.splitCenterMode = 'editor'
  const hasDiff = Boolean(diffStore.getDiffByPath(relPath))
  try {
    await workspaceStore.openFile(relPath, hasDiff ? 'diff' : 'code')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开变更文件失败')
  }
}

const toggleActiveTabMode = () => {
  if (!activeTab.value) return
  workspaceStore.setTabViewMode(
    activeTab.value.relativePath,
    activeTab.value.viewMode === 'diff' ? 'code' : 'diff',
  )
}

const handleSave = async () => {
  if (!activeTab.value) return
  try {
    await workspaceStore.saveTab(activeTab.value.relativePath)
    message.success(`已保存 ${activeTab.value.name}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '保存文件失败')
  }
}

const handleAcceptFile = async () => {
  if (!activeTab.value) return
  try {
    if (activeTab.value.isDirty) {
      await workspaceStore.saveTab(activeTab.value.relativePath)
    }
    diffStore.acceptFileDiff(activeTab.value.relativePath)
    message.success(`已接受 ${activeTab.value.name} 的改动`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '保存并接受改动失败')
  }
}

const handleRevertFile = async () => {
  if (!activeTab.value) return
  try {
    await diffStore.revertFile(activeTab.value.relativePath)
    message.success(`已撤回 ${activeTab.value.name} 的改动`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '撤回失败')
  }
}

const handleRevertTurn = async () => {
  try {
    await diffStore.revertTurn()
    message.success('已通过 Checkpoint 回滚整轮改动')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '回滚失败')
  }
}

const handleStage = async (paths: string[], stage: boolean): Promise<boolean> => {
  try {
    await workspaceStore.stageFiles(paths, stage)
    return true
  } catch (err) {
    message.error(err instanceof Error ? err.message : 'Git 暂存操作失败')
    return false
  }
}

const handleGenerateCommitMsg = () => {
  commitMessageInput.value = workspaceStore.generateDraftCommitMessage()
  commitDrawerOpen.value = true
}

const toggleCommitDrawer = () => {
  if (!commitDrawerOpen.value && !commitMessageInput.value.trim()) {
    commitMessageInput.value = workspaceStore.generateDraftCommitMessage()
  }
  commitDrawerOpen.value = !commitDrawerOpen.value
}

const handleCommitSubmit = async () => {
  if (!commitMessageInput.value.trim() || committing.value) return
  if (stagedPaths.value.length === 0 && unstagedPaths.value.length > 0) {
    const stagedOk = await handleStage(unstagedPaths.value, true)
    if (!stagedOk) return
  }
  committing.value = true
  try {
    const out = await workspaceStore.commitChanges(commitMessageInput.value)
    message.success(`提交成功：${out}`)
    commitMessageInput.value = ''
    commitDrawerOpen.value = false
  } catch (err) {
    message.error(err instanceof Error ? err.message : 'Git 提交失败')
  } finally {
    committing.value = false
  }
}
</script>

<style scoped>
.split-review-island {
  flex: 1;
  min-width: 380px;
  min-height: 0;
  height: 100%;
  background: var(--erj-stage-bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.split-top-bar {
  height: 33px;
  padding: 0 8px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  flex-shrink: 0;
  overflow: hidden;
}

.split-tabs-scroll {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 2px;
  overflow-x: auto;
  scrollbar-width: none;
  min-width: 0;
}

.split-tabs-scroll::-webkit-scrollbar {
  display: none;
}

.stage-tab {
  height: 25px;
  padding: 0 7px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background-color 0.13s ease, color 0.13s ease;
}

.tab-name {
  max-width: 170px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stage-tab:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.stage-tab.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.dirty-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-accent);
}

.tab-close {
  border: none;
  background: transparent;
  color: var(--erj-ink-subtle);
  padding: 2px;
  border-radius: 4px;
  cursor: pointer;
  display: inline-flex;
}

.tab-close:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ft-tag {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: -0.02em;
  flex-shrink: 0;
  min-width: 18px;
  text-align: center;
}

.ft-ts {
  color: var(--erj-link-ink);
}

.ft-vue {
  color: var(--erj-mint);
}

.ft-json {
  color: var(--erj-amber);
}

.ft-css {
  color: #0284c7;
}

.ft-md {
  color: var(--erj-ink-muted);
}

.ft-js {
  color: #b45309;
}

.ft-other {
  color: var(--erj-ink-subtle);
}

.git-delivery-bar {
  height: 34px;
  padding: 0 10px;
  border-bottom: 1px solid var(--erj-border-hairline);
  background: var(--erj-stage-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.git-bar-left,
.git-bar-right {
  display: flex;
  align-items: center;
  gap: 6px;
}

.git-summary-text {
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.summary-label {
  font-family: var(--erj-font-body);
  font-weight: 500;
}

.git-summary-text .add {
  color: var(--erj-mint);
  font-weight: 500;
}

.git-summary-text .del {
  color: var(--erj-coral);
  font-weight: 500;
}

.bar-icon-btn {
  width: 26px;
  height: 26px;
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

.bar-icon-btn:hover,
.bar-icon-btn.active {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.bar-text-btn {
  height: 24px;
  padding: 0 7px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.bar-text-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.commit-primary-btn {
  height: 24px;
  padding: 0 11px;
  border: none;
  border-radius: 6px;
  background: var(--erj-accent);
  color: #ffffff;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.commit-primary-btn:hover:not(:disabled) {
  background: var(--erj-accent-hover);
}

.commit-primary-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.commit-composer-bar {
  padding: 7px 10px;
  border-bottom: 1px solid var(--erj-border-hairline);
  background: var(--erj-rail-bg);
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.commit-input {
  flex: 1;
  height: 28px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 11.5px;
  outline: none;
}

.commit-input:focus {
  border-color: var(--erj-accent);
}

.split-main-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.code-column {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.full-terminal-host {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.code-viewport {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.conflict-banner {
  padding: 7px 12px;
  background: var(--erj-amber-soft);
  border-bottom: 1px solid var(--erj-amber-border);
  color: var(--erj-amber-ink);
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.conflict-btns {
  display: flex;
  gap: 6px;
}

.conflict-btn {
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--erj-amber-border);
  background: var(--erj-surface);
  color: var(--erj-amber-ink);
  font-size: 11px;
  cursor: pointer;
}

.conflict-btn.primary {
  border-color: transparent;
  background: var(--erj-accent);
  color: #ffffff;
}

.code-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 24px;
  text-align: center;
  color: var(--erj-ink-muted);
}

.empty-icon {
  color: var(--erj-ink-subtle);
}

.empty-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.empty-sub {
  font-size: 11.5px;
  max-width: 320px;
}

.verification-strip {
  height: 28px;
  padding: 0 10px;
  border-top: 1px solid var(--erj-border-hairline);
  background: var(--erj-rail-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
  overflow: hidden;
}

.strip-left {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  font-size: 11px;
}

.verify-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.verify-dot.ok {
  background: var(--erj-mint-bright);
}

.verify-dot.warn {
  background: var(--erj-amber);
}

.verify-dot.err {
  background: var(--erj-coral);
}

.verify-dot.idle {
  background: var(--erj-ink-subtle);
}

.verify-badge {
  font-weight: 600;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  flex-shrink: 0;
}

.verify-cmd {
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.strip-right {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

.strip-btn {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11px;
  cursor: pointer;
  padding: 0;
}

.strip-btn:hover {
  color: var(--erj-ink-primary);
}

.git-side-column {
  width: 196px;
  flex-shrink: 0;
  border-left: 1px solid var(--erj-border-hairline);
  background: var(--erj-rail-bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.side-mode-tabs {
  height: 30px;
  padding: 0 8px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  gap: 10px;
}

.side-tab {
  height: 22px;
  padding: 0 2px;
  border: none;
  background: transparent;
  color: var(--erj-ink-subtle);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}

.side-tab.active {
  color: var(--erj-ink-primary);
}

.side-filter-box {
  margin: 6px 8px 2px;
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  display: flex;
  align-items: center;
  gap: 5px;
}

.filter-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.side-filter-input {
  width: 100%;
  border: none;
  background: transparent;
  outline: none;
  font-size: 11.5px;
  color: var(--erj-ink-primary);
}

.changes-scroll {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  padding: 6px 6px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.change-group {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.group-head {
  padding: 2px 6px 3px;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--erj-ink-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.group-count {
  font-size: 10px;
}

.stage-all-btn {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 10.5px;
  cursor: pointer;
  padding: 0;
}

.stage-all-btn:hover {
  color: var(--erj-ink-primary);
}

.git-file-row {
  min-height: 36px;
  padding: 4px 6px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.git-file-row:hover {
  background: var(--erj-surface-subtle);
}

.git-file-row.active {
  background: var(--erj-pill-active);
}

.file-label-wrap {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  overflow: hidden;
}

.file-short {
  font-size: 11.5px;
  line-height: 1.3;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-dir {
  font-size: 10px;
  line-height: 1.25;
  color: var(--erj-ink-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-act-btn {
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: none;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.git-file-row:hover .file-act-btn {
  display: inline-flex;
}

.file-act-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.git-letter {
  font-size: 10.5px;
  font-weight: 600;
  flex-shrink: 0;
  width: 12px;
  text-align: center;
}

.gl-M {
  color: var(--erj-amber);
}

.gl-A,
.gl-U {
  color: var(--erj-mint);
}

.gl-D {
  color: var(--erj-coral);
}

.group-empty {
  padding: 6px;
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.side-tree-host {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
