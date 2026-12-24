import type { BrandIconName } from '@/components/common/BrandIcon.vue'

/**
 * 落地页核心能力 Bento 卡片展示数据常量
 */
export const MODEL_ENTRIES = [
  { name: 'DeepSeek', role: '深度推理' },
  { name: 'GLM-5.4', role: '长程规划' },
  { name: 'Qwen', role: '代码与函数调用' },
  { name: 'Grok', role: '实时逻辑推演' },
  { name: 'Qiniu AI', role: '动态兼容通道' },
] as const

export const DAG_NODES = ['输入解析', 'RAG 检索', 'DeepSeek 推理', '结构化输出'] as const

export const TRACE_SPANS = [
  { name: 'rag.hybrid_search', ms: '210ms', width: '24%' },
  { name: 'llm.deepseek_r1', ms: '840ms', width: '72%' },
  { name: 'schema.validate', ms: '130ms', width: '16%' },
] as const

export const IM_CHANNELS: ReadonlyArray<{ key: BrandIconName; label: string }> = [
  { key: 'wecom', label: '企业微信' },
  { key: 'feishu', label: '飞书' },
  { key: 'dingtalk', label: '钉钉' },
  { key: 'qq', label: 'QQ' },
  { key: 'wechat', label: '微信' },
]
