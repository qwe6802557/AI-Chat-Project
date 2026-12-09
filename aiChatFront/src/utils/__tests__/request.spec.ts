import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import axios, { type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'

const { mockMessageOpen, mockClearUserInfo } = vi.hoisted(() => ({
  mockMessageOpen: vi.fn(),
  mockClearUserInfo: vi.fn(),
}))

vi.mock('ant-design-vue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ant-design-vue')>()
  return {
    ...actual,
    message: {
      ...actual.message,
      open: mockMessageOpen,
    },
  }
})

vi.mock('@/utils/common.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/common.ts')>()
  return {
    ...actual,
    clearUserInfo: mockClearUserInfo,
  }
})

import { useAuthStore } from '@/stores'
import request from '../request'

describe('request 响应拦截器', () => {
  let originalAdapter: AxiosAdapter | typeof request.defaults.adapter

  const mockAdapterResponse = (
    status: number,
    data: unknown,
    headers: Record<string, string> = {}
  ): void => {
    request.defaults.adapter = async (config: InternalAxiosRequestConfig) => ({
      data,
      status,
      statusText: 'OK',
      headers,
      config,
    })
  }

  const mockAdapterRejectStatus = (
    status: number,
    data: unknown,
    headers: Record<string, string> = { 'content-type': 'application/json' }
  ): void => {
    request.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      throw new axios.AxiosError(
        `Request failed with status code ${status}`,
        'ERR_BAD_REQUEST',
        config,
        {},
        {
          data,
          status,
          statusText: 'Unauthorized',
          headers,
          config,
        }
      )
    }
  }

  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    mockMessageOpen.mockClear()
    mockClearUserInfo.mockClear()
    originalAdapter = request.defaults.adapter
  })

  afterEach(() => {
    request.defaults.adapter = originalAdapter
  })

  it('标准成功响应（code === 0）应解包返回响应体', async () => {
    const payload = { code: 0, data: { ok: true }, message: 'ok' }
    mockAdapterResponse(200, payload, { 'content-type': 'application/json' })

    const res = await request.get('/memory/profile')
    expect(res).toEqual(payload)
    expect(mockMessageOpen).not.toHaveBeenCalled()
  })

  it('标准业务错误响应（code !== 0）应提示后端错误信息并 reject', async () => {
    mockAdapterResponse(
      200,
      { code: 1, data: null, message: '参数错误' },
      { 'content-type': 'application/json' }
    )

    await expect(request.get('/memory/profile')).rejects.toThrow('参数错误')
    expect(mockMessageOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
        content: '参数错误',
      })
    )
  })

  it('网关回退返回 HTML 页面时应显式提示代理配置或缓存问题', async () => {
    mockAdapterResponse(
      200,
      '<!DOCTYPE html><html><head><title>App</title></head><body></body></html>',
      { 'content-type': 'text/html' }
    )

    await expect(request.get('/memory/profile')).rejects.toThrow(
      '接口返回了 HTML 页面，请检查网关代理配置或强刷清理缓存'
    )
    expect(mockMessageOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
        content: '接口返回了 HTML 页面，请检查网关代理配置或强刷清理缓存',
      })
    )
  })

  it('其他非 JSON 文本响应应显式提示非标准 JSON 响应而非操作失败', async () => {
    mockAdapterResponse(200, 'plain text error', { 'content-type': 'text/plain' })

    await expect(request.get('/memory/profile')).rejects.toThrow(
      '接口返回了非标准 JSON 响应，请检查服务或网关代理配置'
    )
    expect(mockMessageOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
        content: '接口返回了非标准 JSON 响应，请检查服务或网关代理配置',
      })
    )
  })

  it('已登录态受保护接口返回 401 时应提示未授权并清理认证信息', async () => {
    const authStore = useAuthStore()
    authStore.setAuthData({ token: 'valid-session-token', userId: 'u-1', username: 'tester' })
    mockAdapterRejectStatus(401, { statusCode: 401, message: '未授权，请先登录' })

    await expect(request.get('/user/model-preferences')).rejects.toThrow()
    expect(mockMessageOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
        content: '未授权，请先登录',
      })
    )
    expect(mockClearUserInfo).toHaveBeenCalledTimes(1)
  })

  it('主动退出后无 Token 状态下残留受保护接口返回 401 时应静默拒绝且不弹错误提示', async () => {
    mockAdapterRejectStatus(401, { statusCode: 401, message: '未授权，请先登录' })

    await expect(request.get('/user/model-preferences')).rejects.toThrow()
    expect(mockMessageOpen).not.toHaveBeenCalled()
    expect(mockClearUserInfo).not.toHaveBeenCalled()
  })

  it('登录页公开鉴权接口返回 401 时即使无 Token 也应正常展示错误提示', async () => {
    mockAdapterRejectStatus(401, { statusCode: 401, message: '用户名或密码错误' })

    await expect(request.post('/auth/login', { username: 'u', password: 'bad' })).rejects.toThrow()
    expect(mockMessageOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
        content: '用户名或密码错误',
      })
    )
    expect(mockClearUserInfo).not.toHaveBeenCalled()
  })
})
