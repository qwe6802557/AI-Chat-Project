export type AiProviderAdapterType = 'builtin' | 'openai_compatible'

export interface BackendAiProvider {
  id: string
  name: string
  description?: string
  website?: string
  isActive: boolean
  adapterType?: AiProviderAdapterType
}

export interface AdminAiProvider extends BackendAiProvider {
  accessCount: number
  adapterType: AiProviderAdapterType
  baseUrl: string | null
  hasApiKey: boolean
  apiKeyMasked: string | null
  modelCount: number
  isConfigured?: boolean
  createdAt: string
  updatedAt: string
}

export interface CreateProviderDto {
  name: string
  description?: string
  website?: string
  adapterType?: AiProviderAdapterType
  baseUrl?: string
  apiKey?: string
  isActive?: boolean
}

export interface UpdateProviderDto {
  name?: string
  description?: string
  website?: string
  adapterType?: AiProviderAdapterType
  baseUrl?: string
  apiKey?: string
  isActive?: boolean
}

export interface TestProviderConnectionDto {
  providerId?: string
  baseUrl?: string
  apiKey?: string
}

export interface ProviderConnectionTestResult {
  ok: boolean
  latencyMs: number
  modelCount: number
  sampleModels: string[]
  errorMessage?: string
  testedAt: string
}

export interface UpstreamModelItem {
  id: string
  ownedBy?: string
  alreadyExists: boolean
}

export interface FetchProviderModelsResult {
  providerId?: string
  baseUrl: string
  total: number
  models: UpstreamModelItem[]
}

export interface BackendAiModel {
  id: string
  modelName: string
  modelId: string
  upstreamModelId?: string | null
  inputPrice: number | string
  outputPrice: number | string
  contextLength: number
  maxOutput: number
  availability: number | string
  tps: number
  description?: string
  isActive: boolean
  isDefault?: boolean
  category?: 'chat' | 'image' | 'video' | 'voice'
  billingMode?: string
  creditCost?: number
  sortOrder?: number
  supportsReasoning?: boolean
  reasoningCapability?: 'none' | 'summary' | 'raw'
  reasoningStrategy?: 'provider_preferred' | 'summary_preferred'
  reasoningIntegration?: 'responses_summary' | 'anthropic_blocks' | 'inline_tag' | 'none'
  reasoningBadgeLabel?: string
  supportsVision?: boolean
  visionCapability?: 'supported' | 'unsupported'
  visionUnsupportedReason?: string
  providerId: string
  provider?: BackendAiProvider
}

export interface GetActiveModelsParams {
  includeProvider?: boolean
  category?: 'chat' | 'image' | 'video' | 'voice'
}

export interface ModelLatencyResult {
  id: string
  modelId: string
  modelName: string
  providerName: string
  category: 'chat' | 'image' | 'video' | 'voice'
  status: 'healthy' | 'slow' | 'timeout' | 'error'
  connectTimeMs: number
  firstTokenMs: number
  totalTimeMs: number
  httpStatus: number
  sampleOutput?: string
  errorMessage?: string
  testedAt: string
}

export interface CreateModelDto {
  modelName: string
  modelId: string
  upstreamModelId?: string | null
  inputPrice?: number
  outputPrice?: number
  contextLength?: number
  maxOutput?: number
  description?: string
  isActive?: boolean
  creditCost?: number
  sortOrder?: number
  category?: 'chat' | 'image' | 'video' | 'voice'
  supportsVision?: boolean
  supportsReasoning?: boolean
  providerId: string
}

export interface UpdateModelDto {
  modelName?: string
  modelId?: string
  upstreamModelId?: string | null
  inputPrice?: number
  outputPrice?: number
  contextLength?: number
  maxOutput?: number
  availability?: number
  tps?: number
  description?: string
  isActive?: boolean
  isDefault?: boolean
  category?: 'chat' | 'image' | 'video' | 'voice'
  creditCost?: number
  sortOrder?: number
  supportsVision?: boolean
  supportsReasoning?: boolean
  providerId?: string
}

export interface BatchCreateModelItemDto {
  modelName: string
  modelId: string
  upstreamModelId?: string
  category?: 'chat' | 'image' | 'video' | 'voice'
  supportsVision?: boolean
  supportsReasoning?: boolean
  creditCost?: number
  inputPrice?: number
  outputPrice?: number
  contextLength?: number
  maxOutput?: number
  sortOrder?: number
  description?: string
}

export interface BatchCreateModelsDto {
  providerId: string
  models: BatchCreateModelItemDto[]
}
