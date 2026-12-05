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

export type BrandLogoTone = 'dark' | 'light' | 'balanced'

export type RevisualActionType = 'regenerate' | 'upload' | 'remove'

export type RevisualProviderPreference = 'auto' | 'siliconflow' | 'zhipu'

export interface BrandLogoInfo {
  logoId: string
  assetPath: string
  tone: BrandLogoTone
  width: number
  height: number
  updatedAt: string
  previewDataUri: string
}

export type BrandLogoUploadScope = 'current' | 'preset'

/** 单套企业品牌预设方案（含内联 Logo 预览） */
export interface BrandPresetItem {
  id: string
  name: string
  theme: PresentationThemeId
  customAccentHex?: string
  brandName?: string
  logoId?: string
  logo: BrandLogoInfo | null
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

export interface BrandPresetsResponse {
  presets: BrandPresetItem[]
  maxPresets: number
  currentLogo: BrandLogoInfo | null
}

export interface CreateBrandPresetPayload {
  name: string
  theme: PresentationThemeId
  customAccentHex?: string | null
  brandName?: string | null
  logoId?: string | null
  isDefault?: boolean
}

export interface UpdateBrandPresetPayload {
  name?: string
  theme?: PresentationThemeId
  customAccentHex?: string | null
  brandName?: string | null
  logoId?: string | null
  isDefault?: boolean
}

export interface BrandPresetMutationResponse {
  preset: BrandPresetItem
  presets: BrandPresetItem[]
  message: string
}

export interface DeleteBrandPresetResponse {
  deleted: boolean
  presets: BrandPresetItem[]
  message: string
}

export interface PptStylePreference {
  theme?: PresentationThemeId
  customAccentHex?: string
  density?: PresentationDensity
  includeSpeakerNotes?: boolean
  visualMode?: PresentationVisualMode
  brandLogoId?: string
  brandName?: string
}

export interface RethemePresentationPayload {
  theme: PresentationThemeId
  /** 传 null 或空字符串表示清除自定义品牌色回归主题默认色板 */
  customAccentHex?: string | null
  /** 传 null 或空字符串表示撤除企业品牌 Logo */
  brandLogoId?: string | null
  /** 传 null 或空字符串表示清除企业署名 */
  brandName?: string | null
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
  infographicCount?: number
  hasBrandLogo?: boolean
  brandLogoId?: string
  brandName?: string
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

export interface PresentationSlideVisualSummary {
  slideIndex: number
  layout: 'cover' | 'section_divider' | 'image_text_split' | string
  title: string
  subtitle?: string
  visualPrompt: string
  visualCaption: string
  hasVisual: boolean
  previewDataUri: string | null
  provider: 'zhipu' | 'siliconflow' | 'upload' | null
  modelId: string | null
  aspectRatio?: '16:9' | '3:4' | '1:1'
}

export interface PresentationSlidesSummaryResponse {
  presentationId: string
  artifactId: string
  version: number
  title: string
  theme: PresentationThemeId
  visualMode: PresentationVisualMode
  totalSlides: number
  revisualCreditCost: number
  brandKit: {
    logoId: string | null
    brandName: string
    logoTone: BrandLogoTone
    previewDataUri: string | null
  } | null
  slides: PresentationSlideVisualSummary[]
}

export interface RevisualPresentationPayload {
  slideIndex: number
  action: RevisualActionType
  visualPrompt?: string
  visualCaption?: string
  providerPreference?: RevisualProviderPreference
  file?: File
}

export interface RevisualPresentationResponse {
  presentation: RethemePresentationResult
  updatedSlide: PresentationSlideVisualSummary
  message: string
}

/** 0 积分多页在线微调单页编辑模型 */
export interface PresentationEditorSlide {
  slideIndex: number
  layout: string
  layoutLabel: string
  kicker: string
  title: string
  subtitle: string
  bullets: string[]
  takeaway: string
  sourceNote: string
  quoteAuthor: string
  visualCaption: string
  speakerNotes: string
  hasVisual: boolean
  hasStructuredData: boolean
}

export interface PresentationEditorDataResponse {
  presentationId: string
  artifactId: string
  version: number
  title: string
  subtitle: string
  theme: PresentationThemeId
  themeLabel: string
  totalSlides: number
  slides: PresentationEditorSlide[]
}

export interface EditPresentationSlideItem {
  sourceIndex: number
  kicker?: string
  title: string
  subtitle?: string
  bullets?: string[]
  takeaway?: string
  sourceNote?: string
  quoteAuthor?: string
  visualCaption?: string
  speakerNotes?: string
}

export interface EditPresentationSlidesPayload {
  title?: string
  subtitle?: string
  slides: EditPresentationSlideItem[]
}

export interface EditPresentationSlidesResponse {
  presentation: RethemePresentationResult
  message: string
}
