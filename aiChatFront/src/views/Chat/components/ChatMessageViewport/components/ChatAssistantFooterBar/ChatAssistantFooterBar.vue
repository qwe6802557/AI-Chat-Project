<template>
  <div
    class="assistant-footer-bar"
    :class="{ 'is-in-card': inCard }"
  >
    <div
      v-if="hasVisibleContent(message)"
      class="assistant-actions-bar"
    >
      <span v-if="message.stopped" class="stopped-inline-chip">
        <Square class="stopped-inline-icon" :size="11" :stroke-width="1.8" />
        <span>已停止生成</span>
      </span>
      <button
        type="button"
        class="action-btn read-aloud-btn"
        :class="{
          'is-playing': playingMessageId === message.id,
          'is-loading': audioLoadingMessageId === message.id,
        }"
        :disabled="audioLoadingMessageId === message.id"
        :title="getReadAloudTitle(message.id)"
        @click="emit('toggle-read-aloud', message)"
      >
        <Loader2 v-if="audioLoadingMessageId === message.id" class="action-icon is-spinning" :size="14" :stroke-width="1.7" />
        <span v-else-if="playingMessageId === message.id" class="sound-wave-bars">
          <span class="bar bar-1"></span>
          <span class="bar bar-2"></span>
          <span class="bar bar-3"></span>
        </span>
        <Volume2 v-else class="action-icon" :size="14" :stroke-width="1.55" />
        <span class="action-text">{{ getReadAloudLabel(message.id) }}</span>
      </button>
      <button
        type="button"
        class="action-btn copy-btn"
        :title="copiedMessageId === message.id ? '已复制' : '复制内容'"
        @click="emit('copy-message', message)"
      >
        <Check v-if="copiedMessageId === message.id" class="action-icon check-icon" :size="14" :stroke-width="1.8" />
        <Copy v-else class="action-icon" :size="14" :stroke-width="1.55" />
        <span class="action-text">{{ copiedMessageId === message.id ? '已复制' : '复制' }}</span>
      </button>
      <button
        type="button"
        class="action-btn retry-btn"
        title="重新生成此回答"
        :disabled="loading"
        @click="emit('retry-message', message.id)"
      >
        <RefreshCw class="action-icon" :size="14" :stroke-width="1.55" />
        <span class="action-text">重新生成</span>
      </button>
    </div>
    <span
      v-if="message.content && (message.model || message.usage || message.durationMs)"
      class="footer-sep"
      aria-hidden="true"
    />
    <div
      v-if="message.model || message.usage || message.durationMs"
      class="assistant-meta"
    >
      <span v-if="message.failover" class="meta-chip failover-chip">
        <Zap class="failover-chip-icon" :size="11" :stroke-width="1.7" /> 高可用备用通道
      </span>
      <span v-if="message.model" class="meta-item meta-model" :title="message.model">{{ formatModelDisplayName(message.model) }}</span>
      <span v-if="message.usage" class="meta-item">
        <a-tooltip :title="formatUsageTooltip(message.usage)" placement="top">
          <span class="meta-tokens">{{ message.usage.totalTokens }} tok</span>
        </a-tooltip>
      </span>
      <span v-else-if="message.model" class="meta-item">Token 待统计</span>
      <span v-if="formatDuration(message.durationMs)" class="meta-item">
        {{ formatDuration(message.durationMs) }}
      </span>
      <button
        v-if="message.traceId"
        type="button"
        class="meta-trace-btn"
        title="查看全链路分布式 Trace 拓扑与瀑布流"
        @click="emit('open-trace', message.traceId)"
      >
        Trace #{{ message.traceId.slice(-8) }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Check, Copy, Loader2, RefreshCw, Square, Volume2, Zap } from 'lucide-vue-next'
import type { Message } from '@/interface/conversation'
import {
  useChatAssistantFooterBar,
  type ChatAssistantFooterBarProps,
} from './ChatAssistantFooterBar'

defineOptions({
  name: 'ChatAssistantFooterBar',
})

const props = withDefaults(defineProps<ChatAssistantFooterBarProps>(), {
  inCard: false,
})

const emit = defineEmits<{
  'toggle-read-aloud': [message: Message]
  'copy-message': [message: Message]
  'retry-message': [messageId: string]
  'open-trace': [traceId: string]
}>()

const {
  hasVisibleContent,
  getReadAloudTitle,
  getReadAloudLabel,
  formatModelDisplayName,
  formatUsageTooltip,
  formatDuration,
} = useChatAssistantFooterBar(props)
</script>

<style lang="scss" scoped src="./ChatAssistantFooterBar.scss"></style>
