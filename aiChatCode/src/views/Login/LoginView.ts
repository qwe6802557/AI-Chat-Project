import { computed, onMounted, ref } from 'vue'
import DOMPurify from 'dompurify'
import { getCaptcha } from '@/api/auth'
import { DEFAULT_CLOUD_API_BASE, DEFAULT_LOCAL_API_BASE } from '@/api/request'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from '@/stores/auth'

/**
 * 登录页逻辑层：负责账号密码提交、图形验证码刷新、后端节点切换与预览模式入口
 */
export function useLoginView() {
  const authStore = useAuthStore()

  const apiNodeInput = ref(authStore.apiBaseUrl)
  const username = ref('')
  const password = ref('')
  const captchaCode = ref('')
  const captchaId = ref('')
  const captchaImage = ref('')
  const captchaSvg = ref('')
  const submitting = ref(false)
  const errorMsg = ref('')
  const advancedOpen = ref(false)

  const isDesktopRuntime = computed(() => runtimeBridge.isElectronRuntimeAvailable())
  const isCloudNode = computed(() => authStore.apiBaseUrl === DEFAULT_CLOUD_API_BASE)
  const isLocalNode = computed(() => authStore.apiBaseUrl === DEFAULT_LOCAL_API_BASE)

  const activeNodeBadge = computed(() => {
    if (isCloudNode.value) return '线上云端'
    if (isLocalNode.value) return '本地 :3000'
    return '自定义节点'
  })

  /**
   * 拉取图形验证码
   * @param options.preserveError 登录失败自动刷新验证码时保留既有错误提示
   */
  const loadCaptcha = async (options?: { preserveError?: boolean }) => {
    if (!options?.preserveError) {
      errorMsg.value = ''
    }
    try {
      const res = await getCaptcha()
      captchaId.value = res.data.captchaId
      if (res.data.captchaImage) {
        captchaImage.value = res.data.captchaImage
        captchaSvg.value = ''
      } else if (res.data.captchaSvg) {
        captchaImage.value = ''
        captchaSvg.value = DOMPurify.sanitize(res.data.captchaSvg, {
          USE_PROFILES: { svg: true },
        })
      }
    } catch (err) {
      captchaImage.value = ''
      captchaSvg.value = ''
      if (!options?.preserveError || !errorMsg.value) {
        errorMsg.value = err instanceof Error ? err.message : '验证码拉取失败，请检查服务节点'
      }
    }
  }

  const selectPresetNode = (url: string) => {
    apiNodeInput.value = url
    authStore.switchApiBaseUrl(url)
    void loadCaptcha()
  }

  const applyCustomNode = () => {
    if (apiNodeInput.value.trim() && apiNodeInput.value.trim() !== authStore.apiBaseUrl) {
      authStore.switchApiBaseUrl(apiNodeInput.value.trim())
      void loadCaptcha()
    }
  }

  const handleSubmit = async () => {
    if (submitting.value) return
    errorMsg.value = ''
    submitting.value = true
    try {
      authStore.switchApiBaseUrl(apiNodeInput.value.trim())
      await authStore.signIn({
        username: username.value.trim(),
        password: password.value,
        captcha: captchaCode.value.trim(),
        captchaId: captchaId.value,
      })
    } catch (err) {
      errorMsg.value = err instanceof Error ? err.message : '登录失败，请重试'
      captchaCode.value = ''
      await loadCaptcha({ preserveError: true })
    } finally {
      submitting.value = false
    }
  }

  const handleEnterPreview = () => {
    authStore.enterUiPreview()
  }

  onMounted(() => {
    void loadCaptcha()
  })

  return {
    DEFAULT_CLOUD_API_BASE,
    DEFAULT_LOCAL_API_BASE,
    apiNodeInput,
    username,
    password,
    captchaCode,
    captchaImage,
    captchaSvg,
    submitting,
    errorMsg,
    advancedOpen,
    isDesktopRuntime,
    isCloudNode,
    isLocalNode,
    activeNodeBadge,
    loadCaptcha,
    selectPresetNode,
    applyCustomNode,
    handleSubmit,
    handleEnterPreview,
  }
}
