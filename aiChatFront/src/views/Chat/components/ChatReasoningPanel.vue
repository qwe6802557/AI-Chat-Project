<template>
  <div
    v-if="shouldRender"
    :class="[
      'reasoning-panel',
      {
        expanded,
        streaming: isWorking,
        'has-issue': panelHasIssue,
      },
    ]"
  >
    <button
      type="button"
      class="reasoning-toggle"
      :aria-expanded="expanded"
      @click="handleToggle"
    >
      <div class="reasoning-heading">
        <span
          class="reasoning-badge"
          :class="{
            'is-thinking': isWorking,
            'is-issue': panelHasIssue,
            'is-stopped': isStopped,
          }"
        >
          <Loader2 v-if="toolSummary.isRunning" class="is-spinning" :size="13" :stroke-width="1.8" />
          <AlertCircle v-else-if="panelHasIssue" :size="13" :stroke-width="1.8" />
          <Square v-else-if="isStopped" :size="10" :stroke-width="2" />
          <CheckCircle2 v-else :size="13" :stroke-width="1.8" />
        </span>
        <span :class="['reasoning-label', { 'is-shimmer': isWorking }]">
          {{ isWorking ? '深度思考中' : isStopped ? '思考已中断' : '已深度思考' }}
        </span>
        <span v-if="durationLabel" class="reasoning-duration">{{ durationLabel }}</span>

        <!-- 常规工具调用统一收纳摘要标签 -->
        <span
          v-if="hasRegularTools"
          :class="[
            'reasoning-tool-chip',
            {
              'is-running': toolSummary.isRunning,
              'is-issue': panelHasIssue,
            },
          ]"
          :title="toolSummary.label"
        >
          <span class="reasoning-tool-chip-text">{{ toolSummary.label }}</span>
        </span>
      </div>

      <div class="reasoning-trailing">
        <span v-if="toolTrailingMeta" class="reasoning-tool-meta">{{ toolTrailingMeta }}</span>
        <ChevronRight :class="['reasoning-chevron', { rotated: expanded }]" :size="14" :stroke-width="1.65" />
      </div>
    </button>

    <div :class="['reasoning-collapse', { open: expanded }]">
      <div class="reasoning-collapse-inner">
        <div v-if="hasMountedBody" class="reasoning-expanded-content">
          <div v-if="hasRegularTools" class="reasoning-tools-section">
            <div class="reasoning-section-header">
              <span class="reasoning-section-title">工具调用 · {{ toolSummary.count }} 项</span>
              <span v-if="toolSummary.durationText" class="reasoning-section-meta">
                耗时 {{ toolSummary.durationText }}
              </span>
            </div>
            <ToolExecutionCard :tool-calls="regularTools" embedded />
          </div>

          <div
            v-if="reasoning.content || isStreaming"
            ref="reasoningScrollRef"
            :class="['reasoning-body', { 'is-streaming-scroll': isStreaming }]"
            @scroll="handleBodyScroll"
          >
            <div v-if="hasRegularTools" class="reasoning-section-header reasoning-thought-header">
              <span class="reasoning-section-title">思考过程</span>
            </div>
            <div v-if="!reasoning.content && isStreaming" class="reasoning-empty-loading">
              <span class="thinking-dot"></span>
              <span class="thinking-dot"></span>
              <span class="thinking-dot"></span>
              <span class="thinking-text">思考中，正在分析问题与构建推论...</span>
            </div>
            <MarkdownMessage
              v-else
              :message-id="`${messageId}-reasoning`"
              :content="reasoning.content"
              :streaming="isStreaming"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { AlertCircle, CheckCircle2, ChevronRight, Loader2, Square } from 'lucide-vue-next'
import type { ToolCallItem } from '@/interface/chat'
import type { MessageReasoning } from '@/interface/conversation'
import { partitionToolCalls, summarizeRegularToolCalls } from '../utils/toolCallSummary'
import MarkdownMessage from './MarkdownMessage.vue'
import ToolExecutionCard from './ToolExecutionCard.vue'

defineOptions({
  name: 'ChatReasoningPanel',
})

const props = defineProps<{
  messageId: string
  reasoning: MessageReasoning
  toolCalls?: ToolCallItem[] | null
}>()

const regularTools = computed(() => partitionToolCalls(props.toolCalls).regularTools)
const toolSummary = computed(() => summarizeRegularToolCalls(regularTools.value))
const hasRegularTools = computed(() => toolSummary.value.count > 0)

const isStreaming = computed(() => props.reasoning.status === 'streaming')
const isWorking = computed(() => isStreaming.value || toolSummary.value.isRunning)
const isStopped = computed(() => !isWorking.value && props.reasoning.status === 'stopped')
const panelHasIssue = computed(() => !isWorking.value && toolSummary.value.hasIssue)
const shouldRender = computed(
  () => Boolean(props.reasoning.content) || isStreaming.value || hasRegularTools.value,
)
const toolTrailingMeta = computed(() => {
  if (!hasRegularTools.value) return ''
  return toolSummary.value.progressText || toolSummary.value.durationText
})

const userToggled = ref(false)
const expanded = ref(isWorking.value)
const hasMountedBody = ref(expanded.value)
const reasoningScrollRef = ref<HTMLElement | null>(null)
const isUserScrolledUp = ref(false)
const elapsedMs = ref<number | null>(null)

let thinkingStartedAt = 0
let durationTimer: ReturnType<typeof setInterval> | null = null

const startTimer = () => {
  if (durationTimer) return
  thinkingStartedAt = Date.now()
  elapsedMs.value = 0
  durationTimer = setInterval(() => {
    elapsedMs.value = Date.now() - thinkingStartedAt
  }, 100)
}

const stopTimer = (freeze: boolean) => {
  if (durationTimer) {
    clearInterval(durationTimer)
    durationTimer = null
  }
  if (freeze && thinkingStartedAt > 0) {
    elapsedMs.value = Math.max(100, Date.now() - thinkingStartedAt)
  }
}

if (isStreaming.value) {
  startTimer()
}

watch(expanded, (val) => {
  if (val) {
    hasMountedBody.value = true
  }
})

watch(isStreaming, (streaming, prevStreaming) => {
  if (streaming) {
    startTimer()
    return
  }

  if (prevStreaming) {
    stopTimer(true)
  }
})

watch(isWorking, (working, prevWorking) => {
  if (working) {
    if (!userToggled.value) {
      expanded.value = true
    }
    return
  }

  if (prevWorking && !userToggled.value) {
    expanded.value = false
  }
})

// 仅在流式思考展开且用户未主动上滑回看时自动跟随滚动到底部
watch(
  () => props.reasoning.content,
  () => {
    if (!isStreaming.value || !expanded.value || isUserScrolledUp.value) return
    nextTick(() => {
      const el = reasoningScrollRef.value
      if (el) {
        el.scrollTop = el.scrollHeight
      }
    })
  },
)

const handleBodyScroll = () => {
  const el = reasoningScrollRef.value
  if (!el) return
  isUserScrolledUp.value = el.scrollHeight - el.scrollTop - el.clientHeight > 24
}

const handleToggle = () => {
  userToggled.value = true
  expanded.value = !expanded.value
}

const durationLabel = computed(() => {
  if (elapsedMs.value === null) return ''
  const sec = (elapsedMs.value / 1000).toFixed(1)
  return isStreaming.value ? `${sec}s` : `用时 ${sec}s`
})

onBeforeUnmount(() => {
  stopTimer(false)
})
</script>

<style scoped lang="scss">
.reasoning-panel {
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  margin-bottom: 10px;
  border-radius: 8px;
  background: #f3f5f9;
  border: 1px solid #e4e8f0;
  box-shadow: var(--erj-shadow-subtle);
  overflow: hidden;
  transition:
    background 0.2s ease,
    border-color 0.2s ease,
    border-radius 0.2s ease,
    box-shadow 0.2s ease;

  &:not(.expanded):hover {
    background: var(--erj-surface);
    border-color: var(--erj-border-strong);
  }

  &.expanded {
    border-radius: var(--erj-radius-lg);
    background: var(--erj-surface);
    box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  }

  &.streaming {
    border-color: var(--erj-accent-border);
    background: rgba(239, 246, 255, 0.55);

    .reasoning-expanded-content {
      border-top-color: var(--erj-accent-border);
    }
  }

  &.has-issue {
    border-color: #fecaca;
    background: rgba(254, 242, 242, 0.6);

    &.expanded {
      background: var(--erj-surface);
    }
  }
}

.reasoning-toggle {
  width: 100%;
  min-height: 36px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 5px 12px 5px 10px;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
}

.reasoning-heading {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
}

.reasoning-badge {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--erj-mint-soft);
  color: var(--erj-mint);
  flex-shrink: 0;
  transition: all 0.25s ease;

  :deep(.anticon) {
    font-size: 11px;
  }

  &.is-thinking {
    background: var(--erj-accent-soft);
    color: var(--erj-accent);
    animation: thinking-glow 2s ease-in-out infinite;
  }

  &.is-issue {
    background: var(--erj-coral-soft);
    color: var(--erj-error);
  }

  &.is-stopped {
    background: #f1f5f9;
    color: #64748b;
  }
}

@keyframes thinking-glow {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.2);
  }
  50% {
    box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.12);
  }
}

.reasoning-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  line-height: 20px;
  white-space: nowrap;

  &.is-shimmer {
    background: linear-gradient(90deg, var(--erj-ink-primary) 0%, var(--erj-accent) 45%, var(--erj-ink-primary) 90%);
    background-size: 200% 100%;
    background-clip: text;
    -webkit-background-clip: text;
    color: transparent;
    animation: reasoning-shimmer 2.2s linear infinite;
  }
}

@keyframes reasoning-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.reasoning-duration {
  font-family: var(--erj-font-mono);
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
}

.reasoning-tool-chip {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-width: 0;
  height: 22px;
  padding: 0 9px;
  border-radius: 999px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 20px;

  &.is-running {
    background: var(--erj-accent-soft);
    border-color: var(--erj-accent-border);
    color: var(--erj-accent-hover);
  }

  &.is-issue {
    background: var(--erj-coral-soft);
    border-color: #fecaca;
    color: var(--erj-error);
  }
}

.reasoning-tool-chip-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.reasoning-trailing {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.reasoning-tool-meta {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.reasoning-chevron {
  flex-shrink: 0;
  color: var(--erj-ink-muted);
  font-size: 11px;
  transition: transform 0.22s ease;

  &.rotated {
    transform: rotate(90deg);
  }
}

.reasoning-collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows 0.26s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.2s ease;

  &.open {
    grid-template-rows: 1fr;
    opacity: 1;
  }
}

.reasoning-collapse-inner {
  overflow: hidden;
  min-height: 0;
}

.reasoning-expanded-content {
  margin: 0 12px 12px;
  padding-top: 10px;
  border-top: 1px solid var(--erj-border);
}

.reasoning-tools-section {
  padding-bottom: 10px;
  margin-bottom: 10px;
  border-bottom: 1px dashed var(--erj-border);

  &:last-child {
    padding-bottom: 0;
    margin-bottom: 0;
    border-bottom: none;
  }
}

.reasoning-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
  padding: 0 2px;
}

.reasoning-section-title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: var(--erj-ink-muted);
}

.reasoning-section-meta {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-subtle);
}

.reasoning-body {
  padding: 0 2px;

  &.is-streaming-scroll {
    max-height: 240px;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-right: 6px;
  }

  :deep(.markdown-content) {
    padding: 0;
    background: transparent;
    color: var(--erj-ink-muted);
    font-size: 12.5px;
    line-height: 1.68;
  }
}

.reasoning-empty-loading {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 4px;
  font-size: 12.5px;
  color: var(--erj-ink-muted);

  .thinking-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--erj-accent);
    animation: thinking-dot-bounce 1.4s ease-in-out infinite both;

    &:nth-child(2) {
      animation-delay: 0.2s;
    }
    &:nth-child(3) {
      animation-delay: 0.4s;
    }
  }

  .thinking-text {
    margin-left: 4px;
    font-size: 12.5px;
    color: var(--erj-ink-muted);
    letter-spacing: 0.2px;
  }
}

@keyframes thinking-dot-bounce {
  0%,
  80%,
  100% {
    transform: scale(0.65);
    opacity: 0.35;
  }
  40% {
    transform: scale(1.15);
    opacity: 1;
  }
}

.is-spinning {
  animation: reasoning-lucide-spin 1s linear infinite;
}

@keyframes reasoning-lucide-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
