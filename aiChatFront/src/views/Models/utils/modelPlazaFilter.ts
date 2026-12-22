import type { BackendAiModel } from '@/interface/model'

export type PlazaScope = 'all' | 'enabled'
export type PlazaEnabledFilter = 'all' | 'enabled' | 'disabled'
export type PlazaCategoryFilter = 'all' | 'chat' | 'image' | 'video' | 'voice'
export type PlazaSortMode = 'personal_first' | 'credit_asc' | 'context_desc'
export type PlazaCapabilityKey =
  | 'free'
  | 'reasoning'
  | 'vision'
  | 'long_context'
  | 'tool_calling'
  | 'coding'

export interface PlazaFilterState {
  scope: PlazaScope
  enabledFilter: PlazaEnabledFilter
  category: PlazaCategoryFilter
  capabilities: PlazaCapabilityKey[]
  vendors: string[]
  keyword: string
  sortBy: PlazaSortMode
}

export interface PlazaPreferenceHelpers {
  isModelEnabled: (model: Pick<BackendAiModel, 'modelId' | 'category'>) => boolean
  getChatModelOrderIndex: (modelId: string) => number
}

export interface VendorVisualToken {
  monogram: string
  bg: string
  color: string
  border: string
}

const VENDOR_TOKEN_MAP: Record<string, VendorVisualToken> = {
  七牛云: { monogram: 'QN', bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' },
  Nvidia: { monogram: 'NV', bg: '#ECFDF5', color: '#047857', border: '#A7F3D0' },
  MiniMax: { monogram: 'MM', bg: '#F1F5F9', color: '#0F172A', border: '#CBD5E1' },
  Aliyun: { monogram: 'QW', bg: '#EFF6FF', color: '#2563EB', border: '#BFDBFE' },
  zAI: { monogram: 'zA', bg: '#F1F5F9', color: '#1E293B', border: '#CBD5E1' },
  ByteDance: { monogram: 'DB', bg: '#F8FAFC', color: '#0F172A', border: '#CBD5E1' },
  DeepSeek: { monogram: 'DS', bg: '#EFF6FF', color: '#1D4ED8', border: '#DBEAFE' },
  Moonshot: { monogram: 'KM', bg: '#F1F5F9', color: '#334155', border: '#CBD5E1' },
  Stepfun: { monogram: 'ST', bg: '#F8FAFC', color: '#334155', border: '#E2E8F0' },
  Tencent: { monogram: 'HY', bg: '#EFF6FF', color: '#2563EB', border: '#DBEAFE' },
  SenseTime: { monogram: 'SN', bg: '#F8FAFC', color: '#334155', border: '#E2E8F0' },
  Xiaomi: { monogram: 'MI', bg: '#FFFBEB', color: '#B45309', border: '#FDE68A' },
  xAI: { monogram: 'xA', bg: '#F1F5F9', color: '#0F172A', border: '#CBD5E1' },
  Anthropic: { monogram: 'CL', bg: '#FFF7ED', color: '#C2410C', border: '#FED7AA' },
  OpenAI: { monogram: 'OA', bg: '#ECFDF5', color: '#047857', border: '#A7F3D0' },
  Meta: { monogram: 'MT', bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' },
  Google: { monogram: 'GM', bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' },
  iFLYTEK: { monogram: 'SP', bg: '#F1F5F9', color: '#1E293B', border: '#CBD5E1' },
  Microsoft: { monogram: 'MS', bg: '#F8FAFC', color: '#334155', border: '#CBD5E1' },
  Kwai: { monogram: 'KW', bg: '#F8FAFC', color: '#334155', border: '#E2E8F0' },
}

export const PLAZA_CAPABILITY_OPTIONS: ReadonlyArray<{
  key: PlazaCapabilityKey
  label: string
}> = [
  { key: 'free', label: '0 积分免费' },
  { key: 'reasoning', label: '深度思考' },
  { key: 'vision', label: '视觉理解' },
  { key: 'long_context', label: '1M 长上下文' },
  { key: 'tool_calling', label: '工具调用' },
  { key: 'coding', label: 'AI 编程' },
]

export const PLAZA_CATEGORY_LABELS: Record<PlazaCategoryFilter, string> = {
  all: '全部模态',
  chat: '文本与多模态对话',
  image: '图像生成',
  video: '视频生成',
  voice: '语音交互',
}

/**
 * 解析模型在对话下拉框与广场卡片中的简洁主标题（去除冗余供应商括号后缀）
 */
export function resolveDisplayShortName(
  model: Pick<BackendAiModel, 'modelId' | 'modelName' | 'shortName' | 'plazaMeta'>,
): string {
  const explicit = model.shortName?.trim() || model.plazaMeta?.shortName?.trim()
  if (explicit) {
    return explicit
  }

  const raw = (model.modelName || model.modelId || '').trim()
  const cleaned = raw
    .replace(/\s*[（(][^()（）]{1,24}[）)]\s*$/, '')
    .replace(/^Qiniu\s+/i, '')
    .trim()
  return cleaned || model.modelId
}

/**
 * 解析模型原厂品牌名
 */
export function resolveDisplayVendor(
  model: Pick<BackendAiModel, 'modelId' | 'plazaMeta' | 'provider'>,
): string {
  const metaVendor = model.plazaMeta?.vendor?.trim()
  if (metaVendor) return metaVendor

  const id = (model.modelId || '').toLowerCase()
  if (id.startsWith('z-ai/') || id.startsWith('glm-') || id.startsWith('cogview-')) return 'zAI'
  if (id.startsWith('deepseek/') || id.includes('deepseek')) return 'DeepSeek'
  if (id.startsWith('qwen/') || id.startsWith('qwen') || id.startsWith('wan-ai/')) return 'Aliyun'
  if (id.startsWith('minimax/')) return 'MiniMax'
  if (id.startsWith('moonshotai/') || id.includes('kimi')) return 'Moonshot'
  if (id.startsWith('bytedance/') || id.startsWith('doubao-')) return 'ByteDance'
  if (id.startsWith('stepfun/')) return 'Stepfun'
  if (id.startsWith('tencent/')) return 'Tencent'
  if (id.startsWith('sensenova/')) return 'SenseTime'
  if (id.startsWith('xiaomi/')) return 'Xiaomi'
  if (id.startsWith('nvidia/')) return 'Nvidia'
  if (id.startsWith('qiniu/')) return '七牛云'
  if (id.includes('grok')) return 'xAI'
  if (id.startsWith('kwai-kolors/')) return 'Kwai'
  if (id.startsWith('spark-') || id.startsWith('xfyun-')) return 'iFLYTEK'
  if (id.startsWith('edge-')) return 'Microsoft'
  if (id.startsWith('anthropic/') || id.includes('claude')) return 'Anthropic'
  if (id.startsWith('openai/') || id.startsWith('gpt-')) return 'OpenAI'
  if (id.startsWith('meta/') || id.includes('muse-')) return 'Meta'
  if (id.startsWith('google/') || id.includes('gemini')) return 'Google'

  return model.provider?.name?.trim() || 'Other'
}

/**
 * 获取原厂几何缩写与视觉样式令牌
 */
export function resolveVendorVisual(vendor: string): VendorVisualToken {
  const preset = VENDOR_TOKEN_MAP[vendor]
  if (preset) return preset
  const clean = vendor.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '')
  const monogram = (clean.slice(0, 2) || 'AI').toUpperCase()
  return {
    monogram,
    bg: '#F1F5F9',
    color: '#334155',
    border: '#E2E8F0',
  }
}

/**
 * 格式化上下文或最大输出长度（如 1000000 -> 1M, 262144 -> 262K）
 */
export function formatTokenLength(tokens?: number | null): string {
  const val = Number(tokens ?? 0)
  if (!Number.isFinite(val) || val <= 0) return '—'
  if (val >= 1000000) {
    const m = val / 1000000
    return Number.isInteger(m) ? `${m}M` : `${Number(m.toFixed(1))}M`
  }
  if (val >= 1000) {
    return `${Math.round(val / 1000)}K`
  }
  return String(val)
}

/**
 * 格式化单次积分消耗文案（支持固定档与阶梯按量保底模式）
 */
export function formatCreditBadge(
  creditCost?: number | null,
  billingMode?: string | null,
  plazaMeta?: BackendAiModel['plazaMeta'],
): string {
  const cost = Number(creditCost ?? 10)
  if (!Number.isFinite(cost) || cost <= 0) {
    return '0 积分 · 免费'
  }
  const customBadge = plazaMeta?.pricingRule?.billingBadge?.trim()
  if (customBadge) {
    return customBadge
  }
  if (billingMode === 'token_usage_with_reserve') {
    return `${cost} 积分起 · 按量`
  }
  return `${cost} 积分 / 次`
}

/**
 * 格式化卡片/表格/下拉框中的紧凑积分胶囊文案
 */
export function formatCompactCreditTag(
  creditCost?: number | null,
  billingMode?: string | null,
  plazaMeta?: BackendAiModel['plazaMeta'],
  freeLabel = '0 积分',
): string {
  const cost = Number(creditCost ?? 10)
  if (!Number.isFinite(cost) || cost <= 0) {
    return freeLabel
  }
  const isDynamic =
    billingMode === 'token_usage_with_reserve' || Boolean(plazaMeta?.pricingRule)
  return isDynamic ? `${cost} 积分起` : `${cost} 积分`
}

/**
 * 生成模型详情抽屉中的阶梯按量计费明细说明
 */
export function formatPricingRuleSummary(
  model: Pick<BackendAiModel, 'inputPrice' | 'outputPrice' | 'creditCost' | 'plazaMeta'>,
): string | null {
  const rule = model.plazaMeta?.pricingRule
  if (!rule) return null

  const baseIn = Number(model.inputPrice ?? 0)
  const baseOut = Number(model.outputPrice ?? 0)
  const basePart = `常规区输入 ${baseIn} / 输出 ${baseOut} 积分·每千 Token（起步保底 ${rule.minCredits} 积分）`

  const longPart =
    rule.longContextThreshold &&
    rule.longContextInputPrice !== undefined &&
    rule.longContextOutputPrice !== undefined
      ? `；超过 ${formatTokenLength(rule.longContextThreshold)} 上下文自动切长上下文阶梯（输入 ${rule.longContextInputPrice} / 输出 ${rule.longContextOutputPrice} 积分·每千 Token${rule.longContextMinCredits ? `，保底 ${rule.longContextMinCredits} 积分` : ''}）`
      : '；全区间按实际 Token 平滑结算，预占多退少补'

  const cachePart =
    rule.cachedInputRatio !== undefined && rule.cachedInputRatio < 1
      ? `；缓存命中输入按 ${Math.round(rule.cachedInputRatio * 100)}% 折算。`
      : '。'

  return `${basePart}${longPart}${cachePart}`
}

const MODALITY_LABEL_MAP: Record<string, string> = {
  text: '文本',
  image: '图像',
  video: '视频',
  audio: '音频',
  file: '文件',
}

/**
 * 格式化模型支持的输入模态标签列表（文本 / 图像 / 视频 / 音频 / 文件）
 */
export function formatInputModalities(
  model: Pick<BackendAiModel, 'supportsVision' | 'plazaMeta'>,
): string {
  const rawList =
    Array.isArray(model.plazaMeta?.inputModalities) && model.plazaMeta.inputModalities.length > 0
      ? model.plazaMeta.inputModalities
      : model.supportsVision
        ? ['text', 'image']
        : ['text']
  const labels = Array.from(
    new Set(
      rawList
        .map((item) => MODALITY_LABEL_MAP[item.trim().toLowerCase()] || item.trim())
        .filter(Boolean),
    ),
  )
  return labels.join(' / ') || '文本'
}

/**
 * 归并模型能力标签（供卡片与详情抽屉渲染）
 */
export function resolveCapabilityTags(model: BackendAiModel): string[] {
  const set = new Set<string>()
  for (const tag of model.plazaMeta?.tags || []) {
    if (tag?.trim()) set.add(tag.trim())
  }
  if (model.supportsReasoning) set.add('深度思考')
  if (model.supportsVision) set.add('视觉理解')
  const modalities = model.plazaMeta?.inputModalities || []
  if (modalities.includes('video')) set.add('视频理解')
  if (modalities.includes('audio')) set.add('音频理解')
  if (model.plazaMeta?.supportsToolCalling) set.add('工具调用')
  if (Number(model.contextLength ?? 0) >= 1000000) set.add('1M 上下文')
  return Array.from(set)
}

/**
 * 判断模型是否具备某项筛选能力
 */
export function hasModelCapability(
  model: BackendAiModel,
  capability: PlazaCapabilityKey,
): boolean {
  const tags = resolveCapabilityTags(model)
  const lowerTags = tags.map((t) => t.toLowerCase())
  const idLower = (model.modelId || '').toLowerCase()
  const descLower = `${model.description || ''} ${model.plazaMeta?.recommendedFor || ''}`.toLowerCase()

  switch (capability) {
    case 'free':
      return Number(model.creditCost ?? 10) === 0
    case 'reasoning':
      return Boolean(model.supportsReasoning) || tags.includes('深度思考')
    case 'vision':
      return Boolean(model.supportsVision) || tags.includes('视觉理解')
    case 'long_context':
      return Number(model.contextLength ?? 0) >= 1000000
    case 'tool_calling':
      return Boolean(model.plazaMeta?.supportsToolCalling) || tags.includes('工具调用')
    case 'coding':
      return (
        idLower.includes('coder') ||
        idLower.includes('code') ||
        lowerTags.some((t) => t.includes('编程') || t.includes('代码') || t.includes('code')) ||
        descLower.includes('编程') ||
        descLower.includes('代码')
      )
    default:
      return false
  }
}

/**
 * 解析模态对应的跳转路由与主动作按钮文案
 */
export function resolveModelRouteMeta(
  model: Pick<BackendAiModel, 'category'>,
  isEnabled: boolean,
): { path: string; primaryLabel: string; categoryLabel: string } {
  const category = model.category || 'chat'
  if (category === 'image') {
    return {
      path: '/image',
      primaryLabel: isEnabled ? '前往生图' : '开启并生图',
      categoryLabel: '图像生成',
    }
  }
  if (category === 'video') {
    return {
      path: '/video',
      primaryLabel: isEnabled ? '前往视频' : '开启并创作',
      categoryLabel: '视频生成',
    }
  }
  if (category === 'voice') {
    return {
      path: '/voice',
      primaryLabel: isEnabled ? '前往语音' : '开启并合成',
      categoryLabel: '语音交互',
    }
  }
  return {
    path: '/chat',
    primaryLabel: isEnabled ? '立即对话' : '开启并对话',
    categoryLabel: '文本对话',
  }
}

/**
 * 统计各原厂模型数量（按数量降序、名称升序）
 */
export function computeVendorCounts(
  models: BackendAiModel[],
): Array<{ vendor: string; count: number }> {
  const counts = new Map<string, number>()
  for (const model of models) {
    const vendor = resolveDisplayVendor(model)
    counts.set(vendor, (counts.get(vendor) || 0) + 1)
  }
  return Array.from(counts.entries())
    .map(([vendor, count]) => ({ vendor, count }))
    .sort((a, b) => b.count - a.count || a.vendor.localeCompare(b.vendor))
}

/**
 * 多维过滤与排序主函数（纯函数，便于单测）
 */
export function filterAndSortPlazaModels(
  models: BackendAiModel[],
  filters: PlazaFilterState,
  prefs: PlazaPreferenceHelpers,
): BackendAiModel[] {
  const kw = filters.keyword.trim().toLowerCase()

  const filtered = models.filter((model) => {
    const enabled = prefs.isModelEnabled(model)
    const category = model.category || 'chat'

    if (filters.scope === 'enabled' && !enabled) return false
    if (filters.enabledFilter === 'enabled' && !enabled) return false
    if (filters.enabledFilter === 'disabled' && enabled) return false
    if (filters.category !== 'all' && category !== filters.category) return false

    if (filters.vendors.length > 0) {
      const vendor = resolveDisplayVendor(model)
      if (!filters.vendors.includes(vendor)) return false
    }

    if (filters.capabilities.length > 0) {
      for (const cap of filters.capabilities) {
        if (!hasModelCapability(model, cap)) return false
      }
    }

    if (kw) {
      const shortName = resolveDisplayShortName(model).toLowerCase()
      const vendor = resolveDisplayVendor(model).toLowerCase()
      const tags = resolveCapabilityTags(model).join(' ').toLowerCase()
      const haystack = `${shortName} ${model.modelName || ''} ${model.modelId} ${vendor} ${model.description || ''} ${tags}`.toLowerCase()
      if (!haystack.includes(kw)) return false
    }

    return true
  })

  return [...filtered].sort((a, b) => {
    if (filters.sortBy === 'credit_asc') {
      const diff = Number(a.creditCost ?? 10) - Number(b.creditCost ?? 10)
      if (diff !== 0) return diff
      return Number(b.contextLength ?? 0) - Number(a.contextLength ?? 0)
    }

    if (filters.sortBy === 'context_desc') {
      const diff = Number(b.contextLength ?? 0) - Number(a.contextLength ?? 0)
      if (diff !== 0) return diff
      return Number(a.creditCost ?? 10) - Number(b.creditCost ?? 10)
    }

    // personal_first：已启用的对话模型严格按用户排序 #1~#N 置顶，其次已启用的非对话模态，最后其余模型
    const aEnabled = prefs.isModelEnabled(a)
    const bEnabled = prefs.isModelEnabled(b)
    if (aEnabled !== bEnabled) {
      return aEnabled ? -1 : 1
    }

    if (aEnabled && bEnabled) {
      const aChatOrder = (a.category || 'chat') === 'chat' ? prefs.getChatModelOrderIndex(a.modelId) : -1
      const bChatOrder = (b.category || 'chat') === 'chat' ? prefs.getChatModelOrderIndex(b.modelId) : -1
      if (aChatOrder > 0 && bChatOrder > 0) return aChatOrder - bChatOrder
      if (aChatOrder > 0) return -1
      if (bChatOrder > 0) return 1
    }

    const orderDiff = Number(a.sortOrder ?? 999) - Number(b.sortOrder ?? 999)
    if (orderDiff !== 0) return orderDiff
    return resolveDisplayShortName(a).localeCompare(resolveDisplayShortName(b))
  })
}

/**
 * 构建浅色风格 OpenAI 兼容协议接入示例代码（指向 ERJ Chat 统一网关）
 */
export function buildOpenAiCodeSnippet(
  model: Pick<BackendAiModel, 'modelId'>,
  lang: 'curl' | 'python' | 'node',
): string {
  const endpoint = 'https://aichat.yanggenbwebsite.site/v1'
  const modelId = model.modelId

  if (lang === 'python') {
    return `from openai import OpenAI

client = OpenAI(
    base_url="${endpoint}",
    api_key="YOUR_ERJ_API_KEY",
)

resp = client.chat.completions.create(
    model="${modelId}",
    messages=[{"role": "user", "content": "请帮我总结本季度产品规划要点"}],
    stream=True,
)
for chunk in resp:
    print(chunk.choices[0].delta.content or "", end="")`
  }

  if (lang === 'node') {
    return `import OpenAI from 'openai'

const client = new OpenAI({
  baseURL: '${endpoint}',
  apiKey: process.env.ERJ_API_KEY,
})

const completion = await client.chat.completions.create({
  model: '${modelId}',
  messages: [{ role: 'user', content: '请帮我设计一个高可用微服务缓存方案' }],
})
console.log(completion.choices[0]?.message?.content)`
  }

  return `curl ${endpoint}/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $ERJ_API_KEY" \\
  -d '{
    "model": "${modelId}",
    "messages": [
      { "role": "user", "content": "你好，介绍一下你的核心能力" }
    ]
  }'`
}
