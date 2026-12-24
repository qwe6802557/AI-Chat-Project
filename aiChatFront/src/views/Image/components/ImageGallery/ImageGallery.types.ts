import type { ImageGenerationTask } from '@/interface/image'
import { getApiBaseUrl } from '@/utils/common'

/** ImageGallery 组件入参 */
export interface ImageGalleryProps {
  tasks: ImageGenerationTask[]
  initialLoading?: boolean
  isGenerating?: boolean
  generatingPrompt?: string
  generatingElapsedSeconds?: number
  deletingTaskId?: string | null
}

/** 首屏立即渲染的生图任务卡片数量，其余按视口惰性加载 */
export const IMAGE_EAGER_CARD_COUNT = 4

/** 空状态灵感示例提示词 */
export const IMAGE_SAMPLE_PROMPTS = [
  '亮白影棚中的极简红色设计椅，柔和自然漫反射光影，建筑摄影质感',
  '赛博朋克风格的雨夜霓虹街头，超高清细节，电影光影',
  '山间清晨的云雾缭绕，水墨意境，东方美学',
  '可爱的毛茸茸小橘猫坐在窗台晒太阳，微距特写',
] as const

/** 将生图模型 ID 格式化为友好的界面展示名称 */
const IMAGE_MODEL_DISPLAY_NAME_MAP: Record<string, string> = {
  'cogview-3-flash': 'CogView-3 Flash (智谱)',
  'Kwai-Kolors/Kolors': 'Kolors 可图 (硅基流动)',
  'gemini-2.5-flash-image': 'Gemini 2.5 Flash Image (七牛)',
  'gemini-3.0-pro-image-preview': 'Gemini 3.0 Pro Image (七牛)',
  'grok-imagine-image-lite': 'Grok Imagine Image Lite',
  'grok-imagine-image-2.0': 'Grok Imagine Image 2.0',
}

export function formatImageModelDisplayName(modelId?: string): string {
  if (!modelId) return ''
  return IMAGE_MODEL_DISPLAY_NAME_MAP[modelId] || modelId
}

/** 格式化生图等待耗时 MM:SSs */
export function formatImageElapsedTime(seconds = 0): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}s`
}

/** 格式化任务创建时间（HH:mm） */
export function formatImageTaskDate(dateStr: string): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** 确保图片路径无论本地转存还是外链都能正常渲染 */
export function resolveImageMediaUrl(url: string): string {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url
  }
  const baseURL = getApiBaseUrl()
  if (!baseURL) {
    return url.startsWith('/') ? url : `/${url}`
  }
  return `${baseURL.replace(/\/+$/, '')}${url.startsWith('/') ? '' : '/'}${url}`
}
