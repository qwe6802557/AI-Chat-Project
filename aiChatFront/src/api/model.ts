import request, { type ResponseData } from '@/utils/request'
import type {
  AdminAiProvider,
  BackendAiModel,
  BatchCreateModelsDto,
  CreateModelDto,
  CreateProviderDto,
  FetchProviderModelsResult,
  GetActiveModelsParams,
  ModelLatencyResult,
  ProviderConnectionTestResult,
  TestProviderConnectionDto,
  UpdateModelDto,
  UpdateProviderDto,
} from '@/interface/model'

export type {
  AdminAiProvider,
  AiProviderAdapterType,
  BackendAiModel,
  BackendAiProvider,
  BatchCreateModelItemDto,
  BatchCreateModelsDto,
  CreateModelDto,
  CreateProviderDto,
  FetchProviderModelsResult,
  GetActiveModelsParams,
  ModelLatencyResult,
  ProviderConnectionTestResult,
  TestProviderConnectionDto,
  UpdateModelDto,
  UpdateProviderDto,
  UpstreamModelItem,
} from '@/interface/model'

/**
 * 获取启用的模型列表
 */
export function getActiveModels(params: GetActiveModelsParams = {}) {
  return request.get<never, ResponseData<BackendAiModel[]>>('/ai-model/list-active', { params })
}

/**
 * 获取所有模型列表（含已停用模型，超管管理使用）
 */
export function getAllModels(includeProvider = true, includeInactiveProviders = false) {
  return request.get<never, ResponseData<BackendAiModel[]>>('/ai-model/list', {
    params: {
      includeProvider: includeProvider ? 'true' : 'false',
      includeInactiveProviders: includeInactiveProviders ? 'true' : 'false',
    },
  })
}

/**
 * 创建模型（超管）
 */
export function createModel(data: CreateModelDto) {
  return request.post<never, ResponseData<BackendAiModel>>('/ai-model/create', data)
}

/**
 * 批量导入上游模型（超管）
 */
export function batchCreateModels(data: BatchCreateModelsDto) {
  return request.post<never, ResponseData<BackendAiModel[]>>('/ai-model/batch-create', data)
}

/**
 * 更新模型（超管）
 */
export function updateModel(id: string, data: UpdateModelDto) {
  return request.post<never, ResponseData<BackendAiModel>>('/ai-model/update', data, {
    params: { id },
  })
}

/**
 * 删除模型（超管）
 */
export function deleteModel(id: string) {
  return request.post<never, ResponseData<{ message: string }>>('/ai-model/delete', {}, {
    params: { id },
  })
}

/**
 * 设置为系统默认模型（超管）
 */
export function setDefaultModel(id: string) {
  return request.post<never, ResponseData<BackendAiModel>>('/ai-model/set-default', {}, {
    params: { id },
  })
}

/**
 * 测试模型响应速度（超管）
 */
export function testModelLatency(id: string) {
  return request.post<never, ResponseData<ModelLatencyResult>>('/ai-model/test-latency', {}, {
    params: { id },
  })
}

/**
 * 获取供应商管理列表（超管，含脱敏密钥掩码与配置状态）
 */
export function getAdminProviders() {
  return request.get<never, ResponseData<AdminAiProvider[]>>('/ai-provider/admin-list')
}

/**
 * 创建动态供应商（超管）
 */
export function createProvider(data: CreateProviderDto) {
  return request.post<never, ResponseData<AdminAiProvider>>('/ai-provider/create', data)
}

/**
 * 更新供应商（超管）
 */
export function updateProvider(id: string, data: UpdateProviderDto) {
  return request.post<never, ResponseData<AdminAiProvider>>('/ai-provider/update', data, {
    params: { id },
  })
}

/**
 * 删除供应商（超管，级联删除关联模型）
 */
export function deleteProvider(id: string) {
  return request.post<never, ResponseData<{ message: string }>>('/ai-provider/delete', {}, {
    params: { id },
  })
}

/**
 * 测试动态供应商接口连通性（超管）
 */
export function testProviderConnection(data: TestProviderConnectionDto) {
  return request.post<never, ResponseData<ProviderConnectionTestResult>>(
    '/ai-provider/test-connection',
    data,
  )
}

/**
 * 拉取动态供应商上游可用模型列表（超管）
 */
export function fetchProviderModels(data: TestProviderConnectionDto) {
  return request.post<never, ResponseData<FetchProviderModelsResult>>(
    '/ai-provider/fetch-models',
    data,
  )
}
