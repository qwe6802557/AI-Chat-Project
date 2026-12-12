/**
 * Pinia Stores 统一导出
 */

// 认证状态
export { useAuthStore } from './auth'
export type { UserInfo } from '@/types/user'

// 对话管理
export { useConversationStore } from './conversation'
export type { Conversation, Message, MessageAttachment } from '@/interface/conversation'

// 全局多会话流式运行管理
export { useChatStreamStore } from './chatStream'
export type { ActiveSessionRunUIState } from './chatStream'

// 知识库管理
export { useKnowledgeStore } from './knowledge'

// 模型广场用户个性化偏好
export { useModelPreferencesStore } from './modelPreferences'
