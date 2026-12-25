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
      <div class="cloud-notes-action-group">
        <button
          type="button"
          class="action-btn save-cloud-notes-btn"
          :class="{ 'is-saved': Boolean(savedCloudNoteMessageIds?.[message.id]) }"
          :disabled="savingCloudNoteMessageId === message.id"
          :title="savedCloudNoteMessageIds?.[message.id] ? '已存入囧人云笔记（点击可再次确认）' : '一键存入囧人云笔记随心记'"
          @click="emit('save-to-cloud-notes', message)"
        >
          <Loader2
            v-if="savingCloudNoteMessageId === message.id"
            class="action-icon is-spinning"
            :size="14"
            :stroke-width="1.7"
          />
          <BookmarkCheck
            v-else-if="savedCloudNoteMessageIds?.[message.id]"
            class="action-icon check-icon"
            :size="14"
            :stroke-width="1.7"
          />
          <BookmarkPlus v-else class="action-icon" :size="14" :stroke-width="1.55" />
          <span class="action-text">{{ savedCloudNoteMessageIds?.[message.id] ? '已存云笔记' : '存云笔记' }}</span>
        </button>
        <a-dropdown :trigger="['click']" placement="topRight">
          <button
            type="button"
            class="action-btn cloud-notes-more-btn"
            :disabled="savingCloudNoteMessageId === message.id"
            title="更多云笔记沉淀选项"
            aria-label="更多云笔记沉淀选项"
          >
            <ChevronDown class="action-icon" :size="12" :stroke-width="1.75" />
          </button>
          <template #overlay>
            <a-menu>
              <a-menu-item key="permanent" @click="emit('save-to-cloud-notes', message)">
                存入永久随心记
              </a-menu-item>
              <a-menu-item key="temp" @click="emit('save-to-cloud-notes-temp', message)">
                存入临时随心记（20分钟）
              </a-menu-item>
              <a-menu-divider />
              <a-menu-item key="note" @click="emit('save-as-cloud-note', message)">
                存为正式笔记...
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </div>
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
import {
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  RefreshCw,
  Square,
  Volume2,
  Zap,
} from 'lucide-vue-next'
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
  'save-to-cloud-notes': [message: Message]
  'save-to-cloud-notes-temp': [message: Message]
  'save-as-cloud-note': [message: Message]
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
