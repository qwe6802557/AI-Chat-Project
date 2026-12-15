<template>
  <div ref="scrollRef" class="message-list" :class="{ 'is-centered': centered }">
    <div class="message-track">
      <div v-if="messages.length === 0" class="empty-agent-state">
        <!-- 纯矢量几何无限符号标识（无位图灰晕，深浅双主题锐利自适应） -->
        <svg
          class="watermark-svg"
          viewBox="0 0 96 56"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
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
          <circle cx="31" cy="28.5" r="2.2" fill="currentColor" opacity="0.65" />
          <circle cx="66.5" cy="28.5" r="2.2" fill="currentColor" opacity="0.65" />
        </svg>

        <p class="empty-greeting">
          很高兴见到你，{{ greetingName }}。接下来做什么？
        </p>

        <div class="empty-shortcuts mono-num">
          <span><kbd>Ctrl+K</kbd> 检索文件</span>
          <span class="dot">·</span>
          <span><kbd>@</kbd> 引用代码</span>
          <span class="dot">·</span>
          <span><kbd>/</kbd> 技能指令</span>
        </div>

        <div class="starter-list">
          <button
            v-for="item in STARTER_PROMPTS"
            :key="item"
            type="button"
            class="starter-row"
            @click="emit('pick-prompt', item)"
          >
            <ArrowUpRight :size="12.5" :stroke-width="1.5" class="starter-arrow" />
            <span>{{ item }}</span>
          </button>
        </div>
      </div>

      <div
        v-for="msg in messages"
        :key="msg.id"
        :class="['msg-row', `role-${msg.role}`]"
      >
        <div v-if="msg.role === 'user'" class="user-prompt-block">
          {{ msg.content }}
        </div>

        <div v-else class="assistant-block">
          <ReasoningCollapseCard
            v-if="msg.reasoning"
            :content="msg.reasoning"
            :status="msg.reasoningStatus"
          />

          <div v-if="msg.toolSteps && msg.toolSteps.length > 0" class="tool-steps-stack">
            <ToolStepCard
              v-for="step in msg.toolSteps"
              :key="step.id"
              :step="step"
              @open-diff="(p) => emit('open-diff', p)"
            />
          </div>

          <InlineDiffPreviewCard
            v-for="diff in getInlineDiffsForMessage(msg)"
            :key="`${msg.id}-${diff.relativePath}`"
            :diff="diff"
            @open-diff="(p) => emit('open-diff', p)"
          />

          <div
            v-if="msg.content"
            class="markdown-body"
            v-html="renderSafeMarkdown(msg.content)"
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
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { ArrowUpRight, Copy } from 'lucide-vue-next'
import type {
  FileDiffRecord,
  LocalAgentMessage,
  ProposedExecutionPlan,
} from '../../../../../electron/ipc/protocol'
import { useAuthStore } from '@/stores/auth'
import { useDiffReviewStore } from '@/stores/diffReview'
import { renderSafeMarkdown } from '@/utils/markdown'
import InlineDiffPreviewCard from './InlineDiffPreviewCard.vue'
import PlanApprovalCard, { type PlanModelOption } from './PlanApprovalCard.vue'
import ReasoningCollapseCard from './ReasoningCollapseCard.vue'
import ToolStepCard from './ToolStepCard.vue'

const STARTER_PROMPTS = [
  '梳理当前工作区核心模块结构与关键调用链路',
  '审查未提交代码中的边界异常与类型隐患',
  '定位失败的单元测试并生成最小改动 Diff',
]

const props = withDefaults(
  defineProps<{
    messages: LocalAgentMessage[]
    centered?: boolean
    showInlineDiff?: boolean
    defaultExecutorModelId?: string
    modelOptions?: PlanModelOption[]
    isRunning?: boolean
    isAwaitingApproval?: boolean
    currentStepIndex?: number
  }>(),
  {
    centered: false,
    showInlineDiff: true,
    defaultExecutorModelId: '',
    modelOptions: () => [],
    isRunning: false,
    isAwaitingApproval: false,
    currentStepIndex: 0,
  },
)

const emit = defineEmits<{
  'open-diff': [relativePath: string]
  'open-file': [relativePath: string]
  'pick-prompt': [prompt: string]
  'approve-plan': [messageId: string, executorModelId?: string]
  'revise-plan': [plan: ProposedExecutionPlan]
}>()

const authStore = useAuthStore()
const diffStore = useDiffReviewStore()
const scrollRef = ref<HTMLElement | null>(null)
const runStartedAt = ref<number>(0)
const elapsedMs = ref<number>(0)
let elapsedTimer: ReturnType<typeof setInterval> | null = null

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

const greetingName = computed(() => authStore.user?.username || '开发者')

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
    return `${props.messages.length}:${last?.content.length || 0}:${last?.toolSteps?.length || 0}`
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
  padding: 18px 24px 20px;
}

.message-track {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  min-height: 100%;
}

.message-list.is-centered .message-track {
  max-width: 680px;
  margin: 0 auto;
}

.empty-agent-state {
  margin: auto;
  max-width: 400px;
  padding: 28px 12px;
  text-align: center;
}

.watermark-svg {
  width: 68px;
  height: auto;
  display: block;
  margin: 0 auto 12px;
  color: var(--erj-ink-primary);
  opacity: 0.24;
  user-select: none;
  pointer-events: none;
}

.empty-greeting {
  margin: 0 0 12px;
  font-size: calc(var(--erj-font-size, 14px) + 1.5px);
  font-weight: 500;
  color: var(--erj-ink-secondary);
  letter-spacing: -0.01em;
}

.empty-shortcuts {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 18px;
  font-size: calc(var(--erj-font-size-sm, 12.5px) - 0.5px);
  color: var(--erj-ink-subtle);
}

.empty-shortcuts kbd {
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
  font-family: inherit;
  font-size: 10.5px;
}

.empty-shortcuts .dot {
  opacity: 0.5;
}

.starter-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
}

.starter-row {
  width: 100%;
  padding: 7px 9px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: var(--erj-font-size-sm, 12.5px);
  line-height: 1.45;
  display: flex;
  align-items: center;
  gap: 7px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.starter-row:hover {
  background: var(--erj-surface-subtle);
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
  padding: 9px 13px;
  border-radius: 10px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border-hairline);
  color: var(--erj-ink-primary);
  font-size: var(--erj-font-size, 14px);
  line-height: 1.6;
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
  gap: 2px;
}

.markdown-body {
  font-size: var(--erj-font-size, 14px);
  line-height: 1.75;
  color: var(--erj-ink-primary);
  word-break: break-word;
}

.markdown-body :deep(h1),
.markdown-body :deep(h2),
.markdown-body :deep(h3),
.markdown-body :deep(h4) {
  margin: 16px 0 8px;
  font-weight: 600;
  line-height: 1.4;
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
  font-size: calc(var(--erj-font-size, 14px) + 2.5px);
}

.markdown-body :deep(h3) {
  font-size: calc(var(--erj-font-size, 14px) + 1px);
}

.markdown-body :deep(h4) {
  font-size: var(--erj-font-size, 14px);
}

.markdown-body :deep(p) {
  margin: 0 0 11px;
}

.markdown-body :deep(p:last-child) {
  margin-bottom: 0;
}

.markdown-body :deep(strong) {
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.markdown-body :deep(a) {
  color: var(--erj-accent);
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
  border-radius: 9px;
  border: 1px solid var(--erj-border);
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

.markdown-body :deep(tbody tr:last-child td) {
  border-bottom: none;
}

.markdown-body :deep(tbody tr:hover) {
  background: var(--erj-surface-subtle);
}

.markdown-body :deep(.erj-md-pre) {
  margin: 12px 0;
  padding: 12px 14px;
  border-radius: 9px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  overflow-x: auto;
  font-family: var(--erj-font-mono);
  font-size: calc(var(--erj-code-font-size, 14px) - 1px);
  line-height: 1.6;
}

.markdown-body :deep(code:not(.hljs)) {
  padding: 1.5px 5.5px;
  margin: 0 1px;
  border-radius: 5px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-mono);
  font-size: 0.88em;
  line-height: 1.45;
}

.markdown-body :deep(pre code) {
  padding: 0;
  margin: 0;
  border: none;
  background: transparent;
  font-size: inherit;
  color: inherit;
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
