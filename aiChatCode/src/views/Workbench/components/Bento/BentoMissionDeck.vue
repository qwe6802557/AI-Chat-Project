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

        <!-- 分区 3：后台任务 -->
        <section class="rail-block">
          <div class="block-head">
            <span class="block-title">后台任务</span>
            <span class="block-count mono-num">2</span>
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
              <span class="row-label">
                {{ isLocalDevHost ? `Vite Dev (${localHostLabel})` : '本地集成终端' }}
              </span>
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
                <CheckCircle2
                  v-if="agentStore.activeTaskSteps.percent === 100"
                  :size="13"
                  :stroke-width="1.6"
                  class="summary-icon ok"
                />
                <Clock3 v-else :size="13" :stroke-width="1.6" class="summary-icon" />
                <span class="summary-state">
                  {{ agentStore.activeTaskSteps.percent === 100 ? '已完成' : '执行中' }}
                </span>
              </div>
              <span class="summary-pct mono-num">
                {{ agentStore.activeTaskSteps.percent }}%
              </span>
            </div>

            <div class="tick-track" aria-hidden="true">
              <span
                v-for="idx in 24"
                :key="idx"
                :class="[
                  'track-tick',
                  {
                    filled: idx <= filledTicks,
                    complete: agentStore.activeTaskSteps.percent === 100,
                  },
                ]"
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
                <Loader2 v-else :size="11.5" :stroke-width="1.6" class="step-mark" />

                <span class="step-name" :title="step.summary || step.title">
                  {{ step.title }}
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
          <ChevronRight :size="11" :stroke-width="1.6" />
        </span>
      </footer>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { message } from 'ant-design-vue'
import {
  Blocks,
  Check,
  CheckCircle2,
  ChevronRight,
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
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useTerminalStore } from '@/stores/terminal'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import FileTreePanel from '../Explorer/FileTreePanel.vue'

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

const filledTicks = computed(() =>
  Math.round((agentStore.activeTaskSteps.percent / 100) * 24),
)

const isLocalDevHost = computed(() => {
  if (typeof window === 'undefined') return false
  return ['localhost', '127.0.0.1'].includes(window.location.hostname)
})

const localHostLabel = computed(() =>
  typeof window !== 'undefined' ? window.location.host : 'localhost:5174',
)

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

const handleToggleTerminal = () => {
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
  font-size: 14px;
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
  font-size: 14px;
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
  font-size: 14px;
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
  font-size: 14px;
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
}

.summary-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.summary-icon {
  color: var(--erj-ink-muted);
}

.summary-icon.ok {
  color: var(--erj-mint);
}

.summary-state {
  font-family: var(--erj-font-body);
  font-size: 14px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.summary-pct {
  font-size: 13px;
  color: var(--erj-ink-subtle);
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

.step-list {
  list-style: none;
  margin: 2px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.step-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--erj-font-body);
  font-size: 14px;
  line-height: 1.4;
  color: var(--erj-ink-muted);
}

.step-mark {
  flex-shrink: 0;
  color: var(--erj-ink-subtle);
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
  font-size: 14px;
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
