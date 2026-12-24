import { computed, nextTick, ref } from 'vue'
import { Modal } from 'ant-design-vue'
import type { Conversation } from '@/interface/conversation'
import type { ActiveSessionRunUIState } from '@/stores/chatStream'
import { useMobileSidebar } from '@/hooks/useMobileSidebar'

/** 会话侧边栏 Props */
export interface SidebarProps {
  conversations: Conversation[]
  currentConversationId: string
  activeRunStates?: Record<string, ActiveSessionRunUIState>
  isClearing?: boolean
  isInitialLoading?: boolean
}

/** 按时间切分的会话分组 */
export interface ConversationGroup {
  key: 'today' | 'recent' | 'earlier'
  label: string
  items: Conversation[]
}

/** 会话侧边栏事件发射器 */
export interface SidebarEmit {
  (e: 'new-chat'): void
  (e: 'select-conversation', conversationId: string): void
  (e: 'rename-conversation', conversationId: string, title: string): void
  (e: 'delete-conversation', conversationId: string): void
}

const DAY_MS = 86400000

/** 会话侧边栏分组、重命名与删除交互逻辑 */
export function useSidebar(props: SidebarProps, emit: SidebarEmit) {
  const { mobileSidebarOpen, closeMobileSidebar } = useMobileSidebar()

  const editingId = ref<string | null>(null)
  const editingTitle = ref('')
  const originalTitle = ref('')
  const editInputRef = ref<HTMLInputElement | null>(null)

  const setEditInputRef = (el: unknown) => {
    editInputRef.value = (el as HTMLInputElement | null) ?? null
  }

  // 按本地日历零点切分「今天 / 近 7 天 / 更早」，仅输出非空分组
  const groupedConversations = computed<ConversationGroup[]>(() => {
    const now = new Date()
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const startOfRecent7Days = startOfToday - 6 * DAY_MS

    const todayItems: Conversation[] = []
    const recentItems: Conversation[] = []
    const earlierItems: Conversation[] = []

    for (const conversation of props.conversations) {
      const timestamp = Number(conversation.updatedAt || conversation.createdAt || 0)
      if (Number.isFinite(timestamp) && timestamp >= startOfToday) {
        todayItems.push(conversation)
      } else if (Number.isFinite(timestamp) && timestamp >= startOfRecent7Days) {
        recentItems.push(conversation)
      } else {
        earlierItems.push(conversation)
      }
    }

    const groups: ConversationGroup[] = []
    if (todayItems.length > 0) {
      groups.push({ key: 'today', label: '今天', items: todayItems })
    }
    if (recentItems.length > 0) {
      groups.push({ key: 'recent', label: '近 7 天', items: recentItems })
    }
    if (earlierItems.length > 0) {
      groups.push({ key: 'earlier', label: '更早', items: earlierItems })
    }
    return groups
  })

  const handleNewChat = () => {
    if (props.isClearing) return
    closeMobileSidebar()
    emit('new-chat')
  }

  const handleConversationClick = (id: string) => {
    if (editingId.value) return
    closeMobileSidebar()
    emit('select-conversation', id)
  }

  const startEditing = (conversation: Conversation) => {
    editingId.value = conversation.id
    editingTitle.value = conversation.title
    originalTitle.value = conversation.title
    nextTick(() => {
      editInputRef.value?.focus()
      editInputRef.value?.select()
    })
  }

  const handleEditConfirm = () => {
    if (!editingId.value) return

    const newTitle = editingTitle.value.trim()
    const currentEditingId = editingId.value
    const savedOriginalTitle = originalTitle.value

    if (!newTitle || newTitle === savedOriginalTitle) {
      editingId.value = null
      editingTitle.value = ''
      originalTitle.value = ''
      return
    }

    editingId.value = null
    editingTitle.value = ''
    originalTitle.value = ''

    emit('rename-conversation', currentEditingId, newTitle)
  }

  const handleEditCancel = () => {
    editingId.value = null
    editingTitle.value = ''
    originalTitle.value = ''
  }

  const handleDeleteConversation = (conversation: Conversation) => {
    Modal.confirm({
      title: '删除对话',
      content: `确定要删除对话「${conversation.title}」吗？`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk() {
        emit('delete-conversation', conversation.id)
      },
    })
  }

  const handleMenuClick = (e: { key: string | number }, conversation: Conversation) => {
    if (e.key === 'rename') {
      startEditing(conversation)
    } else if (e.key === 'delete') {
      handleDeleteConversation(conversation)
    }
  }

  return {
    mobileSidebarOpen,
    closeMobileSidebar,
    editingId,
    editingTitle,
    setEditInputRef,
    groupedConversations,
    handleNewChat,
    handleConversationClick,
    handleMenuClick,
    handleEditConfirm,
    handleEditCancel,
  }
}
