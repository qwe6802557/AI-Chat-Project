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

    <header class="chat-context-subbar">
      <span class="subbar-route">/chat</span>
      <span class="subbar-status">{{ chatSubbarStatusText }}</span>
    </header>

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
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { storeToRefs } from 'pinia'
import { message } from 'ant-design-vue'
import { ArrowUp, CloudUpload, Paperclip, Zap } from 'lucide-vue-next'
import { getActivePinia } from 'pinia'
import { IMAGE_UPLOAD_ACCEPT, useFileUpload } from '@/hooks/useFileUpload'
import { useConversationStore } from '@/stores'
import { useToolsStore } from '@/stores/tools'
import { usePresentationStyleStore } from '@/stores/presentationStyle'
import { useArtifactStore } from '../stores/useArtifactStore'
import FilePreview from './FilePreview.vue'
import ChatMessageViewport from './ChatMessageViewport.vue'
import QueuedMessageCard from './QueuedMessageCard.vue'
import ModelSelectorPopover from './ModelSelectorPopover.vue'
import type { QueuedMessage } from '@/interface/conversation'
import WebSearchToggle from './WebSearchToggle.vue'
import ToolQuickCapsules from './ToolQuickCapsules.vue'
import PptStylePopover from './Presentation/PptStylePopover.vue'
import KnowledgeBaseCapsule from './KnowledgeBaseCapsule.vue'
import PluginCenterModal from './PluginCenterModal.vue'
import MemoryVaultTrigger from './MemoryVaultTrigger.vue'
import MemoryVaultDrawer from './MemoryVaultDrawer.vue'
import AgentOrchestratorCapsule from './AgentOrchestratorCapsule.vue'
import type { Message } from '@/interface/conversation'
import type { PptStylePreference } from '@/interface/presentation'
import type { ServerFileInfo } from '@/interface/upload'

defineOptions({
  name: 'ChatAreaComponent',
})

interface Props {
  messages: Message[]
  loading: boolean
  selectedModel: string
  modelOptions: Array<{
    label: string
    value: string
    inputPrice?: number
    outputPrice?: number
    reserveCredits?: number
    reasoningCapability?: 'none' | 'summary' | 'raw'
    reasoningBadgeLabel?: string
    supportsVision?: boolean
  }>
  modelsLoading?: boolean
  currentSessionId?: string
  hasMoreMessages?: boolean
  loadMoreMessages?: (sessionId: string, page: number) => Promise<void>
  selectedModelInputPrice?: number
  selectedModelOutputPrice?: number
  selectedModelReserveCredits?: number
  selectedModelReasoningCapability?: 'none' | 'summary' | 'raw'
  selectedModelReasoningBadgeLabel?: string
  currentCreditsRemaining?: number
  hasCreditSnapshot?: boolean
  initialLoading?: boolean
  sessionLoading?: boolean
  isQueuePaused?: boolean
}

const props = withDefaults(defineProps<Props>(), {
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
  'send-message': [
    content: string,
    options?: {
      fileIds?: string[]
      serverFiles?: ServerFileInfo[]
      webSearch?: boolean
      knowledgeBaseIds?: string[]
      roleId?: string | null
      workflowId?: string | null
      pptStyle?: PptStylePreference
    }
  ]
  'stop-generation': []
  'steer-message': [content: string]
  'retry-message': [
    messageId: string,
    options?: {
      knowledgeBaseIds?: string[]
      roleId?: string | null
      workflowId?: string | null
    },
  ]
  'send-queued-now': [item: QueuedMessage]
  'resume-queue': []
}>()

const inputMessage = ref('')
const webSearchEnabled = ref(false)
const selectedKnowledgeBaseIds = ref<string[]>([])
const selectedRoleId = ref<string | null>(null)
const selectedWorkflowId = ref<string | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const messageTextareaRef = ref<{ $el?: HTMLElement } | HTMLElement | null>(null)
const scrollSignal = ref(0)
const isMemoryVaultOpen = ref(false)
const paramsRowRef = ref<HTMLElement | null>(null)
const paramsLeftRef = ref<HTMLElement | null>(null)
const isToolbarOverflowCompact = ref(false)
let expandedToolbarMinWidth = 0
let toolbarResizeObserver: ResizeObserver | null = null

const conversationStore = useConversationStore()
const artifactStore = useArtifactStore()
const { currentConversation } = storeToRefs(conversationStore)

const chatSubbarStatusText = computed(() => {
  if (selectedKnowledgeBaseIds.value.length > 0) {
    return `Active · 已联动 ${selectedKnowledgeBaseIds.value.length} 个知识库`
  }
  if (props.messages.length > 0 && currentConversation.value?.title) {
    return `Active · ${currentConversation.value.title}`
  }
  return '智能协同对话工作台'
})

/**
 * 聚焦聊天输入框并将光标移至末尾
 */
const focusMessageTextarea = () => {
  nextTick(() => {
    const rawEl = messageTextareaRef.value
    const el = rawEl && '$el' in rawEl ? rawEl.$el : (rawEl as HTMLElement | null)
    const textarea = el?.tagName === 'TEXTAREA'
      ? (el as HTMLTextAreaElement)
      : el?.querySelector<HTMLTextAreaElement>('textarea')
    if (textarea) {
      textarea.focus()
      textarea.setSelectionRange(textarea.value.length, textarea.value.length)
    }
  })
}

// 监听跨轮次产物修改请求，预填输入框并自动聚焦
watch(
  () => artifactStore.pendingPrompt,
  (prompt) => {
    if (prompt) {
      inputMessage.value = prompt
      artifactStore.consumePendingPrompt()
      focusMessageTextarea()
    }
  },
)

// 切换对话时，自动恢复当前会话持久化绑定的知识库
watch(
  () => currentConversation.value?.id,
  () => {
    selectedKnowledgeBaseIds.value = currentConversation.value?.knowledgeBaseIds
      ? [...currentConversation.value.knowledgeBaseIds]
      : []
  },
  { immediate: true },
)

const handleKnowledgeBaseUpdate = (ids: string[]) => {
  selectedKnowledgeBaseIds.value = ids
  if (currentConversation.value) {
    conversationStore.updateConversationKnowledgeBases(currentConversation.value.id, ids)
  }
}

const isDragging = ref(false)
let dragCounter = 0

const toolsStore = getActivePinia() ? useToolsStore() : null
const presentationStyleStore = getActivePinia() ? usePresentationStyleStore() : null

const isSpreadsheetFilename = (name?: string): boolean =>
  /\.(xlsx|xls|csv)$/i.test(name || '')

const hasPptIntentKeyword = (text?: string): boolean =>
  /(ppt|pptx|幻灯片|演示文稿|汇报材料|汇报稿|复盘报告)/i.test(text || '')

const {
  files: uploadedFiles,
  addFiles,
  removeFile,
  clearFiles,
  getFileIdsForSend,
  getUploadedFileInfos,
  hasFiles,
  isProcessing,
  canSendFiles,
} = useFileUpload()

const hasEnoughCredits = computed(() => {
  if (!props.hasCreditSnapshot) {
    return true
  }

  return props.currentCreditsRemaining >= props.selectedModelReserveCredits
})

// 当输入栏实际可用宽度不足导致左侧按钮溢出时，自动收起为图标紧凑模式并留出恢复缓冲避免抖动
const updateToolbarCompactState = () => {
  const rowEl = paramsRowRef.value
  const leftEl = paramsLeftRef.value
  if (!rowEl || !leftEl) return

  if (window.innerWidth <= 1200 || rowEl.clientWidth <= 748) {
    isToolbarOverflowCompact.value = false
    expandedToolbarMinWidth = 0
    return
  }

  if (!isToolbarOverflowCompact.value) {
    const overflowWidth = leftEl.scrollWidth - leftEl.clientWidth
    if (overflowWidth > 1) {
      expandedToolbarMinWidth = rowEl.clientWidth + overflowWidth
      isToolbarOverflowCompact.value = true
    }
    return
  }

  if (rowEl.clientWidth >= expandedToolbarMinWidth + 16) {
    isToolbarOverflowCompact.value = false
    expandedToolbarMinWidth = 0
  }
}

watch(
  () => [
    props.selectedModel,
    props.selectedModelReasoningBadgeLabel,
    props.selectedModelInputPrice,
    props.selectedModelOutputPrice,
    props.hasCreditSnapshot,
    hasEnoughCredits.value,
    selectedKnowledgeBaseIds.value.length,
  ],
  () => {
    expandedToolbarMinWidth = 0
    isToolbarOverflowCompact.value = false
    nextTick(updateToolbarCompactState)
  },
)

onMounted(() => {
  nextTick(updateToolbarCompactState)
  window.addEventListener('resize', updateToolbarCompactState)
  if (typeof ResizeObserver !== 'undefined' && paramsRowRef.value) {
    toolbarResizeObserver = new ResizeObserver(() => {
      updateToolbarCompactState()
    })
    toolbarResizeObserver.observe(paramsRowRef.value)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateToolbarCompactState)
  toolbarResizeObserver?.disconnect()
  toolbarResizeObserver = null
})

const canQueue = computed(() => {
  const hasContent = !!inputMessage.value.trim()
  const canSendWithFiles = hasFiles.value && canSendFiles.value
  return (hasContent || canSendWithFiles) && hasEnoughCredits.value
})

const canSend = computed(() => {
  const hasContent = !!inputMessage.value.trim()
  const canSendWithFiles = hasFiles.value && canSendFiles.value
  return (hasContent || canSendWithFiles) && !props.loading && hasEnoughCredits.value
})

const activeConvId = computed(() => props.currentSessionId || conversationStore.currentConversationId || currentConversation.value?.id || '')

const showPptStyleCapsule = computed(() => {
  const enabled = toolsStore?.enabledTools || []
  const hasPptTool =
    enabled.includes('generate_presentation') ||
    enabled.includes('inspect_spreadsheets') ||
    enabled.includes('query_spreadsheets')
  const hasSpreadsheet = uploadedFiles.value.some((f) => isSpreadsheetFilename(f.name))
  return hasPptTool || hasSpreadsheet || hasPptIntentKeyword(inputMessage.value)
})

const currentQueuedMessages = computed<QueuedMessage[]>(() => {
  if (!activeConvId.value) return []
  return conversationStore.getQueuedMessages(activeConvId.value)
})

const handleModelChange = (value: string) => {
  emit('update:selected-model', value)
}

const handlePromptClick = (prompt: string) => {
  const options: { webSearch?: boolean; knowledgeBaseIds?: string[] } = {}
  if (webSearchEnabled.value) options.webSearch = true
  if (selectedKnowledgeBaseIds.value.length > 0) options.knowledgeBaseIds = selectedKnowledgeBaseIds.value
  if (Object.keys(options).length > 0) {
    emit('send-message', prompt, options)
  } else {
    emit('send-message', prompt)
  }
}

const handleStopClick = () => {
  emit('stop-generation')
}

/**
 * 触发流式生成中的即时干预并清空输入框
 */
const handleSteerClick = () => {
  const content = inputMessage.value.trim()
  if (!content || !props.loading) return
  emit('steer-message', content)
  inputMessage.value = ''
}

const handleButtonClick = () => {
  if (props.loading) {
    if (canQueue.value) {
      handleSend()
    } else {
      emit('stop-generation')
    }
  } else if (canSend.value) {
    handleSend()
  }
}

const handleEditQueued = (item: QueuedMessage) => {
  if (activeConvId.value) {
    conversationStore.removeQueuedMessage(activeConvId.value, item.id)
  }
  inputMessage.value = item.prompt
  if (item.webSearch !== undefined) {
    webSearchEnabled.value = item.webSearch
  }
  if (item.knowledgeBaseIds) {
    selectedKnowledgeBaseIds.value = [...item.knowledgeBaseIds]
  }
  focusMessageTextarea()
}

const handleRemoveQueued = (item: QueuedMessage) => {
  if (activeConvId.value) {
    conversationStore.removeQueuedMessage(activeConvId.value, item.id)
  }
}

const handleSend = () => {
  const content = inputMessage.value.trim()

  if (!content && !canSendFiles.value) {
    return
  }

  if (isProcessing.value) {
    return
  }

  if (!hasEnoughCredits.value) {
    message.warning(
      `当前模型发送前至少需预留 ${props.selectedModelReserveCredits} 积分，最终按实际 token 结算，剩余 ${props.currentCreditsRemaining} 积分`,
    )
    return
  }

  let sendOptions: {
    fileIds?: string[]
    serverFiles?: ServerFileInfo[]
    webSearch?: boolean
    knowledgeBaseIds?: string[]
    roleId?: string | null
    workflowId?: string | null
    pptStyle?: PptStylePreference
  } | undefined

  if (hasFiles.value) {
    const fileIds = getFileIdsForSend()
    const serverFiles = getUploadedFileInfos()

    if (fileIds.length > 0) {
      sendOptions = {
        fileIds,
        serverFiles,
      }
    }
  }

  if (webSearchEnabled.value) {
    sendOptions = {
      ...(sendOptions || {}),
      webSearch: true,
    }
  }

  if (selectedKnowledgeBaseIds.value.length > 0) {
    sendOptions = {
      ...(sendOptions || {}),
      knowledgeBaseIds: selectedKnowledgeBaseIds.value,
    }
  }

  if (selectedWorkflowId.value !== null || selectedRoleId.value !== null) {
    sendOptions = {
      ...(sendOptions || {}),
      workflowId: selectedWorkflowId.value,
      roleId: selectedRoleId.value,
    }
  }

  if (presentationStyleStore && (showPptStyleCapsule.value || hasPptIntentKeyword(content))) {
    sendOptions = {
      ...(sendOptions || {}),
      pptStyle: presentationStyleStore.toRequestPayload(),
    }
  }

  // 若当前正在流式生成响应中，则将该消息推入排队队列
  if (props.loading) {
    const convId = activeConvId.value
    if (convId) {
      conversationStore.enqueueMessage(convId, {
        prompt: content,
        fileIds: sendOptions?.fileIds,
        serverFiles: sendOptions?.serverFiles,
        webSearch: sendOptions?.webSearch,
        knowledgeBaseIds: sendOptions?.knowledgeBaseIds,
        model: props.selectedModel,
      })
      inputMessage.value = ''
      clearFiles()
      scrollSignal.value += 1
      return
    } else {
      message.warning('正在生成中，请稍后')
      return
    }
  }

  emit('send-message', content, sendOptions)

  inputMessage.value = ''
  clearFiles()
  scrollSignal.value += 1
}

const triggerFileInput = () => {
  fileInputRef.value?.click()
}

const handleFileInputChange = (event: Event) => {
  const target = event.target as HTMLInputElement
  if (target.files && target.files.length > 0) {
    addFiles(target.files)
    target.value = ''
  }
}

const handleRemoveFile = (id: string) => {
  removeFile(id)
}

const handleDragOver = (event: DragEvent) => {
  if (event.dataTransfer?.types.includes('Files')) {
    dragCounter++
    isDragging.value = true
  }
}

const handleDragLeave = () => {
  dragCounter--
  if (dragCounter <= 0) {
    dragCounter = 0
    isDragging.value = false
  }
}

const handleDrop = (event: DragEvent) => {
  dragCounter = 0
  isDragging.value = false

  const files = event.dataTransfer?.files
  if (files && files.length > 0) {
    addFiles(files)
  }
}

const handlePaste = (event: ClipboardEvent) => {
  const items = event.clipboardData?.items
  if (!items) return

  const files: File[] = []

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (!item) continue
    if (item.kind === 'file') {
      const file = item.getAsFile()
      if (file) {
        files.push(file)
      }
    }
  }

  if (files.length > 0) {
    event.preventDefault()
    addFiles(files)
  }
}
</script>

<style scoped lang="scss">
$color-bg-primary: var(--erj-canvas);
$color-bg-message: rgba(15, 23, 42, 0.04);
$color-bg-input: var(--erj-surface);
$color-text-primary: var(--erj-ink-primary);
$color-text-secondary: var(--erj-ink-secondary);
$color-text-placeholder: var(--erj-ink-subtle);
$color-border: var(--erj-border);
$color-border-light: rgba(15, 23, 42, 0.04);
$color-shadow: rgba(15, 23, 42, 0.06);

$spacing-xs: 4px;
$spacing-sm: 8px;
$spacing-md: 16px;
$spacing-lg: 24px;

$radius-sm: 8px;
$radius-md: 12px;
$radius-lg: 16px;

$font-size-sm: 12px;
$font-size-base: 14px;
$font-size-lg: 16px;

.chat-area {
  flex: 1;
  background:
    radial-gradient(60% 34% at 50% 48px, rgba(203, 224, 252, 0.34) 0%, rgba(235, 243, 253, 0.16) 44%, #f4f6fa 100%);
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;

  .drag-overlay {
    position: absolute;
    inset: 0;
    background: rgba(239, 246, 255, 0.9);
    border: 2px dashed var(--erj-accent);
    border-radius: $radius-md;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(4px);

    .drag-content {
      text-align: center;
      color: var(--erj-accent);

      .drag-icon {
        font-size: 48px;
        margin-bottom: $spacing-md;
      }

      p {
        font-size: $font-size-lg;
        font-weight: 600;
        margin: 0 0 $spacing-xs;
      }

      span {
        font-size: $font-size-sm;
        opacity: 0.8;
      }
    }
  }

  .hidden-file-input {
    display: none;
  }
}

.chat-context-subbar {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 48px;
  padding: 0 28px;
  background: #ffffff;
  border-bottom: 1px solid #e5e7eb;
  flex-shrink: 0;
  min-width: 0;

  .subbar-route {
    font-family: var(--erj-font-mono);
    font-size: 13.5px;
    font-weight: 700;
    color: var(--erj-ink-primary);
    flex-shrink: 0;
  }

  .subbar-status {
    font-size: 12.5px;
    color: var(--erj-ink-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.input-area-container {
  width: 100%;
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  background: linear-gradient(
    180deg,
    rgba(244, 246, 250, 0) 0%,
    rgba(244, 246, 250, 0.92) 26%,
    #f4f6fa 36%
  );
  padding: 28px 24px 22px;
  pointer-events: none;
  z-index: 10;
}

.control-bar-card {
  pointer-events: auto;
  width: 100%;
  max-width: 978px;
  margin: 0 auto;
  background: #ffffff;
  border: 1px solid #dce2eb;
  border-radius: 14px;
  box-shadow:
    0 4px 18px rgba(15, 23, 42, 0.06),
    0 1px 3px rgba(15, 23, 42, 0.03),
    var(--erj-highlight-inset);
  padding: 14px 18px 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  container-type: inline-size;
  container-name: composer-bar;
  transition: border-color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);

  &:focus-within {
    border-color: var(--erj-accent);
    box-shadow:
      0 0 0 3px rgba(37, 99, 235, 0.1),
      0 14px 36px -8px rgba(15, 23, 42, 0.1);
  }
}

.input-row {
  display: flex;
  align-items: flex-end;
  gap: 12px;
}

.prompt-textarea {
  flex: 1;
  border: none;
  outline: none;
  resize: none;
  font-size: 14px;
  line-height: 1.5;
  color: var(--erj-ink-primary);
  font-family: inherit;
  background: transparent;
  padding: 0;

  &::placeholder {
    color: var(--erj-ink-subtle);
  }

  &:focus {
    box-shadow: none;
    outline: none;
  }

  :deep(.ant-input) {
    border: none !important;
    outline: none !important;
    box-shadow: none !important;
    background: transparent !important;
    padding: 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--erj-ink-primary);
    resize: none;

    &::placeholder {
      color: var(--erj-ink-subtle);
    }

    &:focus {
      box-shadow: none;
      outline: none;
    }
  }
}

.action-btn-cluster {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  margin-bottom: 2px;
}

.submit-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid transparent;
  background: linear-gradient(180deg, rgba(59, 130, 246, 0.54) 0%, rgba(37, 99, 235, 0.58) 100%);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: not-allowed;
  transition: all 0.2s var(--erj-ease-spring);
  flex-shrink: 0;
  margin-bottom: 2px;

  &.active {
    background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%);
    border-color: transparent;
    color: var(--erj-surface);
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(37, 99, 235, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.22);

    &:hover {
      background: linear-gradient(180deg, #1d4ed8 0%, #1e40af 100%);
      box-shadow: 0 6px 16px rgba(37, 99, 235, 0.36);
      transform: translateY(-1px);
    }

    &.queue-btn {
      background: var(--erj-accent);
      box-shadow: 0 2px 8px rgba(37, 99, 235, 0.28);

      &:hover {
        background: var(--erj-accent-hover);
        box-shadow: 0 4px 12px rgba(37, 99, 235, 0.36);
      }
    }
  }

  &.loading {
    background: var(--erj-accent);
    border-color: transparent;
    color: var(--erj-surface);
    cursor: wait;
  }

  &.stop-mode {
    background: var(--erj-ink-primary);
    border-color: transparent;
    color: var(--erj-surface);
    cursor: pointer;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.2);
    transition: all 0.2s var(--erj-ease-spring);

    &:hover {
      background: var(--erj-error);
      box-shadow: 0 2px 12px rgba(239, 68, 68, 0.35);
      transform: scale(1.04);
    }

    .stop-square-icon {
      display: inline-block;
      width: 10px;
      height: 10px;
      background: var(--erj-surface);
      border-radius: 2px;
    }
  }

  &.stop-mini-mode {
    width: 32px;
    height: 32px;
    background: var(--erj-surface-subtle);
    color: var(--erj-ink-secondary);
    border: 1px solid var(--erj-border-strong);
    cursor: pointer;
    box-shadow: none;
    transition: all 0.2s var(--erj-ease-spring);

    &:hover {
      background: var(--erj-border);
      color: var(--erj-ink-primary);
      border-color: var(--erj-ink-subtle);
    }

    .stop-square-icon {
      display: inline-block;
      width: 9px;
      height: 9px;
      background: var(--erj-ink-secondary);
      border-radius: 2px;
    }
  }

  &.steer-mode {
    width: 36px;
    height: 36px;
    background: var(--erj-accent);
    border-color: transparent;
    color: var(--erj-surface);
    cursor: pointer;
    box-shadow: 0 2px 8px rgba(37, 99, 235, 0.28);
    transition: all 0.2s var(--erj-ease-spring);

    &:hover {
      background: var(--erj-accent-hover);
      transform: translateY(-1px);
    }

    &:active {
      transform: translateY(0);
    }

    .steer-btn-icon {
      width: 15px;
      height: 15px;
    }
  }

  .btn-icon {
    font-size: 16px;
  }
}

.params-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 2px;
  border-top: none;
  gap: 10px;
}

.toolbar-divider {
  width: 1px;
  height: 18px;
  background: #e2e7ef;
  margin: 0 2px;
  flex-shrink: 0;
}

.params-left {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.model-select-wrapper {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-sm);
  padding: 2px 8px;
  transition: all 0.2s ease;

  &:hover {
    border-color: var(--erj-border-strong);
    background: var(--erj-surface);
  }

  .model-select-icon {
    color: var(--erj-accent);
    font-size: 13px;
  }

  .model-select {
    font-size: 12px;
    font-weight: 500;
    min-width: 120px;
    max-width: 200px;

    :deep(.ant-select-selector) {
      padding: 0 !important;
      background: transparent !important;
      border: none !important;
      box-shadow: none !important;
      font-size: 12px;
    }
  }
}

.upload-trigger-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 29px;
  padding: 0 10px;
  border-radius: 9999px;
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
  background: #ffffff;
  border: 1px solid #e2e7ef;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.025);
  cursor: pointer;
  user-select: none;
  white-space: nowrap !important;
  flex-shrink: 0 !important;
  transition: all 0.2s var(--erj-ease-spring);

  &:hover:not(.disabled) {
    background: var(--erj-surface-subtle);
    color: var(--erj-ink-primary);
    border-color: var(--erj-border-strong);
  }

  &.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .upload-icon {
    font-size: 13px;
  }
}

.reasoning-badge {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  padding: 2px 7px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
  border: 1px solid var(--erj-accent-border);
  font-weight: 500;
  white-space: nowrap !important;
  flex-shrink: 0 !important;
}

:deep(.model-capsule-trigger) {
  height: 29px;
  border-radius: 8px !important;
  white-space: nowrap !important;
  flex-shrink: 0 !important;
}

:deep(.web-search-toggle),
:deep(.kb-capsule-btn),
:deep(.tool-capsule-trigger),
:deep(.memory-vault-trigger),
:deep(.orchestrator-capsule-btn),
:deep(.ppt-style-trigger) {
  height: 29px;
  border-radius: 9999px !important;
  border-color: #e2e7ef;
  white-space: nowrap !important;
  flex-shrink: 0 !important;
}

.params-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;

  .action-btn-cluster,
  .submit-btn {
    margin-bottom: 0;
  }
}

.cost-estimate {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--erj-ink-muted);
  display: flex;
  align-items: center;
  gap: 4px;
  font-weight: 500;
  white-space: nowrap;
}

.cost-icon {
  color: var(--erj-accent);
  font-size: 13px;
}

.rate-hint {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.credit-warning {
  font-size: 11px;
  color: var(--erj-error);
  font-weight: 500;
}

// 窄屏及工具栏溢出时的图标紧凑模式（子组件内部类名必须完整放入 :deep() 内以避免附带父组件 scope 属性）
@mixin compact-toolbar-rules {
  .params-left {
    gap: 6px;
  }

  .upload-trigger-btn {
    width: 28px;
    padding: 0;
    justify-content: center;
    gap: 0;

    .upload-label {
      display: none;
    }

    .upload-icon {
      font-size: 14px;
    }
  }

  :deep(.web-search-toggle) {
    min-width: 28px;
    padding: 0 7px;
    justify-content: center;
    gap: 4px;
  }

  :deep(.web-search-toggle .toggle-label) {
    display: none;
  }

  :deep(.web-search-toggle .search-icon) {
    font-size: 14px;
  }

  :deep(.tool-capsule-trigger) {
    min-width: 28px;
    padding: 0 7px;
    justify-content: center;
    gap: 4px;
  }

  :deep(.tool-capsule-trigger .trigger-label),
  :deep(.tool-capsule-trigger .arrow-down) {
    display: none;
  }

  :deep(.tool-capsule-trigger .trigger-icon) {
    font-size: 14px;
  }

  :deep(.kb-capsule-btn) {
    min-width: 28px;
    padding: 0 7px;
    justify-content: center;
    gap: 4px;
  }

  :deep(.kb-capsule-btn .capsule-label) {
    display: none;
  }

  :deep(.kb-capsule-btn .capsule-icon) {
    font-size: 14px;
  }

  :deep(.memory-vault-trigger) {
    width: 28px;
    padding: 0;
    justify-content: center;
    gap: 0;
  }

  :deep(.memory-vault-trigger .vault-label) {
    display: none;
  }

  :deep(.memory-vault-trigger .vault-icon) {
    font-size: 14px;
  }

  :deep(.orchestrator-capsule-btn) {
    min-width: 28px;
    padding: 0 7px;
    justify-content: center;
    gap: 4px;
  }

  :deep(.orchestrator-capsule-btn .capsule-label) {
    display: none;
  }

  :deep(.orchestrator-capsule-btn .capsule-icon) {
    font-size: 14px;
  }

  :deep(.model-capsule-trigger .capsule-title) {
    max-width: 150px;
  }
}

.control-bar-card .params-row.is-compact {
  @include compact-toolbar-rules;
}

@media (max-width: 1200px) {
  .control-bar-card .params-row {
    @include compact-toolbar-rules;
  }
}

@container composer-bar (max-width: 780px) {
  .control-bar-card .params-row {
    @include compact-toolbar-rules;
  }
}

@container composer-bar (max-width: 560px) {
  .control-bar-card .params-row {
    .rate-hint {
      display: none;
    }

    :deep(.model-capsule-trigger .capsule-title) {
      max-width: 110px;
    }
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
</style>
