import type { BackendAiModel, ModelLatencyResult } from '@/interface/model'

/** ModelManageModal 组件入参 */
export interface ModelManageModalProps {
  open: boolean
}

/** 控制台顶部标签页：模型管理 / 供应商管理 */
export type ModelManageTab = 'models' | 'providers'

/** 模型管理列表分类筛选 */
export type ModelManageCategory = 'all' | 'chat' | 'image' | 'video' | 'voice'

/** 测速响应分级 */
export type ModelLatencyTier = 'fast' | 'medium' | 'slow'

/** ProviderManagePanel 暴露的刷新句柄 */
export interface ProviderManagePanelExpose {
  fetchProviders: () => Promise<void>
}

/** 控制台弹窗遮罩层样式 */
export const MODEL_MANAGE_MODAL_MASK_STYLE = {
  backgroundColor: 'rgba(241, 245, 249, 0.56)',
  backdropFilter: 'blur(8px)',
  WebkitBackdropFilter: 'blur(8px)',
} as const

/** 模型管理表格列配置 */
export const MODEL_MANAGE_COLUMNS = [
  {
    title: '模型名称 / 标识',
    dataIndex: 'modelName',
    key: 'modelName',
    ellipsis: true,
  },
  {
    title: '供应商',
    key: 'provider',
    width: 152,
  },
  {
    title: '分类',
    key: 'category',
    width: 96,
  },
  {
    title: '深度思考',
    key: 'supportsReasoning',
    width: 112,
    align: 'center' as const,
  },
  {
    title: '视觉识别',
    key: 'supportsVision',
    width: 86,
    align: 'center' as const,
  },
  {
    title: '广场上架',
    key: 'isActive',
    width: 92,
    align: 'center' as const,
  },
  {
    title: '测速响应',
    key: 'speed',
    width: 114,
    align: 'center' as const,
  },
  {
    title: '操作',
    key: 'actions',
    width: 248,
    align: 'right' as const,
  },
]

/** 按默认标记、sortOrder 与中文名称对模型列表就地排序 */
export function sortModelsByPriority(list: BackendAiModel[]): void {
  list.sort((a, b) => {
    if (a.isDefault && !b.isDefault) return -1
    if (!a.isDefault && b.isDefault) return 1
    const sortA = a.sortOrder ?? 999
    const sortB = b.sortOrder ?? 999
    if (sortA !== sortB) return sortA - sortB
    return (a.modelName || a.modelId).localeCompare(b.modelName || b.modelId, 'zh-CN')
  })
}

/** 判断是否为 OpenAI 兼容动态接入的对话模型（允许切换深度思考开关） */
export function isDynamicChatModel(record: BackendAiModel): boolean {
  return (
    (record.category || 'chat') === 'chat' &&
    record.provider?.adapterType === 'openai_compatible'
  )
}

/** 判断模型是否具备视觉理解开关能力 */
export function isVisionCapable(record: BackendAiModel): boolean {
  if ((record.category || 'chat') !== 'chat') return false
  if (record.visionCapability) {
    return record.visionCapability === 'supported'
  }
  return Boolean(record.supportsVision)
}

/** 格式化模型测速响应标签文案 */
export function formatLatencyTag(result?: ModelLatencyResult): string {
  if (!result) return ''
  if (result.status === 'timeout') return '超时 15s'
  if (result.status === 'error') return `错误 ${result.httpStatus || ''}`
  if (result.totalTimeMs < 1000) return `${result.totalTimeMs}ms`
  return `${(result.totalTimeMs / 1000).toFixed(2)}s`
}

/** 按响应时延阈值分级着色：<300ms 翠绿，300-500ms 琥珀，>500ms 或异常红 */
export function getLatencyTier(result?: ModelLatencyResult): ModelLatencyTier {
  if (!result || result.status === 'timeout' || result.status === 'error') return 'slow'
  if (result.totalTimeMs > 500) return 'slow'
  if (result.status === 'slow' || result.totalTimeMs >= 300) return 'medium'
  return 'fast'
}

/** 按测速分级映射 Ant Design Tag 语义色 */
export function getLatencyTagColor(result?: ModelLatencyResult): string {
  if (!result) return 'default'
  const tier = getLatencyTier(result)
  if (tier === 'fast') return 'success'
  if (tier === 'medium') return 'warning'
  return 'error'
}

/** 安全提取错误文案 */
export function getModelManageErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}
