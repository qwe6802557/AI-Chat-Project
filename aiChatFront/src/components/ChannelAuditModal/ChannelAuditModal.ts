import { computed, nextTick, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  clearSessionMemory,
  getInstanceMetrics,
  getInstanceSessions,
  getSessionMessages,
  type ChannelMessageItem,
  type ChannelMetrics,
  type ChannelSessionSummary,
} from '@/api/channel'
import {
  getAuditErrorMessage,
  type ChannelAuditModalCallbacks,
  type ChannelAuditModalProps,
} from './ChannelAuditModal.types'

/**
 * 外部渠道对话审计与会话记忆重置弹窗状态逻辑
 */
export function useChannelAuditModal(
  props: ChannelAuditModalProps,
  callbacks: ChannelAuditModalCallbacks,
) {
  const searchKeyword = ref('')
  const sessions = ref<ChannelSessionSummary[]>([])
  const activeSession = ref<ChannelSessionSummary | null>(null)
  const messages = ref<ChannelMessageItem[]>([])
  const loadingSessions = ref(false)
  const loadingMessages = ref(false)
  const clearingMemory = ref(false)
  const metrics = ref<ChannelMetrics | null>(null)
  const messageScrollContainer = ref<HTMLElement | null>(null)
  const expandedRagMsgIds = ref<Set<string>>(new Set())
  const expandedTrajectoryMsgIds = ref<Set<string>>(new Set())

  const filteredSessions = computed(() => {
    const kw = searchKeyword.value.trim().toLowerCase()
    if (!kw) return sessions.value
    return sessions.value.filter(
      (s) =>
        s.fromId.toLowerCase().includes(kw) ||
        (s.senderName && s.senderName.toLowerCase().includes(kw)),
    )
  })

  const copyOpenId = (text: string) => {
    navigator.clipboard.writeText(text).then(
      () => message.success('OpenID 标识已复制到剪贴板'),
      () => message.error('复制失败'),
    )
  }

  const toggleRagExpanded = (msgId: string) => {
    if (expandedRagMsgIds.value.has(msgId)) {
      expandedRagMsgIds.value.delete(msgId)
    } else {
      expandedRagMsgIds.value.add(msgId)
    }
  }

  const toggleTrajectoryExpanded = (msgId: string) => {
    if (expandedTrajectoryMsgIds.value.has(msgId)) {
      expandedTrajectoryMsgIds.value.delete(msgId)
    } else {
      expandedTrajectoryMsgIds.value.add(msgId)
    }
  }

  const scrollToBottom = () => {
    void nextTick(() => {
      if (messageScrollContainer.value) {
        messageScrollContainer.value.scrollTop = messageScrollContainer.value.scrollHeight
      }
    })
  }

  const fetchMessages = async () => {
    if (!props.instance?.id || !activeSession.value?.fromId) return
    try {
      loadingMessages.value = true
      const res = await getSessionMessages(props.instance.id, activeSession.value.fromId, {
        limit: 100,
      })
      messages.value = res.data?.list || []
      scrollToBottom()
    } catch (err: unknown) {
      message.error(getAuditErrorMessage(err, '获取对话历史失败'))
    } finally {
      loadingMessages.value = false
    }
  }

  const selectSession = (item: ChannelSessionSummary) => {
    activeSession.value = item
    void fetchMessages()
  }

  const fetchMetrics = async () => {
    if (!props.instance?.id) return
    try {
      const res = await getInstanceMetrics(props.instance.id)
      metrics.value = res.data || null
    } catch {
      metrics.value = null
    }
  }

  const fetchSessions = async () => {
    if (!props.instance?.id) return
    try {
      loadingSessions.value = true
      const res = await getInstanceSessions(props.instance.id)
      sessions.value = res.data || []
      const firstSession = sessions.value[0]
      if (firstSession && !activeSession.value) {
        selectSession(firstSession)
      }
    } catch (err: unknown) {
      message.error(getAuditErrorMessage(err, '获取会话列表失败'))
    } finally {
      loadingSessions.value = false
    }
  }

  const handleClose = () => {
    callbacks.onUpdateOpen(false)
  }

  const handleClearMemory = async () => {
    if (!props.instance?.id || !activeSession.value?.fromId) return
    try {
      clearingMemory.value = true
      await clearSessionMemory(props.instance.id, activeSession.value.fromId)
      message.success('已清空当前联系人的上下文记忆缓存 (历史审计流水已保留)')
    } catch (err: unknown) {
      message.error(getAuditErrorMessage(err, '清空会话记忆失败'))
    } finally {
      clearingMemory.value = false
    }
  }

  const handleSearch = () => {
    // 本地过滤 computed 自动处理
  }

  const handleSearchChange = () => {
    if (
      activeSession.value &&
      !filteredSessions.value.some((s) => s.fromId === activeSession.value?.fromId)
    ) {
      const firstFiltered = filteredSessions.value[0]
      if (firstFiltered) {
        selectSession(firstFiltered)
      } else {
        activeSession.value = null
        messages.value = []
      }
    }
  }

  watch(
    () => props.open,
    (isOpen) => {
      if (isOpen && props.instance?.id) {
        void fetchSessions()
        void fetchMetrics()
      } else {
        activeSession.value = null
        messages.value = []
        searchKeyword.value = ''
        metrics.value = null
        expandedRagMsgIds.value.clear()
      }
    },
    { immediate: true },
  )

  return {
    searchKeyword,
    activeSession,
    messages,
    loadingSessions,
    loadingMessages,
    clearingMemory,
    metrics,
    messageScrollContainer,
    expandedRagMsgIds,
    expandedTrajectoryMsgIds,
    filteredSessions,
    copyOpenId,
    toggleRagExpanded,
    toggleTrajectoryExpanded,
    fetchMessages,
    selectSession,
    handleClose,
    handleClearMemory,
    handleSearch,
    handleSearchChange,
  }
}
