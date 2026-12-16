// @vitest-environment node
import { createHash } from 'node:crypto'
import fsp from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DesktopUpdaterService,
  type DesktopUpdateProgressEvent,
} from '../desktop-updater.service'

describe('DesktopUpdaterService', () => {
  let tempDir: string
  let server: http.Server
  let baseUrl: string
  const fixtureBody = Buffer.from('MZ' + 'ERJ-CODE-UPDATER-PAYLOAD-'.repeat(2048), 'utf8')
  const fixtureSha256 = createHash('sha256').update(fixtureBody).digest('hex')

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'erj-updater-test-'))
    server = http.createServer((req, res) => {
      if (req.url === '/downloads/ERJ-Code-0.2.0-Setup.exe') {
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(fixtureBody.length),
        })
        res.end(fixtureBody)
        return
      }
      if (req.url === '/downloads/slow.exe') {
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(fixtureBody.length * 10),
        })
        res.write(fixtureBody)
        // 保持连接打开，供取消下载用例中断
        return
      }
      res.writeHead(404)
      res.end('Not Found')
    })

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = server.address() as AddressInfo
    baseUrl = `http://127.0.0.1:${addr.port}`
  })

  afterEach(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await fsp.rm(tempDir, { recursive: true, force: true })
  })

  it('流式下载更新包并完成 SHA-256 强制校验，二次请求直接复用已验证缓存', async () => {
    const events: DesktopUpdateProgressEvent[] = []
    const updater = new DesktopUpdaterService(tempDir, (evt) => events.push(evt))

    const result = await updater.downloadUpdate({
      version: '0.2.0',
      downloadUrl: `${baseUrl}/downloads/ERJ-Code-0.2.0-Setup.exe`,
      expectedSha256: fixtureSha256.toUpperCase(),
      expectedBytes: fixtureBody.length,
    })

    expect(result.sha256).toBe(fixtureSha256)
    expect(result.sizeBytes).toBe(fixtureBody.length)
    expect(result.filePath).toBe(path.join(tempDir, 'ERJ-Code-0.2.0-Setup.exe'))
    expect(events.some((e) => e.status === 'downloading')).toBe(true)
    expect(events.some((e) => e.status === 'verifying')).toBe(true)
    expect(events.at(-1)?.status).toBe('downloaded')

    // 二次调用复用已校验缓存，即使目标地址改为不存在路径也直接命中
    const cached = await updater.downloadUpdate({
      version: '0.2.0',
      downloadUrl: `${baseUrl}/downloads/missing-after-cache.exe`,
      fileName: 'ERJ-Code-0.2.0-Setup.exe',
      expectedSha256: fixtureSha256,
      expectedBytes: fixtureBody.length,
    })
    expect(cached.filePath).toBe(result.filePath)
  })

  it('SHA-256 校验不匹配时立即删除临时文件并报错拒绝落盘', async () => {
    const events: DesktopUpdateProgressEvent[] = []
    const updater = new DesktopUpdaterService(tempDir, (evt) => events.push(evt))

    await expect(
      updater.downloadUpdate({
        version: '0.2.0',
        downloadUrl: `${baseUrl}/downloads/ERJ-Code-0.2.0-Setup.exe`,
        expectedSha256: 'f'.repeat(64),
      }),
    ).rejects.toThrow('SHA-256 校验不匹配')

    const entries = await fsp.readdir(tempDir)
    expect(entries).toEqual([])
    expect(events.at(-1)?.status).toBe('error')
  })

  it('支持中途取消下载并清理 .part 临时残留', async () => {
    const events: DesktopUpdateProgressEvent[] = []
    const updater = new DesktopUpdaterService(tempDir, (evt) => events.push(evt))

    const downloadPromise = updater.downloadUpdate({
      version: '0.2.0',
      downloadUrl: `${baseUrl}/downloads/slow.exe`,
      fileName: 'ERJ-Code-0.2.0-Setup.exe',
    })

    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(updater.cancelDownload()).toBe(true)

    await expect(downloadPromise).rejects.toThrow('已取消更新包下载')
    const entries = await fsp.readdir(tempDir)
    expect(entries).toEqual([])
    expect(events.at(-1)?.status).toBe('cancelled')
  })

  it('拦截非安全协议与目录穿越路径，并按先释放子进程再拉起安装器后退出的顺序执行安装', async () => {
    const updater = new DesktopUpdaterService(tempDir)

    await expect(
      updater.downloadUpdate({
        version: '0.2.0',
        downloadUrl: 'http://example.com/ERJ-Code-0.2.0-Setup.exe',
      }),
    ).rejects.toThrow('仅允许 HTTPS')

    await expect(
      updater.installUpdate(path.join(os.tmpdir(), 'outside.exe'), {
        beforeLaunch: async () => undefined,
        quitApp: () => undefined,
      }),
    ).rejects.toThrow('受信任的更新目录')

    const downloaded = await updater.downloadUpdate({
      version: '0.2.0',
      downloadUrl: `${baseUrl}/downloads/ERJ-Code-0.2.0-Setup.exe`,
      expectedSha256: fixtureSha256,
    })

    const callOrder: string[] = []
    const launchInstaller = vi.fn(() => {
      callOrder.push('launch')
    })

    await updater.installUpdate(downloaded.filePath, {
      beforeLaunch: async () => {
        callOrder.push('beforeLaunch')
      },
      launchInstaller,
      quitApp: () => {
        callOrder.push('quit')
      },
    })

    expect(launchInstaller).toHaveBeenCalledWith(downloaded.filePath)
    expect(callOrder).toEqual(['beforeLaunch', 'launch', 'quit'])
  })
})
