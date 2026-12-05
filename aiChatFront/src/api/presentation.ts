/**
 * 演示文稿换肤、单页配图精修与企业品牌 Logo API
 */
import request, { type ResponseData } from '@/utils/request'
import type {
  BrandLogoInfo,
  EditPresentationSlidesPayload,
  EditPresentationSlidesResponse,
  PresentationEditorDataResponse,
  PresentationSlidesSummaryResponse,
  RethemePresentationPayload,
  RethemePresentationResponse,
  RevisualPresentationPayload,
  RevisualPresentationResponse,
} from '@/interface/presentation'

/**
 * 免费毫秒级切换已生成 PPT 的视觉主题、品牌主色与企业 Logo（0 积分）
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

/**
 * 拉取整套 PPT 全片文案与演讲词编辑数据（供 0 积分微调工作室使用）
 */
export function fetchPresentationEditorData(presentationId: string) {
  return request.get<never, ResponseData<PresentationEditorDataResponse>>(
    `/tools/presentations/${encodeURIComponent(presentationId)}/editor-data`,
  )
}

/**
 * 0 积分保存多页文案、演讲词与排序/删页并毫秒重渲染 .pptx 与 .html
 */
export function editPresentationSlides(
  presentationId: string,
  payload: EditPresentationSlidesPayload,
) {
  return request.post<never, ResponseData<EditPresentationSlidesResponse>>(
    `/tools/presentations/${encodeURIComponent(presentationId)}/edit-slides`,
    payload,
  )
}

/**
 * 拉取指定 PPT 的可精修视觉页摘要（封面 / 章节页 / 图文聚焦页）与品牌信息
 */
export function fetchPresentationSlidesSummary(presentationId: string) {
  return request.get<never, ResponseData<PresentationSlidesSummaryResponse>>(
    `/tools/presentations/${encodeURIComponent(presentationId)}/slides-summary`,
  )
}

/**
 * 单页配图精修（regenerate 消耗 5 积分失败退还；upload 与 remove 消耗 0 积分）
 */
export function revisualPresentationSlide(
  presentationId: string,
  payload: RevisualPresentationPayload,
) {
  const url = `/tools/presentations/${encodeURIComponent(presentationId)}/revisual`
  if (payload.action === 'upload' && payload.file) {
    const formData = new FormData()
    formData.append('slideIndex', String(payload.slideIndex))
    formData.append('action', 'upload')
    if (payload.visualCaption !== undefined) {
      formData.append('visualCaption', payload.visualCaption)
    }
    formData.append('file', payload.file)
    return request.post<never, ResponseData<RevisualPresentationResponse>>(url, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 45000,
    })
  }
  return request.post<never, ResponseData<RevisualPresentationResponse>>(
    url,
    {
      slideIndex: payload.slideIndex,
      action: payload.action,
      ...(payload.visualPrompt !== undefined ? { visualPrompt: payload.visualPrompt } : {}),
      ...(payload.visualCaption !== undefined ? { visualCaption: payload.visualCaption } : {}),
      ...(payload.providerPreference ? { providerPreference: payload.providerPreference } : {}),
    },
    { timeout: 45000 },
  )
}

/**
 * 获取当前用户已上传的企业品牌 Logo
 */
export function fetchBrandLogo() {
  return request.get<never, ResponseData<{ brandLogo: BrandLogoInfo | null }>>(
    '/tools/presentations/brand-logo',
  )
}

/**
 * 上传并清洗企业品牌 Logo（PNG/JPG/WebP/SVG，≤2MB）
 */
export function uploadBrandLogo(file: File) {
  const formData = new FormData()
  formData.append('file', file)
  return request.post<never, ResponseData<{ brandLogo: BrandLogoInfo; message: string }>>(
    '/tools/presentations/brand-logo',
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
    },
  )
}

/**
 * 删除当前用户已上传的企业品牌 Logo
 */
export function deleteBrandLogo() {
  return request.delete<never, ResponseData<{ deleted: boolean }>>(
    '/tools/presentations/brand-logo',
  )
}
