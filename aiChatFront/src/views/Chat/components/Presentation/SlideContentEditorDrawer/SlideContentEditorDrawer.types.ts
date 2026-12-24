import type { PresentationEditorSlide } from '@/interface/presentation'
import type { PresentationDeliveryItem } from '../../../utils/presentationPayload'

/** 幻灯片草稿条目（携带稳定 UID 与源页码映射） */
export interface DraftSlide extends PresentationEditorSlide {
  uid: string
  sourceIndex: number
}

/** 文案与讲稿微调抽屉 Props */
export interface SlideContentEditorDrawerProps {
  open: boolean
  item: PresentationDeliveryItem | null
  initialSlideIndex?: number
}

/** 默认展示要点编辑区的版式集合 */
export const BULLET_FRIENDLY_LAYOUTS = new Set([
  'agenda',
  'chart_split',
  'image_text_split',
  'funnel_flow',
  'summary',
])
