import { computed, inject, ref, toRef, watch } from 'vue'
import { routerKey } from 'vue-router'
import { getActivePinia } from 'pinia'
import { message } from 'ant-design-vue'
import { useScrollManager } from '@/hooks/useScrollManager'
import { useInfiniteScroll } from '@/hooks/useInfiniteScroll'
import type { SearchSource } from '@/interface/chat'
import type { Message, MessageAttachment } from '@/interface/conversation'
import { useMessageListWatcher } from '../../hooks/useMessageListWatcher'
import type { PreviewableDocument } from '../DocumentPreviewModal.vue'
import {
  extractVisibleAssistantContent,
  type ExtractedArtifactTag,
} from '../../utils/assistantContent'
import {
  extractPresentationDeliveries,
  fetchPresentationPreviewHtml,
} from '../../utils/presentationPayload'
import { useArtifactStore } from '../../stores/useArtifactStore'
import {
  formatAttachmentMeta,
  hasVisibleContent,
  type ChatMessageViewportProps,
} from './ChatMessageViewport.types'
import { useMessageReadAloud } from './useMessageReadAloud'
import { useSaveToCloudNotes } from './useSaveToCloudNotes'

interface ChatMessageViewportCallbacks {
  onPromptClick: (prompt: string) => void
  onRetryMessage: (messageId: string) => void
}

/** 封装消息视口的滚动锚定、历史分页、来源预览、Artifacts 与语音朗读状态逻辑 */
export function useChatMessageViewport(
  props: ChatMessageViewportProps,
  callbacks: ChatMessageViewportCallbacks,
) {
  const isSourceDrawerOpen = ref(false)
  const activeDrawerSource = ref<SearchSource | null>(null)
  const activePreviewDoc = ref<PreviewableDocument | null>(null)
  const copiedMessageId = ref<string | null>(null)
  const router = inject(routerKey, null)

  const messagesListRef = ref<HTMLElement | null>(null)
  const messagesContentRef = ref<HTMLElement | null>(null)
  const currentPage = ref(1)
  const isSwitchingSession = ref(false)
  let sessionSwitchTimer: number | null = null

  const { playingMessageId, audioLoadingMessageId, handleToggleReadAloud } =
    useMessageReadAloud()
  const cloudNotesSave = useSaveToCloudNotes(router)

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

  const handlePromptClick = (prompt: string) => {
    if (props.loading) return
    callbacks.onPromptClick(prompt)
  }

  const handleRetryMessage = (messageId: string) => {
    callbacks.onRetryMessage(messageId)
  }

  /** 获取消息中携带或解析出的 Artifacts，并在需要时同步注册到状态树 */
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

  const hasMoreMessagesComputed = computed(() => props.hasMoreMessages ?? true)
  const hasStreamingAssistantMessage = computed(() =>
    props.messages.some((msg) => msg.role === 'assistant' && !!msg.streaming),
  )

  /** 判定助手消息是否存在可见的深度思考面板（用于统一收纳常规工具调用） */
  const hasVisibleReasoning = (msg: Message): boolean => {
    return Boolean(
      msg.role === 'assistant' &&
      msg.reasoning &&
      msg.reasoning.mode !== 'omitted' &&
      (Boolean(msg.reasoning.content?.trim()) || msg.reasoning.status === 'streaming'),
    )
  }

  /** 仅在流式等待期或存在非空正文时渲染 Markdown 气泡，避免停止生成或空回复时残留空胶囊 */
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
    scrollManager,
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
      if (!props.currentSessionId || !props.loadMoreMessages) return
      const nextPage = currentPage.value + 1
      await props.loadMoreMessages(props.currentSessionId, nextPage)
      currentPage.value = nextPage
    },
  })

  watch(
    () => props.currentSessionId,
    (nextId, prevId) => {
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
    },
  )

  watch(
    () => props.scrollSignal,
    (nextSignal, previousSignal) => {
      if (nextSignal === undefined || nextSignal === previousSignal) return
      resetUserScrolling()
      scrollToBottom(true)
    },
  )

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

  const autoOpenedPresentations = new Set<string>()

  // 流式消息首次产出演示文稿时，宽屏端自动加载 16:9 交互预览进入右侧工作区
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

  return {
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
    ...cloudNotesSave,
    getMessageArtifacts,
    hasVisibleContent,
    hasVisibleReasoning,
    shouldRenderAssistantMarkdown,
    isStoppedWithoutContent,
    isCompletedWithoutContent,
    formatAttachmentMeta,
    openDocumentPreview,
  }
}
