<template>
  <aside class="overview-rail" :style="width ? { width: `${width}px` } : undefined">
    <div class="overview-card">
      <div class="overview-scroll">
        <!-- 分区 1：概览导航（无框纯列表，对齐 Antigravity 右侧概览） -->
        <section class="rail-block">
          <div class="block-head space-between">
            <span class="block-title">概览</span>
            <button
              type="button"
              class="head-icon-btn"
              title="隐藏右侧概览面板"
              @click="layoutStore.toggleRightOverview()"
            >
              <PanelRightClose :size="14.5" :stroke-width="1.6" />
            </button>
          </div>

          <div class="nav-rows">
            <button type="button" class="overview-row" @click="openSplitDiff">
              <GitCompare :size="15" :stroke-width="1.6" class="row-icon" />
              <span class="row-label">审查</span>
              <span v-if="diffStore.changedFiles.length > 0" class="row-stat mono-num">
                <span class="add">+{{ diffStore.totalAdditions }}</span>
                <span class="del">-{{ diffStore.totalDeletions }}</span>
              </span>
            </button>

            <button
              type="button"
              :class="['overview-row', { active: layoutStore.overviewDrawer === 'files' }]"
              @click="layoutStore.toggleOverviewDrawer('files')"
            >
              <Folder :size="15" :stroke-width="1.6" class="row-icon" />
              <span class="row-label">文件</span>
            </button>

            <button
              type="button"
              :class="['overview-row', { active: terminalStore.dockVisible }]"
              @click="handleToggleTerminal"
            >
              <SquareTerminal :size="15" :stroke-width="1.6" class="row-icon" />
              <span class="row-label">终端</span>
            </button>

            <button type="button" class="overview-row" @click="layoutStore.openMcpModal()">
              <Blocks :size="15" :stroke-width="1.6" class="row-icon" />
              <span class="row-label">插件</span>
            </button>
          </div>

          <div v-if="layoutStore.overviewDrawer === 'files'" class="inline-tree-wrap">
            <FileTreePanel />
          </div>
        </section>

        <ConcurrentMissionSection
          :missions="agentStore.concurrentMissions"
          @select-session="handleSelectConcurrentSession"
          @stop-session="handleStopConcurrentSession"
        />

        <!-- 分区 2：Checkpoint 快照 -->
        <section class="rail-block">
          <div class="block-head">
            <span class="block-title">快照</span>
            <span class="block-count mono-num">{{ diffStore.checkpoints.length }}</span>
          </div>

          <div v-if="diffStore.checkpoints.length > 0" class="plain-list">
            <div
              v-for="cp in diffStore.checkpoints"
              :key="cp.turnId"
              class="plain-row"
            >
              <History :size="14" :stroke-width="1.6" class="row-icon" />
              <span class="row-label mono-num" :title="cp.summary">
                {{ cp.label }} · {{ cp.summary }}
              </span>
              <button
                type="button"
                class="undo-icon-btn"
                title="回退此快照轮次改动"
                @click="handleRevertCheckpoint(cp.turnId, cp.label)"
              >
                <RotateCcw :size="13.5" :stroke-width="1.65" />
              </button>
            </div>
          </div>
          <div v-else class="block-empty">暂无文件变更快照</div>
        </section>

        <!-- 分区 3：运行环境与快捷入口 -->
        <section class="rail-block">
          <div class="block-head">
            <span class="block-title">运行通道</span>
          </div>

          <div class="plain-list">
            <button
              type="button"
              class="overview-row compact"
              :title="activeEndpointLabel"
              @click="appearanceStore.openSettings('models')"
            >
              <Radio :size="14" :stroke-width="1.6" class="row-icon" />
              <span class="row-label">
                {{ layoutStore.isByokActive ? 'BYOK 直连推理' : 'ERJ 云端网关' }}
              </span>
            </button>

            <button
              type="button"
              class="overview-row compact"
              @click="openSplitTerminal"
            >
              <Terminal :size="14" :stroke-width="1.6" class="row-icon" />
              <span class="row-label">本地集成终端</span>
            </button>
          </div>
        </section>

        <!-- 分区 4：任务进度（24 根纤细垂直刻度条，对齐 Antigravity） -->
        <section class="rail-block">
          <div class="block-head">
            <span class="block-title">任务进度</span>
            <span class="block-count mono-num">
              {{ agentStore.activeTaskSteps.completed }}/{{ agentStore.activeTaskSteps.total }}
            </span>
          </div>

          <template v-if="agentStore.activeTaskSteps.total > 0">
            <div class="progress-summary-box">
              <div class="summary-left">
                <Clock3
                  v-if="isTaskActive"
                  :size="13"
                  :stroke-width="1.6"
                  class="summary-icon"
                />
                <AlertCircle
                  v-else-if="failedStepsCount > 0"
                  :size="13"
                  :stroke-width="1.6"
                  class="summary-icon warn"
                />
                <CheckCircle2
                  v-else
                  :size="13"
                  :stroke-width="1.6"
                  class="summary-icon ok"
                />
                <span class="summary-state">{{ progressStatusText }}</span>
              </div>
              <span class="summary-pct mono-num">
                {{ agentStore.activeTaskSteps.percent }}%
              </span>
            </div>

            <div class="tick-track" aria-hidden="true">
              <span
                v-for="idx in 24"
                :key="idx"
                :class="['track-tick', getTickStateClass(idx)]"
              />
            </div>

            <ul class="step-list">
              <li
                v-for="step in agentStore.activeTaskSteps.items"
                :key="step.id"
                class="step-item"
              >
                <Check
                  v-if="step.status === 'success'"
                  :size="11.5"
                  :stroke-width="1.8"
                  class="step-mark ok"
                />
                <Clock3
                  v-else-if="step.status === 'pending_approval'"
                  :size="11.5"
                  :stroke-width="1.6"
                  class="step-mark warn"
                />
                <XCircle
                  v-else-if="step.status === 'error' || step.status === 'rejected'"
                  :size="11.5"
                  :stroke-width="1.6"
                  class="step-mark err"
                />
                <Loader2 v-else :size="11.5" :stroke-width="1.6" class="step-mark spin" />

                <span class="step-name" :title="step.summary || step.title">
                  {{ formatStepLabel(step) }}
                </span>
              </li>
            </ul>
          </template>
          <div v-else class="block-empty">派发任务后将实时追踪执行步骤</div>
        </section>
      </div>

      <footer class="overview-foot mono-num">
        <span class="foot-calls">
          <span>工具调用 {{ agentStore.activeTaskSteps.total }}</span>
        </span>
      </footer>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { message } from 'ant-design-vue'
import {
  AlertCircle,
  Blocks,
  Check,
  CheckCircle2,
  Clock3,
  Folder,
  GitCompare,
  History,
  Loader2,
  PanelRightClose,
  Radio,
  RotateCcw,
  SquareTerminal,
  Terminal,
  XCircle,
} from 'lucide-vue-next'
import type { LocalToolStep } from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useTerminalStore } from '@/stores/terminal'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import FileTreePanel from '../Explorer/FileTreePanel.vue'
import ConcurrentMissionSection from './ConcurrentMissionSection.vue'

defineProps<{
  width?: number
}>()

const authStore = useAuthStore()
const appearanceStore = useAppearanceStore()
const agentStore = useAgentTaskStore()
const diffStore = useDiffReviewStore()
const workspaceStore = useWorkspaceStore()
const terminalStore = useTerminalStore()
const layoutStore = useWorkbenchLayoutStore()

const failedStepsCount = computed(
  () =>
    agentStore.activeTaskSteps.items.filter(
      (s) => s.status === 'error' || s.status === 'rejected',
    ).length,
)

const isTaskActive = computed(
  () =>
    agentStore.isRunning ||
    agentStore.activeTaskSteps.items.some(
      (s) =>
        s.status === 'calling' ||
        s.status === 'executing' ||
        s.status === 'pending_approval',
    ),
)

const progressStatusText = computed(() => {
  if (isTaskActive.value) return '执行中'
  if (failedStepsCount.value > 0) return `已完成 · ${failedStepsCount.value} 项异常`
  return '已完成'
})

const filledTicks = computed(() =>
  Math.round((agentStore.activeTaskSteps.percent / 100) * 24),
)

const failedTicks = computed(() => {
  const total = agentStore.activeTaskSteps.total
  if (!total || failedStepsCount.value === 0) return 0
  return Math.max(1, Math.round((failedStepsCount.value / total) * 24))
})

const getTickStateClass = (idx: number): string => {
  if (idx <= filledTicks.value) {
    return !isTaskActive.value && failedStepsCount.value === 0 ? 'filled complete' : 'filled'
  }
  if (!isTaskActive.value && failedStepsCount.value > 0 && idx <= filledTicks.value + failedTicks.value) {
    return 'failed'
  }
  return ''
}

/**
 * 提取工具步骤的目标文件名或检索词，避免右侧栏连续重复展示通用动作名称
 */
const formatStepLabel = (step: LocalToolStep): string => {
  if (step.subagent?.role) {
    return `${step.subagent.role} (${step.subagent.currentStep}/${step.subagent.maxSteps})`
  }
  const pickPathBase = (raw: unknown): string => {
    if (typeof raw !== 'string' || !raw.trim()) return ''
    const clean = raw.trim().replace(/\\/g, '/').replace(/\/+$/, '')
    return clean.split('/').pop() || clean
  }
  const args = step.args || {}
  if (step.name === 'read_file') {
    const base = pickPathBase(args.path ?? args.relativePath)
    if (base) return `读取 ${base}`
  } else if (step.name === 'edit_file' || step.name === 'write_file') {
    const base = pickPathBase(args.path ?? args.relativePath)
    if (base) return `编辑 ${base}`
  } else if (step.name === 'list_dir') {
    const base = pickPathBase(args.path ?? args.relativePath)
    if (base) return `扫描 ${base}`
  } else if (step.name === 'grep_search') {
    const q = typeof args.query === 'string' ? args.query : typeof args.pattern === 'string' ? args.pattern : ''
    if (q.trim()) return `检索 ${q.trim()}`
  } else if (step.name === 'run_command') {
    const cmd = typeof args.command === 'string' ? args.command.trim() : ''
    if (cmd) return `执行 ${cmd}`
  } else if (step.name === 'load_skill') {
    const name = typeof args.name === 'string' ? args.name.trim() : ''
    if (name) return `加载 ${name}`
  }
  return step.title
}

const activeEndpointLabel = computed(() => {
  if (layoutStore.isByokActive) {
    return layoutStore.byokConfig.baseUrl.replace(/^https?:\/\//, '')
  }
  return authStore.apiBaseUrl.replace(/^https?:\/\//, '')
})

const openSplitDiff = async () => {
  const firstDiff = diffStore.changedFiles[0]
  if (firstDiff) {
    await workspaceStore.openFile(firstDiff.relativePath, 'diff').catch(() => undefined)
  }
  layoutStore.switchToSplit('editor')
}

const openSplitTerminal = () => {
  layoutStore.switchToSplit('terminal')
}

const handleSelectConcurrentSession = async (sessionId: string, workspaceRoot: string) => {
  try {
    await agentStore.selectSession(sessionId, workspaceRoot || undefined)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换并发会话失败')
  }
}

const handleStopConcurrentSession = async (sessionId: string) => {
  try {
    await agentStore.stopTask(sessionId)
    message.success('已中止该后台并发任务')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '中止后台任务失败')
  }
}

const handleToggleTerminal = () => {
  if (terminalStore.dockVisible && terminalStore.activeTab === 'terminal') {
    terminalStore.toggleDock()
    return
  }
  terminalStore.setActiveTab('terminal')
}

const handleRevertCheckpoint = async (turnId: string, label: string) => {
  try {
    await diffStore.revertTurn(turnId)
    message.success(`已回退至 ${label} 之前的文件基线`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : 'Checkpoint 回退失败')
  }
}
</script>

<style scoped>
.overview-rail {
  width: 224px;
  min-width: 204px;
  height: 100%;
  padding: 0;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  overflow: hidden;
}

.overview-card {
  flex: 1;
  min-height: 0;
  border-radius: 0;
  border: none;
  border-left: 1px solid var(--erj-border-hairline);
  background: var(--erj-rail-bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.overview-scroll {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.rail-block {
  padding: 10px 12px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.rail-block:last-child {
  border-bottom: none;
}

.block-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 2px;
}

.block-head.space-between {
  justify-content: space-between;
}

.head-icon-btn {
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

.head-icon-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.block-title {
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  font-weight: 500;
  line-height: 1.4;
  color: var(--erj-ink-subtle);
}

.block-count {
  font-size: 13px;
  color: var(--erj-ink-subtle);
}

.nav-rows,
.plain-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.overview-row {
  min-height: 30px;
  padding: 4px 7px;
  margin: 0 -7px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.13s ease, color 0.13s ease;
}

.overview-row.compact {
  min-height: 28px;
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
}

.overview-row:hover,
.overview-row.active {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.plain-row {
  min-height: 28px;
  padding: 3px 6px;
  margin: 0 -6px;
  border-radius: 6px;
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  display: flex;
  align-items: center;
  gap: 7px;
}

.plain-row:hover {
  background: var(--erj-surface-subtle);
}

.row-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.row-label {
  flex: 1;
  min-width: 0;
  color: var(--erj-ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.overview-row:hover .row-label {
  color: var(--erj-ink-primary);
}

.row-stat {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  flex-shrink: 0;
}

.row-stat .add {
  color: var(--erj-mint);
}

.row-stat .del {
  color: var(--erj-coral);
}

.undo-icon-btn {
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.12s ease, color 0.12s ease;
}

.plain-row:hover .undo-icon-btn {
  opacity: 1;
}

.undo-icon-btn:hover {
  color: var(--erj-coral);
}

.inline-tree-wrap {
  margin-top: 4px;
  height: 210px;
  border-radius: 8px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-stage-bg);
  overflow: hidden;
}

.block-empty {
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  line-height: 1.45;
  color: var(--erj-ink-subtle);
  padding: 2px 0;
}

.progress-summary-box {
  min-height: 32px;
  padding: 4px 9px;
  border-radius: 7px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-stage-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.summary-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
}

.summary-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.summary-icon.ok {
  color: var(--erj-mint);
}

.summary-icon.warn {
  color: var(--erj-amber);
}

.summary-state {
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  font-weight: 500;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.summary-pct {
  font-size: 13px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.tick-track {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 1px 3px;
}

.track-tick {
  width: 2px;
  height: 8px;
  border-radius: 1px;
  background: var(--erj-border-strong);
  opacity: 0.35;
}

.track-tick.filled {
  background: var(--erj-accent);
  opacity: 0.9;
}

.track-tick.filled.complete {
  background: var(--erj-mint);
  opacity: 0.85;
}

.track-tick.failed {
  background: var(--erj-coral);
  opacity: 0.78;
}

.step-list {
  list-style: none;
  margin: 2px 0 0;
  padding: 0 0 6px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.step-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  line-height: 1.4;
  color: var(--erj-ink-muted);
}

.step-mark {
  flex-shrink: 0;
  color: var(--erj-ink-subtle);
}

.step-mark.spin {
  color: var(--erj-accent);
  animation: erj-spin 0.9s linear infinite;
}

@keyframes erj-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.step-mark.ok {
  color: var(--erj-ink-muted);
}

.step-mark.warn {
  color: var(--erj-amber);
}

.step-mark.err {
  color: var(--erj-coral);
}

.step-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.overview-foot {
  min-height: 34px;
  padding: 5px 12px 7px;
  border-top: 1px solid var(--erj-border-hairline);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  color: var(--erj-ink-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.foot-calls {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
</style>
