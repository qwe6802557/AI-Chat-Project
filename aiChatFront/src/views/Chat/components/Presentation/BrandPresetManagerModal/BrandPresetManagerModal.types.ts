import {
  getPresentationThemeOption,
  normalizeAccentHex,
} from '@/constants/presentationThemes'
import type {
  BrandLogoInfo,
  BrandLogoTone,
  BrandPresetItem,
  PresentationThemeId,
} from '@/interface/presentation'

/** 新建品牌方案弹窗的初始草稿 seed */
export interface BrandPresetInitialDraft {
  theme: PresentationThemeId
  customAccentHex?: string
  brandName?: string
  logo?: BrandLogoInfo | null
}

/** 品牌方案管理弹窗 Props */
export interface BrandPresetManagerModalProps {
  open: boolean
  initialMode?: 'manage' | 'create'
  initialDraft?: BrandPresetInitialDraft | null
  activePresetId?: string | null
  applyLabel?: string
}

/** 按主题 ID 读取主题元数据 */
export const getBrandThemeOption = (themeId: PresentationThemeId) =>
  getPresentationThemeOption(themeId)

/** 解析单个品牌方案生效的主色调 */
export const resolvePresetItemAccent = (item: BrandPresetItem): string => {
  return normalizeAccentHex(item.customAccentHex) || getPresentationThemeOption(item.theme).accent
}

/** 格式化 Logo 明暗色调适配说明 */
export const formatLogoToneLabel = (tone: BrandLogoTone): string => {
  if (tone === 'dark') return '深色 Logo · 深底自动雾白托底'
  if (tone === 'light') return '浅色 Logo · 浅底自动深灰托底'
  return '均衡彩色 Logo · 全底色透明贴合'
}
