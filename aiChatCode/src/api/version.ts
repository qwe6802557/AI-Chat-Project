import type { ResponseData } from '@erj/shared'
import request from './request'

/**
 * 桌面端应用版本检查结果
 */
export interface AppVersionCheckResult {
  latestVersion: string
  latestVersionCode: number
  minSupportedVersion: string
  downloadUrl: string
  packageSize: string
  fileName?: string
  fileSizeBytes?: number
  sha256?: string
  releaseNotes: string[]
  forceUpdate: boolean
  publishedAt: string
  hasUpdate: boolean
  currentVersion: string
}

export const CURRENT_APP_VERSION =
  typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.2.5'
export const DESKTOP_UPDATE_PLATFORM = 'windows-code'

/**
 * 查询 ERJ Code 桌面端最新版本与更新状态
 */
export async function checkDesktopVersion(
  currentVersion = CURRENT_APP_VERSION,
  platform = DESKTOP_UPDATE_PLATFORM,
): Promise<AppVersionCheckResult> {
  const res = await request.get<unknown, ResponseData<AppVersionCheckResult>>(
    '/app/version/check',
    {
      params: {
        version: currentVersion,
        platform,
      },
    },
  )
  return res.data
}
