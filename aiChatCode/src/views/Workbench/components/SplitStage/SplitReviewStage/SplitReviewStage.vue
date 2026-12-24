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
import {
  Code2,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Search,
  SquareTerminal,
  X,
} from 'lucide-vue-next'
import CodeMirrorEditor from '../../Editor/CodeMirrorEditor.vue'
import DiffReviewEditor from '../../Editor/DiffReviewEditor.vue'
import FileTreePanel from '../../Explorer/FileTreePanel.vue'
import BottomDockPanel from '../../Terminal/BottomDockPanel.vue'
import XtermTerminalPane from '../../Terminal/XtermTerminalPane.vue'
import GitChangesSidebar from '../GitChangesSidebar.vue'
import GitHistorySidebar from '../GitHistorySidebar.vue'
import GitSyncToolbar from '../GitSyncToolbar.vue'
import KnowledgeChunkPreviewPane from '../KnowledgeChunkPreviewPane.vue'
import WorktreeMergeModal from '../WorktreeMergeModal.vue'
import { useSplitReviewStage } from './SplitReviewStage'

const {
  workspaceStore,
  diffStore,
  agentStore,
  terminalStore,
  layoutStore,
  cloudSyncStore,
  stageRootRef,
  tabsScrollRef,
  mergeModalRef,
  tabsHasLeftOverflow,
  tabsHasRightOverflow,
  rightColumnOpen,
  isNarrowStage,
  isCompactDeliveryBar,
  filterOpen,
  fileFilter,
  commitDrawerOpen,
  commitMessageInput,
  committing,
  generatingCommitMsg,
  worktreeMergeOpen,
  activeTab,
  activeCommitDiff,
  activeGitDiff,
  activeResolvedDiff,
  hasActiveDiff,
  activeDiffMode,
  isActiveTabStaged,
  displayTotalAdditions,
  displayTotalDeletions,
  activeRevealTarget,
  stagedPaths,
  unstagedPaths,
  verification,
  verificationStatusClass,
  verificationBadgeText,
  verificationDetailText,
  fileTypeBadge,
  syncTabsOverflow,
  handleTabsWheel,
  toggleRightColumn,
  switchRightTab,
  toggleFilterBox,
  selectEditorTab,
  openChangedPath,
  toggleActiveTabMode,
  handleSave,
  handleAcceptFile,
  handleRevertFile,
  handleRevertTurn,
  handleStage,
  handleDiscard,
  handleRefreshHistory,
  handleSelectCommitFile,
  handleGitFetch,
  handleGitPull,
  handleGitPush,
  openWorktreeMergeModal,
  handleWorktreeMerge,
  handleOpenConflictFile,
  handleOpenConflictTerminal,
  handleDelegateConflictToAgent,
  handleWorktreeRemoveOnly,
  handleExitWorktree,
  handleGenerateCommitMsg,
  toggleCommitDrawer,
  handleCommitSubmit,
} = useSplitReviewStage()
</script>

<style scoped lang="scss" src="./SplitReviewStage.scss"></style>
