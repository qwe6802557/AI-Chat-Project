<template>
  <section class="split-review-island">
    <!-- 分屏代码区顶栏：宽松多文件标签页 + 终端标签（形态与主题已上提至全局 38px 通栏） -->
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
          <span
            v-if="diffStore.getDiffByPath(tab.relativePath)"
            class="tab-diff-pill"
          >
            Diff
          </span>
          <span class="tab-name">{{ tab.name }}</span>
          <span v-if="tab.isDirty" class="dirty-dot" title="存在未保存修改" />
          <button
            type="button"
            class="tab-close"
            title="关闭标签"
            @click.stop="workspaceStore.closeTab(tab.relativePath)"
          >
            <X :size="11.5" :stroke-width="1.6" />
          </button>
        </div>

        <button
          type="button"
          :class="['stage-tab terminal-tab', { active: layoutStore.splitCenterMode === 'terminal' }]"
          @click="layoutStore.splitCenterMode = 'terminal'"
        >
          <SquareTerminal :size="12.5" :stroke-width="1.6" />
          <span>终端</span>
          <span class="mono-num tab-sub">{{ terminalStore.backendLabel || 'node-pty' }}</span>
        </button>
      </div>
    </header>

    <!-- Git 交付与 Checkpoint 安全工具条 -->
    <div class="git-delivery-bar">
      <div class="git-bar-left">
        <span class="git-branch-chip mono-num">
          <GitBranch :size="12" :stroke-width="1.7" />
          <span>{{ workspaceStore.gitSummary.branch || 'workspace' }}</span>
        </span>
        <span class="git-summary-text mono-num">
          未提交变更
          <span class="add">+{{ diffStore.totalAdditions }}</span>
          <span class="del">-{{ diffStore.totalDeletions }}</span>
          · {{ totalChangedFileCount }} 个文件
        </span>

        <button
          v-if="diffStore.changedFiles.length > 0"
          type="button"
          class="toolbar-btn ghost"
          title="回滚本轮 Checkpoint 全部改动"
          @click="handleRevertTurn"
        >
          <History :size="12.5" :stroke-width="1.7" />
          <span>Checkpoint 回滚</span>
        </button>
      </div>

      <div class="git-bar-right">
        <button
          v-if="activeTab && activeDiff && layoutStore.splitCenterMode === 'editor'"
          type="button"
          class="toolbar-btn ghost"
          @click="toggleActiveTabMode"
        >
          {{ activeTab.viewMode === 'diff' ? '切回源码' : '查看 Diff' }}
        </button>

        <button
          v-if="activeTab?.isDirty && layoutStore.splitCenterMode === 'editor'"
          type="button"
          class="toolbar-btn ghost"
          @click="handleSave"
        >
          <Save :size="12.5" :stroke-width="1.7" />
          <span>保存</span>
        </button>

        <button
          type="button"
          class="toolbar-btn ai-msg"
          @click="handleGenerateCommitMsg"
        >
          <Sparkles :size="12.5" :stroke-width="1.7" />
          <span>AI 生成提交说明</span>
        </button>

        <button
          type="button"
          class="toolbar-btn primary"
          @click="toggleCommitDrawer"
        >
          <GitCommitHorizontal :size="13" :stroke-width="1.8" />
          <span>提交 Commit</span>
        </button>

        <button
          type="button"
          class="side-toggle-btn"
          :title="rightColumnOpen ? '折叠右侧文件栏' : '展开右侧文件栏'"
          @click="rightColumnOpen = !rightColumnOpen"
        >
          <PanelRightClose v-if="rightColumnOpen" :size="14" :stroke-width="1.6" />
          <PanelRightOpen v-else :size="14" :stroke-width="1.6" />
        </button>
      </div>
    </div>

    <!-- 可展开的内联 Git Commit 输入栏 -->
    <div v-if="commitDrawerOpen" class="commit-composer-bar">
      <input
        v-model="commitMessageInput"
        type="text"
        class="commit-input mono-num"
        placeholder="输入 Conventional Commit 说明，例如 fix(code-gateway): release reserved credits"
        @keydown.enter.prevent="handleCommitSubmit"
      />
      <button
        type="button"
        class="toolbar-btn primary"
        :disabled="committing || !commitMessageInput.trim()"
        @click="handleCommitSubmit"
      >
        {{ committing ? '提交中...' : '确认提交' }}
      </button>
      <button
        type="button"
        class="toolbar-btn ghost"
        @click="commitDrawerOpen = false"
      >
        取消
      </button>
    </div>

    <!-- 主审阅区域：左侧代码/Diff + 贴底校验条 | 右侧紧凑变更树 -->
    <div class="split-main-body">
      <div class="code-column">
        <div v-if="layoutStore.splitCenterMode === 'terminal'" class="full-terminal-host">
          <XtermTerminalPane />
        </div>

        <template v-else>
          <div v-if="activeTab?.diskConflict" class="conflict-banner">
            <span>Agent 已更新磁盘上的 {{ activeTab.relativePath }}，您当前存在未保存手改。</span>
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
                @update:content="(val) => workspaceStore.updateTabContent(activeTab!.relativePath, val)"
                @accept-file="handleAcceptFile"
                @revert-file="handleRevertFile"
                @save="handleSave"
              />
              <CodeMirrorEditor
                v-else
                :model-value="activeTab.content"
                :file-path="activeTab.relativePath"
                @update:model-value="(val) => workspaceStore.updateTabContent(activeTab!.relativePath, val)"
                @save="handleSave"
              />
            </template>

            <div v-else class="code-empty">
              <Code2 :size="24" :stroke-width="1.5" class="empty-icon" />
              <div class="empty-title">分屏代码审查舞台已就绪</div>
              <div class="empty-sub">在右侧变更列表或文件树中点选文件即可查看 3px 光学导轨 Diff 并直接微调。</div>
            </div>
          </div>

          <BottomDockPanel />

          <!-- 贴底精简 node-pty 实时校验条 -->
          <footer class="verification-strip">
            <div class="strip-left mono-num">
              <span :class="['verify-dot', verificationStatusClass]" />
              <span class="verify-badge">{{ verificationBadgeText }}</span>
              <span class="verify-cmd" :title="verificationDetailText">
                {{ verificationDetailText }}
              </span>
            </div>
            <div class="strip-right">
              <span class="pty-label mono-num">
                {{ terminalStore.backendLabel || 'node-pty' }}
              </span>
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

      <!-- 最右侧紧凑 Git 变更索引 / 目录树栏 -->
      <aside v-if="rightColumnOpen" class="git-side-column">
        <div class="side-mode-tabs">
          <button
            type="button"
            :class="['side-tab', { active: layoutStore.splitRightTab === 'changes' }]"
            @click="layoutStore.splitRightTab = 'changes'"
          >
            变更 ({{ totalChangedFileCount }})
          </button>
          <button
            type="button"
            :class="['side-tab', { active: layoutStore.splitRightTab === 'files' }]"
            @click="layoutStore.splitRightTab = 'files'"
          >
            目录树
          </button>
        </div>

        <template v-if="layoutStore.splitRightTab === 'changes'">
          <div class="side-filter-box">
            <Search :size="12" :stroke-width="1.6" class="filter-icon" />
            <input
              v-model="fileFilter"
              type="text"
              class="side-filter-input"
              placeholder="过滤变更文件..."
            />
          </div>

          <div class="changes-scroll">
            <div class="change-group">
              <div class="group-head">
                <span>已暂存变更 ({{ filteredStaged.length }})</span>
              </div>
              <div
                v-for="relPath in filteredStaged"
                :key="`staged-${relPath}`"
                :class="['git-file-row', { active: workspaceStore.activeTabPath === relPath }]"
                @click="openChangedPath(relPath)"
              >
                <span :class="['status-tag', `st-${gitStatusOf(relPath)}`]">
                  {{ gitStatusOf(relPath) }}
                </span>
                <span class="file-short mono-num" :title="relPath">{{ shortName(relPath) }}</span>
                <button
                  type="button"
                  class="file-act-btn"
                  title="取消暂存"
                  @click.stop="handleStage([relPath], false)"
                >
                  <Minus :size="11" :stroke-width="1.8" />
                </button>
              </div>
              <div v-if="filteredStaged.length === 0" class="group-empty">暂无已暂存文件</div>
            </div>

            <div class="change-group">
              <div class="group-head">
                <span>未暂存变更 ({{ filteredUnstaged.length }})</span>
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
                @click="openChangedPath(relPath)"
              >
                <span :class="['status-tag', `st-${gitStatusOf(relPath)}`]">
                  {{ gitStatusOf(relPath) }}
                </span>
                <span class="file-short mono-num" :title="relPath">{{ shortName(relPath) }}</span>
                <span
                  v-if="diffStore.getDiffByPath(relPath)"
                  class="row-diff-nums mono-num"
                >
                  +{{ diffStore.getDiffByPath(relPath)?.additions }}
                </span>
                <button
                  type="button"
                  class="file-act-btn"
                  title="暂存此文件"
                  @click.stop="handleStage([relPath], true)"
                >
                  <Plus :size="11" :stroke-width="1.8" />
                </button>
              </div>
              <div v-if="filteredUnstaged.length === 0" class="group-empty">工作区干净</div>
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
  GitBranch,
  GitCommitHorizontal,
  History,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Save,
  Search,
  Sparkles,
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
const fileFilter = ref('')
const commitDrawerOpen = ref(false)
const commitMessageInput = ref('')
const committing = ref(false)

const activeTab = computed(() => workspaceStore.activeTab)
const activeDiff = computed(() =>
  activeTab.value ? diffStore.getDiffByPath(activeTab.value.relativePath) : null,
)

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

const totalChangedFileCount = computed(
  () => new Set([...stagedPaths.value, ...unstagedPaths.value]).size,
)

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
  if (st === 'success') return 'PASS'
  if (st === 'pending_approval') return '待授权'
  if (st === 'executing' || st === 'calling') return '运行中'
  if (st === 'error' || st === 'rejected') return '未通过'
  return 'READY'
})

const verificationDetailText = computed(() => {
  const v = verification.value
  if (!v) return '集成终端校验通道就绪，可在 Agent 审批后自动汇总单测结果'
  const dur = v.durationMs !== undefined ? ` · ${v.durationMs}ms` : ''
  return `${v.outputPreview || v.command}${dur}`
})

const gitStatusOf = (relPath: string) =>
  workspaceStore.gitSummary.fileStatuses[relPath] || 'M'

const shortName = (relPath: string) => relPath.split('/').pop() || relPath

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
  if (activeTab.value.isDirty) {
    await workspaceStore.saveTab(activeTab.value.relativePath)
  }
  diffStore.acceptFileDiff(activeTab.value.relativePath)
  message.success(`已接受 ${activeTab.value.name} 的改动`)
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

const handleStage = async (paths: string[], stage: boolean) => {
  try {
    await workspaceStore.stageFiles(paths, stage)
  } catch (err) {
    message.error(err instanceof Error ? err.message : 'Git 暂存操作失败')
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
    await handleStage(unstagedPaths.value, true)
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
  border-top: 1px solid var(--erj-border-hairline);
  background: var(--erj-stage-bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.split-top-bar {
  height: 36px;
  padding: 0 10px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
  overflow: hidden;
}

.split-tabs-scroll {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
  min-width: 0;
}

.split-tabs-scroll::-webkit-scrollbar {
  display: none;
}

.stage-tab {
  height: 28px;
  padding: 0 7px 0 8px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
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
  background: var(--erj-surface);
  border-color: var(--erj-border);
  color: var(--erj-ink-primary);
  font-weight: 600;
  box-shadow: var(--erj-shadow-subtle);
}

.tab-diff-pill {
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
}

.tab-sub {
  font-size: 10px;
  color: var(--erj-ink-subtle);
}

.dirty-dot {
  width: 6px;
  height: 6px;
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

.split-bar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.view-mode-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
}

.view-seg-btn {
  height: 24px;
  padding: 0 9px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  white-space: nowrap;
}

.view-seg-btn.active {
  background: var(--erj-surface);
  color: var(--erj-accent);
  box-shadow: var(--erj-shadow-subtle);
}

:root[data-theme='dark'] .view-seg-btn.active {
  background: var(--erj-pill-active);
  color: #ffffff;
}

.git-delivery-bar {
  min-height: 38px;
  padding: 5px 12px;
  border-bottom: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-code);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  flex-shrink: 0;
}

.git-bar-left,
.git-bar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.git-branch-chip {
  height: 23px;
  padding: 0 8px;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  color: var(--erj-ink-primary);
  font-size: 11px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.git-summary-text {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.git-summary-text .add {
  color: var(--erj-diff-add-ink);
  font-weight: 600;
}

.git-summary-text .del {
  color: var(--erj-diff-del-ink);
  font-weight: 600;
}

.toolbar-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: 7px;
  font-size: 11.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
}

.toolbar-btn.ghost {
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
}

.toolbar-btn.ghost:hover {
  border-color: var(--erj-border-strong);
  color: var(--erj-ink-primary);
}

.toolbar-btn.ai-msg {
  border: 1px solid var(--erj-accent-border);
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
}

.toolbar-btn.primary {
  border: none;
  background: var(--erj-accent);
  color: #ffffff;
  box-shadow: var(--erj-shadow-cta);
}

.toolbar-btn.primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.side-toggle-btn {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.commit-composer-bar {
  padding: 8px 12px;
  border-bottom: 1px solid var(--erj-border);
  background: var(--erj-surface);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.commit-input {
  flex: 1;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  color: var(--erj-ink-primary);
  font-size: 12px;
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
  background: var(--erj-amber);
  color: #ffffff;
}

.code-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  text-align: center;
  color: var(--erj-ink-muted);
}

.empty-icon {
  color: var(--erj-accent);
}

.empty-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--erj-ink-primary);
}

.empty-sub {
  font-size: 12px;
  max-width: 340px;
}

.verification-strip {
  height: 30px;
  padding: 0 10px;
  border-top: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-code);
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
  width: 7px;
  height: 7px;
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
  background: var(--erj-accent);
}

.verify-badge {
  font-weight: 700;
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
  gap: 8px;
  flex-shrink: 0;
}

.pty-label {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.strip-btn {
  border: none;
  background: transparent;
  color: var(--erj-accent);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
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
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--erj-border-hairline);
}

.side-tab {
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}

.side-tab.active {
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  box-shadow: var(--erj-shadow-subtle);
}

.side-filter-box {
  margin: 8px 8px 4px;
  height: 28px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  display: flex;
  align-items: center;
  gap: 6px;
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
  overflow-y: auto;
  padding: 6px 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.change-group {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.group-head {
  padding: 2px 4px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--erj-ink-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.stage-all-btn {
  border: none;
  background: transparent;
  color: var(--erj-accent);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
}

.git-file-row {
  height: 28px;
  padding: 0 6px;
  border-radius: 7px;
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.git-file-row:hover {
  background: var(--erj-surface-subtle);
}

.git-file-row.active {
  background: var(--erj-accent-soft);
}

.status-tag {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.status-tag.st-M {
  background: var(--erj-amber-soft);
  color: var(--erj-amber);
}

.status-tag.st-A,
.status-tag.st-U {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
}

.status-tag.st-D {
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
}

.file-short {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-diff-nums {
  font-size: 10px;
  font-weight: 600;
  color: var(--erj-diff-add-ink);
}

.file-act-btn {
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
}

.git-file-row:hover .file-act-btn {
  opacity: 1;
}

.file-act-btn:hover {
  background: var(--erj-surface);
  color: var(--erj-accent);
}

.group-empty {
  padding: 6px 4px;
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.side-tree-host {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
