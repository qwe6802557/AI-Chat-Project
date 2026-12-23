<template>
  <section ref="stageRootRef" class="split-review-island">
    <!-- 行 1：极简多文件标签栏（去除冗余 Diff 胶囊） -->
    <header class="split-top-bar">
      <div
        ref="tabsScrollRef"
        :class="[
          'split-tabs-scroll',
          {
            'has-left-fade': tabsHasLeftOverflow,
            'has-right-fade': tabsHasRightOverflow,
          },
        ]"
        @scroll="syncTabsOverflow"
        @wheel="handleTabsWheel"
      >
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

    <!-- 行 2：真实 Git 事实源交付栏 + 远端同步与 Worktree 回流 -->
    <div class="git-delivery-bar">
      <div class="git-bar-left">
        <span class="git-summary-text mono-num">
          <span v-if="!isCompactDeliveryBar" class="summary-label">未提交更改</span>
          <span class="add">+{{ displayTotalAdditions }}</span>
          <span class="del">-{{ displayTotalDeletions }}</span>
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

        <GitSyncToolbar
          :git-summary="workspaceStore.gitSummary"
          :sync-action="workspaceStore.gitSyncAction"
          :workspace-root="workspaceStore.workspaceRoot"
          :compact="isCompactDeliveryBar"
          @fetch="handleGitFetch"
          @pull="handleGitPull"
          @push="handleGitPush"
          @open-worktree-merge="openWorktreeMergeModal"
          @exit-worktree="handleExitWorktree"
        />

        <button
          v-if="activeTab && hasActiveDiff && !activeCommitDiff && layoutStore.splitCenterMode === 'editor'"
          type="button"
          class="bar-text-btn"
          @click="toggleActiveTabMode"
        >
          {{ activeTab.viewMode === 'diff' ? '源码' : 'Diff' }}
        </button>
      </div>

      <div class="git-bar-right">
        <button
          v-if="activeTab?.isDirty && !activeCommitDiff && layoutStore.splitCenterMode === 'editor'"
          type="button"
          class="bar-text-btn save-action-btn"
          @click="handleSave"
        >
          保存
        </button>

        <button
          type="button"
          class="commit-primary-btn"
          :disabled="!workspaceStore.gitSummary.isGitRepo"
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
          @click="toggleRightColumn"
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
        :disabled="generatingCommitMsg || committing"
        title="调用当前模型根据真实 Git diff 生成中文提交说明"
        @click="handleGenerateCommitMsg"
      >
        {{ generatingCommitMsg ? '拟稿中...' : 'AI 拟稿' }}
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
            <template v-if="cloudSyncStore.activeKnowledgePreview">
              <KnowledgeChunkPreviewPane
                :preview="cloudSyncStore.activeKnowledgePreview"
                @close="cloudSyncStore.clearKnowledgePreview()"
              />
            </template>

            <template v-else-if="activeCommitDiff">
              <div
                v-if="activeCommitDiff.isBinary || activeCommitDiff.tooLarge"
                class="code-empty"
              >
                <Code2 :size="22" :stroke-width="1.4" class="empty-icon" />
                <div class="empty-title">{{ activeCommitDiff.relativePath }}</div>
                <div class="empty-sub">{{ activeCommitDiff.reason || '该文件暂不支持内联 Diff 预览' }}</div>
                <button
                  type="button"
                  class="bar-text-btn"
                  @click="workspaceStore.clearActiveCommitDiff()"
                >
                  返回工作区
                </button>
              </div>
              <DiffReviewEditor
                v-else
                :diff="activeCommitDiff"
                :current-content="activeCommitDiff.afterContent"
                diff-mode="git-commit"
                :readonly="true"
                :commit-short-hash="activeCommitDiff.commitHash?.slice(0, 7)"
                @close-preview="workspaceStore.clearActiveCommitDiff()"
              />
            </template>

            <template v-else-if="activeTab">
              <div
                v-if="
                  activeTab.viewMode === 'diff' &&
                  activeGitDiff &&
                  (activeGitDiff.isBinary || activeGitDiff.tooLarge)
                "
                class="code-empty"
              >
                <Code2 :size="22" :stroke-width="1.4" class="empty-icon" />
                <div class="empty-title">{{ activeTab.relativePath }}</div>
                <div class="empty-sub">{{ activeGitDiff.reason || '该文件暂不支持内联 Diff 预览' }}</div>
              </div>
              <DiffReviewEditor
                v-else-if="activeTab.viewMode === 'diff' && activeResolvedDiff"
                :diff="activeResolvedDiff"
                :current-content="activeTab.content"
                :reveal-target="activeRevealTarget"
                :diff-mode="activeDiffMode"
                :readonly="activeGitDiff?.status === 'D'"
                :is-staged="isActiveTabStaged"
                @update:content="(val) => workspaceStore.updateTabContent(activeTab!.relativePath, val)"
                @accept-file="handleAcceptFile"
                @revert-file="handleRevertFile"
                @stage-file="handleStage([activeTab!.relativePath], true)"
                @unstage-file="handleStage([activeTab!.relativePath], false)"
                @discard-file="handleDiscard([activeTab!.relativePath])"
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
              <div class="empty-sub">在右侧「更改」或「历史」列表点选文件即可检视真实 Git Diff 并交付提交。</div>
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

      <!-- 最右侧紧凑 Git 变更 / 提交历史 / 目录树栏 -->
      <aside v-if="rightColumnOpen" :class="['git-side-column', { 'is-overlay': isNarrowStage }]">
        <div class="side-mode-tabs">
          <button
            type="button"
            :class="['side-tab', { active: layoutStore.splitRightTab === 'changes' }]"
            @click="switchRightTab('changes')"
          >
            更改
          </button>
          <button
            type="button"
            :class="['side-tab', { active: layoutStore.splitRightTab === 'history' }]"
            @click="switchRightTab('history')"
          >
            历史
          </button>
          <button
            type="button"
            :class="['side-tab', { active: layoutStore.splitRightTab === 'files' }]"
            @click="switchRightTab('files')"
          >
            文件
          </button>
        </div>

        <GitChangesSidebar
          v-if="layoutStore.splitRightTab === 'changes'"
          v-model:file-filter="fileFilter"
          :staged-paths="stagedPaths"
          :unstaged-paths="unstagedPaths"
          :file-statuses="workspaceStore.gitSummary.fileStatuses"
          :file-stats="workspaceStore.gitSummary.fileStats"
          :active-path="workspaceStore.activeTabPath"
          :filter-open="filterOpen"
          @open-file="openChangedPath"
          @stage="handleStage"
          @discard="handleDiscard"
        />

        <GitHistorySidebar
          v-else-if="layoutStore.splitRightTab === 'history'"
          :commits="workspaceStore.gitCommits"
          :loading="workspaceStore.gitCommitsLoading"
          :active-commit-hash="activeCommitDiff?.commitHash"
          :active-file-path="activeCommitDiff?.relativePath"
          :load-files="workspaceStore.loadCommitFiles"
          @refresh="handleRefreshHistory"
          @select-file="handleSelectCommitFile"
        />

        <div v-else class="side-tree-host">
          <FileTreePanel />
        </div>
      </aside>
    </div>

    <WorktreeMergeModal
      ref="mergeModalRef"
      :open="worktreeMergeOpen"
      :worktree-path="workspaceStore.workspaceRoot"
      :source-branch="workspaceStore.gitSummary.branch"
      :default-target-branch="agentStore.activeWorktree?.baseBranch"
      :branches="workspaceStore.gitBranches"
      :agent-busy="agentStore.isRunning"
      @close="worktreeMergeOpen = false"
      @merge="handleWorktreeMerge"
      @remove-only="handleWorktreeRemoveOnly"
      @open-conflict-file="handleOpenConflictFile"
      @open-terminal="handleOpenConflictTerminal"
      @delegate-agent="handleDelegateConflictToAgent"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  Code2,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Search,
  SquareTerminal,
  X,
} from 'lucide-vue-next'
import type {
  GitDiffScope,
  GitWorktreeMergeConflict,
  GitWorktreeMergeStrategy,
} from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useTerminalStore } from '@/stores/terminal'
import {
  type SplitRightTab,
  useWorkbenchLayoutStore,
} from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import CodeMirrorEditor from '../Editor/CodeMirrorEditor.vue'
import DiffReviewEditor from '../Editor/DiffReviewEditor.vue'
import FileTreePanel from '../Explorer/FileTreePanel.vue'
import BottomDockPanel from '../Terminal/BottomDockPanel.vue'
import XtermTerminalPane from '../Terminal/XtermTerminalPane.vue'
import GitChangesSidebar from './GitChangesSidebar.vue'
import GitHistorySidebar from './GitHistorySidebar.vue'
import GitSyncToolbar from './GitSyncToolbar.vue'
import KnowledgeChunkPreviewPane from './KnowledgeChunkPreviewPane.vue'
import WorktreeMergeModal from './WorktreeMergeModal.vue'

const workspaceStore = useWorkspaceStore()
const diffStore = useDiffReviewStore()
const agentStore = useAgentTaskStore()
const terminalStore = useTerminalStore()
const layoutStore = useWorkbenchLayoutStore()
const cloudSyncStore = useCloudSyncStore()

const stageRootRef = ref<HTMLElement | null>(null)
const tabsScrollRef = ref<HTMLElement | null>(null)
const tabsHasLeftOverflow = ref(false)
const tabsHasRightOverflow = ref(false)
const stageWidth = ref(680)
const manualRightCol = ref<boolean | null>(null)
const rightColumnOpen = ref(true)
const isNarrowStage = computed(() => stageWidth.value < 560)
const isCompactDeliveryBar = computed(() => stageWidth.value < 520)
let stageResizeObserver: ResizeObserver | null = null

const syncTabsOverflow = () => {
  const el = tabsScrollRef.value
  if (!el) return
  tabsHasLeftOverflow.value = el.scrollLeft > 2
  tabsHasRightOverflow.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
}

const scrollActiveTabIntoView = () => {
  const container = tabsScrollRef.value
  const activeEl = container?.querySelector<HTMLElement>('.stage-tab.active')
  if (!container || !activeEl) {
    syncTabsOverflow()
    return
  }
  const cRect = container.getBoundingClientRect()
  const aRect = activeEl.getBoundingClientRect()
  if (aRect.left < cRect.left + 14) {
    container.scrollLeft -= cRect.left + 14 - aRect.left
  } else if (aRect.right > cRect.right - 14) {
    container.scrollLeft += aRect.right - (cRect.right - 14)
  }
  syncTabsOverflow()
}

watch(
  isNarrowStage,
  (narrow) => {
    if (manualRightCol.value === null) {
      rightColumnOpen.value = !narrow
    }
  },
  { immediate: true },
)

watch(
  () => [
    workspaceStore.activeTabPath,
    layoutStore.splitCenterMode,
    workspaceStore.openTabs.length,
  ],
  () => {
    scrollActiveTabIntoView()
  },
  { flush: 'post' },
)

const handleTabsWheel = (e: WheelEvent) => {
  const el = tabsScrollRef.value
  if (!el || el.scrollWidth <= el.clientWidth || e.deltaY === 0) return
  el.scrollLeft += e.deltaY
  syncTabsOverflow()
  e.preventDefault()
}

const toggleRightColumn = () => {
  const next = !rightColumnOpen.value
  rightColumnOpen.value = next
  manualRightCol.value = next
}

onMounted(() => {
  const rootEl = stageRootRef.value
  if (!rootEl) return
  stageWidth.value = Math.round(rootEl.getBoundingClientRect().width) || 680
  scrollActiveTabIntoView()
  requestAnimationFrame(() => scrollActiveTabIntoView())
  if (typeof ResizeObserver !== 'undefined') {
    stageResizeObserver = new ResizeObserver((entries) => {
      let rootResized = false
      for (const entry of entries) {
        if (entry.target === rootEl && entry.contentRect.width > 0) {
          const nextWidth = Math.round(entry.contentRect.width)
          if (nextWidth !== stageWidth.value) {
            stageWidth.value = nextWidth
            rootResized = true
          }
        }
      }
      if (rootResized) {
        scrollActiveTabIntoView()
      } else {
        syncTabsOverflow()
      }
    })
    stageResizeObserver.observe(rootEl)
    if (tabsScrollRef.value) stageResizeObserver.observe(tabsScrollRef.value)
  }
})

onBeforeUnmount(() => {
  stageResizeObserver?.disconnect()
  stageResizeObserver = null
})
const filterOpen = ref(false)
const fileFilter = ref('')
const commitDrawerOpen = ref(false)
const commitMessageInput = ref('')
const committing = ref(false)
const generatingCommitMsg = ref(false)
const worktreeMergeOpen = ref(false)
const mergeModalRef = ref<InstanceType<typeof WorktreeMergeModal> | null>(null)

const activeTab = computed(() => workspaceStore.activeTab)
const activeCommitDiff = computed(() => workspaceStore.activeCommitDiff)
const activeCheckpointDiff = computed(() =>
  activeTab.value ? diffStore.getDiffByPath(activeTab.value.relativePath) : null,
)
const activeGitDiff = computed(() =>
  activeTab.value ? workspaceStore.gitFileDiffs[activeTab.value.relativePath] || null : null,
)
const activeResolvedDiff = computed(() => activeGitDiff.value || activeCheckpointDiff.value)
const hasActiveDiff = computed(() => Boolean(activeResolvedDiff.value))
const activeDiffMode = computed<'checkpoint' | 'git-working'>(() =>
  activeGitDiff.value ? 'git-working' : 'checkpoint',
)
const isActiveTabStaged = computed(() =>
  Boolean(
    activeTab.value &&
      (workspaceStore.gitSummary.stagedPaths || []).includes(activeTab.value.relativePath),
  ),
)

const displayTotalAdditions = computed(() =>
  workspaceStore.gitSummary.isGitRepo
    ? workspaceStore.gitSummary.totalAdditions ?? diffStore.totalAdditions
    : diffStore.totalAdditions,
)

const displayTotalDeletions = computed(() =>
  workspaceStore.gitSummary.isGitRepo
    ? workspaceStore.gitSummary.totalDeletions ?? diffStore.totalDeletions
    : diffStore.totalDeletions,
)

const activeRevealTarget = computed(() => {
  const reveal = workspaceStore.pendingReveal
  if (!reveal || !activeTab.value) return null
  return reveal.relativePath === activeTab.value.relativePath ? reveal : null
})

const stagedPaths = computed(() => workspaceStore.gitSummary.stagedPaths || [])

const unstagedPaths = computed(() => {
  const fromGit = workspaceStore.gitSummary.unstagedPaths || []
  if (workspaceStore.gitSummary.isGitRepo) {
    return fromGit
  }
  const stagedSet = new Set(stagedPaths.value)
  const merged = new Set<string>(fromGit)
  for (const item of diffStore.changedFiles) {
    if (!stagedSet.has(item.relativePath)) {
      merged.add(item.relativePath)
    }
  }
  return Array.from(merged)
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
  const dur = v.durationMs !== undefined && v.durationMs > 0 ? ` · ${v.durationMs}ms` : ''
  return `${v.outputPreview || v.command}${dur}`
})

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

const switchRightTab = (tab: SplitRightTab) => {
  layoutStore.splitRightTab = tab
  if (tab === 'history') {
    void workspaceStore.refreshGitLog().catch(() => undefined)
  }
}

watch(
  () => workspaceStore.workspaceRoot,
  () => {
    if (layoutStore.splitRightTab === 'history') {
      void workspaceStore.refreshGitLog().catch(() => undefined)
    }
  },
)

watch(
  () => [
    workspaceStore.activeTabPath,
    workspaceStore.activeCommitDiff,
    workspaceStore.pendingReveal?.seq,
  ],
  () => {
    if (cloudSyncStore.activeKnowledgePreview) {
      cloudSyncStore.clearKnowledgePreview()
    }
  },
)

const toggleFilterBox = () => {
  if (!rightColumnOpen.value || layoutStore.splitRightTab !== 'changes') {
    rightColumnOpen.value = true
    manualRightCol.value = true
    layoutStore.splitRightTab = 'changes'
    filterOpen.value = true
    return
  }
  filterOpen.value = !filterOpen.value
  if (!filterOpen.value) fileFilter.value = ''
}

const selectEditorTab = (relPath: string) => {
  cloudSyncStore.clearKnowledgePreview()
  workspaceStore.clearActiveCommitDiff()
  layoutStore.splitCenterMode = 'editor'
  workspaceStore.activeTabPath = relPath
}

const openChangedPath = async (relPath: string, scope: GitDiffScope = 'head') => {
  cloudSyncStore.clearKnowledgePreview()
  layoutStore.splitCenterMode = 'editor'
  try {
    if (workspaceStore.gitSummary.isGitRepo) {
      await workspaceStore.openGitChangedFile(relPath, scope)
      return
    }
    const hasDiff = Boolean(diffStore.getDiffByPath(relPath))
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
  const relPath = activeTab.value.relativePath
  try {
    await workspaceStore.saveTab(relPath)
    if (workspaceStore.gitSummary.isGitRepo && workspaceStore.gitSummary.fileStatuses[relPath]) {
      await workspaceStore.loadGitFileDiff(relPath, 'head').catch(() => undefined)
    }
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
    if (activeTab.value && paths.includes(activeTab.value.relativePath)) {
      await workspaceStore
        .loadGitFileDiff(activeTab.value.relativePath, stage ? 'staged' : 'unstaged')
        .catch(() => undefined)
    }
    return true
  } catch (err) {
    message.error(err instanceof Error ? err.message : 'Git 暂存操作失败')
    return false
  }
}

const handleDiscard = async (paths: string[]) => {
  try {
    await workspaceStore.discardFiles(paths)
    message.success(`已丢弃 ${paths.length} 个文件的未提交修改`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '丢弃修改失败')
  }
}

const handleRefreshHistory = async () => {
  try {
    await workspaceStore.refreshGitLog()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '刷新提交历史失败')
  }
}

const handleSelectCommitFile = async (hash: string, relativePath: string) => {
  layoutStore.splitCenterMode = 'editor'
  try {
    await workspaceStore.openCommitFileDiff(hash, relativePath)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '加载历史提交差异失败')
  }
}

const handleGitFetch = async () => {
  try {
    const res = await workspaceStore.fetchGitRemote()
    message.success(res.output || '远端引用已同步')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '远端同步失败')
  }
}

const handleGitPull = async () => {
  try {
    const res = await workspaceStore.pullGitRemote()
    message.success(res.output || '拉取成功')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '拉取失败')
  }
}

const handleGitPush = async () => {
  try {
    const res = await workspaceStore.pushGitRemote()
    message.success(res.output || '推送成功')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '推送失败')
  }
}

const openWorktreeMergeModal = async () => {
  await workspaceStore.refreshGitBranches().catch(() => undefined)
  worktreeMergeOpen.value = true
}

const handleWorktreeMerge = async (payload: {
  worktreePath: string
  targetBranch: string
  strategy: GitWorktreeMergeStrategy
  commitMessage: string
  cleanupAfterMerge: boolean
}) => {
  mergeModalRef.value?.setSubmitting(true)
  try {
    const res = await workspaceStore.mergeWorktreeBack(payload)
    if (!res.merged) {
      mergeModalRef.value?.setConflict(res.conflict)
      return
    }
    if (res.cleanedUp) {
      agentStore.activeWorktree = null
      await agentStore.refreshSessions()
    }
    worktreeMergeOpen.value = false
    message.success(
      res.cleanedUp
        ? `已将 ${res.sourceBranch} 合入 ${res.targetBranch} (${res.commitHash}) 并清理 Worktree`
        : `已将 ${res.sourceBranch} 合入 ${res.targetBranch} (${res.commitHash})`,
    )
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : '回流合并失败'
    mergeModalRef.value?.setSubmitting(false, errMsg)
  }
}

const handleOpenConflictFile = async (relativePath: string) => {
  worktreeMergeOpen.value = false
  layoutStore.splitCenterMode = 'editor'
  await workspaceStore.openFile(relativePath, 'code')
}

const handleOpenConflictTerminal = () => {
  worktreeMergeOpen.value = false
  layoutStore.splitCenterMode = 'terminal'
}

const handleDelegateConflictToAgent = (conflict: GitWorktreeMergeConflict) => {
  if (agentStore.isRunning) {
    message.warning('当前会话有任务正在执行，请等待完成后再派发冲突解决')
    return
  }
  worktreeMergeOpen.value = false
  agentStore.mode = 'agent'
  const fileListText = conflict.files.map((file) => `- ${file}`).join('\n')
  const prompt = [
    `当前隔离分支 \`${conflict.sourceBranch}\` 尝试合并回 \`${conflict.targetBranch}\` 时检测到合并冲突（主仓库已自动回滚并保持干净）。`,
    '请在当前 Worktree 工作区中执行 `git merge ' + conflict.targetBranch + '` 同步基线并逐一解决以下冲突文件，确认无冲突标记、运行必要校验后提交变更，以便随后重新执行回流合并：',
    fileListText,
  ].join('\n')
  void agentStore.startTask(prompt, conflict.files)
}

const handleWorktreeRemoveOnly = async (payload: { worktreePath: string }) => {
  mergeModalRef.value?.setSubmitting(true)
  try {
    await workspaceStore.removeWorktreeDirectory({
      worktreePath: payload.worktreePath,
      deleteBranch: false,
      forceRemove: true,
    })
    agentStore.activeWorktree = null
    await agentStore.refreshSessions()
    worktreeMergeOpen.value = false
    message.success('已卸载并清理 Worktree，已切回主仓库')
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : '删除 Worktree 失败'
    mergeModalRef.value?.setSubmitting(false, errMsg)
  }
}

const handleExitWorktree = async () => {
  try {
    await agentStore.exitWorktreeToMainRepo()
    message.success('已切换回主仓库工作区')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切回主仓库失败')
  }
}

const handleGenerateCommitMsg = async () => {
  if (generatingCommitMsg.value) return
  commitDrawerOpen.value = true
  generatingCommitMsg.value = true
  try {
    const generated = await workspaceStore.generateAiCommitMessage({
      modelId: agentStore.effectiveModelId,
      byokConfig: layoutStore.byokConfig.enabled
        ? {
            enabled: true,
            baseUrl: layoutStore.byokConfig.baseUrl,
            apiKey: layoutStore.byokConfig.apiKey,
            modelId: layoutStore.byokConfig.modelId,
          }
        : undefined,
    })
    commitMessageInput.value = generated
  } catch (err) {
    message.error(err instanceof Error ? err.message : 'AI 提交说明拟稿失败')
  } finally {
    generatingCommitMsg.value = false
  }
}

const toggleCommitDrawer = () => {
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
  min-width: 0;
  min-height: 0;
  height: 100%;
  background: var(--erj-stage-bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.split-top-bar {
  height: 34px;
  padding: 0 8px;
  background: var(--erj-bg-chrome);
  border-bottom: 1px solid var(--erj-border-subtle);
  display: flex;
  align-items: center;
  flex-shrink: 0;
  overflow: hidden;
}

.split-tabs-scroll {
  flex: 1;
  height: 100%;
  display: flex;
  align-items: center;
  gap: 2px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  min-width: 0;
}

.split-tabs-scroll::-webkit-scrollbar {
  display: none;
}

.split-tabs-scroll.has-right-fade {
  -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 38px), transparent 100%);
  mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 38px), transparent 100%);
}

.split-tabs-scroll.has-left-fade {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 28px, #000 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 28px, #000 100%);
}

.split-tabs-scroll.has-left-fade.has-right-fade {
  -webkit-mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 28px,
    #000 calc(100% - 38px),
    transparent 100%
  );
  mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 28px,
    #000 calc(100% - 38px),
    transparent 100%
  );
}

.stage-tab {
  height: 25px;
  padding: 0 7px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  line-height: 1.25;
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
  background: var(--erj-bg-canvas);
  color: var(--erj-ink-primary);
  font-weight: 500;
  box-shadow: var(--erj-shadow-subtle);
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
  overflow: hidden;
}

.git-bar-left {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 0;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  white-space: nowrap;
}

.git-bar-left::-webkit-scrollbar {
  display: none;
}

.git-bar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  white-space: nowrap;
}

.git-summary-text {
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  white-space: nowrap;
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
  flex-shrink: 0;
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
  flex-shrink: 0;
}

.bar-text-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.save-action-btn {
  padding: 0 9px;
  border: 1px solid var(--erj-accent-border);
  background: var(--erj-accent-soft);
  color: var(--erj-link-ink);
  font-weight: 600;
}

.save-action-btn:hover {
  background: var(--erj-accent);
  border-color: var(--erj-accent);
  color: var(--erj-on-accent);
}

.commit-primary-btn {
  height: 24px;
  padding: 0 11px;
  border: none;
  border-radius: 6px;
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background-color 0.12s var(--erj-ease-fast);
}

.commit-primary-btn:hover:not(:disabled) {
  background: var(--erj-cta-hover);
}

.commit-primary-btn:disabled {
  background: var(--erj-cta-disabled-bg);
  color: var(--erj-cta-disabled-ink);
  opacity: 1;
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
  position: relative;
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
  flex-wrap: wrap;
  gap: 8px;
}

.conflict-banner > span {
  flex: 1 1 220px;
  min-width: 0;
  line-height: 1.45;
}

.conflict-btns {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.conflict-btn {
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--erj-amber-border);
  background: var(--erj-surface);
  color: var(--erj-amber-ink);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  flex-shrink: 0;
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
  flex: 1;
  min-width: 0;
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
  white-space: nowrap;
  flex-shrink: 0;
}

.strip-btn:hover {
  color: var(--erj-ink-primary);
}

.git-side-column {
  width: 226px;
  flex-shrink: 0;
  border-left: 1px solid var(--erj-border-hairline);
  background: var(--erj-rail-bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.git-side-column.is-overlay {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 16;
  width: min(226px, calc(100% - 36px));
  box-shadow: var(--erj-shadow-popover);
}

.side-mode-tabs {
  height: 30px;
  padding: 0 10px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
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

.side-tree-host {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
