import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

/**
 * 桌面端应用内更新下载请求参数
 */
export interface DesktopUpdateDownloadPayload {
  version: string
  downloadUrl: string
  fileName?: string
  expectedSha256?: string
  expectedBytes?: number
}

/**
 * 桌面端更新下载进度与状态推送事件
 */
export interface DesktopUpdateProgressEvent {
  status: 'downloading' | 'verifying' | 'downloaded' | 'cancelled' | 'error'
  version: string
  receivedBytes: number
  totalBytes: number
  percent: number
  bytesPerSecond: number
  filePath?: string
  sha256?: string
  error?: string
}

/**
 * 桌面端更新包下载与校验完成结果
 */
export interface DesktopUpdateDownloadResult {
  filePath: string
  sha256: string
  sizeBytes: number
  version: string
}

export interface DesktopUpdateInstallHooks {
  beforeLaunch: () => Promise<void>
  quitApp: () => void
  launchInstaller?: (installerPath: string) => void
}

const PROGRESS_THROTTLE_MS = 150

function normalizeSha256(value?: string): string | undefined {
  const cleaned = value?.trim().toLowerCase()
  if (!cleaned) return undefined
  if (!/^[a-f0-9]{64}$/.test(cleaned)) {
    throw new Error('服务端下发的 SHA-256 校验指纹格式非法')
  }
  return cleaned
}

async function computeFileSha256(filePath: string): Promise<{ sha256: string; sizeBytes: number }> {
  return await new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    let sizeBytes = 0
    const stream = createReadStream(filePath)
    stream.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      sizeBytes += buf.length
      hash.update(buf)
    })
    stream.on('end', () => {
      resolve({ sha256: hash.digest('hex'), sizeBytes })
    })
    stream.on('error', reject)
  })
}

/**
 * Electron 主进程原生更新下载、SHA-256 强制校验与安全安装交接服务
 */
export class DesktopUpdaterService {
  private activeAbortController: AbortController | null = null

  constructor(
    private readonly updatesDir: string,
    private readonly onProgress?: (event: DesktopUpdateProgressEvent) => void,
  ) {}

  validateDownloadUrl(rawUrl: string): URL {
    let parsed: URL
    try {
      parsed = new URL(rawUrl)
    } catch {
      throw new Error(`无效的更新包下载地址: ${rawUrl}`)
    }

    const isHttps = parsed.protocol === 'https:'
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    if (!isHttps && !isLocalHttp) {
      throw new Error(`更新包下载地址仅允许 HTTPS 或本地回环协议: ${parsed.protocol}`)
    }
    return parsed
  }

  resolveSafeFileName(rawFileName: string | undefined, url: URL, version: string): string {
    const fromUrl = path.basename(decodeURIComponent(url.pathname))
    const candidate = (rawFileName?.trim() || fromUrl || `ERJ-Code-${version}-Setup.exe`).trim()
    const baseName = path.basename(candidate)
    if (!/^[a-zA-Z0-9._-]+\.exe$/i.test(baseName)) {
      throw new Error(`非法的 Windows 安装包文件名: ${baseName}`)
    }
    return baseName
  }

  isPathInsideUpdatesDir(targetPath: string): boolean {
    const root = path.resolve(this.updatesDir)
    const resolved = path.resolve(targetPath)
    const relative = path.relative(root, resolved)
    return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative)
  }

  private emitProgress(event: DesktopUpdateProgressEvent): void {
    this.onProgress?.(event)
  }

  async downloadUpdate(
    payload: DesktopUpdateDownloadPayload,
  ): Promise<DesktopUpdateDownloadResult> {
    if (this.activeAbortController) {
      throw new Error('已有更新包正在下载中，请等待完成或先取消当前下载')
    }

    const version = payload.version?.trim()
    if (!version) {
      throw new Error('缺少目标版本号')
    }

    const parsedUrl = this.validateDownloadUrl(payload.downloadUrl)
    const expectedSha256 = normalizeSha256(payload.expectedSha256)
    const expectedBytes =
      typeof payload.expectedBytes === 'number' && payload.expectedBytes > 0
        ? payload.expectedBytes
        : undefined
    const fileName = this.resolveSafeFileName(payload.fileName, parsedUrl, version)

    await fsp.mkdir(this.updatesDir, { recursive: true })
    const finalPath = path.join(this.updatesDir, fileName)
    const partPath = `${finalPath}.part`

    // 若本地已缓存同版本安装包且 SHA-256 完全匹配，直接复用避免重复下载
    if (expectedSha256) {
      try {
        const existing = await computeFileSha256(finalPath)
        const bytesMatch = !expectedBytes || existing.sizeBytes === expectedBytes
        if (existing.sha256 === expectedSha256 && bytesMatch) {
          this.emitProgress({
            status: 'downloaded',
            version,
            receivedBytes: existing.sizeBytes,
            totalBytes: existing.sizeBytes,
            percent: 100,
            bytesPerSecond: 0,
            filePath: finalPath,
            sha256: existing.sha256,
          })
          return {
            filePath: finalPath,
            sha256: existing.sha256,
            sizeBytes: existing.sizeBytes,
            version,
          }
        }
        await fsp.rm(finalPath, { force: true })
      } catch {
        // 尚无本地缓存文件，进入正常下载流程
      }
    }

    const abortController = new AbortController()
    this.activeAbortController = abortController
    let receivedBytes = 0
    let totalBytes = expectedBytes ?? 0

    try {
      await fsp.rm(partPath, { force: true })
      const response = await fetch(parsedUrl.toString(), {
        signal: abortController.signal,
        redirect: 'follow',
      })

      if (!response.ok) {
        throw new Error(`下载更新包失败（HTTP ${response.status}）`)
      }
      if (!response.body) {
        throw new Error('下载响应缺少可读数据流')
      }

      const contentLengthHeader = Number(response.headers.get('content-length') || 0)
      if (contentLengthHeader > 0) {
        totalBytes = contentLengthHeader
      }

      const hash = createHash('sha256')
      const writeStream = createWriteStream(partPath)
      const reader = response.body.getReader()
      const startedAt = Date.now()
      let lastEmitAt = 0

      const pushDownloadingEvent = (force = false) => {
        const now = Date.now()
        if (!force && now - lastEmitAt < PROGRESS_THROTTLE_MS) return
        lastEmitAt = now
        const elapsedSec = Math.max(0.1, (now - startedAt) / 1000)
        const percent =
          totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 0
        this.emitProgress({
          status: 'downloading',
          version,
          receivedBytes,
          totalBytes,
          percent,
          bytesPerSecond: Math.round(receivedBytes / elapsedSec),
        })
      }

      pushDownloadingEvent(true)

      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (!value || value.byteLength === 0) continue

          const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength)
          hash.update(chunk)
          receivedBytes += chunk.length

          const canContinue = writeStream.write(chunk)
          if (!canContinue) {
            await new Promise<void>((resolve, reject) => {
              const onDrain = () => {
                writeStream.off('error', onError)
                resolve()
              }
              const onError = (err: Error) => {
                writeStream.off('drain', onDrain)
                reject(err)
              }
              writeStream.once('drain', onDrain)
              writeStream.once('error', onError)
            })
          }

          pushDownloadingEvent(false)
        }
      } catch (err) {
        writeStream.destroy()
        throw err
      }

      await new Promise<void>((resolve, reject) => {
        writeStream.once('error', reject)
        writeStream.end(() => resolve())
      })

      this.emitProgress({
        status: 'verifying',
        version,
        receivedBytes,
        totalBytes: totalBytes || receivedBytes,
        percent: 100,
        bytesPerSecond: 0,
      })

      const actualSha256 = hash.digest('hex')
      if (expectedBytes && receivedBytes !== expectedBytes) {
        throw new Error(
          `安装包大小校验失败：期望 ${expectedBytes} 字节，实际 ${receivedBytes} 字节`,
        )
      }
      if (expectedSha256 && actualSha256 !== expectedSha256) {
        throw new Error(
          `安装包 SHA-256 校验不匹配（可能下载损坏或已被篡改）`,
        )
      }

      await fsp.rm(finalPath, { force: true })
      await fsp.rename(partPath, finalPath)

      this.emitProgress({
        status: 'downloaded',
        version,
        receivedBytes,
        totalBytes: receivedBytes,
        percent: 100,
        bytesPerSecond: 0,
        filePath: finalPath,
        sha256: actualSha256,
      })

      return {
        filePath: finalPath,
        sha256: actualSha256,
        sizeBytes: receivedBytes,
        version,
      }
    } catch (error) {
      await fsp.rm(partPath, { force: true }).catch(() => undefined)
      const isAbort =
        abortController.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      if (isAbort) {
        this.emitProgress({
          status: 'cancelled',
          version,
          receivedBytes,
          totalBytes,
          percent: 0,
          bytesPerSecond: 0,
        })
        throw new Error('已取消更新包下载')
      }

      const message = error instanceof Error ? error.message : '更新包下载失败'
      this.emitProgress({
        status: 'error',
        version,
        receivedBytes,
        totalBytes,
        percent: 0,
        bytesPerSecond: 0,
        error: message,
      })
      throw error instanceof Error ? error : new Error(message)
    } finally {
      if (this.activeAbortController === abortController) {
        this.activeAbortController = null
      }
    }
  }

  cancelDownload(): boolean {
    if (!this.activeAbortController) return false
    this.activeAbortController.abort()
    return true
  }

  async installUpdate(filePath: string, hooks: DesktopUpdateInstallHooks): Promise<boolean> {
    if (!filePath || !this.isPathInsideUpdatesDir(filePath)) {
      throw new Error('待执行的安装程序路径不在受信任的更新目录内')
    }
    if (!filePath.toLowerCase().endsWith('.exe')) {
      throw new Error('仅允许执行受信任的 Windows 安装程序 (.exe)')
    }

    const stat = await fsp.stat(filePath).catch(() => null)
    if (!stat || !stat.isFile() || stat.size <= 0) {
      throw new Error('本地更新安装包不存在或已失效，请重新下载')
    }

    await hooks.beforeLaunch()

    const launch =
      hooks.launchInstaller ??
      ((installerPath: string) => {
        const child = spawn(installerPath, [], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
        })
        child.unref()
      })

    launch(filePath)
    hooks.quitApp()
    return true
  }
}
