<template>
  <div
    class="chat-area"
    @dragover.prevent="handleDragOver"
    @dragleave.prevent="handleDragLeave"
    @drop.prevent="handleDrop"
  >
    <transition name="fade">
      <div v-if="isDragging" class="drag-overlay">
        <div class="drag-content">
          <CloudUpload class="drag-icon" :size="44" :stroke-width="1.5" />
          <p>释放以上传文件</p>
          <span>支持 PDF / DOCX / Markdown / 代码与图片附件</span>
        </div>
      </div>
    </transition>

    <ChatMessageViewport
      :messages="messages"
      :loading="loading"
      :initial-loading="initialLoading"
      :session-loading="sessionLoading"
      :current-session-id="currentSessionId"
      :has-more-messages="hasMoreMessages"
      :load-more-messages="loadMoreMessages"
      :scroll-signal="scrollSignal"
      @prompt-click="handlePromptClick"
      @retry-message="(messageId) => emit('retry-message', messageId, {
        knowledgeBaseIds: selectedKnowledgeBaseIds.length > 0 ? [...selectedKnowledgeBaseIds] : undefined,
        roleId: selectedRoleId,
        workflowId: selectedWorkflowId,
      })"
    />

    <div class="input-area-container">
      <!-- 消息排队队列卡片 (Queued Messages) -->
      <QueuedMessageCard
        :queued-messages="currentQueuedMessages"
        :is-generating="props.loading"
        :is-paused="props.isQueuePaused"
        @send-now="(item) => emit('send-queued-now', item)"
        @edit="handleEditQueued"
        @remove="handleRemoveQueued"
        @resume-queue="() => emit('resume-queue')"
      />

      <div class="control-bar-card">
        <FilePreview
          v-if="uploadedFiles.length > 0"
          :files="uploadedFiles"
          @remove="handleRemoveFile"
        />

        <div class="input-row">
          <input
            ref="fileInputRef"
            type="file"
            multiple
            :accept="IMAGE_UPLOAD_ACCEPT"
            class="hidden-file-input"
            @change="handleFileInputChange"
          />

          <a-textarea
            ref="messageTextareaRef"
            v-model:value="inputMessage"
            class="message-input prompt-textarea"
            placeholder="询问任何问题，或拖拽文件至此..."
            :auto-size="{ minRows: 1, maxRows: 6 }"
            @keydown.enter.exact.prevent="handleSend"
            @paste="handlePaste"
          />
        </div>

        <div ref="paramsRowRef" :class="['params-row', { 'is-compact': isToolbarOverflowCompact }]">
          <div ref="paramsLeftRef" class="params-left">
            <ModelSelectorPopover
              :selected-model="selectedModel"
              :model-options="modelOptions"
              :loading="modelsLoading"
              :disabled="loading"
              @update:selected-model="handleModelChange"
            />

            <span class="toolbar-divider" aria-hidden="true" />

            <a-tooltip title="上传文件 (支持图片与文档)" placement="top">
              <div
                class="upload-trigger-btn"
                role="button"
                tabindex="0"
                :class="{ disabled: loading }"
                aria-label="上传文件"
                @click="triggerFileInput"
                @keydown.enter="triggerFileInput"
              >
                <Paperclip class="upload-icon" :size="13" :stroke-width="1.6" />
                <span class="upload-label">上传文件</span>
              </div>
            </a-tooltip>

            <WebSearchToggle
              v-model:enabled="webSearchEnabled"
              :disabled="loading"
            />

            <ToolQuickCapsules :disabled="loading" />

            <PptStylePopover
              v-if="showPptStyleCapsule"
              :disabled="loading"
            />

            <KnowledgeBaseCapsule
              :selected-ids="selectedKnowledgeBaseIds"
              :disabled="loading"
              @update:selected-ids="handleKnowledgeBaseUpdate"
            />

            <CloudNotesMountToggle
              :enabled="useCloudNotesEnabled"
              :disabled="loading"
              @update:enabled="handleCloudNotesMountUpdate"
            />

            <MemoryVaultTrigger
              :disabled="loading"
              @open="isMemoryVaultOpen = true"
            />

            <AgentOrchestratorCapsule
              v-model:workflow-id="selectedWorkflowId"
              v-model:role-id="selectedRoleId"
              :disabled="loading"
            />

            <span
              v-if="selectedModelReasoningBadgeLabel"
              class="reasoning-badge"
            >
              {{ selectedModelReasoningBadgeLabel }}
            </span>
          </div>

          <div class="params-right">
            <span class="cost-estimate" :title="`每次预扣 ${selectedModelReserveCredits} 积分`">
              <Zap class="cost-icon" :size="11" :stroke-width="1.8" />
              {{ selectedModelReserveCredits }} 积分
            </span>
            <span
              v-if="hasCreditSnapshot && !hasEnoughCredits"
              class="credit-warning"
            >
              余额不足
            </span>
            <div class="action-btn-cluster">
              <template v-if="props.loading && inputMessage.trim()">
                <button
                  type="button"
                  class="submit-btn stop-mini-mode"
                  title="停止生成"
                  @click="handleStopClick"
                >
                  <span class="stop-square-icon" aria-hidden="true"></span>
                </button>
                <button
                  type="button"
                  class="submit-btn active steer-mode"
                  title="即时干预 (Enter)"
                  @click="handleSteerClick"
                >
                  <svg class="steer-btn-icon" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M9.5 1.5L3 9h4.5L6.5 14.5 13 7H8.5L9.5 1.5z" />
                  </svg>
                </button>
              </template>
              <button
                v-else-if="props.loading"
                type="button"
                class="submit-btn stop-mode"
                title="停止生成"
                @click="handleStopClick"
              >
                <span class="stop-square-icon" aria-hidden="true"></span>
              </button>
              <button
                v-else
                type="button"
                :class="['submit-btn', { active: canSend }]"
                :disabled="!canSend"
                :title="canSend ? '发送 (Enter)' : '请输入内容'"
                @click="handleButtonClick"
              >
                <ArrowUp class="btn-icon" :size="15" :stroke-width="2" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <PluginCenterModal />
    <MemoryVaultDrawer v-model:open="isMemoryVaultOpen" />
  </div>
</template>

<script setup lang="ts">
import { ArrowUp, CloudUpload, Paperclip, Zap } from 'lucide-vue-next'
import { IMAGE_UPLOAD_ACCEPT } from '@/hooks/useFileUpload'
import type { QueuedMessage } from '@/interface/conversation'
import FilePreview from '../FilePreview.vue'
import ChatMessageViewport from '../ChatMessageViewport'
import QueuedMessageCard from '../QueuedMessageCard'
import ModelSelectorPopover from '../ModelSelectorPopover'
import WebSearchToggle from '../WebSearchToggle.vue'
import ToolQuickCapsules from '../ToolQuickCapsules'
import PptStylePopover from '../Presentation/PptStylePopover'
import KnowledgeBaseCapsule from '../KnowledgeBaseCapsule'
import CloudNotesMountToggle from '../CloudNotesMountToggle'
import PluginCenterModal from '../PluginCenterModal'
import MemoryVaultTrigger from '../MemoryVaultTrigger.vue'
import MemoryVaultDrawer from '../MemoryVaultDrawer'
import AgentOrchestratorCapsule from '../AgentOrchestratorCapsule'
import type { ChatAreaProps, ChatAreaSendOptions, ChatAreaRetryOptions } from './ChatArea.types'
import { useChatArea } from './ChatArea'

defineOptions({
  name: 'ChatArea',
})

const props = withDefaults(defineProps<ChatAreaProps>(), {
  selectedModelInputPrice: 0,
  selectedModelOutputPrice: 0,
  selectedModelReserveCredits: 10,
  selectedModelReasoningCapability: 'none',
  selectedModelReasoningBadgeLabel: '',
  currentCreditsRemaining: 0,
  hasCreditSnapshot: false,
  initialLoading: false,
  sessionLoading: false,
  isQueuePaused: false,
})

const emit = defineEmits<{
  'update:selected-model': [modelId: string]
  'send-message': [content: string, options?: ChatAreaSendOptions]
  'stop-generation': []
  'steer-message': [content: string]
  'retry-message': [messageId: string, options?: ChatAreaRetryOptions]
  'send-queued-now': [item: QueuedMessage]
  'resume-queue': []
}>()

const {
  inputMessage,
  webSearchEnabled,
  selectedKnowledgeBaseIds,
  useCloudNotesEnabled,
  selectedRoleId,
  selectedWorkflowId,
  fileInputRef,
  messageTextareaRef,
  scrollSignal,
  isMemoryVaultOpen,
  paramsRowRef,
  paramsLeftRef,
  isToolbarOverflowCompact,
  isDragging,
  uploadedFiles,
  hasEnoughCredits,
  canSend,
  showPptStyleCapsule,
  currentQueuedMessages,
  handleKnowledgeBaseUpdate,
  handleCloudNotesMountUpdate,
  handleModelChange,
  handlePromptClick,
  handleStopClick,
  handleSteerClick,
  handleButtonClick,
  handleEditQueued,
  handleRemoveQueued,
  handleSend,
  triggerFileInput,
  handleFileInputChange,
  handleRemoveFile,
  handleDragOver,
  handleDragLeave,
  handleDrop,
  handlePaste,
} = useChatArea(props, {
  onUpdateSelectedModel: (modelId) => emit('update:selected-model', modelId),
  onSendMessage: (...args) => {
    if (args.length === 1) {
      emit('send-message', args[0])
    } else {
      emit('send-message', args[0], args[1])
    }
  },
  onStopGeneration: () => emit('stop-generation'),
  onSteerMessage: (content) => emit('steer-message', content),
})
</script>

<style scoped lang="scss" src="./ChatArea.scss"></style>
