import type { Ref } from 'vue'
import type { SearchSource, StreamRequestController } from '@/interface/chat'
import type { Message, MessageReasoning } from '@/interface/conversation'
import type { PptStylePreference } from '@/interface/presentation'
import type { ServerFileInfo } from '@/interface/upload'

/** 会话级后台流式运行的 UI 可观察状态 */
export interface ActiveSessionRunUIState {
  runId: string
  sessionId: string
  status: 'running' | 'awaiting_approval'
  assistantMessageId: string | null
  userMessageId: string | null
  lastSeq: number
  /** 本地是否已挂接 SSE 订阅（未挂接代表仅从服务端 active 列表同步到状态，切入该会话时自动附着） */
  attached: boolean
}

/** 单个会话活跃流式任务的内部运行时状态 */
export interface SessionStreamTask {
  sessionId: string
  runId: string
  modelId: string
  requestStartTime: number
  userMessageId: string | null
  assistantMessageId: string | null
  controller: StreamRequestController | null
  pendingAnswerDelta: string
  pendingReasoningDelta: string
  flushRafId: number | null
  latestReasoning: MessageReasoning | undefined
  latestSources: SearchSource[] | undefined
  lastSeq: number
  reconnectAttempt: number
  reconnectTimer: ReturnType<typeof setTimeout> | null
  explicitlyStopped: boolean
}

/** 发送流式消息选项 */
export interface SendMessageStreamOptions {
  targetSessionId?: string
  fileIds?: string[]
  serverFiles?: ServerFileInfo[]
  model?: string
  webSearch?: boolean
  enabledTools?: string[]
  knowledgeBaseIds?: string[]
  useCloudNotes?: boolean
  roleId?: string | null
  workflowId?: string | null
  pptStyle?: PptStylePreference
}

/** 重试消息选项 */
export interface RetryMessageStreamOptions {
  model?: string
  knowledgeBaseIds?: string[]
  useCloudNotes?: boolean
  roleId?: string | null
  workflowId?: string | null
}

/** 分发器与生命周期处理器共享上下文 */
export interface StreamDispatcherContext {
  tasks: Map<string, SessionStreamTask>
  activeRunStates: Ref<Record<string, ActiveSessionRunUIState>>
  pausedQueueSessions: Ref<Record<string, boolean>>
  setActiveRunUIState: (
    sessionId: string,
    patch: Partial<ActiveSessionRunUIState> & { runId: string },
  ) => void
  clearTaskTimers: (task: SessionStreamTask) => void
  disposeTask: (sessionId: string, expectedRunId?: string) => void
  findMessageInSession: (sessionId: string, messageId: string) => Message | undefined
  ensureAssistantMessage: (task: SessionStreamTask) => string
}

export const MAX_RECONNECT_ATTEMPTS = 3
export const RECONNECT_DELAYS_MS = [1000, 2000, 4000]
