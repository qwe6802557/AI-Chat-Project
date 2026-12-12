import axios, { type AxiosInstance, type AxiosResponse } from 'axios'
import type { ResponseData } from '@erj/shared'

const API_BASE_STORAGE_KEY = 'erj_code_api_base'
const TOKEN_FALLBACK_KEY = 'erj_code_jwt_fallback'

export const DEFAULT_CLOUD_API_BASE = 'https://aichat.yanggenbwebsite.site'
export const DEFAULT_LOCAL_API_BASE = 'http://localhost:3000'

let runtimeTokenProvider: (() => string | null) | null = null

export function registerTokenProvider(provider: () => string | null): void {
  runtimeTokenProvider = provider
}

/**
 * 获取当前激活的后端节点地址（支持线上云端与本地 :3000 实时切换）
 */
export function getApiBaseUrl(): string {
  try {
    const saved = localStorage.getItem(API_BASE_STORAGE_KEY)?.trim()
    if (saved) return saved.replace(/\/+$/, '')
  } catch {
    // 非浏览器环境忽略
  }
  const envUrl = import.meta.env.VITE_API_BASE_URL?.trim()
  return (envUrl || DEFAULT_CLOUD_API_BASE).replace(/\/+$/, '')
}

export function setApiBaseUrl(url: string): string {
  const normalized = url.trim().replace(/\/+$/, '') || DEFAULT_CLOUD_API_BASE
  try {
    localStorage.setItem(API_BASE_STORAGE_KEY, normalized)
  } catch {
    // 忽略存储异常
  }
  request.defaults.baseURL = normalized
  return normalized
}

export function getFallbackToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_FALLBACK_KEY)
  } catch {
    return null
  }
}

export function setFallbackToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_FALLBACK_KEY, token)
    else localStorage.removeItem(TOKEN_FALLBACK_KEY)
  } catch {
    // 忽略存储异常
  }
}

const request: AxiosInstance = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 30000,
})

request.interceptors.request.use((config) => {
  config.baseURL = getApiBaseUrl()
  config.headers = config.headers ?? {}
  const token = runtimeTokenProvider?.() || getFallbackToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

request.interceptors.response.use(
  (response: AxiosResponse<ResponseData>) => {
    const payload = response.data
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('code' in payload)
    ) {
      return Promise.reject(new Error('接口返回了非标准 JSON 响应，请检查后端节点地址'))
    }
    if (payload.code === 0) {
      return payload as never
    }
    return Promise.reject(new Error(payload.message || '请求处理失败'))
  },
  (error) => {
    const serverMsg = error?.response?.data?.message
    const msg =
      typeof serverMsg === 'string' && serverMsg.trim()
        ? serverMsg
        : error?.message || '网络请求异常，请检查后端服务状态'
    return Promise.reject(new Error(msg))
  },
)

export default request
