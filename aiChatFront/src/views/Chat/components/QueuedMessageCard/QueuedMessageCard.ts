import { computed, ref } from 'vue'
import type { QueuedMessage } from '@/interface/conversation'

/** 排队待发消息卡片 Props */
export interface QueuedMessageCardProps {
  queuedMessages: QueuedMessage[]
  isGenerating?: boolean
  isPaused?: boolean
}

/** 统计单条排队消息携带的附件数量 */
export function getQueuedAttachmentCount(item: QueuedMessage): number {
  if (item.serverFiles && item.serverFiles.length > 0) {
    return item.serverFiles.length
  }
  if (item.fileIds && item.fileIds.length > 0) {
    return item.fileIds.length
  }
  return 0
}

/** 判断排队消息是否附带附件、联网或知识库元信息 */
export function hasQueuedItemMeta(item: QueuedMessage): boolean {
  return (
    getQueuedAttachmentCount(item) > 0 ||
    Boolean(item.webSearch) ||
    Boolean(item.knowledgeBaseIds && item.knowledgeBaseIds.length > 0)
  )
}

/** 排队待发消息折叠展开逻辑 */
export function useQueuedMessageCard(props: QueuedMessageCardProps) {
  const isCollapsed = ref(false)

  const toggleCollapse = () => {
    if (props.queuedMessages.length > 1) {
      isCollapsed.value = !isCollapsed.value
    }
  }

  const visibleItems = computed<QueuedMessage[]>(() => {
    if (isCollapsed.value && props.queuedMessages.length > 1) {
      const firstItem = props.queuedMessages[0]
      return firstItem ? [firstItem] : []
    }
    return props.queuedMessages
  })

  return {
    isCollapsed,
    toggleCollapse,
    visibleItems,
    getAttachmentCount: getQueuedAttachmentCount,
    hasItemMeta: hasQueuedItemMeta,
  }
}
