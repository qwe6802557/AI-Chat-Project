import request, { type ResponseData } from '@/utils/request'
import type { UserAccountDetailResponse } from '@/types/user'
import type {
  UpdateUserModelPreferencesDto,
  UserModelPreferencesResponse,
} from '@/interface/model'

/**
 * 获取当前用户账户详情
 */
export function getCurrentUserAccount(params?: { ledgerPage?: number; ledgerPageSize?: number }) {
  return request.get<never, ResponseData<UserAccountDetailResponse>>('/user/account', { params })
}

/**
 * 获取当前用户模型广场个性化启用与排序偏好
 */
export function getUserModelPreferences() {
  return request.get<never, ResponseData<UserModelPreferencesResponse>>('/user/model-preferences')
}

/**
 * 保存或重置当前用户的模型广场个性化偏好
 */
export function updateUserModelPreferences(data: UpdateUserModelPreferencesDto) {
  return request.post<never, ResponseData<UserModelPreferencesResponse>>(
    '/user/model-preferences',
    data,
  )
}
