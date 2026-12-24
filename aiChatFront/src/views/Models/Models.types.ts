import type { PlazaCapabilityKey } from './utils/modelPlazaFilter'

/** 模型广场展示视图模式：画廊卡片或工程表格 */
export type PlazaViewMode = 'grid' | 'table'

/** 快捷能力筛选胶囊项 */
export interface PlazaQuickFilterPill {
  key: PlazaCapabilityKey
  label: string
}

/** 工具栏高频能力快捷筛选胶囊 */
export const PLAZA_QUICK_FILTER_PILLS: ReadonlyArray<PlazaQuickFilterPill> = [
  { key: 'free', label: '免费专区' },
  { key: 'reasoning', label: '推理增强' },
  { key: 'long_context', label: '长文本' },
  { key: 'vision', label: '多模态' },
  { key: 'coding', label: '代码专用' },
]
