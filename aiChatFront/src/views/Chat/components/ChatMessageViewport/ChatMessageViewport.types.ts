import { formatFileSize } from '@/hooks/useFileUpload'
import type { Message, MessageAttachment } from '@/interface/conversation'

/** ChatMessageViewport 组件输入属性 */
export interface ChatMessageViewportProps {
  messages: Message[]
  loading: boolean
  currentSessionId?: string
  hasMoreMessages?: boolean
  loadMoreMessages?: (sessionId: string, page: number) => Promise<void>
  scrollSignal?: number
  initialLoading?: boolean
  sessionLoading?: boolean
}

/** ChatMessageViewport 组件对外事件 */
export interface ChatMessageViewportEmits {
  'prompt-click': [prompt: string]
  'retry-message': [messageId: string]
}

/** 空会话引导建议卡片配置 */
export interface WelcomeSuggestion {
  icon: 'architecture' | 'rag' | 'code' | 'dag'
  tag: string
  title: string
  subtitle: string
  prompt: string
}

/** 欢迎页默认示例提示词列表 */
export const WELCOME_SUGGESTIONS: WelcomeSuggestion[] = [
  {
    icon: 'architecture',
    tag: 'ARCHITECTURE',
    title: '分析系统架构瓶颈',
    subtitle: '定位高并发 Node.js 与数据库性能瓶颈',
    prompt: '请帮我梳理高并发 Node.js + PostgreSQL 服务常见的性能瓶颈与排查清单',
  },
  {
    icon: 'rag',
    tag: 'HYBRID RAG',
    title: '检索私域知识库',
    subtitle: '混合检索快速汇总文档核心架构与约束',
    prompt: '结合已挂载的知识库文档，总结核心架构设计与关键约束',
  },
  {
    icon: 'code',
    tag: 'CODE ENGINE',
    title: '编写并发限流代码',
    subtitle: '生成支持突发流量的 Redis 滑动窗口限流',
    prompt: '请用 TypeScript 实现一个支持突发流量的 Redis 滑动窗口限流器',
  },
  {
    icon: 'dag',
    tag: 'DAG FLOW',
    title: '配置 DAG 多智能体流',
    subtitle: '编排检索、条件分流与工具调用工作流',
    prompt: '请帮我设计一套包含检索、条件分流与工具调用的客服 DAG 编排思路',
  },
]

/** 上游模型 ID 至界面展示名称的映射（实际请求仍使用原始 modelId） */
export const MODEL_DISPLAY_NAME_MAP: Record<string, string> = {
  'grok-chat-fast': 'Grok Chat Fast',
  'Console/grok-4.5': 'Grok 4.5',
  'Console/grok-4.3': 'Grok 4.3',
}

/** 判定消息是否存在非空可见正文 */
export const hasVisibleContent = (msg: Message): boolean => {
  return Boolean(msg.content && msg.content.trim().length > 0)
}

/** 映射模型展示名 */
export const formatModelDisplayName = (modelId?: string | null): string => {
  if (!modelId) return ''
  return MODEL_DISPLAY_NAME_MAP[modelId] || modelId
}

/** 格式化模型生成耗时（秒） */
export const formatDuration = (ms?: number | null): string => {
  if (typeof ms !== 'number' || ms <= 0) return ''
  const sec = (ms / 1000).toFixed(1)
  return `耗时 ${sec}s`
}

/** 格式化 Token 用量悬浮提示 */
export const formatUsageTooltip = (usage: NonNullable<Message['usage']>): string => {
  return `输入 ${usage.promptTokens} tok · 输出 ${usage.completionTokens} tok · 总计 ${usage.totalTokens} tok`
}

/** 格式化用户附件大小与已解析字数摘要 */
export const formatAttachmentMeta = (att: MessageAttachment): string => {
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
