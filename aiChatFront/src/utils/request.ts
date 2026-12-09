/**
 * Axios 请求封装
 */
import axios, { type AxiosInstance, type AxiosResponse } from 'axios'
import { message } from 'ant-design-vue'
import { useAuthStore } from '@/stores'
import { clearUserInfo, getApiBaseUrl } from "@/utils/common.ts";
import logger from '@/utils/logger'

// 响应数据接口
export interface ResponseData<T = unknown> {
  code: number
  data: T
  message: string
}

const AUTH_ENDPOINTS = [
  '/auth/login',
  '/auth/register',
  '/auth/captcha',
  '/auth/sms/send',
  '/auth/email/send',
  '/auth/reset-password',
  '/auth/oauth',
]

const AUTH_ERROR_CODE = 1

const GLOBAL_ERROR_MESSAGE_KEY = 'global-request-error'
const AUTH_FAILURE_MESSAGES = ['未授权', '未授权，请先登录', 'Unauthorized']

/**
 * 使用固定 key 展示错误，避免同类报错短时间内堆叠成多条 toast
 */
const showSingletonErrorMessage = (content: string): void => {
  message.open({
    key: GLOBAL_ERROR_MESSAGE_KEY,
    type: 'error',
    content,
  })
}

/**
 * 判断当前请求是否属于认证页公开接口
 */
const isPublicAuthRequest = (url?: string): boolean => {
  if (!url) return false
  return AUTH_ENDPOINTS.some((endpoint) => url.includes(endpoint))
}

/**
 * 判断错误消息是否表示认证失效
 */
const isAuthFailureMessage = (content?: string): boolean => {
  if (!content) return false
  return AUTH_FAILURE_MESSAGES.some((message) => content.includes(message))
}

/**
 * 判断请求错误是否属于认证失效
 */
export const isAuthFailureError = (error: unknown): boolean => {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status
    const responseMessage = typeof error.response?.data?.message === 'string'
      ? error.response.data.message
      : ''

    return status === 401 || isAuthFailureMessage(responseMessage)
  }

  if (error instanceof Error) {
    return isAuthFailureMessage(error.message)
  }

  return false
}

// 创建 axios 实例
const request: AxiosInstance = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 30000,
})

// 请求拦截器
request.interceptors.request.use(
  (config) => {
    // 踩坑: FormData 请求不要手动设置 Content-Type（否则 multipart boundary 丢失，后端 Multer 收不到文件）
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      if (config.headers && typeof (config.headers as any).delete === 'function') {
        (config.headers as any).delete('Content-Type')
      } else if (config.headers) {
        delete (config.headers as any)['Content-Type']
        delete (config.headers as any)['content-type']
      }
    }

    // 确保 headers 存在
    config.headers = config.headers ?? {}

    // 从 authStore 获取 token
    const authStore = useAuthStore()
    const token = authStore.getToken()
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => {
    logger.error('请求错误:', error)
    return Promise.reject(error)
  }
)

// 响应拦截器
request.interceptors.response.use(
  (response: AxiosResponse<ResponseData>) => {
    const responseData = response.data
    const headers = response.headers as Record<string, unknown> | undefined
    const contentType = String(headers?.['content-type'] ?? headers?.['Content-Type'] ?? '').toLowerCase()
    const isStructuredPayload =
      typeof responseData === 'object' &&
      responseData !== null &&
      !Array.isArray(responseData) &&
      'code' in responseData

    // 网关未命中后端代理时常回退返回 SPA index.html，拦截器需显式暴露非 JSON 根因
    if (!isStructuredPayload) {
      const isHtmlResponse =
        contentType.includes('text/html') ||
        (typeof responseData === 'string' && /^\s*(?:<!doctype html|<html)/i.test(responseData))
      const invalidPayloadMessage = isHtmlResponse
        ? '接口返回了 HTML 页面，请检查网关代理配置或强刷清理缓存'
        : '接口返回了非标准 JSON 响应，请检查服务或网关代理配置'

      logger.error('接口返回非标准 JSON 响应:', {
        url: response.config?.url,
        status: response.status,
        contentType,
      })
      showSingletonErrorMessage(invalidPayloadMessage)
      return Promise.reject(new Error(invalidPayloadMessage))
    }

    const { code, message: msg } = responseData
    const requestUrl = response.config?.url as string | undefined
    const authStore = useAuthStore()
    const hasToken = !!authStore.getToken()
    const shouldClearAuth =
      code === AUTH_ERROR_CODE &&
      hasToken &&
      !isPublicAuthRequest(requestUrl) &&
      isAuthFailureMessage(msg)

    // 成功
    if (code === 0) {
      return responseData as never
    }

    // 非成功：主动登出后若残留无 Token 的受保护接口返回鉴权失效，静默拒绝避免在登录页叠加报错
    const isSilentPostLogoutAuthError =
      code === AUTH_ERROR_CODE &&
      !hasToken &&
      !isPublicAuthRequest(requestUrl) &&
      isAuthFailureMessage(msg)

    if (!isSilentPostLogoutAuthError) {
      showSingletonErrorMessage(msg || '操作失败')
    }
    if (shouldClearAuth) {
      clearUserInfo()
    }
    return Promise.reject(new Error(msg || '操作失败'))
  },
  (error) => {
    // 主动中断/取消的请求不弹出全局错误弹窗
    if (axios.isCancel(error)) {
      return Promise.reject(error)
    }

    // 错误处理
    if (error.response) {
      const { status, data } = error.response
      const requestUrl = error.config?.url as string | undefined
      const authStore = useAuthStore()
      const hasToken = !!authStore.getToken()
      const isAuthFailure = status === 401 || isAuthFailureMessage(data?.message)
      const shouldClearAuth =
        hasToken &&
        !isPublicAuthRequest(requestUrl) &&
        isAuthFailure
      const isSilentPostLogoutAuthError =
        !hasToken &&
        !isPublicAuthRequest(requestUrl) &&
        isAuthFailure

      if (!isSilentPostLogoutAuthError) {
        switch (status) {
          case 400:
            showSingletonErrorMessage(data?.message || '请求参数错误')
            break
          case 401:
            showSingletonErrorMessage(data?.message || '未授权')
            break
          case 403:
            showSingletonErrorMessage('拒绝访问')
            break
          case 404:
            showSingletonErrorMessage('请求的资源不存在')
            break
          case 500:
            showSingletonErrorMessage(data?.message || '服务器错误')
            break
          default:
            showSingletonErrorMessage(data?.message || '网络错误')
        }
      }

      if (shouldClearAuth) {
        clearUserInfo()
      }
    } else if (
      error.code === 'ECONNABORTED' ||
      (typeof error.message === 'string' && error.message.includes('timeout'))
    ) {
      showSingletonErrorMessage('请求处理超时，请稍后重试')
    } else if (error.request) {
      showSingletonErrorMessage('网络连接失败，请检查网络')
    } else {
      showSingletonErrorMessage(error.message || '请求失败')
    }

    return Promise.reject(error)
  }
)

export default request
