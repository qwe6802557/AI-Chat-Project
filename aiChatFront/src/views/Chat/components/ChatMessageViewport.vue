<template>
  <div class="chat-message-viewport">
    <transition name="viewport-fade" mode="out-in">
      <!-- 首屏或切换会话无本地消息时展示仿真骨架屏 -->
      <ChatSkeletonLoader
        v-if="(props.initialLoading || props.sessionLoading) && messages.length === 0"
        key="skeleton"
      />

      <!-- 空会话展示 ERJ Chat 光学画廊欢迎引导面板 -->
      <div v-else-if="messages.length === 0" key="welcome" class="welcome-screen">
        <div class="welcome-backdrop-grid" aria-hidden="true" />
        <div class="welcome-content">
          <div class="welcome-hero">
            <div class="welcome-sculpture-stage">
              <div class="welcome-sculpture-aura" aria-hidden="true" />
              <img
                :src="chatWelcomeCoreSculpture"
                alt="ERJ Chat 光学棱镜核心雕塑"
                class="welcome-sculpture-img"
                width="390"
                height="435"
              />
              <div class="welcome-sculpture-shadow" aria-hidden="true" />
            </div>

            <div class="welcome-pill" role="status">
              <span class="welcome-pill-dot" aria-hidden="true" />
              <span>ERJ Chat · 免费开放的多模态智能工作台</span>
            </div>
            <h1 class="welcome-title">今天想探索或构建什么？</h1>
            <p class="welcome-subtitle">直连深度推理模型、混合检索知识库与可视化智能体编排</p>
          </div>

          <div class="welcome-suggestions-grid">
            <button
              v-for="item in welcomeSuggestions"
              :key="item.title"
              type="button"
              class="example-card"
              :disabled="loading"
              @click="handlePromptClick(item.prompt)"
            >
              <div class="example-card-head">
                <span class="example-card-icon" aria-hidden="true">
                  <svg v-if="item.icon === 'architecture'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 3 3 8l9 5 9-5-9-5Z" />
                    <path d="m3 12.5 9 5 9-5" />
                    <path d="m3 17 9 5 9-5" />
                  </svg>
                  <svg v-else-if="item.icon === 'rag'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
                    <ellipse cx="12" cy="5.5" rx="7.5" ry="3" />
                    <path d="M4.5 5.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" />
                    <path d="M4.5 11.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" />
                  </svg>
                  <svg v-else-if="item.icon === 'code'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="16 18 22 12 16 6" />
                    <polyline points="8 6 2 12 8 18" />
                    <line x1="14" y1="4" x2="10" y2="20" />
                  </svg>
                  <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="4" width="6" height="5" rx="1.5" />
                    <rect x="15" y="4" width="6" height="5" rx="1.5" />
                    <rect x="9" y="15" width="6" height="5" rx="1.5" />
                    <path d="M6 9v2.5a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 18 11.5V9" />
                    <path d="M12 13v2" />
                  </svg>
                </span>
                <span class="example-card-tag">{{ item.tag }}</span>
                <svg class="example-card-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M7 17 17 7M9 7h8v8" />
                </svg>
              </div>
              <span class="example-card-title">{{ item.title }}</span>
              <span class="example-card-desc">{{ item.prompt }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 正常会话消息流 -->
      <div v-else key="messages" ref="messagesListRef" class="messages-list">
      <div ref="messagesContentRef" class="messages-content-wrapper">
        <div v-if="isLoadingMore" class="loading-more-indicator">
          <LoadingOutlined class="loading-icon" spin />
          <span class="loading-text">加载历史消息...</span>
        </div>

        <div v-for="message in messages" :key="message.id" :class="['message-item', message.role]">
          <div class="message-avatar">
            <a-avatar
              v-if="message.role === 'user'"
              :size="32"
              class="user-avatar"
            >
              <template #icon><UserOutlined /></template>
            </a-avatar>
            <a-avatar
              v-else
              :size="32"
              class="assistant-avatar"
            >
              <template #icon><RobotOutlined /></template>
            </a-avatar>
          </div>
          <div class="message-content">
            <div
              v-if="message.role === 'assistant' && message.failover"
              class="failover-notice-bar"
              :class="{ 'is-pending': message.streaming && !message.content }"
            >
              <ThunderboltOutlined class="failover-icon" />
              <span>{{ (message.streaming && !message.content) ? '主服务繁忙，正在无缝切换备用通道...' : '主服务繁忙，已自动无感接入高可用备用通道' }}</span>
            </div>
            <SearchSourceGallery
              v-if="message.role === 'assistant' && (message.sources?.length || message.searchStatus === 'searching')"
              :sources="message.sources || []"
              :search-status="message.searchStatus"
              :search-query="message.searchQuery"
              @open-source="handleOpenKnowledgeSource"
            />
            <AgentCollaborationTimeline
              v-if="message.role === 'assistant' && message.agentTimeline && message.agentTimeline.length > 0"
              :timeline="message.agentTimeline"
              :streaming="Boolean(message.streaming)"
              :default-expanded="Boolean(message.streaming)"
              :auto-collapse-on-complete="true"
            />
            <ToolExecutionCard
              v-if="message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0"
              :tool-calls="message.toolCalls"
              :only-pending-approvals="hasVisibleReasoning(message)"
            />
            <PresentationDeliveryCard
              v-if="message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0"
              :message-id="message.id"
              :tool-calls="message.toolCalls"
            />
            <SteerInterventionCard
              v-if="message.role === 'assistant' && message.steers && message.steers.length > 0"
              :steers="message.steers"
            />
            <MemoryRecallBadge
              v-if="message.role === 'assistant' && message.memoryRecall && (message.memoryRecall.profileRecalled || (message.memoryRecall.items && message.memoryRecall.items.length > 0))"
              :memory-recall="message.memoryRecall"
            />
            <ChatReasoningPanel
              v-if="hasVisibleReasoning(message)"
              :message-id="message.id"
              :reasoning="message.reasoning!"
              :tool-calls="message.toolCalls"
            />
            <ArtifactCapsuleCard
              v-for="art in getMessageArtifacts(message)"
              :key="art.identifier"
              :artifact="art"
            />
            <MarkdownMessage
              v-if="shouldRenderAssistantMarkdown(message)"
              class="markdown-content"
              :message-id="message.id"
              :content="message.content"
              :streaming="message.streaming"
              :sources="message.sources || []"
              @open-source="handleOpenKnowledgeSource"
            />
            <div
              v-if="isStoppedWithoutContent(message)"
              class="assistant-status-bar is-stopped"
            >
              <span class="status-bar-label">
                <StopOutlined class="status-bar-icon" />
                <span>已停止生成</span>
              </span>
              <button
                type="button"
                class="status-bar-retry-btn"
                :disabled="loading"
                title="重新生成此回答"
                @click="emit('retry-message', message.id)"
              >
                <ReloadOutlined class="retry-icon" />
                <span>重新生成</span>
              </button>
            </div>
            <div
              v-else-if="isCompletedWithoutContent(message)"
              class="assistant-status-bar is-empty"
            >
              <span class="status-bar-label">
                <InfoCircleOutlined class="status-bar-icon" />
                <span>模型本次未返回正文内容</span>
              </span>
              <button
                type="button"
                class="status-bar-retry-btn"
                :disabled="loading"
                title="重新生成此回答"
                @click="emit('retry-message', message.id)"
              >
                <ReloadOutlined class="retry-icon" />
                <span>重新生成</span>
              </button>
            </div>
            <div
              v-if="message.role === 'assistant' && message.error"
              class="assistant-error-card"
            >
              <div class="error-badge-row">
                <ExclamationCircleFilled class="error-badge-icon" />
                <span class="error-title">生成遇到问题</span>
              </div>
              <div class="error-desc">{{ message.error }}</div>
              <button
                type="button"
                class="error-retry-btn"
                :disabled="loading"
                title="重新发送此提问"
                @click="emit('retry-message', message.id)"
              >
                <ReloadOutlined class="retry-icon" />
                <span>重新生成</span>
              </button>
            </div>
            <div
              v-if="message.role === 'assistant' && !message.streaming && (hasVisibleContent(message) || message.model || message.usage || message.durationMs)"
              class="assistant-footer-bar"
            >
              <!-- AI 消息操作工具栏：语音朗读、复制、重新生成 -->
              <div
                v-if="hasVisibleContent(message)"
                class="assistant-actions-bar"
              >
                <span v-if="message.stopped" class="stopped-inline-chip">
                  <StopOutlined class="stopped-inline-icon" />
                  <span>已停止生成</span>
                </span>
                <!-- 语音朗读按钮 -->
                <button
                  type="button"
                  class="action-btn read-aloud-btn"
                  :class="{
                    'is-playing': playingMessageId === message.id,
                    'is-loading': audioLoadingMessageId === message.id,
                  }"
                  :disabled="audioLoadingMessageId === message.id"
                  :title="getReadAloudTitle(message.id)"
                  @click="handleToggleReadAloud(message)"
                >
                  <LoadingOutlined v-if="audioLoadingMessageId === message.id" class="action-icon" spin />
                  <span v-else-if="playingMessageId === message.id" class="sound-wave-bars">
                    <span class="bar bar-1"></span>
                    <span class="bar bar-2"></span>
                    <span class="bar bar-3"></span>
                  </span>
                  <SoundOutlined v-else class="action-icon" />
                  <span class="action-text">{{ getReadAloudLabel(message.id) }}</span>
                </button>

                <!-- 复制消息内容按钮 -->
                <button
                  type="button"
                  class="action-btn copy-btn"
                  :title="copiedMessageId === message.id ? '已复制' : '复制内容'"
                  @click="handleCopyMessage(message)"
                >
                  <CheckOutlined v-if="copiedMessageId === message.id" class="action-icon check-icon" />
                  <CopyOutlined v-else class="action-icon" />
                  <span class="action-text">{{ copiedMessageId === message.id ? '已复制' : '复制' }}</span>
                </button>

                <!-- 重新生成按钮 -->
                <button
                  type="button"
                  class="action-btn retry-btn"
                  title="重新生成此回答"
                  :disabled="loading"
                  @click="emit('retry-message', message.id)"
                >
                  <ReloadOutlined class="action-icon" />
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
                  <ThunderboltOutlined class="failover-chip-icon" /> 高可用备用通道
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
                  @click="handleOpenTrace(message.traceId)"
                >
                  Trace #{{ message.traceId.slice(-8) }}
                </button>
              </div>
            </div>
            <div v-if="message.role === 'user'" class="user-message-content">
              <div v-if="message.attachments?.length" class="message-attachments">
                <a-image-preview-group>
                  <template v-for="(att, idx) in message.attachments" :key="idx">
                    <div :class="['attachment-item', att.type]">
                      <a-image
                        v-if="att.type === 'image'"
                        :src="att.preview || att.url"
                        :alt="att.name"
                        class="attachment-image"
                        :preview="{ src: att.url || att.preview }"
                      >
                        <template #previewMask>
                          <span>预览</span>
                        </template>
                      </a-image>
                      <div
                        v-else
                        class="attachment-file"
                        role="button"
                        tabindex="0"
                        @click="openDocumentPreview(att)"
                        @keydown.enter="openDocumentPreview(att)"
                      >
                        <AttachmentFileBadge :name="att.name" :type="att.type" size="sm" />
                        <div class="doc-info">
                          <span class="file-name" :title="att.name">{{ att.name }}</span>
                          <div v-if="formatAttachmentMeta(att)" class="file-submeta">
                            {{ formatAttachmentMeta(att) }}
                          </div>
                        </div>
                      </div>
                    </div>
                  </template>
                </a-image-preview-group>
              </div>
              <div v-if="message.content" class="message-text">{{ message.content }}</div>
            </div>
          </div>
        </div>

        <div v-if="loading && !hasStreamingAssistantMessage" class="message-item assistant">
          <div class="message-avatar">
            <a-avatar
              :size="32"
              class="assistant-avatar"
            >
              <template #icon><RobotOutlined /></template>
            </a-avatar>
          </div>
          <div class="message-content">
            <div class="typing-indicator">
              <span></span><span></span><span></span>
              <span class="typing-hint">正在思考并连接模型...</span>
            </div>
          </div>
        </div>
      </div>

      <transition name="fade">
        <button
          v-show="showScrollButton"
          class="scroll-to-bottom-btn"
          title="回到底部"
          @click="scrollToBottom(true)"
        >
          <DownOutlined />
        </button>
      </transition>
    </div>
    </transition>

    <DocumentPreviewModal
      :open="Boolean(activePreviewDoc)"
      :document="activePreviewDoc"
      @close="activePreviewDoc = null"
    />

    <!-- 知识库切片全局预览抽屉 -->
    <KnowledgeSourceDrawer
      v-model:open="isSourceDrawerOpen"
      :source="activeDrawerSource"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref, toRef, watch, onBeforeUnmount } from 'vue'
import { routerKey } from 'vue-router'
import {
  ThunderboltOutlined,
  UserOutlined,
  RobotOutlined,
  DownOutlined,
  LoadingOutlined,
  ExclamationCircleFilled,
  InfoCircleOutlined,
  StopOutlined,
  ReloadOutlined,
  SoundOutlined,
  CopyOutlined,
  CheckOutlined,
} from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import chatWelcomeCoreSculpture from '@/assets/visuals/chat-welcome-core.webp'
import { generateTtsApi } from '@/api/voice'
import { useScrollManager } from '@/hooks/useScrollManager'
import { useInfiniteScroll } from '@/hooks/useInfiniteScroll'
import { formatFileSize } from '@/hooks/useFileUpload'
import { useMessageListWatcher } from '../hooks/useMessageListWatcher'
import AttachmentFileBadge from './AttachmentFileBadge.vue'
import MarkdownMessage from './MarkdownMessage.vue'
import ChatReasoningPanel from './ChatReasoningPanel.vue'
import SearchSourceGallery from './SearchSourceGallery.vue'
import ToolExecutionCard from './ToolExecutionCard.vue'
import PresentationDeliveryCard from './PresentationDeliveryCard.vue'
import AgentCollaborationTimeline from './AgentCollaborationTimeline.vue'
import SteerInterventionCard from './SteerInterventionCard.vue'
import MemoryRecallBadge from './MemoryRecallBadge.vue'
import ChatSkeletonLoader from './ChatSkeletonLoader.vue'
import DocumentPreviewModal, { type PreviewableDocument } from './DocumentPreviewModal.vue'
import KnowledgeSourceDrawer from './KnowledgeSourceDrawer.vue'
import ArtifactCapsuleCard from './Artifact/ArtifactCapsuleCard.vue'
import { extractVisibleAssistantContent, type ExtractedArtifactTag } from '../utils/assistantContent'
import { extractPresentationDeliveries, fetchPresentationPreviewHtml } from '../utils/presentationPayload'
import { useArtifactStore } from '../stores/useArtifactStore'
import { getActivePinia } from 'pinia'
import type { Message, MessageAttachment } from '@/interface/conversation'
import type { SearchSource } from '@/interface/chat'

defineOptions({
  name: 'ChatMessageViewport',
})

const isSourceDrawerOpen = ref(false)
const activeDrawerSource = ref<SearchSource | null>(null)
const router = inject(routerKey, null)

const handleOpenTrace = (traceId: string) => {
  if (router) {
    void router.push({ path: '/workflow', query: { tab: 'traces', traceId } })
  } else {
    window.location.assign(`/workflow?tab=traces&traceId=${encodeURIComponent(traceId)}`)
  }
}

const handleOpenKnowledgeSource = (source: SearchSource) => {
  activeDrawerSource.value = source
  isSourceDrawerOpen.value = true
}

/**
 * 获取消息中携带或解析出的 Artifacts，并在需要时同步注册到状态树
 */
const getMessageArtifacts = (messageItem: Message): ExtractedArtifactTag[] => {
  if (messageItem.role !== 'assistant' || !messageItem.content) return []
  if (messageItem.artifacts && messageItem.artifacts.length > 0) {
    return messageItem.artifacts
  }

  const { artifacts } = extractVisibleAssistantContent(messageItem.content)
  if (artifacts && artifacts.length > 0) {
    if (getActivePinia()) {
      const artifactStore = useArtifactStore()
      artifacts.forEach((art) => {
        artifactStore.registerOrUpdateArtifact({
          identifier: art.identifier,
          type: art.type,
          title: art.title,
          language: art.language,
          content: art.content,
          messageId: messageItem.id,
          autoOpen: !!messageItem.streaming,
        })
      })
    }
    return artifacts
  }

  return []
}

interface Props {
  messages: Message[]
  loading: boolean
  currentSessionId?: string
  hasMoreMessages?: boolean
  loadMoreMessages?: (sessionId: string, page: number) => Promise<void>
  scrollSignal?: number
  initialLoading?: boolean
  sessionLoading?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  initialLoading: false,
  sessionLoading: false,
})
const emit = defineEmits<{
  'prompt-click': [prompt: string]
  'retry-message': [messageId: string]
}>()

interface WelcomeSuggestion {
  icon: 'architecture' | 'rag' | 'code' | 'dag'
  tag: string
  title: string
  prompt: string
}

const welcomeSuggestions: WelcomeSuggestion[] = [
  {
    icon: 'architecture',
    tag: 'ARCHITECTURE',
    title: '分析系统架构瓶颈',
    prompt: '请帮我梳理高并发 Node.js + PostgreSQL 服务常见的性能瓶颈与排查清单',
  },
  {
    icon: 'rag',
    tag: 'HYBRID RAG',
    title: '检索私域知识库',
    prompt: '结合已挂载的知识库文档，总结核心架构设计与关键约束',
  },
  {
    icon: 'code',
    tag: 'CODE ENGINE',
    title: '编写并发限流代码',
    prompt: '请用 TypeScript 实现一个支持突发流量的 Redis 滑动窗口限流器',
  },
  {
    icon: 'dag',
    tag: 'DAG FLOW',
    title: '配置 DAG 多智能体流',
    prompt: '请帮我设计一套包含检索、条件分流与工具调用的客服 DAG 编排思路',
  },
]

const handlePromptClick = (prompt: string) => {
  if (props.loading) {
    return
  }

  emit('prompt-click', prompt)
}

const hasMoreMessagesComputed = computed(() => props.hasMoreMessages ?? true)
const hasStreamingAssistantMessage = computed(() =>
  props.messages.some((message) => message.role === 'assistant' && !!message.streaming)
)

const hasVisibleContent = (msg: Message): boolean => {
  return Boolean(msg.content && msg.content.trim().length > 0)
}

/**
 * 判定助手消息是否存在可见的深度思考面板（用于统一收纳常规工具调用，避免独立卡片叠层冗杂）
 */
const hasVisibleReasoning = (msg: Message): boolean => {
  return Boolean(
    msg.role === 'assistant' &&
    msg.reasoning &&
    msg.reasoning.mode !== 'omitted' &&
    (Boolean(msg.reasoning.content?.trim()) || msg.reasoning.status === 'streaming'),
  )
}

/**
 * 仅在流式等待期或存在非空正文时渲染 Markdown 气泡，避免停止生成或空回复时残留空白色胶囊框
 */
const shouldRenderAssistantMarkdown = (msg: Message): boolean => {
  if (msg.role !== 'assistant') return false
  if (hasVisibleContent(msg)) return true
  return Boolean(msg.streaming && !msg.error && msg.reasoning?.status !== 'streaming')
}

const isStoppedWithoutContent = (msg: Message): boolean => {
  return Boolean(
    msg.role === 'assistant' &&
    !msg.streaming &&
    msg.stopped &&
    !msg.error &&
    !hasVisibleContent(msg),
  )
}

const isCompletedWithoutContent = (msg: Message): boolean => {
  return Boolean(
    msg.role === 'assistant' &&
    !msg.streaming &&
    !msg.stopped &&
    !msg.error &&
    !hasVisibleContent(msg),
  )
}

const messagesListRef = ref<HTMLElement | null>(null)
const messagesContentRef = ref<HTMLElement | null>(null)
const currentPage = ref(1)
const isSwitchingSession = ref(false)
let sessionSwitchTimer: number | null = null

const scrollManager = useScrollManager(messagesListRef, messagesContentRef)
const {
  resetUserScrolling,
  showScrollButton,
  scrollToBottom,
  forceScrollToBottom,
} = scrollManager

useMessageListWatcher(
  toRef(props, 'messages'),
  toRef(props, 'loading'),
  scrollManager
)

const isInfiniteScrollDisabled = computed(() => {
  return !!props.loading || isSwitchingSession.value
})

const { isLoading: isLoadingMore } = useInfiniteScroll(messagesListRef, {
  threshold: 80,
  throttleDelay: 150,
  disabled: isInfiniteScrollDisabled,
  hasMore: hasMoreMessagesComputed,
  onLoadMore: async () => {
    if (!props.currentSessionId || !props.loadMoreMessages) {
      return
    }

    const nextPage = currentPage.value + 1
    await props.loadMoreMessages(props.currentSessionId, nextPage)
    currentPage.value = nextPage
  }
})

watch(() => props.currentSessionId, (nextId, prevId) => {
  currentPage.value = 1
  if (nextId && nextId !== prevId) {
    isSwitchingSession.value = true
    if (sessionSwitchTimer) {
      clearTimeout(sessionSwitchTimer)
    }
    resetUserScrolling()
    forceScrollToBottom(400)

    sessionSwitchTimer = window.setTimeout(() => {
      isSwitchingSession.value = false
      sessionSwitchTimer = null
    }, 450)
  }
})

watch(() => props.scrollSignal, (nextSignal, previousSignal) => {
  if (nextSignal === undefined || nextSignal === previousSignal) {
    return
  }
  resetUserScrolling()
  scrollToBottom(true)
})

const activePreviewDoc = ref<PreviewableDocument | null>(null)

const formatAttachmentMeta = (att: MessageAttachment): string => {
  const parts: string[] = []
  if (typeof att.sizeBytes === 'number' && att.sizeBytes > 0) {
    parts.push(formatFileSize(att.sizeBytes))
  }
  if (typeof att.charCount === 'number' && att.charCount > 0) {
    parts.push(`已解析 ${att.charCount.toLocaleString()} 字`)
  } else if (att.extractedText) {
    parts.push(`已解析 ${att.extractedText.length.toLocaleString()} 字`)
  }
  return parts.join(' · ')
}

const openDocumentPreview = (att: MessageAttachment) => {
  activePreviewDoc.value = {
    name: att.name,
    type: att.type,
    url: att.url || att.preview,
    sizeBytes: att.sizeBytes,
    charCount: att.charCount,
    extractedText: att.extractedText,
  }
}

/**
 * 将上游模型 ID 映射为界面展示名称（实际请求仍使用原始 modelId）
 */
const MODEL_DISPLAY_NAME_MAP: Record<string, string> = {
  'grok-chat-fast': 'Grok Chat Fast',
  'Console/grok-4.5': 'Grok 4.5',
  'Console/grok-4.3': 'Grok 4.3',
}

const formatModelDisplayName = (modelId?: string | null): string => {
  if (!modelId) return ''
  return MODEL_DISPLAY_NAME_MAP[modelId] || modelId
}

/**
 * 格式化模型生成耗时（秒）
 */
const formatDuration = (ms?: number | null): string => {
  if (typeof ms !== 'number' || ms <= 0) return ''
  const sec = (ms / 1000).toFixed(1)
  return `耗时 ${sec}s`
}

const formatUsageTooltip = (usage: NonNullable<Message['usage']>): string => {
  return `输入 ${usage.promptTokens} tok · 输出 ${usage.completionTokens} tok · 总计 ${usage.totalTokens} tok`
}

/**
 * 提取并清理 Markdown 消息用于语音合成的纯文本
 */
const extractCleanTextForTts = (markdown: string): string => {
  if (!markdown) return ''
  return markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\(.*?\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/^\s*>\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const playingMessageId = ref<string | null>(null)
const audioLoadingMessageId = ref<string | null>(null)
const copiedMessageId = ref<string | null>(null)
const messageAudioMap = ref<Record<string, string>>({})
let currentAudioInstance: HTMLAudioElement | null = null

const stopCurrentAudio = () => {
  if (currentAudioInstance) {
    currentAudioInstance.pause()
    currentAudioInstance.currentTime = 0
    currentAudioInstance = null
  }
  playingMessageId.value = null
}

const getReadAloudTitle = (msgId: string) => {
  if (audioLoadingMessageId.value === msgId) return '正在生成语音...'
  if (playingMessageId.value === msgId) return '点击停止播报'
  return '语音播报 (微软 Edge-TTS 零成本)'
}

const getReadAloudLabel = (msgId: string) => {
  if (audioLoadingMessageId.value === msgId) return '生成中...'
  if (playingMessageId.value === msgId) return '播报中'
  return '朗读'
}

const handleToggleReadAloud = async (msg: Message) => {
  if (playingMessageId.value === msg.id) {
    stopCurrentAudio()
    return
  }

  stopCurrentAudio()

  let audioUrl = messageAudioMap.value[msg.id]
  if (!audioUrl) {
    const cleanText = extractCleanTextForTts(msg.content)
    if (!cleanText) {
      message.warning('无可朗读的纯文本内容')
      return
    }

    audioLoadingMessageId.value = msg.id
    try {
      const res = await generateTtsApi({
        text: cleanText.slice(0, 2000),
        voiceId: 'zh-CN-XiaoxiaoNeural',
        model: 'edge-tts',
        language: 'zh',
        speed: 1.0,
      })

      if (res.data?.audioUrl) {
        audioUrl = res.data.audioUrl
        messageAudioMap.value[msg.id] = audioUrl
      } else {
        throw new Error(res.data?.errorMessage || '未能获取音频文件')
      }
    } catch (err: any) {
      console.error('语音朗读失败:', err)
      message.error(err.message || '语音合成失败，请稍后重试')
      audioLoadingMessageId.value = null
      return
    } finally {
      audioLoadingMessageId.value = null
    }
  }

  try {
    const audio = new Audio(audioUrl)
    currentAudioInstance = audio
    playingMessageId.value = msg.id

    audio.onended = () => {
      if (playingMessageId.value === msg.id) {
        playingMessageId.value = null
      }
      currentAudioInstance = null
    }

    audio.onerror = (e) => {
      console.error('音频播放错误', e)
      message.error('音频播放异常')
      if (playingMessageId.value === msg.id) {
        playingMessageId.value = null
      }
      currentAudioInstance = null
    }

    await audio.play()
  } catch (playErr) {
    console.error('Audio play failed:', playErr)
    playingMessageId.value = null
    currentAudioInstance = null
    message.error('无法自动播放音频，请确保浏览器允许媒体播放')
  }
}

const handleCopyMessage = async (msg: Message) => {
  if (!msg.content) return
  try {
    await navigator.clipboard.writeText(msg.content)
    copiedMessageId.value = msg.id
    message.success('已复制到剪贴板')
    setTimeout(() => {
      if (copiedMessageId.value === msg.id) {
        copiedMessageId.value = null
      }
    }, 2000)
  } catch {
    message.error('复制失败，请手动选择复制')
  }
}

onBeforeUnmount(() => {
  stopCurrentAudio()
})

const autoOpenedPresentations = new Set<string>()

// 当流式消息首次产出演示文稿时，宽屏端自动加载 16:9 交互预览进入右侧工作区
watch(
  () => {
    const last = props.messages[props.messages.length - 1]
    if (!last || last.role !== 'assistant' || !last.streaming || !last.toolCalls?.length) {
      return null
    }
    const items = extractPresentationDeliveries(last.toolCalls).filter(
      (item) => item.status === 'success' && item.previewUrl,
    )
    return items.length > 0 ? { messageId: last.id, item: items[items.length - 1]! } : null
  },
  async (latest) => {
    if (!latest) return
    const { messageId, item } = latest
    if (!item.previewUrl || autoOpenedPresentations.has(item.presentationId)) return
    autoOpenedPresentations.add(item.presentationId)

    if (typeof window !== 'undefined' && window.innerWidth < 1024) return
    if (!getActivePinia()) return

    try {
      const html = await fetchPresentationPreviewHtml(item.previewUrl)
      const artifactStore = useArtifactStore()
      artifactStore.registerOrUpdateArtifact({
        identifier: item.artifactId || item.presentationId,
        type: 'text/html',
        title: item.title,
        language: 'html',
        content: html,
        messageId,
        autoOpen: true,
      })
    } catch {
      // 自动展开预览失败时静默降级，用户仍可通过卡片「在线放映」按钮手动打开
    }
  },
)
</script>

<style scoped lang="scss">
$color-bg-primary: var(--erj-surface);
$color-bg-message: var(--erj-surface-subtle);
$color-text-primary: var(--erj-ink-primary);
$color-text-secondary: var(--erj-ink-muted);
$color-border: var(--erj-border);
$color-shadow: rgba(15, 23, 42, 0.08);

$spacing-xs: 4px;
$spacing-sm: 8px;
$spacing-md: 16px;
$spacing-lg: 24px;
$spacing-xl: 32px;

$radius-sm: 8px;
$radius-md: 12px;

$font-size-sm: 12px;
$font-size-base: 14px;

$avatar-size: 32px;

.chat-message-viewport {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.welcome-screen {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 24px 20px;
  overflow-y: auto;
  background:
    radial-gradient(ellipse at 50% 18%, rgba(255, 255, 255, 0.94) 0%, rgba(239, 246, 255, 0.45) 38%, rgba(245, 247, 250, 0) 68%),
    var(--erj-canvas);

  .welcome-backdrop-grid {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(11, 18, 32, 0.05) 1px, transparent 1px);
    background-size: 26px 26px;
    mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.72) 0%, rgba(0, 0, 0, 0.35) 68%, transparent 100%);
    pointer-events: none;
  }

  .welcome-content {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 24px;
    width: 100%;
    max-width: 780px;

    .welcome-hero {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      text-align: center;

      .welcome-sculpture-stage {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        padding-bottom: 6px;
        user-select: none;

        .welcome-sculpture-aura {
          position: absolute;
          width: 220px;
          height: 160px;
          border-radius: 9999px;
          background: radial-gradient(
            ellipse at center,
            rgba(37, 99, 235, 0.12) 0%,
            rgba(255, 255, 255, 0.8) 46%,
            rgba(255, 255, 255, 0) 74%
          );
          filter: blur(10px);
          pointer-events: none;
        }

        .welcome-sculpture-img {
          position: relative;
          z-index: 1;
          width: clamp(114px, 11.5vw, 146px);
          height: auto;
          display: block;
          filter: drop-shadow(0 16px 24px rgba(11, 18, 32, 0.11));
          transition: transform 0.5s var(--erj-ease-spring);

          &:hover {
            transform: translateY(-4px);
          }
        }

        .welcome-sculpture-shadow {
          position: absolute;
          bottom: 0;
          width: 112px;
          height: 14px;
          border-radius: 50%;
          background: radial-gradient(ellipse at center, rgba(11, 18, 32, 0.12) 0%, rgba(11, 18, 32, 0) 72%);
          pointer-events: none;
        }
      }

      .welcome-pill {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 4px 12px;
        border-radius: var(--erj-radius-full);
        background: rgba(255, 255, 255, 0.92);
        border: 1px solid var(--erj-border);
        box-shadow: var(--erj-shadow-subtle), var(--erj-highlight-inset);
        font-size: 11.5px;
        font-weight: 600;
        color: var(--erj-ink-secondary);

        .welcome-pill-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--erj-mint);
        }
      }

      .welcome-title {
        margin: 2px 0 0;
        font-family: var(--erj-font-display);
        font-size: clamp(24px, 2.4vw, 30px);
        font-weight: 700;
        letter-spacing: -0.025em;
        line-height: 1.24;
        color: var(--erj-ink-primary);
      }

      .welcome-subtitle {
        margin: 0;
        font-size: 13.5px;
        color: var(--erj-ink-muted);
      }
    }

    .welcome-suggestions-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
      width: 100%;

      @media (max-width: 768px) {
        grid-template-columns: 1fr;
      }

      .example-card {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 7px;
        background: rgba(255, 255, 255, 0.96);
        padding: 16px 18px;
        border-radius: 16px;
        border: 1px solid var(--erj-border);
        box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
        color: var(--erj-ink-primary);
        transition:
          border-color 0.2s var(--erj-ease-spring),
          background-color 0.2s var(--erj-ease-spring),
          box-shadow 0.2s var(--erj-ease-spring),
          transform 0.2s var(--erj-ease-spring);
        cursor: pointer;
        text-align: left;
        width: 100%;

        .example-card-head {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 2px;
        }

        .example-card-icon {
          width: 28px;
          height: 28px;
          border-radius: 8px;
          background: var(--erj-surface-code);
          border: 1px solid var(--erj-border);
          color: var(--erj-ink-primary);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;

          svg {
            width: 14px;
            height: 14px;
          }
        }

        .example-card-tag {
          font-family: var(--erj-font-mono);
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.06em;
          color: var(--erj-ink-subtle);
        }

        .example-card-arrow {
          margin-left: auto;
          width: 14px;
          height: 14px;
          color: var(--erj-ink-subtle);
          opacity: 0;
          transform: translate(-3px, 3px);
          transition: opacity 0.2s ease, transform 0.2s var(--erj-ease-spring), color 0.2s ease;
        }

        .example-card-title {
          font-size: 14px;
          font-weight: 600;
          color: var(--erj-ink-primary);
        }

        .example-card-desc {
          font-size: 12.5px;
          line-height: 1.52;
          color: var(--erj-ink-muted);
        }

        &:hover:not(:disabled) {
          background: var(--erj-surface);
          border-color: var(--erj-accent-border);
          box-shadow: var(--erj-shadow-card-hover), var(--erj-highlight-inset);
          transform: translateY(-2px);

          .example-card-icon {
            background: var(--erj-accent-soft);
            border-color: var(--erj-accent-border);
            color: var(--erj-accent);
          }

          .example-card-arrow {
            opacity: 1;
            transform: translate(0, 0);
            color: var(--erj-accent);
          }

          .example-card-title {
            color: var(--erj-accent-hover);
          }
        }

        &:disabled {
          cursor: not-allowed;
          opacity: 0.6;
          transform: none;
        }
      }
    }
  }
}

.messages-list {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  width: 100%;
  margin: 0 auto;
  padding: 24px 20px 24px;
  scroll-behavior: smooth;

  @media (max-width: 768px) {
    padding: 16px $spacing-md 100px;
  }

  .messages-content-wrapper {
    display: flex;
    flex-direction: column;
    width: 100%;
  }

  .loading-more-indicator {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: $spacing-sm;
    padding: $spacing-sm 0;
    margin-bottom: $spacing-sm;
    position: relative;
    z-index: 1;

    .loading-icon {
      font-size: 14px;
      color: $color-text-secondary;
    }

    .loading-text {
      color: $color-text-secondary;
      font-size: $font-size-sm;
    }
  }

  .message-item {
    display: flex;
    gap: $spacing-md;
    margin-bottom: $spacing-lg;
    max-width: 840px;
    margin-left: auto;
    margin-right: auto;
    width: 100%;
    animation: fadeIn 0.3s ease;

    @keyframes fadeIn {
      from {
        opacity: 0;
        transform: translateY(10px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    .message-avatar {
      flex-shrink: 0;
      width: $avatar-size;
      height: $avatar-size;

      .user-avatar {
        background: var(--erj-surface-subtle);
        color: var(--erj-ink-muted);
        border: 1px solid var(--erj-border);
        flex-shrink: 0;
      }

      .assistant-avatar {
        background: var(--erj-accent-soft);
        color: var(--erj-accent);
        border: 1px solid var(--erj-accent-border);
        flex-shrink: 0;
      }
    }

    .message-content {
      flex: 1;
      min-width: 0;
      max-width: 70%;
      display: flex;
      flex-direction: column;

      .message-text {
        color: $color-text-primary;
        font-size: $font-size-base;
        line-height: 1.7;
        word-wrap: break-word;
        white-space: pre-wrap;
        padding: 12px $spacing-md;
        border-radius: $radius-md;
      }

      .user-message-content {
        display: flex;
        flex-direction: column;
        gap: $spacing-sm;

        .message-attachments {
          display: flex;
          flex-wrap: wrap;
          gap: $spacing-sm;
          justify-content: flex-end;

          .attachment-item {
            border-radius: $radius-sm;
            overflow: hidden;

            &.image {
              .attachment-image {
                max-width: 200px;
                max-height: 200px;
                object-fit: cover;
                border-radius: $radius-sm;
                cursor: pointer;
                transition: transform 0.2s ease;

                &:hover {
                  transform: scale(1.02);
                }
              }
            }

            .attachment-file {
              display: flex;
              align-items: center;
              gap: 10px;
              min-width: 196px;
              max-width: 280px;
              padding: 8px 12px;
              background: #ffffff;
              border: 1px solid rgba(15, 23, 42, 0.08);
              border-radius: 10px;
              cursor: pointer;
              transition: all 0.2s ease;

              &:hover {
                border-color: rgba(37, 99, 235, 0.35);
                box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
              }

              .doc-info {
                min-width: 0;
                flex: 1;
                display: flex;
                flex-direction: column;
                gap: 2px;
              }

              .file-name {
                font-size: 13px;
                font-weight: 500;
                color: var(--erj-ink-primary, #0f172a);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
              }

              .file-submeta {
                font-size: 11px;
                color: #64748b;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
              }
            }
          }
        }
      }

      .markdown-content {
        width: 100%;
        color: var(--erj-ink-primary);
        font-size: $font-size-base;
        line-height: 1.72;
        word-wrap: break-word;
        padding: 16px 20px;
        border-radius: 16px;
        background: var(--erj-surface);
        border: 1px solid var(--erj-border);
        box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);

        :deep(p) {
          margin: 8px 0;

          &:first-child {
            margin-top: 0;
          }

          &:last-child {
            margin-bottom: 0;
          }
        }

        :deep(h1),
        :deep(h2),
        :deep(h3),
        :deep(h4),
        :deep(h5),
        :deep(h6) {
          margin: 16px 0 8px;
          font-weight: 600;
          line-height: 1.4;
          color: $color-text-primary;

          &:first-child {
            margin-top: 0;
          }
        }

        :deep(h1) { font-size: 24px; }
        :deep(h2) { font-size: 20px; }
        :deep(h3) { font-size: 18px; }
        :deep(h4) { font-size: 16px; }
        :deep(h5) { font-size: 14px; }
        :deep(h6) { font-size: 13px; }

        :deep(code:not(pre code)) {
          background: var(--erj-surface-subtle);
          padding: 2px 6px;
          border-radius: 4px;
          font-family: var(--erj-font-mono);
          font-size: 13px;
          color: var(--erj-accent-hover);
        }

        :deep(.code-block) {
          background: #1e293b;
          border-radius: var(--erj-radius-md);
          margin: 12px 0;
          overflow: hidden;
          position: relative;

          .code-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: rgba(15, 23, 42, 0.35);
            padding: 6px 12px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.08);

            .code-language {
              color: #cbd5e1;
              font-size: 12px;
              font-family: var(--erj-font-mono);
            }

            .code-header-actions {
              display: flex;
              align-items: center;
              gap: 6px;
            }

            .open-artifact-btn,
            .copy-btn {
              background: rgba(255, 255, 255, 0.08);
              border: 1px solid rgba(255, 255, 255, 0.12);
              color: #abb2bf;
              padding: 2px 8px;
              border-radius: 4px;
              font-size: 11px;
              cursor: pointer;
              transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);

              &:hover {
                background: rgba(255, 255, 255, 0.2);
                color: #fff;
              }

              &:active {
                transform: scale(0.98);
              }
            }

            .open-artifact-btn.visual-btn {
              background: rgba(37, 99, 235, 0.16);
              border-color: rgba(59, 130, 246, 0.35);
              color: #93c5fd;

              &:hover {
                background: #2563eb;
                border-color: #2563eb;
                color: #ffffff;
              }
            }

            .open-artifact-btn.code-btn:hover {
              background: rgba(255, 255, 255, 0.22);
              color: #ffffff;
            }
          }

          code {
            display: block;
            padding: 12px;
            overflow-x: auto;
            color: #e2e8f0;
            font-family: var(--erj-font-mono);
            font-size: 13px;
            line-height: 1.5;
            background: transparent;

            &::-webkit-scrollbar {
              height: 6px;
            }

            &::-webkit-scrollbar-track {
              background: rgba(0, 0, 0, 0.1);
            }

            &::-webkit-scrollbar-thumb {
              background: rgba(255, 255, 255, 0.2);
              border-radius: 3px;

              &:hover {
                background: rgba(255, 255, 255, 0.3);
              }
            }
          }
        }

        :deep(ul),
        :deep(ol) {
          margin: 12px 0;
          padding-left: 24px;

          li {
            margin: 4px 0;
            line-height: 1.6;

            &::marker {
              color: $color-text-secondary;
            }
          }

          ul,
          ol {
            margin: 4px 0;
          }
        }

        :deep(blockquote) {
          border-left: 3px solid var(--erj-border-strong, #cbd5e1);
          margin: 12px 0;
          padding: 8px 12px;
          color: var(--erj-ink-muted, #64748b);
          background: var(--erj-canvas, #f8fafc);
          border-radius: 0 6px 6px 0;

          p {
            margin: 4px 0;
          }
        }

        :deep(.table-wrapper) {
          overflow-x: auto;
          margin: 12px 0;
          scrollbar-width: thin;
          scrollbar-color: #cbd5e1 transparent;

          &::-webkit-scrollbar {
            height: 4px;
          }

          &::-webkit-scrollbar-track {
            background: transparent;
          }

          &::-webkit-scrollbar-thumb {
            background: #cbd5e1;
            border-radius: 999px;

            &:hover {
              background: #94a3b8;
            }
          }
        }

        :deep(.markdown-table) {
          width: 100%;
          border-collapse: collapse;
          border-spacing: 0;
          font-size: 14px;

          th,
          td {
            border: 1px solid var(--erj-border, #e2e8f0);
            padding: 8px 12px;
            text-align: left;
          }

          th {
            background: var(--erj-surface-code);
            font-weight: 600;
            color: $color-text-primary;
          }

          tr:nth-child(even) {
            background: rgba(245, 247, 250, 0.65);
          }
        }

        :deep(hr) {
          border: none;
          height: 1px;
          background: var(--erj-border, #e2e8f0);
          margin: 16px 0;
        }

        :deep(a) {
          color: var(--erj-accent);
          text-decoration: none;
          transition: color 0.2s var(--erj-ease-spring);

          &:hover {
            text-decoration: underline;
            color: var(--erj-accent-hover);
          }
        }

        :deep(img) {
          max-width: 100%;
          height: auto;
          border-radius: 4px;
          margin: 8px 0;
          display: block;
        }

        :deep(strong) {
          font-weight: 600;
          color: $color-text-primary;
        }

        :deep(em) {
          font-style: italic;
        }

        :deep(del) {
          text-decoration: line-through;
          opacity: 0.7;
        }

        :deep(.streaming-text) {
          opacity: 0.7;
        }
      }

      .failover-notice-bar {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 11px;
        border-radius: var(--erj-radius-md);
        background: var(--erj-amber-soft);
        border: 1px solid #FDE68A;
        color: #92400E;
        font-size: 12px;
        margin-bottom: 8px;
        transition: all 0.2s var(--erj-ease-spring);

        .failover-icon {
          font-size: 13px;
          color: var(--erj-amber);
          transition: transform 0.25s ease;
        }

        &.is-pending {
          background: var(--erj-amber-soft);
          border-color: #FCD34D;

          .failover-icon {
            animation: failover-pulse 1.4s ease-in-out infinite;
          }
        }
      }

      .assistant-footer-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 12px;
        margin-top: 6px;
        padding-top: 2px;

        .footer-sep {
          width: 1px;
          height: 12px;
          background: var(--erj-border);
          flex-shrink: 0;
        }
      }

      .assistant-meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin-top: 0;
        color: var(--erj-ink-subtle);
        font-size: 11.5px;
        line-height: 1.4;
        font-family: var(--erj-font-mono);
        font-variant-numeric: tabular-nums;

        .meta-item {
          display: inline-flex;
          align-items: center;

          + .meta-item::before {
            content: '·';
            margin-right: 6px;
            color: var(--erj-border-strong);
          }
        }

        .meta-model {
          color: var(--erj-ink-muted);
          font-weight: 500;
        }

        .meta-tokens {
          border-bottom: 1px dashed var(--erj-border-strong);
          cursor: default;
          transition:
            color 0.15s ease,
            border-color 0.15s ease;

          &:hover {
            color: var(--erj-ink-secondary);
            border-bottom-color: var(--erj-ink-muted);
          }
        }

        .meta-chip {
          display: inline-flex;
          align-items: center;
          padding: 2px 8px;
          border-radius: var(--erj-radius-sm);
          background: var(--erj-surface-subtle);
          border: 1px solid var(--erj-border);
          color: var(--erj-ink-secondary);
          font-size: 11px;
          line-height: 1.4;
          font-variant-numeric: tabular-nums;

          &.failover-chip {
            background: var(--erj-amber-soft);
            border-color: #FDE68A;
            color: #92400E;
            font-weight: 500;

            .failover-chip-icon {
              font-size: 11px;
              color: var(--erj-amber);
              margin-right: 4px;
            }
          }
        }

        .meta-trace-btn {
          display: inline-flex;
          align-items: center;
          padding: 1px 7px;
          margin-left: 4px;
          border-radius: 5px;
          border: 1px solid var(--erj-accent-border);
          background: var(--erj-accent-soft);
          color: var(--erj-accent);
          font-size: 11px;
          font-family: var(--erj-font-mono);
          font-variant-numeric: tabular-nums;
          cursor: pointer;
          transition: background-color 0.15s ease, border-color 0.15s ease;

          &:hover {
            background: #DBEAFE;
            border-color: #93C5FD;
          }
        }
      }

      .assistant-status-bar {
        display: inline-flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        width: fit-content;
        max-width: 100%;
        padding: 8px 12px;
        border-radius: var(--erj-radius-md);
        border: 1px solid var(--erj-border);
        background: var(--erj-surface);
        font-size: 12.5px;
        color: var(--erj-ink-muted);

        &.is-empty {
          border-color: #FDE68A;
          background: var(--erj-amber-soft);
          color: #92400E;

          .status-bar-icon {
            color: var(--erj-amber);
          }
        }

        .status-bar-label {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-weight: 500;
        }

        .status-bar-icon {
          font-size: 13px;
          color: var(--erj-ink-muted);
        }

        .status-bar-retry-btn {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 3px 10px;
          border-radius: var(--erj-radius-sm);
          border: 1px solid var(--erj-border);
          background: var(--erj-surface-subtle);
          color: var(--erj-ink-primary);
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 0.15s var(--erj-ease-spring), border-color 0.15s var(--erj-ease-spring), color 0.15s var(--erj-ease-spring);

          &:hover:not(:disabled) {
            background: var(--erj-accent-soft);
            border-color: var(--erj-accent-border);
            color: var(--erj-accent);
          }

          &:disabled {
            opacity: 0.55;
            cursor: not-allowed;
          }

          .retry-icon {
            font-size: 12px;
          }
        }
      }

      .assistant-error-card {
        margin-top: 6px;
        padding: 12px 16px;
        border-radius: 12px;
        background: rgba(239, 68, 68, 0.05);
        border: 1px solid rgba(239, 68, 68, 0.2);
        max-width: 520px;
        display: flex;
        flex-direction: column;
        gap: 8px;

        .error-badge-row {
          display: flex;
          align-items: center;
          gap: 6px;
          color: #ef4444;
          font-weight: 600;
          font-size: 13px;

          .error-badge-icon {
            font-size: 14px;
          }
        }

        .error-desc {
          font-size: 13px;
          color: #64748b;
          line-height: 1.5;
          word-break: break-word;
        }

        .error-retry-btn {
          align-self: flex-start;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 12px;
          border-radius: 8px;
          border: 1px solid rgba(239, 68, 68, 0.25);
          background: #ffffff;
          color: #ef4444;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);

          &:hover:not(:disabled) {
            background: #fef2f2;
            border-color: #ef4444;
            transform: translateY(-1px);
            box-shadow: 0 2px 8px rgba(239, 68, 68, 0.15);
          }

          &:disabled {
            opacity: 0.6;
            cursor: not-allowed;
          }

          .retry-icon {
            font-size: 12px;
          }
        }
      }

      .typing-indicator {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 10px 16px;
        background: var(--erj-surface);
        border: 1px solid var(--erj-border);
        border-radius: 14px;
        box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
        width: fit-content;

        span:not(.typing-hint) {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #3b82f6;
          animation: typing 1.4s infinite ease-in-out;

          &:nth-child(2) {
            animation-delay: 0.2s;
          }

          &:nth-child(3) {
            animation-delay: 0.4s;
          }
        }

        .typing-hint {
          margin-left: 6px;
          font-size: 12.5px;
          color: #64748b;
          font-weight: 400;
          letter-spacing: 0.2px;
        }
      }
    }

    &.assistant {
      flex-direction: row;
      justify-content: flex-start;

      .message-content {
        justify-content: flex-start;

        .message-text {
          background: var(--erj-surface);
          border: 1px solid var(--erj-border);
          border-radius: 16px;
          box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
        }
      }
    }

    &.user {
      flex-direction: row-reverse;
      justify-content: flex-start;

      .message-content {
        justify-content: flex-end;
        align-items: flex-end;
        max-width: 32rem;

        .message-text {
          background: var(--erj-surface);
          color: $color-text-primary;
          border: 1px solid var(--erj-border);
          border-radius: 14px;
          box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
        }
      }
    }
  }

  &::-webkit-scrollbar {
    width: 6px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(0, 0, 0, 0.1);
    border-radius: 3px;

    &:hover {
      background: rgba(0, 0, 0, 0.2);
    }
  }
}

@keyframes typing {
  0%, 60%, 100% {
    opacity: 0.3;
    transform: translateY(0);
  }
  30% {
    opacity: 1;
    transform: translateY(-10px);
  }
}

@keyframes failover-pulse {
  0%, 100% {
    transform: scale(1);
    opacity: 0.8;
  }
  50% {
    transform: scale(1.25);
    opacity: 1;
  }
}

.scroll-to-bottom-btn {
  position: fixed;
  bottom: 140px;
  right: $spacing-xl;
  width: 40px;
  height: 40px;
  background: $color-bg-primary;
  border: 1px solid $color-border;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: var(--erj-shadow-floating);
  transition: all 0.25s var(--erj-ease-spring);
  z-index: 10;

  &:hover {
    background: $color-bg-message;
    transform: translateY(-2px);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  }

  &:active {
    transform: translateY(0);
  }

  :deep(.anticon) {
    font-size: 16px;
    color: $color-text-primary;
  }

  @media (max-width: 768px) {
    right: $spacing-lg;
    bottom: 120px;
  }
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease, transform 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
  transform: translateY(10px);
}

.viewport-fade-enter-active,
.viewport-fade-leave-active {
  transition: opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}

.viewport-fade-enter-from,
.viewport-fade-leave-to {
  opacity: 0;
}

.assistant-actions-bar {
  display: flex;
  align-items: center;
  gap: 6px;

  .stopped-inline-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: var(--erj-radius-sm);
    border: 1px solid var(--erj-border);
    background: var(--erj-surface-subtle);
    color: var(--erj-ink-muted);
    font-size: 11.5px;
    font-weight: 500;

    .stopped-inline-icon {
      font-size: 11px;
    }
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: #64748b;
    font-size: 12px;
    cursor: pointer;
    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);

    &:hover:not(:disabled) {
      color: #0f172a;
      background: rgba(0, 0, 0, 0.05);
      border-color: rgba(0, 0, 0, 0.08);
    }

    &:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    &.read-aloud-btn {
      &.is-playing {
        color: var(--erj-accent-hover);
        background: var(--erj-accent-soft);
        border-color: var(--erj-accent-border);
        font-weight: 500;
      }
      &.is-loading {
        color: var(--erj-accent);
      }
    }

    .action-icon {
      font-size: 13px;
    }

    .check-icon {
      color: var(--erj-mint);
    }

    .sound-wave-bars {
      display: inline-flex;
      align-items: flex-end;
      gap: 2px;
      height: 12px;

      .bar {
        width: 2.5px;
        background: var(--erj-accent);
        border-radius: 1px;
        animation: soundWave 0.8s ease-in-out infinite alternate;

        &.bar-1 {
          height: 5px;
          animation-delay: 0s;
        }
        &.bar-2 {
          height: 12px;
          animation-delay: 0.2s;
        }
        &.bar-3 {
          height: 7px;
          animation-delay: 0.4s;
        }
      }
    }
  }
}

@keyframes soundWave {
  0% {
    height: 4px;
  }
  100% {
    height: 12px;
  }
}
</style>
