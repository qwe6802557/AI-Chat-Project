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
import { AlertCircle, CheckCircle2, ChevronRight, Loader2, Square } from 'lucide-vue-next'
import MarkdownMessage from '../MarkdownMessage'
import ToolExecutionCard from '../ToolExecutionCard'
import { useChatReasoningPanel, type ChatReasoningPanelProps } from './ChatReasoningPanel'

defineOptions({
  name: 'ChatReasoningPanel',
})

const props = defineProps<ChatReasoningPanelProps>()

const {
  regularTools,
  toolSummary,
  hasRegularTools,
  isStreaming,
  isWorking,
  isStopped,
  panelHasIssue,
  shouldRender,
  toolTrailingMeta,
  expanded,
  hasMountedBody,
  reasoningScrollRef,
  durationLabel,
  handleBodyScroll,
  handleToggle,
} = useChatReasoningPanel(props)
</script>

<style scoped lang="scss" src="./ChatReasoningPanel.scss"></style>
