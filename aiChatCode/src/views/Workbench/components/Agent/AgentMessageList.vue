<template>
  <div ref="scrollRef" class="message-list" :class="{ 'is-centered': centered }">
    <div class="message-track">
      <div v-if="messages.length === 0" class="empty-agent-state">
        <div class="launch-emblem" aria-hidden="true">
          <svg
            class="watermark-svg"
            viewBox="0 0 96 56"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M31 15C21.6 15 14 21 14 28.5C14 36 21.6 42 31 42C41.2 42 46.2 33.4 49 28.5C51.8 23.6 56.8 15 67 15C75.8 15 82 21 82 28.5C82 36 75.8 42 67 42C61.8 42 57.6 39.8 54.4 36.2"
              stroke="currentColor"
              stroke-width="1.65"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <path
              d="M67 42L73.5 47.5L72.2 40.4"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <circle cx="31" cy="28.5" r="2.2" fill="currentColor" opacity="0.7" />
            <circle cx="66.5" cy="28.5" r="2.2" fill="currentColor" opacity="0.7" />
          </svg>
        </div>

        <div class="launch-context-meta mono-num">
          <span class="ctx-repo">{{ launchContextLabel }}</span>
          <template v-if="launchBranchLabel">
            <span class="ctx-sep">·</span>
            <span class="ctx-branch">{{ launchBranchLabel }}</span>
          </template>
        </div>

        <h1 class="empty-heading">
          {{ standalone ? '新自由会话' : '派发编码任务' }}
        </h1>

        <div class="starter-list">
          <button
            v-for="item in activeStarterPrompts"
            :key="item"
            type="button"
            class="starter-row"
            @click="emit('pick-prompt', item)"
          >
            <ArrowUpRight :size="13" :stroke-width="1.5" class="starter-arrow" />
            <span>{{ item }}</span>
          </button>
        </div>

        <div class="empty-shortcuts mono-num">
          <template v-if="standalone">
            <span><kbd>Ctrl+V</kbd> 截图</span>
            <span class="dot">·</span>
            <span><kbd>/</kbd> 技能</span>
          </template>
          <template v-else>
            <span><kbd>Ctrl+K</kbd> 命令与文件</span>
            <span class="dot">·</span>
            <span><kbd>@</kbd> 引用代码</span>
            <span class="dot">·</span>
            <span><kbd>/</kbd> 技能</span>
          </template>
        </div>
      </div>

      <div
        v-for="msg in messages"
        :key="msg.id"
        :class="['msg-row', `role-${msg.role}`]"
      >
        <div v-if="msg.role === 'user'" class="user-prompt-block">
          <MessageImageGallery
            v-if="msg.images && msg.images.length > 0"
            :images="msg.images"
            :session-id="sessionId"
            @open-lightbox="openLightbox"
          />
          <div v-if="msg.content" class="user-prompt-text">{{ msg.content }}</div>
        </div>

        <div v-else class="assistant-block">
          <ReasoningCollapseCard
            v-if="msg.reasoning"
            :content="msg.reasoning"
            :status="msg.reasoningStatus"
          />

          <template v-for="seg in getRenderSegments(msg)" :key="seg.key">
            <div v-if="seg.kind === 'tools'" class="tool-steps-stack">
              <button
                v-if="shouldShowToolGroupToggle(seg.steps)"
                type="button"
                class="tool-group-toggle"
                @click="toggleToolGroup(seg.key)"
              >
                <ChevronRight
                  :size="13.5"
                  :stroke-width="1.7"
                  :class="['group-chevron', { rotated: !isToolGroupCollapsed(seg.key, seg.steps) }]"
                />
                <span class="group-summary">{{ formatToolGroupSummary(seg.steps) }}</span>
                <span class="group-hint">
                  {{ isToolGroupCollapsed(seg.key, seg.steps) ? '展开明细' : '收起' }}
                </span>
              </button>

              <ToolStepCard
                v-for="step in getVisibleToolSteps(seg.key, seg.steps)"
                :key="step.id"
                :step="step"
                @open-diff="(p) => emit('open-diff', p)"
              />
            </div>

            <div
              v-else
              class="markdown-body"
              @click="handleMarkdownClick($event, msg)"
              @keydown="handleMarkdownKeydown($event, msg)"
              v-html="renderSafeMarkdown(seg.content)"
            />
          </template>

          <InlineDiffPreviewCard
            v-for="diff in getInlineDiffsForMessage(msg)"
            :key="`${msg.id}-${diff.relativePath}`"
            :diff="diff"
            @open-diff="(p) => emit('open-diff', p)"
          />

          <PlanApprovalCard
            v-if="msg.proposedPlan"
            :plan="msg.proposedPlan"
            :executor-model-id="defaultExecutorModelId"
            :model-options="modelOptions"
            :disabled="isRunning"
            @approve="(execId) => emit('approve-plan', msg.id, execId)"
            @revise="(plan) => emit('revise-plan', plan)"
            @open-file="(p) => emit('open-file', p)"
          />

          <div v-if="msg.error" class="msg-error">{{ msg.error }}</div>

          <div v-if="msg.status === 'stopped'" class="msg-stopped-note">
            已停止当前任务生成
          </div>

          <div
            v-if="getStreamingCueText(msg)"
            class="streaming-cue"
            role="status"
            aria-live="polite"
          >
            <span class="kinetic-bars" aria-hidden="true">
              <span class="k-bar" />
              <span class="k-bar" />
              <span class="k-bar" />
            </span>
            <span class="cue-text">{{ getStreamingCueText(msg) }}</span>
            <span class="cue-elapsed mono-num">{{ formattedElapsed }}</span>
          </div>

          <div v-if="msg.content && msg.status !== 'streaming'" class="assistant-actions">
            <button
              type="button"
              class="turn-act-btn"
              title="复制回复内容"
              @click="copyMessage(msg.content)"
            >
              <Copy :size="13.5" :stroke-width="1.6" />
            </button>
            <span class="turn-age mono-num">{{ formatAge(msg.timestamp) }}</span>
          </div>
        </div>
      </div>

      <div
        v-if="showPreStreamCue"
        class="msg-row role-assistant"
      >
        <div class="streaming-cue" role="status" aria-live="polite">
          <span class="kinetic-bars" aria-hidden="true">
            <span class="k-bar" />
            <span class="k-bar" />
            <span class="k-bar" />
          </span>
          <span class="cue-text">正在建立连接并分析任务...</span>
          <span class="cue-elapsed mono-num">{{ formattedElapsed }}</span>
        </div>
      </div>
    </div>

    <ImageLightboxModal
      :open="lightboxOpen"
      :items="lightboxItems"
      :initial-index="lightboxIndex"
      @close="lightboxOpen = false"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { ArrowUpRight, ChevronRight, Copy } from 'lucide-vue-next'
import type {
  FileDiffRecord,
  LocalAgentMessage,
  LocalToolStep,
  ProposedExecutionPlan,
} from '../../../../../electron/ipc/protocol'
import { useAppearanceStore } from '@/stores/appearance'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useWorkspaceStore } from '@/stores/workspace'
import { renderSafeMarkdown } from '@/utils/markdown'
import InlineDiffPreviewCard from './InlineDiffPreviewCard.vue'
import ImageLightboxModal from './ImageLightboxModal.vue'
import MessageImageGallery, { type LightboxImageItem } from './MessageImageGallery.vue'
import PlanApprovalCard, { type PlanModelOption } from './PlanApprovalCard.vue'
import ReasoningCollapseCard from './ReasoningCollapseCard.vue'
import ToolStepCard from './ToolStepCard.vue'

const STARTER_PROMPTS = [
  '梳理当前工作区核心模块结构与关键调用链路',
  '审查未提交代码中的边界异常与类型隐患',
  '定位失败的单元测试并生成最小改动 Diff',
]

const STANDALONE_STARTER_PROMPTS = [
  '粘贴界面截图或报错图，帮我分析原因并给出修复方案',
  '对比两种技术架构方案的取舍并输出分步落地建议',
  '编写可复用的 TypeScript / Python 工具函数并附边界说明',
]

const props = withDefaults(
  defineProps<{
    messages: LocalAgentMessage[]
    sessionId?: string
    standalone?: boolean
    centered?: boolean
    showInlineDiff?: boolean
    defaultExecutorModelId?: string
    modelOptions?: PlanModelOption[]
    isRunning?: boolean
    isAwaitingApproval?: boolean
    currentStepIndex?: number
  }>(),
  {
    sessionId: '',
    standalone: false,
    centered: false,
    showInlineDiff: true,
    defaultExecutorModelId: '',
    modelOptions: () => [],
    isRunning: false,
    isAwaitingApproval: false,
    currentStepIndex: 0,
  },
)

const activeStarterPrompts = computed(() =>
  props.standalone ? STANDALONE_STARTER_PROMPTS : STARTER_PROMPTS,
)

export interface MessageFileOpenOptions {
  line?: number
  endLine?: number
  column?: number
  hintPaths?: string[]
}

const emit = defineEmits<{
  'open-diff': [relativePath: string]
  'open-file': [relativePath: string, options?: MessageFileOpenOptions]
  'pick-prompt': [prompt: string]
  'approve-plan': [messageId: string, executorModelId?: string]
  'revise-plan': [plan: ProposedExecutionPlan]
}>()

const appearanceStore = useAppearanceStore()
const diffStore = useDiffReviewStore()
const workspaceStore = useWorkspaceStore()
const scrollRef = ref<HTMLElement | null>(null)
const runStartedAt = ref<number>(0)
const elapsedMs = ref<number>(0)
const expandedToolGroups = ref<Record<string, boolean>>({})
const lightboxOpen = ref(false)
const lightboxItems = ref<LightboxImageItem[]>([])
const lightboxIndex = ref(0)
let elapsedTimer: ReturnType<typeof setInterval> | null = null

const openLightbox = (items: LightboxImageItem[], activeIndex: number) => {
  lightboxItems.value = items
  lightboxIndex.value = activeIndex
  lightboxOpen.value = true
}

const TOOL_COLLAPSE_THRESHOLD = 3

type RenderTimelineSegment =
  | { key: string; kind: 'text'; content: string }
  | { key: string; kind: 'tools'; steps: LocalToolStep[] }

/**
 * 将消息解析为按时间顺序交错渲染的分段序列：
 * - 新会话优先按 msg.segments 真实发生顺序交替呈现旁白与工具批；
 * - 历史无 segments 的持久化消息保持「工具在上、正文在下」的兼容视图。
 */
const getRenderSegments = (msg: LocalAgentMessage): RenderTimelineSegment[] => {
  const allSteps = msg.toolSteps || []
  if (msg.segments && msg.segments.length > 0) {
    const stepMap = new Map<string, LocalToolStep>()
    for (const step of allSteps) {
      stepMap.set(step.id, step)
    }

    const result: RenderTimelineSegment[] = []
    const seenStepIds = new Set<string>()

    for (const seg of msg.segments) {
      if (seg.kind === 'text') {
        if (seg.content.trim()) {
          result.push({
            key: `${msg.id}:${seg.id}`,
            kind: 'text',
            content: seg.content,
          })
        }
      } else {
        const steps: LocalToolStep[] = []
        for (const id of seg.stepIds) {
          const found = stepMap.get(id)
          if (found && !seenStepIds.has(id)) {
            seenStepIds.add(id)
            steps.push(found)
          }
        }
        if (steps.length > 0) {
          result.push({
            key: `${msg.id}:${seg.id}`,
            kind: 'tools',
            steps,
          })
        }
      }
    }

    const orphanSteps = allSteps.filter((s) => !seenStepIds.has(s.id))
    if (orphanSteps.length > 0) {
      result.push({
        key: `${msg.id}:orphan-tools`,
        kind: 'tools',
        steps: orphanSteps,
      })
    }

    if (result.length > 0) return result
  }

  const legacy: RenderTimelineSegment[] = []
  if (allSteps.length > 0) {
    legacy.push({ key: `${msg.id}:legacy-tools`, kind: 'tools', steps: allSteps })
  }
  if (msg.content) {
    legacy.push({ key: `${msg.id}:legacy-text`, kind: 'text', content: msg.content })
  }
  return legacy
}

/**
 * 判断单个工具分段是否需要展示折叠摘要条（>3 步且非详细展开模式）
 */
const shouldShowToolGroupToggle = (steps: LocalToolStep[]): boolean =>
  steps.length > TOOL_COLLAPSE_THRESHOLD

const isToolGroupCollapsed = (segKey: string, steps: LocalToolStep[]): boolean => {
  if (!shouldShowToolGroupToggle(steps)) return false
  if (appearanceStore.sessionDetailMode === 'detailed') return false
  return !expandedToolGroups.value[segKey]
}

const toggleToolGroup = (segKey: string) => {
  expandedToolGroups.value = {
    ...expandedToolGroups.value,
    [segKey]: !expandedToolGroups.value[segKey],
  }
}

/**
 * 折叠状态下仍保持正在执行或等待审批的工具步骤可见，避免遮挡实时进度与人工确认
 */
const getVisibleToolSteps = (segKey: string, steps: LocalToolStep[]): LocalToolStep[] => {
  if (!isToolGroupCollapsed(segKey, steps)) return steps
  return steps.filter(
    (s) =>
      s.status === 'calling' ||
      s.status === 'executing' ||
      s.status === 'pending_approval',
  )
}

/**
 * 聚合多步工具调用的紧凑摘要（对齐 Antigravity 折叠条样式）
 */
const formatToolGroupSummary = (steps: LocalToolStep[]): string => {
  let reads = 0
  let searches = 0
  let edits = 0
  let commands = 0
  let failed = 0
  for (const s of steps) {
    if (s.status === 'error' || s.status === 'rejected') failed += 1
    if (s.name === 'read_file' || s.name === 'load_skill') reads += 1
    else if (s.name === 'grep_search' || s.name === 'list_dir' || s.name === 'git_inspect') {
      searches += 1
    } else if (s.name === 'edit_file' || s.name === 'write_file') edits += 1
    else if (s.name === 'run_command' || s.name === 'diagnostics_gate') commands += 1
  }
  const parts: string[] = [`已执行 ${steps.length} 步工具`]
  if (reads > 0) parts.push(`读取 ${reads}`)
  if (searches > 0) parts.push(`检索 ${searches}`)
  if (edits > 0) parts.push(`改写 ${edits}`)
  if (commands > 0) parts.push(`命令 ${commands}`)
  if (failed > 0) parts.push(`${failed} 项异常`)
  return parts.join(' · ')
}

/**
 * 收集该消息工具调用涉及的真实文件路径，作为简写文件名消歧上下文
 */
const collectMessageHintPaths = (msg: LocalAgentMessage): string[] => {
  const hints = new Set<string>()
  for (const step of msg.toolSteps || []) {
    if (step.changedFilePath) hints.add(step.changedFilePath)
    for (const key of ['path', 'file_path', 'target_file', 'relativePath']) {
      const val = step.args?.[key]
      if (typeof val === 'string' && val.trim()) {
        hints.add(val.trim())
      }
    }
  }
  return Array.from(hints)
}

const parsePositiveAttr = (el: HTMLElement, attr: string): number | undefined => {
  const raw = el.getAttribute(attr)
  if (!raw) return undefined
  const num = Number.parseInt(raw, 10)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

const emitFileRefOpen = (fileEl: HTMLElement, msg: LocalAgentMessage): void => {
  const rawPath = fileEl.getAttribute('data-erj-file-path')
  if (!rawPath) return
  const line = parsePositiveAttr(fileEl, 'data-erj-file-line')
  const endLine = parsePositiveAttr(fileEl, 'data-erj-file-end-line')
  const column = parsePositiveAttr(fileEl, 'data-erj-file-col')
  const hintPaths = collectMessageHintPaths(msg)
  emit('open-file', rawPath, {
    line,
    endLine,
    column,
    hintPaths: hintPaths.length > 0 ? hintPaths : undefined,
  })
}

/**
 * 代理处理 Markdown 代码块一键复制与工作区文件路径点击跳转
 */
const handleMarkdownClick = async (event: MouseEvent, msg: LocalAgentMessage) => {
  const target = event.target as HTMLElement | null
  if (!target) return

  const copyBtn = target.closest<HTMLButtonElement>('.erj-code-copy-btn')
  if (copyBtn) {
    const block = copyBtn.closest('.erj-md-code-block')
    const codeText = block?.querySelector('pre code')?.textContent || ''
    if (!codeText) return
    try {
      await navigator.clipboard.writeText(codeText)
      const prev = copyBtn.textContent || '复制'
      copyBtn.textContent = '已复制'
      copyBtn.classList.add('copied')
      setTimeout(() => {
        copyBtn.textContent = prev
        copyBtn.classList.remove('copied')
      }, 1500)
    } catch {
      message.error('复制代码失败')
    }
    return
  }

  // 优先命中外层 <a> 文件链接（带完整路径与行号），再命中行内 <code> 文件路径
  const fileEl =
    target.closest<HTMLElement>('a.erj-file-link[data-erj-file-path]') ||
    target.closest<HTMLElement>('.erj-file-ref[data-erj-file-path]')
  if (fileEl) {
    event.preventDefault()
    emitFileRefOpen(fileEl, msg)
  }
}

const handleMarkdownKeydown = (event: KeyboardEvent, msg: LocalAgentMessage) => {
  if (event.key !== 'Enter' && event.key !== ' ') return
  const target = event.target as HTMLElement | null
  const fileEl = target?.closest<HTMLElement>('[data-erj-file-path]')
  if (!fileEl) return
  event.preventDefault()
  emitFileRefOpen(fileEl, msg)
}

const stopElapsedTimer = () => {
  if (elapsedTimer) {
    clearInterval(elapsedTimer)
    elapsedTimer = null
  }
}

watch(
  () => props.isRunning,
  (running) => {
    if (running) {
      runStartedAt.value = Date.now()
      elapsedMs.value = 0
      stopElapsedTimer()
      elapsedTimer = setInterval(() => {
        elapsedMs.value = Date.now() - runStartedAt.value
      }, 150)
    } else {
      stopElapsedTimer()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  stopElapsedTimer()
})

const formattedElapsed = computed(() => `${(elapsedMs.value / 1000).toFixed(1)}s`)

const showPreStreamCue = computed(() => {
  if (!props.isRunning || props.isAwaitingApproval) return false
  const last = props.messages[props.messages.length - 1]
  return !last || last.role !== 'assistant' || last.status !== 'streaming'
})

const getStreamingCueText = (msg: LocalAgentMessage): string => {
  if (msg.status !== 'streaming' || props.isAwaitingApproval) return ''
  const steps = msg.toolSteps || []
  const hasActiveTool = steps.some(
    (s) =>
      s.status === 'calling' ||
      s.status === 'executing' ||
      s.status === 'pending_approval',
  )
  if (hasActiveTool) return ''
  if (msg.reasoningStatus === 'thinking' && msg.reasoning) return ''

  if (!msg.content && !msg.reasoning && steps.length === 0) {
    return '正在思考与分析工作区...'
  }
  if (steps.length > 0 && !msg.content) {
    return props.currentStepIndex > 1
      ? `第 ${props.currentStepIndex} 步推理中...`
      : '正在整合工具结果...'
  }
  return '正在生成回复...'
}

const launchContextLabel = computed(() => {
  if (props.standalone) return '自由对话 · 未绑定项目'
  return workspaceStore.workspaceName || '未打开工作区'
})

const launchBranchLabel = computed(() => {
  if (props.standalone || !workspaceStore.gitSummary.isGitRepo) return ''
  const branch = workspaceStore.gitSummary.branch || 'HEAD'
  const dirty = workspaceStore.gitSummary.dirtyCount
  return dirty > 0 ? `${branch} · ${dirty} 处变更` : branch
})

const getInlineDiffsForMessage = (msg: LocalAgentMessage): FileDiffRecord[] => {
  if (!props.showInlineDiff || !msg.toolSteps?.length) return []
  const seen = new Set<string>()
  const result: FileDiffRecord[] = []
  for (const step of msg.toolSteps) {
    if (!step.changedFilePath || seen.has(step.changedFilePath)) continue
    seen.add(step.changedFilePath)
    const rec = diffStore.getDiffByPath(step.changedFilePath)
    if (rec) result.push(rec)
  }
  return result
}

const formatAge = (timestamp: number): string => {
  const diffMin = Math.max(1, Math.round((Date.now() - timestamp) / 60_000))
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.round(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  return `${Math.round(diffHr / 24)}d ago`
}

const copyMessage = async (content: string) => {
  try {
    await navigator.clipboard.writeText(content)
    message.success('已复制到剪贴板')
  } catch {
    message.error('复制失败')
  }
}

watch(
  () => {
    const last = props.messages[props.messages.length - 1]
    return `${props.messages.length}:${last?.content.length || 0}:${last?.toolSteps?.length || 0}:${last?.segments?.length || 0}`
  },
  async () => {
    await nextTick()
    if (scrollRef.value) {
      scrollRef.value.scrollTop = scrollRef.value.scrollHeight
    }
  },
)
</script>

<style scoped>
.message-list {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  padding: 20px 28px 24px;
}

.message-track {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  min-height: 100%;
}

.message-list.is-centered .message-track {
  max-width: 740px;
  margin: 0 auto;
}

.empty-agent-state {
  margin: auto;
  width: 100%;
  max-width: 440px;
  padding: 24px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.launch-emblem {
  margin-bottom: 10px;
}

.watermark-svg {
  width: 48px;
  height: auto;
  display: block;
  color: var(--erj-ink-primary);
  opacity: 0.28;
  user-select: none;
  pointer-events: none;
}

.launch-context-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  margin-bottom: 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.ctx-repo {
  color: var(--erj-ink-secondary);
  font-weight: 500;
}

.ctx-sep {
  opacity: 0.45;
}

.empty-heading {
  margin: 0 0 18px;
  font-family: var(--erj-font-display);
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.empty-shortcuts {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 16px;
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
}

.empty-shortcuts kbd {
  padding: 1px 5px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  color: var(--erj-ink-muted);
  font-family: inherit;
  font-size: 10.5px;
}

.empty-shortcuts .dot {
  opacity: 0.45;
}

.starter-list {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 3px;
  text-align: left;
}

.starter-row {
  width: 100%;
  padding: 8px 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  line-height: 1.45;
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  cursor: pointer;
  transition:
    background-color 0.11s var(--erj-ease-fast),
    border-color 0.11s var(--erj-ease-fast),
    color 0.11s var(--erj-ease-fast);
}

.starter-row:hover {
  background: var(--erj-bg-elevated);
  border-color: var(--erj-border-default);
  color: var(--erj-ink-primary);
}

.starter-arrow {
  flex-shrink: 0;
  color: var(--erj-ink-subtle);
}

.role-user {
  display: flex;
  justify-content: flex-start;
}

.user-prompt-block {
  width: 100%;
  padding: 10px 14px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-well);
  border: 1px solid var(--erj-border-subtle);
  color: var(--erj-ink-primary);
  font-size: var(--erj-font-size, 14px);
  line-height: 1.62;
  word-break: break-word;
}

.user-prompt-text {
  white-space: pre-wrap;
  word-break: break-word;
}

.assistant-block {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.tool-steps-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  width: 100%;
}

.tool-group-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 3px 8px 3px 5px;
  margin-left: -5px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  line-height: 1.4;
  cursor: pointer;
  transition:
    background-color 0.11s var(--erj-ease-fast),
    color 0.11s var(--erj-ease-fast);
}

.tool-group-toggle:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.group-chevron {
  flex-shrink: 0;
  color: var(--erj-ink-muted);
  transition: transform 0.16s ease;
}

.group-chevron.rotated {
  transform: rotate(90deg);
}

.group-summary {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-hint {
  flex-shrink: 0;
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
}

.markdown-body {
  font-size: var(--erj-font-size, 14px);
  line-height: 1.72;
  letter-spacing: 0.005em;
  color: var(--erj-ink-primary);
  word-break: break-word;
}

.markdown-body :deep(h1),
.markdown-body :deep(h2),
.markdown-body :deep(h3),
.markdown-body :deep(h4) {
  margin: 18px 0 8px;
  font-weight: 600;
  line-height: 1.42;
  letter-spacing: -0.01em;
  color: var(--erj-ink-primary);
}

.markdown-body :deep(h1:first-child),
.markdown-body :deep(h2:first-child),
.markdown-body :deep(h3:first-child),
.markdown-body :deep(h4:first-child) {
  margin-top: 0;
}

.markdown-body :deep(h1) {
  font-size: calc(var(--erj-font-size, 14px) + 4px);
}

.markdown-body :deep(h2) {
  margin-top: 22px;
  margin-bottom: 10px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--erj-border-hairline);
  font-size: calc(var(--erj-font-size, 14px) + 3px);
}

.markdown-body :deep(h3) {
  font-size: calc(var(--erj-font-size, 14px) + 1px);
}

.markdown-body :deep(h4) {
  font-size: var(--erj-font-size, 14px);
}

.markdown-body :deep(p) {
  margin: 0 0 12px;
}

.markdown-body :deep(p:last-child) {
  margin-bottom: 0;
}

.markdown-body :deep(strong) {
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.markdown-body :deep(a) {
  color: var(--erj-link-ink);
  text-decoration: none;
}

.markdown-body :deep(a:hover) {
  text-decoration: underline;
}

.markdown-body :deep(ul),
.markdown-body :deep(ol) {
  margin: 8px 0 12px;
  padding-left: 20px;
}

.markdown-body :deep(li) {
  margin-bottom: 6px;
  line-height: 1.72;
}

.markdown-body :deep(li:last-child) {
  margin-bottom: 0;
}

.markdown-body :deep(li > ul),
.markdown-body :deep(li > ol) {
  margin: 5px 0 4px;
}

.markdown-body :deep(blockquote) {
  margin: 12px 0;
  padding: 8px 13px;
  border-left: 2.5px solid var(--erj-border-strong);
  border-radius: 0 7px 7px 0;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
}

.markdown-body :deep(blockquote > p:last-child) {
  margin-bottom: 0;
}

.markdown-body :deep(hr) {
  margin: 14px 0;
  border: none;
  border-top: 1px solid var(--erj-border-hairline);
}

.markdown-body :deep(.erj-md-table-wrap) {
  margin: 12px 0;
  width: 100%;
  overflow-x: auto;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-default);
  background: transparent;
}

.markdown-body :deep(table) {
  width: 100%;
  border-collapse: collapse;
  border-spacing: 0;
  font-size: calc(var(--erj-font-size, 14px) - 0.5px);
  line-height: 1.6;
}

.markdown-body :deep(thead) {
  background: var(--erj-bento-card-bg);
}

.markdown-body :deep(th) {
  padding: 9px 13px;
  text-align: left;
  font-weight: 600;
  color: var(--erj-ink-secondary);
  white-space: nowrap;
  border-bottom: 1px solid var(--erj-border);
}

.markdown-body :deep(td) {
  padding: 9px 13px;
  vertical-align: top;
  color: var(--erj-ink-primary);
  border-bottom: 1px solid var(--erj-border-hairline);
  font-variant-numeric: tabular-nums;
}

.markdown-body :deep(td code:not(.hljs)) {
  white-space: nowrap;
}

.markdown-body :deep(tbody tr:last-child td) {
  border-bottom: none;
}

.markdown-body :deep(tbody tr:hover) {
  background: var(--erj-surface-subtle);
}

.markdown-body :deep(.erj-md-code-block) {
  margin: 12px 0;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  overflow: hidden;
}

.markdown-body :deep(.erj-code-head) {
  height: 30px;
  padding: 0 10px 0 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-chrome);
  user-select: none;
}

.markdown-body :deep(.erj-code-lang) {
  font-family: var(--erj-font-mono);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  text-transform: lowercase;
}

.markdown-body :deep(.erj-code-copy-btn) {
  height: 22px;
  padding: 0 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.markdown-body :deep(.erj-code-copy-btn:hover) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.markdown-body :deep(.erj-code-copy-btn.copied) {
  color: var(--erj-mint);
  background: var(--erj-mint-soft);
}

.markdown-body :deep(.erj-md-pre) {
  margin: 0;
  padding: 12px 14px;
  background: transparent;
  overflow-x: auto;
  font-family: var(--erj-font-mono);
  font-size: calc(var(--erj-code-font-size, 14px) - 1px);
  line-height: 1.62;
}

/* 轻量化无边框行内代码：消除中文混排中大量代码块造成的视觉割裂 */
.markdown-body :deep(code:not(.hljs)) {
  padding: 1.5px 5px;
  margin: 0 1.5px;
  border-radius: var(--erj-radius-xs);
  border: none;
  background: var(--erj-inline-code-bg);
  color: var(--erj-inline-code-ink);
  font-family: var(--erj-font-mono);
  font-size: 0.87em;
  font-weight: 450;
  line-height: 1.45;
}

/* 可点击直达分屏编辑器的工作区文件路径引用（纯色无底块轻盈态，悬停柔蓝强调且折行不断裂） */
.markdown-body :deep(code.erj-file-ref) {
  padding: 1px 3px;
  margin: 0;
  background: transparent;
  cursor: pointer;
  color: var(--erj-link-ink);
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.markdown-body :deep(code.erj-file-ref:hover),
.markdown-body :deep(code.erj-file-ref:focus-visible) {
  background: var(--erj-accent-soft);
  color: var(--erj-link-ink);
  text-decoration: underline;
  text-underline-offset: 2px;
  outline: none;
}

.markdown-body :deep(a.erj-file-link) {
  color: var(--erj-link-ink);
  cursor: pointer;
}

.markdown-body :deep(a.erj-file-link code.erj-file-ref) {
  color: inherit;
}

.markdown-body :deep(pre code) {
  padding: 0;
  margin: 0;
  border: none;
  background: transparent;
  font-family: var(--erj-font-mono);
  font-size: inherit;
  font-weight: 400;
  color: inherit;
}

/* 双主题代码语法高亮（由 tokens.css 语义变量按深浅主题实时切换；注释取消斜体避免中文伪斜体锯齿） */
.markdown-body :deep(.hljs-comment),
.markdown-body :deep(.hljs-quote) {
  color: var(--erj-hljs-comment);
  font-style: normal;
}

.markdown-body :deep(.hljs-keyword),
.markdown-body :deep(.hljs-selector-tag),
.markdown-body :deep(.hljs-subst) {
  color: var(--erj-hljs-keyword);
}

.markdown-body :deep(.hljs-string),
.markdown-body :deep(.hljs-doctag),
.markdown-body :deep(.hljs-regexp) {
  color: var(--erj-hljs-string);
}

.markdown-body :deep(.hljs-number),
.markdown-body :deep(.hljs-literal),
.markdown-body :deep(.hljs-variable),
.markdown-body :deep(.hljs-template-variable) {
  color: var(--erj-hljs-number);
}

.markdown-body :deep(.hljs-title),
.markdown-body :deep(.hljs-section),
.markdown-body :deep(.hljs-title.function_) {
  color: var(--erj-hljs-title);
}

.markdown-body :deep(.hljs-type),
.markdown-body :deep(.hljs-built_in),
.markdown-body :deep(.hljs-title.class_) {
  color: var(--erj-hljs-type);
}

.markdown-body :deep(.hljs-attr),
.markdown-body :deep(.hljs-property),
.markdown-body :deep(.hljs-attribute) {
  color: var(--erj-hljs-attr);
}

.markdown-body :deep(.hljs-meta),
.markdown-body :deep(.hljs-symbol) {
  color: var(--erj-hljs-title);
}

.msg-error {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
  font-size: 12px;
}

.msg-stopped-note {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.streaming-cue {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 2px 0;
  color: var(--erj-ink-muted);
  font-size: var(--erj-font-size-sm, 13px);
}

.kinetic-bars {
  display: inline-flex;
  align-items: center;
  gap: 2.5px;
  height: 12px;
}

.k-bar {
  width: 2.5px;
  height: 11px;
  border-radius: 9999px;
  background: var(--erj-accent);
  transform-origin: center;
  animation: erj-wave-pulse 1.05s var(--erj-ease-spring) infinite;
}

.k-bar:nth-child(2) {
  animation-delay: 0.16s;
}

.k-bar:nth-child(3) {
  animation-delay: 0.32s;
}

@keyframes erj-wave-pulse {
  0%,
  100% {
    transform: scaleY(0.38);
    opacity: 0.36;
  }
  50% {
    transform: scaleY(1);
    opacity: 1;
  }
}

.cue-text {
  color: var(--erj-ink-secondary);
  letter-spacing: -0.005em;
}

.cue-elapsed {
  font-size: 12px;
  color: var(--erj-ink-subtle);
}

.assistant-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}

.turn-act-btn {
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

.turn-act-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.turn-age {
  font-size: 12px;
  color: var(--erj-ink-subtle);
}
</style>
