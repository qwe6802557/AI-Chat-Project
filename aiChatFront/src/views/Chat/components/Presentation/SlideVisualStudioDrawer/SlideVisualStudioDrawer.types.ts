import type { RevisualProviderPreference } from '@/interface/presentation'
import type { PresentationDeliveryItem } from '../../../utils/presentationPayload'

/** 生图引擎偏好选项 */
export interface ProviderOption {
  id: RevisualProviderPreference
  label: string
}

/** 单页配图精修引擎可选列表 */
export const PROVIDER_OPTIONS: ProviderOption[] = [
  { id: 'auto', label: '自动双源' },
  { id: 'siliconflow', label: 'Kolors 写实' },
  { id: 'zhipu', label: 'CogView 氛围' },
]

/** 单页配图精修抽屉 Props */
export interface SlideVisualStudioDrawerProps {
  open: boolean
  item: PresentationDeliveryItem | null
  initialSlideIndex?: number
}

/** 格式化可配图页面版式中文标签 */
export const formatVisualLayoutLabel = (layout: string): string => {
  if (layout === 'cover') return '封面'
  if (layout === 'section_divider') return '章节底图'
  if (layout === 'image_text_split') return '图文聚焦'
  return layout
}
