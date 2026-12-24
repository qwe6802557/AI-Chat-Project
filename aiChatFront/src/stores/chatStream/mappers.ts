import type { StreamChunk } from '@/interface/chat'
import type {
  MessageAttachment,
  MessageChargeSummary,
  MessageReasoning,
  MessageUsageStats,
} from '@/interface/conversation'
import type { ServerFileInfo } from '@/interface/upload'

/** 按 MIME 类型映射附件类别 */
export const mapFileTypeToAttachmentType = (mimeType: string): MessageAttachment['type'] => {
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType === 'application/pdf') return 'pdf'
  return 'document'
}

/** 将服务端文件元信息转换为会话消息附件列表 */
export const convertServerFilesToAttachments = (
  serverFiles: ServerFileInfo[],
): MessageAttachment[] => {
  return serverFiles.map((file) => ({
    id: file.id,
    type: file.category || mapFileTypeToAttachmentType(file.type),
    name: file.name,
    url: file.url,
    preview: file.url,
    mimeType: file.type,
    sizeBytes: file.sizeBytes,
    charCount: file.charCount ?? null,
    extractedText: file.extractedText ?? null,
  }))
}

/** 映射 Token 与预估费用统计 */
export const mapUsage = (usage: StreamChunk['usage']): MessageUsageStats | undefined => {
  if (!usage) return undefined
  const promptTokens = Number(usage.promptTokens || 0)
  const completionTokens = Number(usage.completionTokens || 0)
  return {
    promptTokens,
    completionTokens,
    totalTokens: Number(usage.totalTokens || 0) || promptTokens + completionTokens,
    estimatedInputCost: usage.estimatedInputCost,
    estimatedOutputCost: usage.estimatedOutputCost,
    estimatedTotalCost: usage.estimatedTotalCost,
  }
}

/** 映射计费扣减摘要 */
export const mapCharge = (charge: StreamChunk['charge']): MessageChargeSummary | undefined => {
  if (!charge) return undefined
  return {
    id: charge.id,
    clientRequestId: charge.clientRequestId,
    modelId: charge.modelId,
    billingMode: charge.billingMode,
    credits: charge.credits,
    status: charge.status,
  }
}

/** 映射思维链推理结构 */
export const mapReasoning = (
  reasoning: StreamChunk['reasoning'],
  status: MessageReasoning['status'],
): MessageReasoning | undefined => {
  if (!reasoning) return undefined
  return {
    mode: reasoning.mode || 'raw',
    source: reasoning.source || 'none',
    title: reasoning.title,
    content: reasoning.content || '',
    status,
  }
}

/** 为增量推理块补齐默认元数据 */
export const withReasoningDefaults = (
  reasoning: StreamChunk['reasoning'],
): NonNullable<StreamChunk['reasoning']> => ({
  mode: reasoning?.mode || 'raw',
  source: reasoning?.source || 'none',
  title: reasoning?.title,
  content: reasoning?.content || '',
})
