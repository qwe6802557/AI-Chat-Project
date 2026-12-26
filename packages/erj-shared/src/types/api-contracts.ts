/**
 * ERJ 跨端共享 API 与推理流契约类型
 */

export interface ResponseData<T = unknown> {
  code: number
  data: T
  message: string
}

export interface UserCreditsSnapshot {
  total: number
  consumed: number
  remaining: number
  reserved: number
}

export interface ChatCreditChargeSummary {
  id: string
  clientRequestId: string
  modelId: string
  billingMode: string
  credits: number
  status: 'reserved' | 'captured' | 'released' | 'refunded' | string
}

export interface SharedUserProfile {
  id: string
  username: string
  email?: string | null
  phone?: string | null
  role?: 'admin' | 'user' | string
  avatar?: string | null
  credits?: UserCreditsSnapshot
}

export interface SharedAiModelTieredPricingRule {
  /** 常规区最小保底积分（起步价） */
  minCredits: number
  /** 缓存命中输入折算倍率（如 0.1 表示缓存 Token 按 1/10 计费） */
  cachedInputRatio?: number
  /** 长上下文跳档阈值（promptTokens 超过该值切换长上下文单价与保底） */
  longContextThreshold?: number
  /** 长上下文区输入单价（积分 / 1k tokens） */
  longContextInputPrice?: number
  /** 长上下文区输出单价（积分 / 1k tokens） */
  longContextOutputPrice?: number
  /** 长上下文区最小保底积分 */
  longContextMinCredits?: number
  /** 前端展示短标签 */
  billingBadge?: string
}

export interface RecentCreditLedgerItem {
  id: string
  type: 'grant' | 'reserve' | 'capture' | 'release' | 'refund' | 'adjust' | string
  title: string
  description?: string | null
  amount: number
  balanceAfter: number
  createdAt: string
}

export interface RecentCreditLedgerPage {
  items: RecentCreditLedgerItem[]
  total: number
  page: number
  pageSize: number
  hasMore: boolean
}

export interface SharedAiModel {
  id: string
  modelId: string
  modelName: string
  category?: 'chat' | 'image' | 'video' | 'voice' | string
  contextLength?: number
  maxOutput?: number
  creditCost?: number
  inputPrice?: number
  outputPrice?: number
  billingMode?: string
  isActive?: boolean
  isDefault?: boolean
  supportsVision?: boolean
  supportsReasoning?: boolean
  description?: string | null
  plazaMeta?: {
    shortName?: string
    vendor?: string
    tags?: string[]
    badges?: string[]
    supportsToolCalling?: boolean
    inputModalities?: string[]
    recommendedFor?: string
    pricingRule?: SharedAiModelTieredPricingRule
  } | null
}

export interface CodeToolCallFragment {
  index?: number
  id?: string
  type?: 'function' | string
  function?: {
    name?: string
    arguments?: string
  }
}

export interface CodeTextContentPart {
  type: 'text'
  text: string
}

export interface CodeImageUrlContentPart {
  type: 'image_url'
  image_url: {
    url: string
    detail?: 'auto' | 'low' | 'high'
  }
}

export type CodeMessageContentPart =
  | CodeTextContentPart
  | CodeImageUrlContentPart
  | Record<string, unknown>

export interface CodeCompletionMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content?: string | CodeMessageContentPart[] | null
  name?: string
  tool_call_id?: string
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: {
      name: string
      arguments: string
    }
  }>
}

export interface CodeToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export type CodeReasoningEffort = 'auto' | 'low' | 'medium' | 'high' | 'max'

export interface CodePromptCacheHint {
  enabled?: boolean
  /** 滞回压缩冻结前缀的末尾消息下标（用于网关注入显式缓存断点） */
  stablePrefixEndIndex?: number
}

export interface CodeCompletionRequest {
  model: string
  clientRequestId: string
  sessionId?: string
  messages: CodeCompletionMessage[]
  tools?: CodeToolDefinition[]
  toolChoice?: 'auto' | 'none' | 'required' | Record<string, unknown>
  temperature?: number
  maxTokens?: number
  reasoningEffort?: CodeReasoningEffort
  promptCacheHint?: CodePromptCacheHint
}

export interface CodeCompletionUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  cachedPromptTokens?: number
  estimatedTotalCost?: number
}

export type CodeCompletionStreamEvent =
  | {
      type: 'reasoning_start'
      reasoning?: { mode?: string; source?: string; title?: string }
    }
  | {
      type: 'reasoning_delta'
      content: string
      reasoning?: { mode?: string; source?: string; title?: string }
    }
  | {
      type: 'reasoning_done'
      reasoning?: { mode?: string; source?: string; title?: string; content?: string } | null
    }
  | {
      type: 'answer_delta'
      content: string
    }
  | {
      type: 'tool_call_delta'
      toolCalls: CodeToolCallFragment[]
    }
  | {
      type: 'failover_notice'
      failover: {
        primaryModelId: string
        activeModelId: string
        providerName: string
        reason: string
      }
    }
  | {
      type: 'done'
      finishReason?: string | null
      usage?: CodeCompletionUsage | null
      charge?: ChatCreditChargeSummary | null
      creditsSnapshot?: UserCreditsSnapshot | null
    }
  | {
      type: 'error'
      error: string
      creditsSnapshot?: UserCreditsSnapshot | null
    }

export interface SharedKnowledgeBaseSummary {
  id: string
  name: string
  description?: string | null
  documentCount?: number
  chunkCount?: number
  isActive?: boolean
  createdAt?: string
  updatedAt?: string
}

export interface SharedKnowledgeDocumentSummary {
  id: string
  knowledgeBaseId: string
  title?: string
  fileName: string
  fileType?: string
  status: 'pending' | 'processing' | 'completed' | 'failed' | string
  stage?: string | null
  chunkCount?: number
  charCount?: number
  errorMessage?: string | null
  createdAt?: string
  updatedAt?: string
}

export interface SharedRagHighlightSpan {
  start: number
  end: number
}

export interface SharedRagChunkHit {
  chunkId: string
  documentId: string
  knowledgeBaseId: string
  knowledgeBaseName?: string
  documentTitle: string
  content: string
  chunkIndex: number
  score: number
  charCount?: number
  hitSource: 'hybrid' | 'dense' | 'sparse' | string
  rerankApplied?: boolean
  matchedTerms?: string[]
  highlights?: SharedRagHighlightSpan[]
  chunkType?: 'text' | 'visual'
  assetId?: string | null
  visualAssetUrl?: string | null
  pageNumber?: number | null
}

export interface SharedKnowledgeChunkSummary {
  id: string
  knowledgeBaseId: string
  documentId: string
  chunkIndex: number
  content: string
  charCount: number
  isEnabled: boolean
  chunkType?: 'text' | 'visual'
  pageNumber?: number | null
  visualAssetUrl?: string | null
}

export interface SharedKnowledgeChunkContext {
  document: {
    id: string
    knowledgeBaseId: string
    title: string
    fileName: string
    fileType: string
    chunkCount: number
    charCount: number
  }
  targetChunk: SharedKnowledgeChunkSummary
  prevChunks: SharedKnowledgeChunkSummary[]
  nextChunks: SharedKnowledgeChunkSummary[]
  window: number
}

export type SharedMemoryCategory = 'fact' | 'preference' | 'decision' | 'todo'
export type SharedMemorySource = 'chat' | 'code'

export interface SharedMemoryItem {
  id: string
  userId?: string
  sessionId?: string | null
  dateKey: string
  category: SharedMemoryCategory
  source?: SharedMemorySource
  workspaceKey?: string | null
  content: string
  score?: number
  isArchived?: boolean
  createdAt?: string
  updatedAt?: string
}

export interface SharedDailyMemoryPage {
  items: SharedMemoryItem[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface SharedCoreProfile {
  id: string
  userId: string
  preferences: Record<string, unknown>
  facts: Record<string, unknown>
  rawSummary: string
  version: number
  createdAt?: string
  updatedAt?: string
}

export interface SharedCodeMemoryRecallResponse {
  promptAddition: string
  recalledMemories: SharedMemoryItem[]
  hasCoreProfile: boolean
}

export interface SharedCodeMemoryExtractPayload {
  sessionId: string
  workspaceKey?: string | null
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
  immediate?: boolean
}

export interface SharedApiKeySummary {
  id: string
  name: string
  keyPrefix: string
  isActive: boolean
  expiresAt: string | null
  allowedModels: string[] | null
  rpmLimit: number
  creditLimit: number | null
  creditsUsed: number
  totalPromptTokens: number
  totalCompletionTokens: number
  requestCount: number
  lastUsedAt: string | null
  lastUsedIp: string | null
  revokedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface SharedCreateApiKeyPayload {
  name: string
  expiresAt?: string | null
  allowedModels?: string[] | null
  rpmLimit?: number
  creditLimit?: number | null
}

export interface SharedUpdateApiKeyPayload {
  name?: string
  isActive?: boolean
  expiresAt?: string | null
  allowedModels?: string[] | null
  rpmLimit?: number
  creditLimit?: number | null
}

export interface SharedCreateApiKeyResult {
  key: SharedApiKeySummary
  plainKey: string
}

export interface SharedGatewayUsageResponse {
  key: SharedApiKeySummary | null
  isLegacyKey: boolean
  credits: UserCreditsSnapshot
  allowedModels: string[] | null
}

/**
 * 演示文稿跨端共享契约（与 aiChatNode presentation.types.ts 对齐）
 */
export type SharedPresentationThemeId =
  | 'editorial_cobalt'
  | 'obsidian_slate'
  | 'emerald_finance'
  | 'warm_sand'
  | 'obsidian_gold'
  | 'midnight_ocean'
  | 'crimson_research'
  | 'terracotta_atelier'

export type SharedPresentationVisualMode = 'none' | 'editorial' | 'showcase'

export type SharedPresentationDensity = 'executive' | 'detailed'

export type SharedBrandLogoTone = 'dark' | 'light' | 'balanced'

export interface SharedPptStylePreference {
  theme?: SharedPresentationThemeId
  customAccentHex?: string
  density?: SharedPresentationDensity
  includeSpeakerNotes?: boolean
  visualMode?: SharedPresentationVisualMode
  brandLogoId?: string
  brandName?: string
}

export interface SharedPresentationThemeSummary {
  id: SharedPresentationThemeId
  label: string
  description: string
  canvasBg: string
  surfaceBg: string
  accent: string
  coverBg: string
  coverAccent: string
  isDark: boolean
}

export interface SharedPresentationSummary {
  presentationId: string
  artifactId: string
  version: number
  title: string
  subtitle?: string
  theme: SharedPresentationThemeId
  themeLabel?: string
  accentColor?: string
  customAccentHex?: string
  slideCount: number
  sizeBytes: number
  fileName: string
  downloadUrl: string
  previewUrl: string
  creditsCharged?: number
  createdAt: string
  updatedAt?: string
}

export interface SharedPresentationEditorSlide {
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

export interface SharedPresentationEditorData {
  presentationId: string
  artifactId: string
  version: number
  title: string
  subtitle: string
  theme: SharedPresentationThemeId
  themeLabel: string
  totalSlides: number
  slides: SharedPresentationEditorSlide[]
}

export interface SharedPresentationVisualSlide {
  slideIndex: number
  layout: string
  title: string
  subtitle?: string
  visualPrompt: string
  visualCaption: string
  hasVisual: boolean
  previewDataUri: string | null
  provider: string | null
  modelId: string | null
  aspectRatio: string
}

export interface SharedPresentationSlidesSummary {
  presentationId: string
  artifactId: string
  version: number
  title: string
  theme: SharedPresentationThemeId
  visualMode: SharedPresentationVisualMode
  totalSlides: number
  revisualCreditCost: number
  brandKit: {
    logoId: string | null
    brandName: string
    logoTone: SharedBrandLogoTone
    previewDataUri: string | null
  } | null
  slides: SharedPresentationVisualSlide[]
}

export interface SharedBrandLogoInfo {
  logoId: string
  assetPath?: string
  tone: SharedBrandLogoTone
  width: number
  height: number
  updatedAt: string
  previewDataUri: string | null
}

export interface SharedBrandPresetSummary {
  id: string
  name: string
  theme: SharedPresentationThemeId | null
  customAccentHex: string | null
  brandName: string
  logoId: string | null
  logoTone: SharedBrandLogoTone | null
  logoPreviewDataUri: string | null
  isDefault: boolean
  updatedAt: string
}

export interface SharedBrandPresetsResponse {
  presets: SharedBrandPresetSummary[]
  maxPresets: number
  currentLogo: SharedBrandLogoInfo | null
}

/**
 * 后端 ToolsController 已注册的工具元数据摘要
 */
export interface SharedCloudToolMetadata {
  id: string
  name: string
  title: string
  description: string
  category: string
  supportsFunctionCall: boolean
  riskLevel?: 'low' | 'medium' | 'high'
  parametersSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
  }
}
