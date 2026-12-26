import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as versionApi from '@/api/version'
import { formatByteSize, useAppUpdateStore } from '@/stores/appUpdate'
import type { DesktopUpdateProgressEvent } from '../../../electron/updater/desktop-updater.service'

describe('useAppUpdateStore', () => {
  const originalErjCodeAPI = window.erjCodeAPI

  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  afterEach(() => {
    window.erjCodeAPI = originalErjCodeAPI
  })

  it('检查到新版本后串联流式进度下载、SHA-256 校验就绪与安装重启', async () => {
    let progressListener: ((evt: DesktopUpdateProgressEvent) => void) | null = null
    const installMock = vi.fn().mockResolvedValue(true)
    const downloadMock = vi.fn().mockImplementation(async () => {
      progressListener?.({
        status: 'downloading',
        version: '0.2.0',
        receivedBytes: 44_000_000,
        totalBytes: 88_000_000,
        percent: 50,
        bytesPerSecond: 12_000_000,
      })
      progressListener?.({
        status: 'verifying',
        version: '0.2.0',
        receivedBytes: 88_000_000,
        totalBytes: 88_000_000,
        percent: 100,
        bytesPerSecond: 0,
      })
      return {
        filePath: 'C:\\Temp\\erj-code-updates\\ERJ-Code-0.2.0-Setup.exe',
        sha256: 'a'.repeat(64),
        sizeBytes: 88_000_000,
        version: '0.2.0',
      }
    })

    window.erjCodeAPI = {
      platform: 'win32',
      versions: { node: '22', chrome: '132', electron: '39' },
      selectWorkspaceDirectory: vi.fn(),
      selectAttachmentFiles: vi.fn().mockResolvedValue([]),
      getPathForFile: vi.fn(() => ''),
      openLocalFile: vi.fn().mockResolvedValue({ opened: true }),
      saveArtifactAs: vi.fn().mockResolvedValue({ saved: false }),
      saveCredentials: vi.fn(),
      loadCredentials: vi.fn(),
      clearCredentials: vi.fn(),
      saveByokApiKey: vi.fn().mockResolvedValue({ persisted: true, encrypted: true }),
      loadByokApiKey: vi.fn().mockResolvedValue(null),
      clearByokApiKey: vi.fn().mockResolvedValue(true),
      requestRuntimePort: vi.fn(),
      getAppVersion: vi.fn().mockResolvedValue('0.1.0'),
      getZoomFactor: vi.fn(),
      setZoomFactor: vi.fn(),
      windowMinimize: vi.fn(),
      windowToggleMaximize: vi.fn().mockResolvedValue(false),
      windowClose: vi.fn(),
      windowIsMaximized: vi.fn().mockResolvedValue(false),
      setWindowTheme: vi.fn(),
      writeRichClipboard: vi.fn().mockResolvedValue(true),
      onWindowMaximizedChange: vi.fn(() => () => undefined),
      downloadUpdate: downloadMock,
      cancelUpdateDownload: vi.fn().mockResolvedValue(true),
      installDownloadedUpdate: installMock,
      openExternalUrl: vi.fn().mockResolvedValue(true),
      saveMarkdownFile: vi.fn().mockResolvedValue({ saved: false }),
      revealInFolder: vi.fn().mockResolvedValue({ opened: true }),
      consumePendingDeepLink: vi.fn().mockResolvedValue(null),
      onDeepLinkTask: vi.fn(() => () => undefined),
      onUpdateProgress: vi.fn((cb) => {
        progressListener = cb
        return () => {
          progressListener = null
        }
      }),
    }

    vi.spyOn(versionApi, 'checkDesktopVersion').mockResolvedValue({
      latestVersion: '0.2.0',
      latestVersionCode: 2,
      minSupportedVersion: '0.1.0',
      fileName: 'ERJ-Code-0.2.0-Setup.exe',
      fileSizeBytes: 88_000_000,
      sha256: 'a'.repeat(64),
      downloadUrl: 'https://aichat.yanggenbwebsite.site/downloads/ERJ-Code-0.2.0-Setup.exe',
      packageSize: '83.9 MB',
      releaseNotes: ['新增 MCP 客户端'],
      forceUpdate: false,
      publishedAt: '2026-12-16T09:30:00.000Z',
      hasUpdate: true,
      currentVersion: '0.1.0',
    })

    const store = useAppUpdateStore()
    const unbind = store.bindProgressListener()

    const checked = await store.checkForUpdates()
    expect(checked?.hasUpdate).toBe(true)
    expect(store.currentVersion).toBe('0.1.0')
    expect(store.status).toBe('available')
    expect(store.hasUpdate).toBe(true)

    await store.startDownload()
    expect(downloadMock).toHaveBeenCalledWith({
      version: '0.2.0',
      downloadUrl: 'https://aichat.yanggenbwebsite.site/downloads/ERJ-Code-0.2.0-Setup.exe',
      fileName: 'ERJ-Code-0.2.0-Setup.exe',
      expectedSha256: 'a'.repeat(64),
      expectedBytes: 88_000_000,
    })
    expect(store.status).toBe('downloaded')
    expect(store.downloadPercent).toBe(100)

    await store.installNow()
    expect(installMock).toHaveBeenCalledWith(
      'C:\\Temp\\erj-code-updates\\ERJ-Code-0.2.0-Setup.exe',
    )
    unbind()
  })

  it('静默检查遇网络异常不污染错误状态并正确格式化字节大小', async () => {
    vi.spyOn(versionApi, 'checkDesktopVersion').mockRejectedValue(new Error('network down'))

    const store = useAppUpdateStore()
    const silentRes = await store.checkForUpdates({ silent: true })
    expect(silentRes).toBeNull()
    expect(store.status).toBe('idle')
    expect(store.error).toBe('')

    await expect(store.checkForUpdates()).rejects.toThrow('network down')
    expect(store.status).toBe('error')
    expect(store.error).toBe('network down')

    expect(formatByteSize(0)).toBe('0 B')
    expect(formatByteSize(1536)).toBe('1.5 KB')
    expect(formatByteSize(92_388_141)).toBe('88.1 MB')
  })
})
