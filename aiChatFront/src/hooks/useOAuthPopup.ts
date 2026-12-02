import { onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message, Modal } from 'ant-design-vue'
import { getOAuthAuthorizeUrl } from '@/api/oauth'
import { useAuthStore } from '@/stores'
import logger from '@/utils/logger'

export type OAuthPlatform = 'qq' | 'wechat'

export function useOAuthPopup() {
  const router = useRouter()
  const authStore = useAuthStore()
  const oauthLoadingPlatform = ref<OAuthPlatform | null>(null)

  const handleSocialLogin = async (platform: OAuthPlatform) => {
    if (oauthLoadingPlatform.value) return
    oauthLoadingPlatform.value = platform
    try {
      const res = await getOAuthAuthorizeUrl(platform)
      const authUrl = res.data?.url
      if (!authUrl) {
        message.error('未能获取到第三方授权地址')
        return
      }

      const width = 650
      const height = 620
      const left = window.screenX + Math.max(0, (window.outerWidth - width) / 2)
      const top = window.screenY + Math.max(0, (window.outerHeight - height) / 2)

      const popup = window.open(
        authUrl,
        `oauth_${platform}_window`,
        `width=${width},height=${height},left=${left},top=${top},toolbar=no,menubar=no,scrollbars=yes,resizable=yes`,
      )

      if (!popup || popup.closed || typeof popup.closed === 'undefined') {
        message.warning('检测到弹窗被浏览器拦截，正在为您直接跳转授权...')
        window.location.href = authUrl
      } else {
        popup.focus()
      }
    } catch (err: any) {
      logger.error(`${platform} 登录发起失败:`, err)
      const msg = err?.response?.data?.message || err?.message || '发起第三方登录失败'
      if (platform === 'wechat') {
        Modal.info({
          title: '微信登录提示',
          content: msg,
          okText: '我知道了',
          centered: true,
        })
      } else {
        message.error(msg)
      }
    } finally {
      oauthLoadingPlatform.value = null
    }
  }

  const handleOAuthMessage = (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return
    if (!event.data || typeof event.data !== 'object') return

    if (event.data.type === 'OAUTH_LOGIN_SUCCESS') {
      const session = event.data.session
      if (session?.token && session?.user) {
        authStore.setAuthSession({
          token: session.token,
          user: session.user,
        })
        message.success(`登录成功！欢迎回来，${session.user?.username || ''}`)
        const redirect = router.currentRoute?.value?.query?.redirect as string | undefined
        router.push(redirect || '/chat')
      }
    } else if (event.data.type === 'OAUTH_LOGIN_ERROR') {
      message.error(event.data.message || '第三方授权登录失败，请重试')
    }
  }

  onMounted(() => {
    window.addEventListener('message', handleOAuthMessage)
  })

  onUnmounted(() => {
    window.removeEventListener('message', handleOAuthMessage)
  })

  return {
    oauthLoadingPlatform,
    handleSocialLogin,
    handleOAuthMessage,
  }
}
