/**
 * 聊天相关 API
 */
import request, { type ResponseData } from '@/utils/request'
import { useAuthStore } from '@/stores'
import { getApiBaseUrl } from '@/utils/common'
import logger from '@/utils/logger'
import type {
  ActiveChatRunSummary,
  BackendChatSession,
  SendMessageParams,
  ChatMessageResponse,
  StreamChunk,
  StreamRequestController,
  GetHistoryParams,
  GetSessionListParams,
  CreateSessionParams,
  DeleteSessionParams,
  ClearAllSessionsParams,
  ClearAllSessionsResponse,
  GetSessionMessagesParams,
  SessionMessagesResponse,
  UpdateSessionTitleParams,
  UploadedFileResponse,
} from '@/interface/chat'

export type {
  ActiveChatRunSummary,
  ActiveChatRunSnapshot,
  BackendAttachment,
  BackendChatSession,
  BackendChatMessage,
  SendMessageParams,
  ChatMessageResponse,
  StreamChunk,
  StreamRequestController,
  GetHistoryParams,
  GetSessionListParams,
  CreateSessionParams,
  DeleteSessionParams,
  ClearAllSessionsParams,
  ClearAllSessionsResponse,
  GetSessionMessagesParams,
  SessionMessagesResponse,
  UpdateSessionTitleParams,
  UploadedFileResponse,
} from '@/interface/chat'

export interface StreamErrorMeta {
  /** 是否属于可尝试断线重连的网络/连接中断，而非业务错误 */
  retryable?: boolean
}

export interface StreamCallbacks {
  onChunk: (chunk: StreamChunk) => void
  onComplete: (chunk: StreamChunk) => void
  onError: (error: string, meta?: StreamErrorMeta) => void
}

const extractStreamErrorMessage = (rawBody: string): string | null => {
  const body = rawBody.trim()
  if (!body) {
    return null
  }

  const lines = body.split('\n')
  for (const line of lines) {
    if (!line.startsWith('data: ')) {
      continue
    }

    try {
      const payload = JSON.parse(line.slice(6)) as { error?: string; message?: string }
      if (payload.error || payload.message) {
        return payload.error || payload.message || null
      }
    } catch {
      continue
    }
  }

  try {
    const payload = JSON.parse(body) as { error?: string; message?: string }
    return payload.error || payload.message || null
  } catch {
    return null
  }
}

const normalizeStreamChunk = (chunk: StreamChunk): StreamChunk => {
  if (chunk.type) {
    return chunk
  }

  if (chunk.error) {
    return {
      ...chunk,
      type: 'error',
    }
  }

  if (chunk.message !== undefined) {
    return {
      ...chunk,
      type: 'done',
    }
  }

  return {
    ...chunk,
    type: 'answer_delta',
  }
}

/**
 * 消费 fetch SSE 响应流，统一供 POST /chat/stream 与重连 GET /chat/sessions/:id/stream 复用
 */
async function consumeSseResponse(params: {
  response: Response
  abortSignal: AbortSignal
  fallbackSessionId: string
  fallbackModel: string
  callbacks: StreamCallbacks
}): Promise<void> {
  const { response, abortSignal, fallbackSessionId, fallbackModel, callbacks } = params

  if (!response.ok) {
    const rawErrorBody = await response.text()
    const streamErrorMessage = extractStreamErrorMessage(rawErrorBody)
    const retryable = response.status >= 502 && response.status <= 504
    callbacks.onError(
      streamErrorMessage || `HTTP error! status: ${response.status}`,
      { retryable },
    )
    return
  }

  const reader = response.body?.getReader()
  const decoder = new TextDecoder()

  if (!reader) {
    callbacks.onError('无法读取响应流', { retryable: true })
    return
  }

  let fullMessage = ''
  let buffer = ''
  let latestUsage: StreamChunk['usage'] | undefined
  let latestModel = fallbackModel
  let latestCreditsSnapshot: StreamChunk['creditsSnapshot'] | undefined
  let latestCharge: StreamChunk['charge'] | undefined
  let latestReasoning: StreamChunk['reasoning'] | undefined
  let latestSources: StreamChunk['sources'] | undefined
  let latestTraceId: string | null | undefined
  let receivedTerminal = false

  while (true) {
    if (abortSignal.aborted) {
      return
    }
    const { done, value } = await reader.read()

    if (done) break

    buffer += decoder.decode(value, { stream: true })

    const lines = buffer.split('\n')
    buffer = lines.pop() || ''

    for (const line of lines) {
      if (!line.startsWith('data: ')) {
        continue
      }
      const dataStr = line.slice(6)

      try {
        const chunk = normalizeStreamChunk(JSON.parse(dataStr) as StreamChunk)

        if (chunk.error || chunk.type === 'error') {
          receivedTerminal = true
          callbacks.onError(chunk.error || '流式请求失败', { retryable: false })
          return
        }

        if (chunk.type === 'run_snapshot' && chunk.snapshot) {
          fullMessage = chunk.snapshot.content || ''
          latestModel = chunk.snapshot.model || latestModel
          latestUsage = chunk.snapshot.usage || latestUsage
          latestCreditsSnapshot = chunk.snapshot.creditsSnapshot || latestCreditsSnapshot
          latestCharge = chunk.snapshot.charge || latestCharge
          latestReasoning = chunk.snapshot.reasoning || latestReasoning
          latestSources = chunk.snapshot.sources || latestSources
          latestTraceId = chunk.snapshot.traceId || latestTraceId
          callbacks.onChunk(chunk)
          if (
            chunk.snapshot.status === 'completed' ||
            chunk.snapshot.status === 'cancelled' ||
            chunk.snapshot.status === 'error'
          ) {
            receivedTerminal = true
            return
          }
          continue
        }

        if (chunk.type === 'cancelled' || chunk.type === 'run_not_found') {
          receivedTerminal = true
          callbacks.onChunk(chunk)
          return
        }

        if (chunk.usage) latestUsage = chunk.usage
        if (chunk.model) latestModel = chunk.model
        if (chunk.creditsSnapshot) latestCreditsSnapshot = chunk.creditsSnapshot
        if (chunk.charge) latestCharge = chunk.charge
        if (chunk.reasoning) latestReasoning = chunk.reasoning
        if (chunk.sources) latestSources = chunk.sources
        if (chunk.traceId) latestTraceId = chunk.traceId

        if (chunk.type === 'answer_delta' && chunk.delta) {
          fullMessage += chunk.delta
        }

        callbacks.onChunk(chunk)

        if (chunk.type === 'done') {
          receivedTerminal = true
          callbacks.onComplete({
            ...chunk,
            traceId: chunk.traceId || latestTraceId,
            message: chunk.message || fullMessage,
            model: chunk.model || latestModel,
            usage: chunk.usage || latestUsage,
            charge: chunk.charge || latestCharge,
            creditsSnapshot: chunk.creditsSnapshot || latestCreditsSnapshot,
            reasoning: chunk.reasoning || latestReasoning,
            sources: chunk.sources || latestSources,
          })
          return
        }
      } catch (e) {
        logger.debug('解析 SSE 数据失败:', e, dataStr)
      }
    }
  }

  if (!receivedTerminal && !abortSignal.aborted) {
    if (fullMessage) {
      callbacks.onComplete({
        type: 'done',
        sessionId: fallbackSessionId,
        message: fullMessage,
        model: latestModel,
        usage: latestUsage,
        creditsSnapshot: latestCreditsSnapshot,
        charge: latestCharge,
        reasoning: latestReasoning,
        sources: latestSources,
        finish_reason: null,
      })
    } else {
      // 未收到终态即 EOF，提示外层可触发退避重连
      callbacks.onError('流式连接意外断开，正在尝试恢复...', { retryable: true })
    }
  }
}

export function sendMessage(data: SendMessageParams) {
  return request.post<never, ResponseData<ChatMessageResponse>>('/chat/create', data)
}

export function sendStreamMessage(
  data: SendMessageParams,
  callbacks: StreamCallbacks,
): StreamRequestController {
  const baseURL = getApiBaseUrl()
  const authStore = useAuthStore()
  const token = authStore.getToken()
  const abortController = new AbortController()

  const fetchStream = async () => {
    try {
      const response = await fetch(`${baseURL}/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify(data),
        signal: abortController.signal,
      })

      await consumeSseResponse({
        response,
        abortSignal: abortController.signal,
        fallbackSessionId: data.sessionId || '',
        fallbackModel: data.model || 'deepseek/deepseek-v4.1-flash-1214',
        callbacks,
      })
    } catch (error: unknown) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }
      logger.debug('流式请求失败:', error)
      const errorMessage = error instanceof Error ? error.message : '流式请求失败'
      callbacks.onError(errorMessage, { retryable: true })
    }
  }

  void fetchStream()

  return {
    close: () => abortController.abort(),
  }
}

/**
 * 重连订阅指定会话的后台流式运行（首帧下发 run_snapshot，随后无缝推送实时增量）
 */
export function subscribeSessionStream(
  sessionId: string,
  options: { afterSeq?: number } | undefined,
  callbacks: StreamCallbacks,
): StreamRequestController {
  const baseURL = getApiBaseUrl()
  const authStore = useAuthStore()
  const token = authStore.getToken()
  const abortController = new AbortController()
  const afterSeq = options?.afterSeq && options.afterSeq > 0 ? `?afterSeq=${options.afterSeq}` : ''

  const connect = async () => {
    try {
      const response = await fetch(
        `${baseURL}/chat/sessions/${encodeURIComponent(sessionId)}/stream${afterSeq}`,
        {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            Authorization: token ? `Bearer ${token}` : '',
          },
          signal: abortController.signal,
        },
      )

      await consumeSseResponse({
        response,
        abortSignal: abortController.signal,
        fallbackSessionId: sessionId,
        fallbackModel: '',
        callbacks,
      })
    } catch (error: unknown) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }
      logger.debug('重连流式订阅失败:', error)
      const errorMessage = error instanceof Error ? error.message : '重连流式订阅失败'
      callbacks.onError(errorMessage, { retryable: true })
    }
  }

  void connect()

  return {
    close: () => abortController.abort(),
  }
}

/**
 * 查询当前用户正在后台运行的全部流式会话摘要
 */
export function getActiveChatRuns() {
  return request.get<never, ResponseData<ActiveChatRunSummary[]>>('/chat/runs/active')
}

/**
 * 显式停止指定会话的后台流式生成并释放预占积分
 */
export function cancelSessionStream(sessionId: string) {
  return request.post<
    never,
    ResponseData<{ sessionId: string; cancelled: boolean; runId?: string }>
  >(`/chat/sessions/${encodeURIComponent(sessionId)}/cancel`)
}

export function getHistory(params: GetHistoryParams) {
  return request.get<never, ResponseData<never[]>>('/chat/history', { params })
}

export function getSessionList(params: GetSessionListParams) {
  return request.get<never, ResponseData<BackendChatSession[]>>('/chat/session/list', { params })
}

export function createSession(data: CreateSessionParams) {
  return request.post<never, ResponseData<BackendChatSession>>('/chat/session/create', data)
}

export function deleteSession(data: DeleteSessionParams) {
  return request.post<never, ResponseData<void>>('/chat/session/delete', data)
}

export function clearAllSessions(data: ClearAllSessionsParams) {
  return request.post<never, ResponseData<ClearAllSessionsResponse>>('/chat/session/clear-all', data)
}

export function getSessionMessages(params: GetSessionMessagesParams) {
  return request.get<never, ResponseData<SessionMessagesResponse>>('/chat/session/messages', { params })
}

export function updateSessionTitle(data: UpdateSessionTitleParams) {
  return request.post<never, ResponseData<BackendChatSession>>('/chat/session/update', data)
}

// ---文件上传---

/**
 * 上传图片文件
 * - 最多 4 张
 * - 单张 <= 5MB
 * - 服务端会自动压缩重编码
 */
export async function uploadFiles(files: File[]): Promise<ResponseData<UploadedFileResponse[]>> {
  logger.debug('[uploadFiles] 收到文件数量:', files.length)
  logger.debug('[uploadFiles] 文件列表:', files)

  const formData = new FormData()
  files.forEach((file, index) => {
    logger.debug(`[uploadFiles] 添加文件 ${index}:`, file?.name, file?.size, file instanceof File)
    if (file instanceof File) {
      formData.append('files', file)
    }
  })

  // 检查 FormData 内容
  logger.debug('[uploadFiles] FormData entries:')
  for (const [key, value] of formData.entries()) {
    logger.debug(`  ${key}:`, value)
  }

  // 不手动设置 Content-Type，让 axios 自动处理 boundary
  return request.post<never, ResponseData<UploadedFileResponse[]>>('/files/upload', formData)
}


/**
 * 高危工具审批裁决
 */
export function decideApproval(
  approvalId: string,
  data: { decision: 'approved' | 'rejected'; reason?: string },
) {
  return request.post<never, ResponseData<{ approvalId: string; status: string; decisionReason?: string }>>(
    `/chat/approval/${approvalId}/decide`,
    data,
  )
}

/**
 * 对正在运行的流式会话进行即时干预 (Steering)
 */
export function steerSessionMessage(
  sessionId: string,
  data: { message: string; type?: string },
) {
  return request.post<never, ResponseData<{ sessionId: string; steerMessage: string; timestamp: number }>>(
    `/chat/sessions/${sessionId}/steer`,
    data,
  )
}
