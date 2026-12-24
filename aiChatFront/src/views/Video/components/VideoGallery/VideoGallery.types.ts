import type { VideoGenerationTask } from '@/interface/video'
import { getApiBaseUrl } from '@/utils/common'

/** VideoGallery 组件入参 */
export interface VideoGalleryProps {
  tasks: VideoGenerationTask[]
  activeModelLabel?: string
  initialLoading?: boolean
  isGenerating?: boolean
  generatingPrompt?: string
  generatingElapsedSeconds?: number
  deletingTaskId?: string | null
}

/** 视频画廊事件回调 */
export interface VideoGalleryCallbacks {
  onSelectVideo: (task: VideoGenerationTask) => void
}

/** 空状态灵感示例提示词 */
export const VIDEO_SAMPLE_PROMPTS = [
  '清晨薄雾松林航拍穿越，金色丁达尔光束洒落山谷，电影级 4K 质感',
  '赛博朋克雨夜街道，霓虹灯光在积水路面上泛起倒影，行人撑伞穿梭',
  '一滴晶莹露珠从清晨翠绿的叶尖滑落，超微距慢动作特写，清澈透亮',
  '宇航员在荒芜火星表面缓缓行走，红色尘埃随脚步微扬，宏伟苍凉',
] as const

/** 将视频模型 ID 精简为角标展示名称 */
export function formatVideoModelName(modelId?: string): string {
  if (!modelId) return 'Wan 2.2'
  if (/wan[\w.-]*2\.2/i.test(modelId)) return 'Wan 2.2'
  if (/wan[\w.-]*2\.1/i.test(modelId)) return 'Wan 2.1'
  return modelId.replace(/^Wan-AI\//i, '')
}

/** 格式化视频渲染已耗时 MM:SSs */
export function formatVideoElapsedTime(seconds = 0): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}s`
}

/** 解析相对或绝对视频媒体 URL */
export function resolveVideoMediaUrl(url?: string | null): string {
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
