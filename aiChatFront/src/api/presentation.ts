/**
 * 演示文稿换肤与辅助操作 API
 */
import request, { type ResponseData } from '@/utils/request'
import type {
  RethemePresentationPayload,
  RethemePresentationResponse,
} from '@/interface/presentation'

/**
 * 免费毫秒级切换已生成 PPT 的视觉主题与品牌主色（0 积分）
 */
export function rethemePresentation(
  presentationId: string,
  payload: RethemePresentationPayload,
) {
  return request.post<never, ResponseData<RethemePresentationResponse>>(
    `/tools/presentations/${encodeURIComponent(presentationId)}/retheme`,
    payload,
  )
}
