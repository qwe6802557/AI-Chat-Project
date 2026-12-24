import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { resolveApiAssetUrl } from '@/utils/common'

/**
 * 落地页客户端下载地址与导航跳转逻辑
 */
export function useLandingPage() {
  const router = useRouter()

  const androidDownloadUrl = computed(() => resolveApiAssetUrl('/downloads/aichat-latest.apk'))

  const erjCodeDownloadUrl = computed(() =>
    resolveApiAssetUrl('/downloads/ERJ-Code-latest-Setup.exe'),
  )

  const windowsDownloadUrl = computed(() => {
    const customUrl = import.meta.env.VITE_WINDOWS_DOWNLOAD_URL?.trim()
    if (customUrl) {
      return customUrl
    }
    const gitRepo = (
      import.meta.env.VITE_PROJECT_GIT_URL || 'https://github.com/qwe6802557/AI-Chat-Project'
    )
      .trim()
      .replace(/\/+$/, '')
    return `${gitRepo}/releases/latest`
  })

  const goToLogin = () => {
    void router.push('/login')
  }

  const goToWorkspace = () => {
    void router.push('/chat')
  }

  return {
    androidDownloadUrl,
    erjCodeDownloadUrl,
    windowsDownloadUrl,
    goToLogin,
    goToWorkspace,
  }
}
