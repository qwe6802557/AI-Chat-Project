import type { CodeCompletionRequest } from '@erj/shared'
import type { TelemetryEventRecord } from '../../ipc/protocol'
import type {
  ILlmProvider,
  LlmStreamCallbacks,
  LlmStreamResult,
} from '../llm/provider.interface'

const MIN_DECODE_WINDOW_MS = 50

export interface TelemetryTrackingMeta {
  id: string
  accountScope?: string
  sessionId: string
  sessionTitle: string
  workspaceRoot: string
  projectName: string
  turnId: string
  stepIndex: number
  onTelemetryEvent?: (record: TelemetryEventRecord) => void
}

/**
 * 构建账号与后端节点隔离键，防止同机切换账号或切换本地/线上节点时混算统计
 */
export function buildTelemetryAccountScope(
  apiBaseUrl?: string,
  userId?: string,
): string | undefined {
  const base = (apiBaseUrl || '').trim().replace(/\/+$/, '').toLowerCase()
  const uid = (userId || '').trim()
  if (!base || !uid) return undefined
  return `${base}::${uid}`
}

/**
 * 计算输出解码速率；多帧流式响应优先扣除首字等待时间，避免长上下文 Prefill 拉低吞吐
 */
export function computeOutputTokensPerSec(params: {
  completionTokens: number
  durationMs: number
  firstTokenAt: number | null
  lastTokenAt: number | null
  outputChunkCount: number
}): number | null {
  const { completionTokens, durationMs, firstTokenAt, lastTokenAt, outputChunkCount } = params
  if (completionTokens <= 0) return null

  const decodeMs =
    firstTokenAt !== null && lastTokenAt !== null && outputChunkCount >= 2
      ? lastTokenAt - firstTokenAt
      : 0
  const effectiveMs = decodeMs >= MIN_DECODE_WINDOW_MS ? decodeMs : durationMs
  if (effectiveMs <= 0) return null
  return Number((completionTokens / (effectiveMs / 1000)).toFixed(1))
}

function emitTelemetrySafe(
  handler: ((record: TelemetryEventRecord) => void) | undefined,
  record: TelemetryEventRecord,
): void {
  if (!handler) return
  try {
    handler(record)
  } catch {
    // 遥测异常隔离，禁止阻断主推理与工具链路
  }
}

/**
 * 包装单次流式 LLM 调用，统一打点 TTFT、解码速度、Failover 与异常遥测
 */
export async function runTrackedStreamCompletion(params: {
  provider: ILlmProvider
  request: CodeCompletionRequest
  callbacks?: LlmStreamCallbacks
  abortSignal: AbortSignal
  telemetry: TelemetryTrackingMeta
}): Promise<LlmStreamResult> {
  const { provider, request, callbacks, abortSignal, telemetry } = params
  const source = provider.name === 'openai-byok' ? 'byok' : 'cloud'
  const startedAt = Date.now()
  let firstTokenAt: number | null = null
  let lastTokenAt: number | null = null
  let outputChunkCount = 0
  let retried = false
  let failoverFromModelId: string | null = null
  let effectiveModelId = request.model

  const markOutputChunk = () => {
    const now = Date.now()
    if (firstTokenAt === null) firstTokenAt = now
    lastTokenAt = now
    outputChunkCount += 1
  }

  const wrappedCallbacks: LlmStreamCallbacks = {
    ...callbacks,
    onFailover: (failover) => {
      retried = true
      failoverFromModelId = failover.primaryModelId || request.model
      if (failover.activeModelId?.trim()) {
        effectiveModelId = failover.activeModelId.trim()
      }
      callbacks?.onFailover?.(failover)
    },
    onReasoningDelta: (delta) => {
      if (delta) markOutputChunk()
      callbacks?.onReasoningDelta?.(delta)
    },
    onAnswerDelta: (delta) => {
      if (delta) markOutputChunk()
      callbacks?.onAnswerDelta?.(delta)
    },
    onToolCallDelta: () => {
      markOutputChunk()
      callbacks?.onToolCallDelta?.()
    },
  }

  try {
    const result = await provider.streamCompletion(request, wrappedCallbacks, abortSignal)
    const finishedAt = Date.now()
    const durationMs = Math.max(0, finishedAt - startedAt)
    const promptTokens = Math.max(0, result.usage?.promptTokens || 0)
    const completionTokens = Math.max(0, result.usage?.completionTokens || 0)
    const cachedPromptTokens = Math.max(0, result.usage?.cachedPromptTokens || 0)
    const totalTokens = Math.max(0, result.usage?.totalTokens || promptTokens + completionTokens)
    const ttftMs = firstTokenAt !== null ? Math.max(0, firstTokenAt - startedAt) : null
    const outputTokensPerSec = computeOutputTokensPerSec({
      completionTokens,
      durationMs,
      firstTokenAt,
      lastTokenAt,
      outputChunkCount,
    })

    emitTelemetrySafe(telemetry.onTelemetryEvent, {
      id: telemetry.id,
      timestamp: finishedAt,
      ...(telemetry.accountScope ? { accountScope: telemetry.accountScope } : {}),
      sessionId: telemetry.sessionId,
      sessionTitle: telemetry.sessionTitle,
      workspaceRoot: telemetry.workspaceRoot,
      projectName: telemetry.projectName,
      turnId: telemetry.turnId,
      stepIndex: telemetry.stepIndex,
      modelId: effectiveModelId,
      source,
      status: abortSignal.aborted ? 'stopped' : 'success',
      durationMs,
      ttftMs,
      outputTokensPerSec,
      promptTokens,
      completionTokens,
      cachedPromptTokens,
      totalTokens,
      creditsCharged:
        source === 'cloud' && typeof result.charge?.credits === 'number'
          ? result.charge.credits
          : source === 'byok'
            ? 0
            : null,
      finishReason: result.finishReason ?? null,
      errorMessage: null,
      retried,
      failoverFromModelId,
    })
    return result
  } catch (err) {
    const finishedAt = Date.now()
    const errMsg = err instanceof Error ? err.message : String(err)
    emitTelemetrySafe(telemetry.onTelemetryEvent, {
      id: telemetry.id,
      timestamp: finishedAt,
      ...(telemetry.accountScope ? { accountScope: telemetry.accountScope } : {}),
      sessionId: telemetry.sessionId,
      sessionTitle: telemetry.sessionTitle,
      workspaceRoot: telemetry.workspaceRoot,
      projectName: telemetry.projectName,
      turnId: telemetry.turnId,
      stepIndex: telemetry.stepIndex,
      modelId: effectiveModelId,
      source,
      status: abortSignal.aborted ? 'stopped' : 'error',
      durationMs: Math.max(0, finishedAt - startedAt),
      ttftMs: firstTokenAt !== null ? Math.max(0, firstTokenAt - startedAt) : null,
      outputTokensPerSec: null,
      promptTokens: 0,
      completionTokens: 0,
      cachedPromptTokens: 0,
      totalTokens: 0,
      creditsCharged: 0,
      finishReason: null,
      errorMessage: abortSignal.aborted ? null : errMsg || '推理调用失败',
      retried,
      failoverFromModelId,
    })
    throw err
  }
}
