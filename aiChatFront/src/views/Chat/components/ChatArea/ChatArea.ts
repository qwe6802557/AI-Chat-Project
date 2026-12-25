import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { storeToRefs, getActivePinia } from 'pinia'
import { message } from 'ant-design-vue'
import { useFileUpload } from '@/hooks/useFileUpload'
import { useConversationStore } from '@/stores'
import { useToolsStore } from '@/stores/tools'
import { usePresentationStyleStore } from '@/stores/presentationStyle'
import type { QueuedMessage } from '@/interface/conversation'
import { useArtifactStore } from '../../stores/useArtifactStore'
import {
  type ChatAreaProps,
  type ChatAreaSendOptions,
  isSpreadsheetFilename,
  hasPptIntentKeyword,
} from './ChatArea.types'
import { useComposerFileTransfer } from './useComposerFileTransfer'

interface ChatAreaCallbacks {
  onUpdateSelectedModel: (modelId: string) => void
  onSendMessage: (
    ...args: [content: string] | [content: string, options: ChatAreaSendOptions | undefined]
  ) => void
  onStopGeneration: () => void
  onSteerMessage: (content: string) => void
}

/**
 * ChatArea 核心交互逻辑 composable
 * 管理输入框状态、工具栏溢出自适应、排队/干预消息及附件发送组装
 */
export function useChatArea(props: ChatAreaProps, callbacks: ChatAreaCallbacks) {
  const inputMessage = ref('')
  const webSearchEnabled = ref(false)
  const selectedKnowledgeBaseIds = ref<string[]>([])
  const useCloudNotesEnabled = ref(false)
  const selectedRoleId = ref<string | null>(null)
  const selectedWorkflowId = ref<string | null>(null)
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

  const toolsStore = getActivePinia() ? useToolsStore() : null
  const presentationStyleStore = getActivePinia() ? usePresentationStyleStore() : null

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

  const fileTransfer = useComposerFileTransfer(addFiles, removeFile)

  /** 聚焦聊天输入框并将光标移至末尾 */
  const focusMessageTextarea = () => {
    nextTick(() => {
      const rawEl = messageTextareaRef.value
      const el = rawEl && '$el' in rawEl ? rawEl.$el : (rawEl as HTMLElement | null)
      const textarea =
        el?.tagName === 'TEXTAREA'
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

  // 切换对话时，自动恢复当前会话持久化绑定的知识库与云笔记挂载状态
  watch(
    () => currentConversation.value?.id,
    () => {
      selectedKnowledgeBaseIds.value = currentConversation.value?.knowledgeBaseIds
        ? [...currentConversation.value.knowledgeBaseIds]
        : []
      useCloudNotesEnabled.value = Boolean(currentConversation.value?.useCloudNotes)
    },
    { immediate: true },
  )

  const handleKnowledgeBaseUpdate = (ids: string[]) => {
    selectedKnowledgeBaseIds.value = ids
    if (currentConversation.value) {
      conversationStore.updateConversationKnowledgeBases(currentConversation.value.id, ids)
    }
  }

  const handleCloudNotesMountUpdate = (enabled: boolean) => {
    useCloudNotesEnabled.value = enabled
    if (currentConversation.value) {
      void conversationStore.updateConversationCloudNotesMount(
        currentConversation.value.id,
        enabled,
      )
    }
  }

  const hasEnoughCredits = computed(() => {
    if (!props.hasCreditSnapshot) return true
    return (props.currentCreditsRemaining ?? 0) >= (props.selectedModelReserveCredits ?? 10)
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
      useCloudNotesEnabled.value,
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

  const activeConvId = computed(
    () => props.currentSessionId || conversationStore.currentConversationId || currentConversation.value?.id || '',
  )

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
    callbacks.onUpdateSelectedModel(value)
  }

  const handlePromptClick = (prompt: string) => {
    const options: {
      webSearch?: boolean
      knowledgeBaseIds?: string[]
      useCloudNotes?: boolean
    } = {}
    if (webSearchEnabled.value) options.webSearch = true
    if (selectedKnowledgeBaseIds.value.length > 0) {
      options.knowledgeBaseIds = selectedKnowledgeBaseIds.value
    }
    if (useCloudNotesEnabled.value) {
      options.useCloudNotes = true
    }
    if (Object.keys(options).length > 0) {
      callbacks.onSendMessage(prompt, options)
    } else {
      callbacks.onSendMessage(prompt)
    }
  }

  const handleStopClick = () => {
    callbacks.onStopGeneration()
  }

  /** 触发流式生成中的即时干预并清空输入框 */
  const handleSteerClick = () => {
    const content = inputMessage.value.trim()
    if (!content || !props.loading) return
    callbacks.onSteerMessage(content)
    inputMessage.value = ''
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
    if (item.useCloudNotes !== undefined) {
      useCloudNotesEnabled.value = Boolean(item.useCloudNotes)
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
    if ((!content && !canSendFiles.value) || isProcessing.value) return

    if (!hasEnoughCredits.value) {
      message.warning(
        `当前模型发送前至少需预留 ${props.selectedModelReserveCredits} 积分，最终按实际 token 结算，剩余 ${props.currentCreditsRemaining} 积分`,
      )
      return
    }

    let sendOptions: ChatAreaSendOptions | undefined
    if (hasFiles.value) {
      const fileIds = getFileIdsForSend()
      const serverFiles = getUploadedFileInfos()
      if (fileIds.length > 0) {
        sendOptions = { fileIds, serverFiles }
      }
    }
    if (webSearchEnabled.value) {
      sendOptions = { ...(sendOptions || {}), webSearch: true }
    }
    if (selectedKnowledgeBaseIds.value.length > 0) {
      sendOptions = { ...(sendOptions || {}), knowledgeBaseIds: selectedKnowledgeBaseIds.value }
    }
    if (useCloudNotesEnabled.value) {
      sendOptions = { ...(sendOptions || {}), useCloudNotes: true }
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
          useCloudNotes: sendOptions?.useCloudNotes,
          model: props.selectedModel,
        })
        inputMessage.value = ''
        clearFiles()
        scrollSignal.value += 1
        return
      }
      message.warning('正在生成中，请稍后')
      return
    }

    callbacks.onSendMessage(content, sendOptions)
    inputMessage.value = ''
    clearFiles()
    scrollSignal.value += 1
  }

  const handleButtonClick = () => {
    if (props.loading) {
      if (canQueue.value) handleSend()
      else callbacks.onStopGeneration()
    } else if (canSend.value) {
      handleSend()
    }
  }

  return {
    inputMessage,
    webSearchEnabled,
    selectedKnowledgeBaseIds,
    useCloudNotesEnabled,
    selectedRoleId,
    selectedWorkflowId,
    messageTextareaRef,
    scrollSignal,
    isMemoryVaultOpen,
    paramsRowRef,
    paramsLeftRef,
    isToolbarOverflowCompact,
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
    ...fileTransfer,
  }
}
