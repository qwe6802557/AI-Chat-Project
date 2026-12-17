import type {
  SharedApiKeySummary,
  SharedCreateApiKeyPayload,
  SharedCreateApiKeyResult,
  SharedUpdateApiKeyPayload,
} from '@erj/shared'
import type { AgentTraceItem } from './trace'
import request, { type ResponseData } from '@/utils/request'

export interface ApiKeyStatsResponse {
  key: SharedApiKeySummary
  recentTraces: AgentTraceItem[]
  traceTotal: number
}

/**
 * 获取当前用户个人 API Key 列表
 */
export function listApiKeys() {
  return request.get<never, ResponseData<SharedApiKeySummary[]>>('/api-keys')
}

/**
 * 创建个人 API Key（仅本次返回 plainKey 明文）
 */
export function createApiKey(payload: SharedCreateApiKeyPayload) {
  return request.post<never, ResponseData<SharedCreateApiKeyResult>>('/api-keys', payload)
}

/**
 * 更新指定 API Key 配置与安全护栏
 */
export function updateApiKey(id: string, payload: SharedUpdateApiKeyPayload) {
  return request.patch<never, ResponseData<SharedApiKeySummary>>(`/api-keys/${id}`, payload)
}

/**
 * 立即吊销指定 API Key
 */
export function revokeApiKey(id: string) {
  return request.post<never, ResponseData<SharedApiKeySummary>>(`/api-keys/${id}/revoke`)
}

/**
 * 删除指定 API Key
 */
export function deleteApiKey(id: string) {
  return request.delete<never, ResponseData<{ success: boolean }>>(`/api-keys/${id}`)
}

/**
 * 查询指定 API Key 近期调用统计与 Trace 审计记录
 */
export function getApiKeyStats(id: string, days = 7) {
  return request.get<never, ResponseData<ApiKeyStatsResponse>>(`/api-keys/${id}/stats`, {
    params: { days },
  })
}
