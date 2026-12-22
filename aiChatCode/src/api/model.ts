import type { ResponseData, SharedAiModel } from '@erj/shared'
import request from './request'

/**
 * 获取云端已激活的对话类模型列表（供编码工作台选择）
 */
export function getActiveChatModels() {
  return request.get<never, ResponseData<SharedAiModel[]>>('/ai-model/list-active', {
    params: { category: 'chat', includeProvider: true },
  })
}
