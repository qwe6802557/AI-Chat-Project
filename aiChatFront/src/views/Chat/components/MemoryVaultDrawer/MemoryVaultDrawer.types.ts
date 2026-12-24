import type { MemoryCategory } from '@/interface/memory'

/** 记忆分类选项（不含"全部"，用于手动录入） */
export const CREATE_CATEGORY_OPTIONS: Array<{ label: string; value: MemoryCategory }> = [
  { label: '事实 (fact)', value: 'fact' },
  { label: '偏好 (preference)', value: 'preference' },
  { label: '决策 (decision)', value: 'decision' },
  { label: '待办 (todo)', value: 'todo' },
]

/** 记忆分类过滤选项（含"全部"） */
export const CATEGORY_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '全部', value: '' },
  ...CREATE_CATEGORY_OPTIONS,
]

/** 提取可读的错误信息 */
export const getErrorMessage = (err: unknown): string => {
  return err instanceof Error ? err.message : '网络异常'
}

/** 格式化记忆分类标签 */
export const formatCategoryLabel = (cat: string): string => {
  switch (cat) {
    case 'decision':
      return 'DECISION'
    case 'preference':
      return 'PREFERENCE'
    case 'fact':
      return 'FACT'
    case 'todo':
      return 'TODO'
    default:
      return cat.toUpperCase()
  }
}

/** 格式化时间戳为中文 24 小时制 */
export const formatTimestamp = (ts?: string): string => {
  if (!ts) return '-'
  try {
    const d = new Date(ts)
    return d.toLocaleString('zh-CN', { hour12: false })
  } catch {
    return ts
  }
}

/** 格式化核心画像键值展示文本 */
export const formatValue = (val: unknown): string => {
  if (val === null || val === undefined) return '-'
  if (typeof val === 'object') return JSON.stringify(val)
  return String(val)
}
