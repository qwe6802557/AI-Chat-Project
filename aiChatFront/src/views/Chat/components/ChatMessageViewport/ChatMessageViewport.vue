<template>
  <div class="chat-message-viewport">
    <transition name="viewport-fade" mode="out-in">
      <!-- 首屏或切换会话无本地消息时展示仿真骨架屏 -->
      <ChatSkeletonLoader
        v-if="(props.initialLoading || props.sessionLoading) && messages.length === 0"
        key="skeleton"
      />

      <!-- 空会话展示 ERJ Chat 光学画廊欢迎引导面板 -->
      <ChatWelcomeHero
        v-else-if="messages.length === 0"
        key="welcome"
        :loading="loading"
        @prompt-click="handlePromptClick"
      />

      <!-- 正常会话消息流 -->
      <div v-else key="messages" ref="messagesListRef" class="messages-list">
        <div ref="messagesContentRef" class="messages-content-wrapper">
          <div v-if="isLoadingMore" class="loading-more-indicator">
            <Loader2 class="loading-icon is-spinning" :size="14" :stroke-width="1.75" />
            <span class="loading-text">加载历史消息...</span>
          </div>

          <div
            v-for="(message, index) in messages"
            :key="message.id"
            :class="[
              'message-item',
              message.role,
              {
                'is-offscreen-optimizable':
                  !message.streaming && index < messages.length - 2,
              },
            ]"
          >
            <div class="message-content">
              <div
                v-if="message.role === 'assistant' && message.failover"
                class="failover-notice-bar"
                :class="{ 'is-pending': message.streaming && !message.content }"
              >
                <Zap class="failover-icon" :size="13" :stroke-width="1.7" />
                <span>{{ (message.streaming && !message.content) ? '主服务繁忙，正在无缝切换备用通道...' : '主服务繁忙，已自动无感接入高可用备用通道' }}</span>
              </div>
              <SearchSourceGallery
                v-if="message.role === 'assistant' && !shouldRenderAssistantMarkdown(message) && (message.sources?.length || message.searchStatus === 'searching')"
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
                v-if="!shouldRenderAssistantMarkdown(message) && hasVisibleReasoning(message)"
                :message-id="message.id"
                :reasoning="message.reasoning!"
                :tool-calls="message.toolCalls"
              />
              <ArtifactCapsuleCard
                v-for="art in getMessageArtifacts(message)"
                :key="art.identifier"
                :artifact="art"
              />
              <div
                v-if="shouldRenderAssistantMarkdown(message)"
                class="assistant-response-card"
              >
                <div v-if="hasVisibleReasoning(message)" class="embedded-reasoning-wrap">
                  <ChatReasoningPanel
                    :message-id="message.id"
                    :reasoning="message.reasoning!"
                    :tool-calls="message.toolCalls"
                  />
                </div>
                <div
                  v-else-if="message.sources?.length"
                  class="embedded-retrieval-strip"
                >
                  <Check class="retrieval-check-icon" :size="14" :stroke-width="2" />
                  <span>已完成检索 · 引用 {{ message.sources.length }} 处参考来源</span>
                </div>
                <MarkdownMessage
                  class="markdown-content"
                  :message-id="message.id"
                  :content="message.content"
                  :streaming="message.streaming"
                  :sources="message.sources || []"
                  @open-source="handleOpenKnowledgeSource"
                />
                <SearchSourceGallery
                  v-if="message.sources?.length || message.searchStatus === 'searching'"
                  :sources="message.sources || []"
                  :search-status="message.searchStatus"
                  :search-query="message.searchQuery"
                  compact
                  @open-source="handleOpenKnowledgeSource"
                />
                <ChatAssistantFooterBar
                  v-if="!message.streaming && (hasVisibleContent(message) || message.model || message.usage || message.durationMs)"
                  :message="message"
                  :loading="loading"
                  :in-card="true"
                  :playing-message-id="playingMessageId"
                  :audio-loading-message-id="audioLoadingMessageId"
                  :copied-message-id="copiedMessageId"
                  :saving-cloud-note-message-id="savingCloudNoteMessageId"
                  :saved-cloud-note-message-ids="savedCloudNoteMessageIds"
                  @toggle-read-aloud="handleToggleReadAloud"
                  @copy-message="handleCopyMessage"
                  @retry-message="handleRetryMessage"
                  @open-trace="handleOpenTrace"
                  @save-to-cloud-notes="handleQuickSaveToCloudNotes"
                  @save-to-cloud-notes-temp="(msg) => handleQuickSaveToCloudNotes(msg, 'temp')"
                  @save-as-cloud-note="handleOpenSaveAsNoteModal"
                />
              </div>
              <div
                v-if="isStoppedWithoutContent(message)"
                class="assistant-status-bar is-stopped"
              >
                <span class="status-bar-label">
                  <Square class="status-bar-icon" :size="12" :stroke-width="1.8" />
                  <span>已停止生成</span>
                </span>
                <button
                  type="button"
                  class="status-bar-retry-btn"
                  :disabled="loading"
                  title="重新生成此回答"
                  @click="handleRetryMessage(message.id)"
                >
                  <RefreshCw class="retry-icon" :size="12" :stroke-width="1.65" />
                  <span>重新生成</span>
                </button>
              </div>
              <div
                v-else-if="isCompletedWithoutContent(message)"
                class="assistant-status-bar is-empty"
              >
                <span class="status-bar-label">
                  <Info class="status-bar-icon" :size="13" :stroke-width="1.7" />
                  <span>模型本次未返回正文内容</span>
                </span>
                <button
                  type="button"
                  class="status-bar-retry-btn"
                  :disabled="loading"
                  title="重新生成此回答"
                  @click="handleRetryMessage(message.id)"
                >
                  <RefreshCw class="retry-icon" :size="12" :stroke-width="1.65" />
                  <span>重新生成</span>
                </button>
              </div>
              <div
                v-if="message.role === 'assistant' && message.error"
                class="assistant-error-card"
              >
                <div class="error-badge-row">
                  <AlertCircle class="error-badge-icon" :size="14" :stroke-width="1.75" />
                  <span class="error-title">生成遇到问题</span>
                </div>
                <div class="error-desc">{{ message.error }}</div>
                <button
                  type="button"
                  class="error-retry-btn"
                  :disabled="loading"
                  title="重新发送此提问"
                  @click="handleRetryMessage(message.id)"
                >
                  <RefreshCw class="retry-icon" :size="12" :stroke-width="1.65" />
                  <span>重新生成</span>
                </button>
              </div>
              <ChatAssistantFooterBar
                v-if="message.role === 'assistant' && !shouldRenderAssistantMarkdown(message) && !message.streaming && (hasVisibleContent(message) || message.model || message.usage || message.durationMs)"
                :message="message"
                :loading="loading"
                :playing-message-id="playingMessageId"
                :audio-loading-message-id="audioLoadingMessageId"
                :copied-message-id="copiedMessageId"
                :saving-cloud-note-message-id="savingCloudNoteMessageId"
                :saved-cloud-note-message-ids="savedCloudNoteMessageIds"
                @toggle-read-aloud="handleToggleReadAloud"
                @copy-message="handleCopyMessage"
                @retry-message="handleRetryMessage"
                @open-trace="handleOpenTrace"
                @save-to-cloud-notes="handleQuickSaveToCloudNotes"
                @save-to-cloud-notes-temp="(msg) => handleQuickSaveToCloudNotes(msg, 'temp')"
                @save-as-cloud-note="handleOpenSaveAsNoteModal"
              />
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
            <ChevronDown :size="16" :stroke-width="1.8" />
          </button>
        </transition>
      </div>
    </transition>

    <DocumentPreviewModal
      :open="Boolean(activePreviewDoc)"
      :document="activePreviewDoc"
      @close="activePreviewDoc = null"
    />

    <KnowledgeSourceDrawer
      v-model:open="isSourceDrawerOpen"
      :source="activeDrawerSource"
    />

    <SaveToCloudNoteModal
      :open="noteModalOpen"
      :title="noteModalTitle"
      :notebook-id="noteModalNotebookId"
      :notebooks="noteModalNotebooks"
      :notebooks-loading="noteModalNotebooksLoading"
      :submitting="noteModalSubmitting"
      @update:title="noteModalTitle = $event"
      @update:notebook-id="noteModalNotebookId = $event"
      @confirm="handleConfirmSaveAsNote"
      @cancel="handleCloseSaveAsNoteModal"
    />
  </div>
</template>

<script setup lang="ts">
import {
  AlertCircle,
  Check,
  ChevronDown,
  Info,
  Loader2,
  RefreshCw,
  Square,
  Zap,
} from 'lucide-vue-next'
import AttachmentFileBadge from '../AttachmentFileBadge.vue'
import MarkdownMessage from '../MarkdownMessage'
import ChatReasoningPanel from '../ChatReasoningPanel'
import SearchSourceGallery from '../SearchSourceGallery'
import ToolExecutionCard from '../ToolExecutionCard'
import PresentationDeliveryCard from '../PresentationDeliveryCard'
import AgentCollaborationTimeline from '../AgentCollaborationTimeline'
import SteerInterventionCard from '../SteerInterventionCard.vue'
import MemoryRecallBadge from '../MemoryRecallBadge.vue'
import ChatSkeletonLoader from '../ChatSkeletonLoader.vue'
import DocumentPreviewModal from '../DocumentPreviewModal.vue'
import KnowledgeSourceDrawer from '../KnowledgeSourceDrawer'
import SaveToCloudNoteModal from '../SaveToCloudNoteModal'
import ArtifactCapsuleCard from '../Artifact/ArtifactCapsuleCard.vue'
import ChatWelcomeHero from './components/ChatWelcomeHero'
import ChatAssistantFooterBar from './components/ChatAssistantFooterBar'
import { useChatMessageViewport } from './ChatMessageViewport'
import type {
  ChatMessageViewportEmits,
  ChatMessageViewportProps,
} from './ChatMessageViewport.types'

defineOptions({
  name: 'ChatMessageViewport',
})

const props = withDefaults(defineProps<ChatMessageViewportProps>(), {
  initialLoading: false,
  sessionLoading: false,
})

const emit = defineEmits<ChatMessageViewportEmits>()

const {
  isSourceDrawerOpen,
  activeDrawerSource,
  activePreviewDoc,
  copiedMessageId,
  playingMessageId,
  audioLoadingMessageId,
  messagesListRef,
  messagesContentRef,
  isLoadingMore,
  showScrollButton,
  hasStreamingAssistantMessage,
  scrollToBottom,
  handleOpenTrace,
  handleOpenKnowledgeSource,
  handlePromptClick,
  handleRetryMessage,
  handleToggleReadAloud,
  handleCopyMessage,
  savingCloudNoteMessageId,
  savedCloudNoteMessageIds,
  noteModalOpen,
  noteModalSubmitting,
  noteModalTitle,
  noteModalNotebookId,
  noteModalNotebooks,
  noteModalNotebooksLoading,
  handleQuickSaveToCloudNotes,
  handleOpenSaveAsNoteModal,
  handleConfirmSaveAsNote,
  handleCloseSaveAsNoteModal,
  getMessageArtifacts,
  hasVisibleContent,
  hasVisibleReasoning,
  shouldRenderAssistantMarkdown,
  isStoppedWithoutContent,
  isCompletedWithoutContent,
  formatAttachmentMeta,
  openDocumentPreview,
} = useChatMessageViewport(props, {
  onPromptClick: (prompt) => emit('prompt-click', prompt),
  onRetryMessage: (messageId) => emit('retry-message', messageId),
})
</script>

<style lang="scss" scoped src="./ChatMessageViewport.scss"></style>
