import type { ResponseData, SharedCreateApiKeyPayload, SharedCreateApiKeyResult } from '@erj/shared'
import request from './request'

/**
 * 使用当前登录 ERJ 账户快捷签发个人 API Key（返回仅展示一次的明文密钥）
 */
export function quickCreatePersonalApiKey(
  payload: SharedCreateApiKeyPayload,
): Promise<ResponseData<SharedCreateApiKeyResult>> {
  return request.post<never, ResponseData<SharedCreateApiKeyResult>>('/api-keys', payload)
}
