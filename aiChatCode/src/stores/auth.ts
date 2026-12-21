import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { SharedUserProfile, UserCreditsSnapshot } from '@erj/shared'
import { getCurrentUserAccount, login, type LoginParams } from '@/api/auth'
import {
  getApiBaseUrl,
  getFallbackToken,
  registerTokenProvider,
  setApiBaseUrl,
  setFallbackToken,
} from '@/api/request'

const EMPTY_CREDITS: UserCreditsSnapshot = {
  total: 0,
  consumed: 0,
  remaining: 0,
  reserved: 0,
}

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(null)
  const user = ref<SharedUserProfile | null>(null)
  const apiBaseUrl = ref<string>(getApiBaseUrl())
  const initialized = ref(false)
  const isUiPreviewMode = ref(false)

  registerTokenProvider(() => token.value)

  const isAuthenticated = computed(() => Boolean(token.value && user.value))
  const credits = computed<UserCreditsSnapshot>(
    () => user.value?.credits || EMPTY_CREDITS,
  )

  const persistToken = async (rawToken: string | null) => {
    token.value = rawToken
    setFallbackToken(rawToken)
    if (typeof window !== 'undefined' && window.erjCodeAPI) {
      if (rawToken) {
        await window.erjCodeAPI.saveCredentials(rawToken).catch(() => undefined)
      } else {
        await window.erjCodeAPI.clearCredentials().catch(() => undefined)
      }
    }
  }

  const initSession = async () => {
    if (initialized.value) return
    initialized.value = true
    let saved: string | null = null
    if (typeof window !== 'undefined' && window.erjCodeAPI) {
      saved = await window.erjCodeAPI.loadCredentials().catch(() => null)
    }
    if (!saved) {
      saved = getFallbackToken()
    }
    if (!saved) return
    token.value = saved
    try {
      await refreshAccount()
    } catch {
      await logout()
    }
  }

  const signIn = async (params: LoginParams) => {
    const res = await login(params)
    isUiPreviewMode.value = false
    await persistToken(res.data.token)
    user.value = res.data.user
    await refreshAccount().catch(() => undefined)
  }

  /**
   * 仅前端本地离线 UI 预览模式（不写入凭据、不调用受保护后端接口）
   */
  const enterUiPreview = () => {
    isUiPreviewMode.value = true
    if (!token.value) {
      user.value = {
        id: 'preview-user',
        username: 'luoyang',
        credits: {
          total: 3000,
          consumed: 550,
          remaining: 2450,
          reserved: 0,
        },
      }
    }
  }

  const exitUiPreview = () => {
    isUiPreviewMode.value = false
    if (!token.value) {
      user.value = null
    }
  }

  const refreshAccount = async () => {
    if (!token.value) return
    const res = await getCurrentUserAccount()
    user.value = res.data.user
  }

  const updateCreditsSnapshot = (snapshot: UserCreditsSnapshot) => {
    if (!user.value) return
    user.value = {
      ...user.value,
      credits: { ...snapshot },
    }
  }

  const switchApiBaseUrl = (url: string) => {
    apiBaseUrl.value = setApiBaseUrl(url)
  }

  const logout = async () => {
    isUiPreviewMode.value = false
    await persistToken(null)
    user.value = null
  }

  return {
    token,
    user,
    apiBaseUrl,
    isAuthenticated,
    isUiPreviewMode,
    credits,
    initSession,
    signIn,
    enterUiPreview,
    exitUiPreview,
    refreshAccount,
    updateCreditsSnapshot,
    switchApiBaseUrl,
    logout,
  }
})
