<template>
  <aside class="inspector-rail" :style="width ? { width: `${width}px` } : undefined">
    <header class="inspector-head">
      <span class="inspector-title">上下文检查器</span>
      <div class="inspector-head-acts">
        <button
          type="button"
          class="head-icon-btn"
          :class="{ active: layoutStore.overviewDrawer === 'files' }"
          title="展开 / 收起工作区文件树"
          @click="layoutStore.toggleOverviewDrawer('files')"
        >
          <Folder :size="14" :stroke-width="1.5" />
        </button>
        <button
          type="button"
          class="head-icon-btn"
          title="收起检查器"
          @click="layoutStore.toggleRightOverview()"
        >
          <PanelRightClose :size="14" :stroke-width="1.5" />
        </button>
      </div>
    </header>

    <div class="inspector-scroll-wrap">
      <div v-if="canScrollUp" class="scroll-fade is-top" aria-hidden="true" />
      <div ref="inspectorScrollRef" class="inspector-scroll" @scroll="syncInspectorScroll">
        <section v-if="layoutStore.overviewDrawer === 'files'" class="inspector-block">
        <div class="block-head">
          <span class="block-title">工作区文件</span>
        </div>
        <div class="inline-tree-shell">
          <div v-if="canTreeScrollUp" class="tree-scroll-fade is-top" aria-hidden="true" />
          <div ref="inlineTreeRef" class="inline-tree-wrap" @scroll="syncTreeScroll">
            <FileTreePanel />
          </div>
          <div v-if="canTreeScrollDown" class="tree-scroll-fade is-bottom" aria-hidden="true" />
        </div>
      </section>

      <ConcurrentMissionSection
        :missions="agentStore.concurrentMissions"
        @select-session="handleSelectConcurrentSession"
        @stop-session="handleStopConcurrentSession"
      />

      <!-- 变更文件事实区 -->
      <section class="inspector-block">
        <div class="block-head space-between">
          <span class="block-title-row">
            <span class="block-title">本轮变更</span>
            <span v-if="diffStore.changedFiles.length > 0" class="block-count mono-num">
              {{ diffStore.changedFiles.length }}
            </span>
          </span>
          <button
            v-if="diffStore.changedFiles.length > 0"
            type="button"
            class="block-link-btn"
            @click="openSplitDiff()"
          >
            分屏审查
          </button>
        </div>

        <div v-if="diffStore.changedFiles.length > 0" class="plain-list">
          <div
            v-for="file in diffStore.changedFiles"
            :key="file.relativePath"
            class="change-row"
            :title="file.relativePath"
            @click="openSplitDiff(file.relativePath)"
          >
            <span class="row-label mono-num">{{ shortPath(file.relativePath) }}</span>
            <span class="row-stat mono-num">
              <span v-if="file.additions > 0" class="add">+{{ file.additions }}</span>
              <span v-if="file.deletions > 0" class="del">-{{ file.deletions }}</span>
            </span>
            <button
              type="button"
              class="undo-icon-btn"
              title="撤回此文件改动"
              @click.stop="handleRevertFile(file.relativePath)"
            >
              <RotateCcw :size="12.5" :stroke-width="1.5" />
            </button>
          </div>
        </div>
        <div v-else class="block-empty">当前会话暂无未审查文件改动</div>
      </section>

      <!-- 执行步骤与快照时间线（无装饰刻度条、无旋转 Loader2） -->
      <section v-if="agentStore.activeTaskSteps.total > 0 || diffStore.checkpoints.length > 0" class="inspector-block">
        <div class="block-head space-between">
          <span class="block-title-row">
            <span class="block-title">执行追踪</span>
            <span class="block-count mono-num">
              {{ agentStore.activeTaskSteps.completed }}/{{ agentStore.activeTaskSteps.total }}
            </span>
          </span>
          <span class="state-chip mono-num" :class="progressToneClass">
            <span v-if="isTaskActive" class="erj-breathe-dot" aria-hidden="true" />
            <span>{{ progressStatusText }}</span>
          </span>
        </div>

        <ul v-if="agentStore.activeTaskSteps.items.length > 0" class="step-list">
          <li
            v-for="step in agentStore.activeTaskSteps.items"
            :key="step.id"
            class="step-item"
          >
            <Check
              v-if="step.status === 'success'"
              :size="12"
              :stroke-width="1.5"
              class="step-mark ok"
            />
            <Clock3
              v-else-if="step.status === 'pending_approval'"
              :size="12"
              :stroke-width="1.5"
              class="step-mark warn"
            />
            <XCircle
              v-else-if="step.status === 'error' || step.status === 'rejected'"
              :size="12"
              :stroke-width="1.5"
              class="step-mark err"
            />
            <span v-else class="erj-breathe-dot step-dot" aria-hidden="true" />

            <span class="step-name mono-num" :title="step.summary || step.title">
              {{ formatStepLabel(step) }}
            </span>
          </li>
        </ul>

        <div v-if="diffStore.checkpoints.length > 0" class="checkpoint-sub">
          <div class="sub-label">
            <span>快照基线</span>
            <span class="mono-num">{{ diffStore.checkpoints.length }}</span>
          </div>
          <div class="plain-list">
            <div
              v-for="cp in diffStore.checkpoints"
              :key="cp.turnId"
              class="plain-row"
            >
              <History :size="12.5" :stroke-width="1.5" class="row-icon" />
              <span class="row-label mono-num" :title="cp.summary">
                {{ cp.label }} · {{ cp.summary }}
              </span>
              <button
                type="button"
                class="undo-icon-btn"
                title="回退此快照轮次改动"
                @click="handleRevertCheckpoint(cp.turnId, cp.label)"
              >
                <RotateCcw :size="12.5" :stroke-width="1.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 只读工作区事实表 -->
      <section class="inspector-block">
        <div class="block-head">
          <span class="block-title">工作区事实</span>
        </div>

        <dl class="facts-grid mono-num">
          <div class="fact-row">
            <dt>环境</dt>
            <dd>{{ workspaceStore.isRemoteWorkspace ? `SSH · ${remoteHostLabel}` : '本机工作区' }}</dd>
          </div>
          <div v-if="workspaceStore.gitSummary.isGitRepo" class="fact-row">
            <dt>分支</dt>
            <dd :title="workspaceStore.gitSummary.branch || 'HEAD'">
              {{ workspaceStore.gitSummary.branch || 'HEAD' }}
              <template v-if="workspaceStore.gitSummary.dirtyCount > 0">
                · {{ workspaceStore.gitSummary.dirtyCount }} 改
              </template>
            </dd>
          </div>
          <div class="fact-row is-link" @click="appearanceStore.openSettings('models')">
            <dt>推理通道</dt>
            <dd :title="activeEndpointLabel">
              {{ layoutStore.isByokActive ? 'BYOK 直连' : 'ERJ 网关' }}
            </dd>
          </div>
          <div
            class="fact-row is-link"
            :title="pluginsStore.pluginSummaryTooltip"
            @click="layoutStore.openPluginsView({ segment: 'installed', manageTab: null })"
          >
            <dt>扩展能力</dt>
            <dd>
              {{ pluginsStore.activePluginBadgeCount }} 插件 ·
              {{ ecosystemStore.activeEcosystemCount }} 扩展
            </dd>
          </div>
        </dl>
      </section>
      </div>
      <div v-if="canScrollDown" class="scroll-fade is-bottom" aria-hidden="true" />
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  Check,
  Clock3,
  Folder,
  History,
  PanelRightClose,
  RotateCcw,
  XCircle,
} from 'lucide-vue-next'
import type { LocalToolStep } from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useEcosystemStore } from '@/stores/ecosystem'
import { usePluginsStore } from '@/stores/plugins'
import { useSshStore } from '@/stores/ssh'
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
const ecosystemStore = useEcosystemStore()
const pluginsStore = usePluginsStore()
const sshStore = useSshStore()
const workspaceStore = useWorkspaceStore()
const layoutStore = useWorkbenchLayoutStore()

const inspectorScrollRef = ref<HTMLElement | null>(null)
const inlineTreeRef = ref<HTMLElement | null>(null)
const canScrollUp = ref(false)
const canScrollDown = ref(false)
const canTreeScrollUp = ref(false)
const canTreeScrollDown = ref(false)
let inspectorResizeObserver: ResizeObserver | null = null
let inspectorMutationObserver: MutationObserver | null = null
let treeResizeObserver: ResizeObserver | null = null
let treeMutationObserver: MutationObserver | null = null

const syncInspectorScroll = () => {
  const el = inspectorScrollRef.value
  if (!el) {
    canScrollUp.value = false
    canScrollDown.value = false
    return
  }
  canScrollUp.value = el.scrollTop > 4
  canScrollDown.value = el.scrollHeight - el.clientHeight - el.scrollTop > 4
}

const syncTreeScroll = () => {
  const el = inlineTreeRef.value
  if (!el) {
    canTreeScrollUp.value = false
    canTreeScrollDown.value = false
    return
  }
  canTreeScrollUp.value = el.scrollTop > 4
  canTreeScrollDown.value = el.scrollHeight - el.clientHeight - el.scrollTop > 4
}

const attachTreeObservers = () => {
  treeResizeObserver?.disconnect()
  treeMutationObserver?.disconnect()
  treeResizeObserver = null
  treeMutationObserver = null
  const el = inlineTreeRef.value
  if (!el) {
    canTreeScrollUp.value = false
    canTreeScrollDown.value = false
    return
  }
  syncTreeScroll()
  if (typeof ResizeObserver !== 'undefined') {
    treeResizeObserver = new ResizeObserver(() => syncTreeScroll())
    treeResizeObserver.observe(el)
  }
  if (typeof MutationObserver !== 'undefined') {
    treeMutationObserver = new MutationObserver(() => syncTreeScroll())
    treeMutationObserver.observe(el, { childList: true, subtree: true })
  }
}

watch(
  () => [
    layoutStore.overviewDrawer,
    diffStore.changedFiles.length,
    agentStore.activeTaskSteps.total,
    diffStore.checkpoints.length,
  ],
  async () => {
    await nextTick()
    syncInspectorScroll()
    attachTreeObservers()
  },
)

onMounted(() => {
  syncInspectorScroll()
  attachTreeObservers()
  const el = inspectorScrollRef.value
  if (!el) return
  if (typeof ResizeObserver !== 'undefined') {
    inspectorResizeObserver = new ResizeObserver(() => syncInspectorScroll())
    inspectorResizeObserver.observe(el)
  }
  if (typeof MutationObserver !== 'undefined') {
    inspectorMutationObserver = new MutationObserver(() => syncInspectorScroll())
    inspectorMutationObserver.observe(el, { childList: true, subtree: true })
  }
})

onBeforeUnmount(() => {
  inspectorResizeObserver?.disconnect()
  inspectorResizeObserver = null
  inspectorMutationObserver?.disconnect()
  inspectorMutationObserver = null
  treeResizeObserver?.disconnect()
  treeResizeObserver = null
  treeMutationObserver?.disconnect()
  treeMutationObserver = null
})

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
  if (failedStepsCount.value > 0) return `${failedStepsCount.value} 项异常`
  return '已完成'
})

const progressToneClass = computed(() => {
  if (isTaskActive.value) return 'is-active'
  if (failedStepsCount.value > 0) return 'is-warn'
  return 'is-ok'
})

const remoteHostLabel = computed(() =>
  workspaceStore.activeSshHostId
    ? sshStore.getHostLabel(workspaceStore.activeSshHostId)
    : '远端',
)

const activeEndpointLabel = computed(() => {
  if (layoutStore.isByokActive) {
    return layoutStore.byokConfig.baseUrl.replace(/^https?:\/\//, '')
  }
  return authStore.apiBaseUrl.replace(/^https?:\/\//, '')
})

const shortPath = (relPath: string): string => {
  const parts = relPath.replace(/\\/g, '/').split('/')
  return parts.length > 2 ? `${parts[parts.length - 2]}/${parts[parts.length - 1]}` : relPath
}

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
    if (base) return `Read ${base}`
  } else if (step.name === 'edit_file' || step.name === 'write_file') {
    const base = pickPathBase(args.path ?? args.relativePath)
    if (base) return `Edit ${base}`
  } else if (step.name === 'list_dir') {
    const base = pickPathBase(args.path ?? args.relativePath)
    if (base) return `List ${base}`
  } else if (step.name === 'grep_search') {
    const q = typeof args.query === 'string' ? args.query : typeof args.pattern === 'string' ? args.pattern : ''
    if (q.trim()) return `Search ${q.trim()}`
  } else if (step.name === 'run_command') {
    const cmd = typeof args.command === 'string' ? args.command.trim() : ''
    if (cmd) return `Run ${cmd}`
  } else if (step.name === 'load_skill') {
    const name = typeof args.name === 'string' ? args.name.trim() : ''
    if (name) return `Skill ${name}`
  }
  return step.title
}

const openSplitDiff = async (targetPath?: string) => {
  const relPath = targetPath || diffStore.changedFiles[0]?.relativePath
  if (relPath) {
    await workspaceStore.openFile(relPath, 'diff').catch(() => undefined)
  }
  layoutStore.switchToSplit('editor')
}

const handleRevertFile = async (relativePath: string) => {
  try {
    await diffStore.revertFile(relativePath)
    message.success(`已撤回 ${relativePath} 的改动`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '撤回改动失败')
  }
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
.inspector-rail {
  width: 252px;
  min-width: 220px;
  height: 100%;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  background: var(--erj-bg-chrome);
  border-left: 1px solid var(--erj-border-subtle);
  overflow: hidden;
}

.inspector-head {
  height: 36px;
  padding: 0 10px 0 12px;
  border-bottom: 1px solid var(--erj-border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.inspector-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
}

.inspector-head-acts {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.head-icon-btn {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.head-icon-btn:hover,
.head-icon-btn.active {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.inspector-scroll-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.inspector-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  display: flex;
  flex-direction: column;
}

.scroll-fade {
  position: absolute;
  left: 0;
  right: 7px;
  height: 22px;
  pointer-events: none;
  z-index: 2;
}

.scroll-fade.is-top {
  top: 0;
  background: linear-gradient(to bottom, var(--erj-bg-chrome), transparent);
}

.scroll-fade.is-bottom {
  bottom: 0;
  background: linear-gradient(to top, var(--erj-bg-chrome), transparent);
}

.inspector-block {
  padding: 12px;
  border-bottom: 1px solid var(--erj-border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.inspector-block:last-child {
  border-bottom: none;
}

.block-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.block-head.space-between {
  justify-content: space-between;
}

.block-title-row {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.block-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-ink-subtle);
}

.block-count {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.block-link-btn {
  border: none;
  background: transparent;
  color: var(--erj-link-ink);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  padding: 1px 4px;
  border-radius: var(--erj-radius-xs);
}

.block-link-btn:hover {
  background: var(--erj-accent-soft);
}

.inline-tree-shell {
  position: relative;
  border: 1px solid var(--erj-border-subtle);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-bg-canvas);
  overflow: hidden;
}

.inline-tree-wrap {
  max-height: 260px;
  overflow-y: auto;
}

.tree-scroll-fade {
  position: absolute;
  left: 0;
  right: 7px;
  height: 22px;
  pointer-events: none;
  z-index: 2;
}

.tree-scroll-fade.is-top {
  top: 0;
  background: linear-gradient(to bottom, var(--erj-bg-canvas), transparent);
}

.tree-scroll-fade.is-bottom {
  bottom: 0;
  background: linear-gradient(to top, var(--erj-bg-canvas), transparent);
}

.plain-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.change-row,
.plain-row {
  min-height: 26px;
  padding: 3px 6px;
  margin: 0 -6px;
  border-radius: var(--erj-radius-sm);
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.change-row {
  cursor: pointer;
}

.change-row:hover,
.plain-row:hover {
  background: var(--erj-bg-hover);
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

.change-row:hover .row-label {
  color: var(--erj-ink-primary);
}

.row-stat {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  flex-shrink: 0;
}

.row-stat .add {
  color: var(--erj-mint);
}

.row-stat .del {
  color: var(--erj-coral);
}

.undo-icon-btn {
  width: 20px;
  height: 20px;
  border: none;
  border-radius: var(--erj-radius-xs);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  flex-shrink: 0;
  transition: opacity 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.change-row:hover .undo-icon-btn,
.plain-row:hover .undo-icon-btn {
  opacity: 1;
}

.undo-icon-btn:hover {
  color: var(--erj-coral);
  background: var(--erj-coral-soft);
}

.state-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.state-chip.is-active {
  color: var(--erj-link-ink);
}

.state-chip.is-ok {
  color: var(--erj-mint);
}

.state-chip.is-warn {
  color: var(--erj-amber);
}

.step-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.step-item {
  min-height: 22px;
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
}

.step-mark {
  flex-shrink: 0;
}

.step-mark.ok {
  color: var(--erj-mint);
}

.step-mark.warn {
  color: var(--erj-amber);
}

.step-mark.err {
  color: var(--erj-coral);
}

.step-dot {
  margin: 0 3px;
}

.step-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.checkpoint-sub {
  margin-top: 4px;
  padding-top: 8px;
  border-top: 1px solid var(--erj-border-subtle);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sub-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.facts-grid {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.fact-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 22px;
  padding: 2px 6px;
  margin: 0 -6px;
  border-radius: var(--erj-radius-xs);
  font-size: 11.5px;
}

.fact-row.is-link {
  cursor: pointer;
}

.fact-row.is-link:hover {
  background: var(--erj-bg-hover);
}

.fact-row dt {
  margin: 0;
  color: var(--erj-ink-subtle);
  font-family: var(--erj-font-body);
  flex-shrink: 0;
}

.fact-row dd {
  margin: 0;
  color: var(--erj-ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
}

.block-empty {
  font-size: 12px;
  color: var(--erj-ink-subtle);
}
</style>
