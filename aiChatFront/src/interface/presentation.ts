/**
 * 前端 PPT 演示文稿主题、风格偏好与免费一键换肤接口类型定义
 */

export type PresentationThemeId =
  | 'editorial_cobalt'
  | 'obsidian_slate'
  | 'emerald_finance'
  | 'warm_sand'
  | 'obsidian_gold'
  | 'midnight_ocean'
  | 'crimson_research'
  | 'terracotta_atelier'

export type PresentationDensity = 'executive' | 'detailed'

export type PresentationVisualMode = 'none' | 'editorial' | 'showcase'

export interface PptStylePreference {
  theme?: PresentationThemeId
  customAccentHex?: string
  density?: PresentationDensity
  includeSpeakerNotes?: boolean
  visualMode?: PresentationVisualMode
}

export interface RethemePresentationPayload {
  theme: PresentationThemeId
  /** 传 null 或空字符串表示清除自定义品牌色回归主题默认色板 */
  customAccentHex?: string | null
}

export interface RethemePresentationResult {
  presentationId: string
  artifactId: string
  version: number
  title: string
  subtitle?: string
  theme: PresentationThemeId
  themeLabel: string
  accentColor: string
  customAccentHex?: string
  visualMode?: PresentationVisualMode
  visualCount?: number
  slideCount: number
  sizeBytes: number
  fileName: string
  downloadUrl: string
  previewUrl: string
  creditsCharged: number
  createdAt: string
}

export interface RethemePresentationResponse {
  presentation: RethemePresentationResult
  message: string
}
