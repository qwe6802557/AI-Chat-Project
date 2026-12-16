import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  type AppVersionCheckResult,
  CURRENT_APP_VERSION,
  checkDesktopVersion,
} from '@/api/version'
import { useAuthStore } from '@/stores/auth'
import type { DesktopUpdateProgressEvent } from '../../electron/updater/desktop-updater.service'

export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'downloaded'
  | 'error'

/**
 * 格式化字节容量，供更新下载进度条展示
 */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`
}

/**
 * ERJ Code 桌面应用版本检测、流式下载校验与安装重启统一状态库
 */
export const useAppUpdateStore = defineStore('appUpdate', () => {
  const authStore = useAuthStore()

  const currentVersion = ref<string>(CURRENT_APP_VERSION)
  const status = ref<AppUpdateStatus>('idle')
  const latestInfo = ref<AppVersionCheckResult | null>(null)
  const progress = ref<DesktopUpdateProgressEvent | null>(null)
  const downloadedVersion = ref<string>('')
  const downloadedFilePath = ref<string>('')
  const downloadedSha256 = ref<string>('')
  const error = ref<string>('')
  const lastCheckedAt = ref<number | null>(null)

  let unsubscribeProgress: (() => void) | null = null

  const isDesktopUpdaterReady = computed(
    () => typeof window !== 'undefined' && Boolean(window.erjCodeAPI?.downloadUpdate),
  )

  const hasUpdate = computed(() => Boolean(latestInfo.value?.hasUpdate))

  const isForceUpdate = computed(
    () => Boolean(latestInfo.value?.hasUpdate && latestInfo.value?.forceUpdate),
  )

  const isDownloading = computed(
    () => status.value === 'downloading' || status.value === 'verifying',
  )

  const downloadPercent = computed(() => {
    if (status.value === 'downloaded' || status.value === 'verifying') return 100
    return progress.value?.percent ?? 0
  })

  const syncCurrentVersion = async (): Promise<string> => {
    if (typeof window !== 'undefined' && window.erjCodeAPI?.getAppVersion) {
      try {
        const ver = await window.erjCodeAPI.getAppVersion()
        if (ver) currentVersion.value = ver
      } catch {
        // 保持构建期注入版本号
      }
    }
    return currentVersion.value
  }

  const bindProgressListener = (): (() => void) => {
    unsubscribeProgress?.()
    unsubscribeProgress = null

    if (typeof window === 'undefined' || !window.erjCodeAPI?.onUpdateProgress) {
      return () => undefined
    }

    unsubscribeProgress = window.erjCodeAPI.onUpdateProgress((evt) => {
      progress.value = evt
      if (evt.status === 'downloading') {
        status.value = 'downloading'
      } else if (evt.status === 'verifying') {
        status.value = 'verifying'
      } else if (evt.status === 'downloaded') {
        status.value = 'downloaded'
        downloadedVersion.value = evt.version
        if (evt.filePath) downloadedFilePath.value = evt.filePath
        if (evt.sha256) downloadedSha256.value = evt.sha256
      } else if (evt.status === 'cancelled') {
        status.value = hasUpdate.value ? 'available' : 'idle'
        error.value = ''
      } else if (evt.status === 'error') {
        status.value = 'error'
        error.value = evt.error || '更新包下载失败'
      }
    })

    return () => {
      unsubscribeProgress?.()
      unsubscribeProgress = null
    }
  }

  const checkForUpdates = async (options?: {
    silent?: boolean
  }): Promise<AppVersionCheckResult | null> => {
    const silent = Boolean(options?.silent)
    if (authStore.isUiPreviewMode) {
      return null
    }
    if (status.value === 'checking' || isDownloading.value) {
      return latestInfo.value
    }

    const previousStatus = status.value
    if (!silent) {
      status.value = 'checking'
      error.value = ''
    }

    try {
      const version = await syncCurrentVersion()
      const info = await checkDesktopVersion(version)
      latestInfo.value = info
      lastCheckedAt.value = Date.now()
      error.value = ''

      if (info.hasUpdate) {
        if (
          downloadedFilePath.value &&
          downloadedVersion.value === info.latestVersion
        ) {
          status.value = 'downloaded'
        } else {
          status.value = 'available'
        }
      } else {
        status.value = 'up-to-date'
      }
      return info
    } catch (err) {
      const msg = err instanceof Error ? err.message : '检查更新失败，请检查网络连接'
      if (silent) {
        status.value = previousStatus
        return null
      }
      status.value = 'error'
      error.value = msg
      throw err instanceof Error ? err : new Error(msg)
    }
  }

  const startDownload = async (): Promise<void> => {
    if (!latestInfo.value) {
      throw new Error('请先检查更新获取最新版本信息')
    }
    if (!window.erjCodeAPI?.downloadUpdate) {
      throw new Error('当前环境不支持应用内下载，请使用浏览器下载安装包')
    }
    if (isDownloading.value) return

    status.value = 'downloading'
    error.value = ''
    progress.value = {
      status: 'downloading',
      version: latestInfo.value.latestVersion,
      receivedBytes: 0,
      totalBytes: latestInfo.value.fileSizeBytes ?? 0,
      percent: 0,
      bytesPerSecond: 0,
    }

    try {
      const result = await window.erjCodeAPI.downloadUpdate({
        version: latestInfo.value.latestVersion,
        downloadUrl: latestInfo.value.downloadUrl,
        fileName: latestInfo.value.fileName,
        expectedSha256: latestInfo.value.sha256,
        expectedBytes: latestInfo.value.fileSizeBytes,
      })
      downloadedVersion.value = result.version
      downloadedFilePath.value = result.filePath
      downloadedSha256.value = result.sha256
      status.value = 'downloaded'
    } catch (err) {
      const msg = err instanceof Error ? err.message : '下载更新包失败'
      if (msg.includes('已取消')) {
        status.value = hasUpdate.value ? 'available' : 'idle'
        error.value = ''
        return
      }
      status.value = 'error'
      error.value = msg
      throw err instanceof Error ? err : new Error(msg)
    }
  }

  const cancelDownload = async (): Promise<void> => {
    if (!window.erjCodeAPI?.cancelUpdateDownload) return
    await window.erjCodeAPI.cancelUpdateDownload()
  }

  const installNow = async (): Promise<void> => {
    if (!downloadedFilePath.value) {
      throw new Error('尚未下载完成待安装的版本包')
    }
    if (!window.erjCodeAPI?.installDownloadedUpdate) {
      throw new Error('当前环境不支持自动拉起安装程序')
    }
    await window.erjCodeAPI.installDownloadedUpdate(downloadedFilePath.value)
  }

  const openExternalDownload = async (): Promise<void> => {
    const url =
      latestInfo.value?.downloadUrl ||
      `${authStore.apiBaseUrl}/downloads/ERJ-Code-latest-Setup.exe`
    if (window.erjCodeAPI?.openExternalUrl) {
      await window.erjCodeAPI.openExternalUrl(url)
      return
    }
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  return {
    currentVersion,
    status,
    latestInfo,
    progress,
    downloadedVersion,
    downloadedFilePath,
    downloadedSha256,
    error,
    lastCheckedAt,
    isDesktopUpdaterReady,
    hasUpdate,
    isForceUpdate,
    isDownloading,
    downloadPercent,
    syncCurrentVersion,
    bindProgressListener,
    checkForUpdates,
    startDownload,
    cancelDownload,
    installNow,
    openExternalDownload,
  }
})
