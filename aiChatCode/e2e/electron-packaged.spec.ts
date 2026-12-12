import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs/promises'
import http, { type Server } from 'node:http'
import net, { type AddressInfo } from 'node:net'
import path from 'node:path'
import {
  chromium,
  _electron as electron,
  expect,
  test,
  type Browser,
  type ElectronApplication,
  type Page,
} from '@playwright/test'

interface LocalMockServer {
  baseUrl: string
  close: () => Promise<void>
}

interface DesktopHarness {
  page: Page
  mode: 'electron' | 'cdp'
  close: () => Promise<void>
}

async function allocateFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as AddressInfo).port
      srv.close(() => resolve(port))
    })
  })
}

async function waitForCdpReady(cdpUrl: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${cdpUrl}/json/version`)
      if (res.ok) return
    } catch {
      // 等待端口监听就绪
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`等待 Electron CDP 端口就绪超时: ${cdpUrl}`)
}

/**
 * 启动零外网依赖的本地模拟 ERJ 网关（仅应答账户与模型目录，确保桌面端进入真实鉴权工作台而非离线 UI 沙盒）
 */
async function startLocalMockGateway(): Promise<LocalMockServer> {
  const server: Server = http.createServer((req, res) => {
    const reqOrigin = req.headers.origin || '*'
    res.setHeader('Access-Control-Allow-Origin', reqOrigin)
    res.setHeader('Access-Control-Allow-Credentials', 'true')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')

    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    const reqUrl = req.url || '/'
    console.log(`[E2E MockGW] ${req.method} ${reqUrl}`)
    res.setHeader('Content-Type', 'application/json; charset=utf-8')

    if (reqUrl.startsWith('/user/account')) {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            id: 'e2e-user-01',
            username: 'luoyang',
            credits: {
              total: 5000,
              consumed: 120,
              remaining: 4880,
              reserved: 0,
            },
          },
        }),
      )
      return
    }

    if (reqUrl.startsWith('/ai-model/list-active')) {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: [
            {
              id: 'e2e-model-r1',
              modelId: 'deepseek/deepseek-r1',
              modelName: 'DeepSeek-R1',
              category: 'chat',
              contextLength: 128000,
              supportsReasoning: true,
              plazaMeta: {
                shortName: 'DeepSeek-R1',
                supportsToolCalling: true,
              },
            },
            {
              id: 'e2e-model-glm',
              modelId: 'z-ai/glm-5.4',
              modelName: 'GLM 5.4',
              category: 'chat',
              contextLength: 128000,
              supportsReasoning: true,
              plazaMeta: {
                shortName: 'GLM 5.4',
                supportsToolCalling: true,
              },
            },
          ],
        }),
      )
      return
    }

    res.writeHead(404)
    res.end(JSON.stringify({ code: 404, message: 'Not Found' }))
  })

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const addr = server.address() as AddressInfo
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

/**
 * 在隔离缓存目录内初始化真实的本地 Git 仓库（含 master 与 feat/existing-branch 两个真实分支）
 */
async function createRealGitRepository(repoDir: string): Promise<void> {
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true })
  await fs.writeFile(
    path.join(repoDir, 'package.json'),
    JSON.stringify({ name: 'erj-real-git-repo', version: '1.0.0', type: 'module' }, null, 2),
    'utf8',
  )
  await fs.writeFile(
    path.join(repoDir, 'src', 'index.ts'),
    'export const greet = (name: string): string => `Hello ${name}`\n',
    'utf8',
  )

  try {
    execFileSync('git', ['init', '-b', 'master'], { cwd: repoDir, windowsHide: true })
  } catch {
    execFileSync('git', ['init'], { cwd: repoDir, windowsHide: true })
    execFileSync('git', ['checkout', '-b', 'master'], { cwd: repoDir, windowsHide: true })
  }
  execFileSync('git', ['config', 'user.email', 'e2e@erjchat.local'], {
    cwd: repoDir,
    windowsHide: true,
  })
  execFileSync('git', ['config', 'user.name', 'ERJ E2E'], {
    cwd: repoDir,
    windowsHide: true,
  })
  execFileSync('git', ['add', '.'], { cwd: repoDir, windowsHide: true })
  execFileSync('git', ['commit', '-m', 'chore: init e2e workspace'], {
    cwd: repoDir,
    windowsHide: true,
  })
  execFileSync('git', ['branch', 'feat/existing-branch'], {
    cwd: repoDir,
    windowsHide: true,
  })
}

function readDiskGitBranch(repoDir: string): string {
  return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd: repoDir,
    encoding: 'utf8',
    windowsHide: true,
  }).trim()
}

/**
 * 优先使用 Playwright _electron 原生驱动拉起真实打包产物；
 * 若打包后受 Inspect 参数限制，则自动无缝降级为真实 ERJ Code.exe + CDP 端口直连
 */
async function launchPackagedDesktop(params: {
  packagedExe: string
  userDataDir: string
  repoDir: string
}): Promise<DesktopHarness> {
  const { packagedExe, userDataDir, repoDir } = params
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') env[k] = v
  }
  env['ERJ_CODE_USER_DATA_DIR'] = userDataDir
  env['ERJ_CODE_E2E_WORKSPACE'] = repoDir

  const useDev = process.env['ERJ_E2E_DEV'] === '1'
  try {
    const app: ElectronApplication = await electron.launch(
      useDev
        ? {
            args: [path.resolve(process.cwd(), 'dist-electron', 'main.js'), '--no-sandbox'],
            env,
            timeout: 20_000,
          }
        : {
            executablePath: packagedExe,
            args: ['--no-sandbox'],
            env,
            timeout: 20_000,
          },
    )
    const page = await app.firstWindow({ timeout: 20_000 })
    await app.evaluate(({ BrowserWindow }) => {
      const target = BrowserWindow.getAllWindows()[0]
      if (target) {
        target.setSize(1440, 900)
        target.center()
      }
    })
    return {
      page,
      mode: 'electron',
      close: async () => {
        await app.close().catch(() => undefined)
      },
    }
  } catch {
    const port = await allocateFreePort()
    const cdpUrl = `http://127.0.0.1:${port}`
    const child: ChildProcess = spawn(
      packagedExe,
      ['--no-sandbox', `--remote-debugging-port=${port}`],
      {
        env,
        windowsHide: false,
        stdio: 'ignore',
      },
    )
    await waitForCdpReady(cdpUrl)
    const browser: Browser = await chromium.connectOverCDP(cdpUrl)
    const ctx = browser.contexts()[0]
    const page = ctx?.pages()[0] || (await ctx.waitForEvent('page'))
    return {
      page,
      mode: 'cdp',
      close: async () => {
        await browser.close().catch(() => undefined)
        if (child.pid) {
          try {
            execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
              windowsHide: true,
              stdio: 'ignore',
            })
          } catch {
            child.kill()
          }
        }
      },
    }
  }
}

test.describe('ERJ Code 真实打包桌面产物 E2E 闭环验证', () => {
  let mockGateway: LocalMockServer | null = null
  let tmpRoot = ''
  let repoDir = ''
  let harness: DesktopHarness | null = null

  test.beforeAll(async () => {
    const cacheRoot = path.join(process.cwd(), 'node_modules', '.cache')
    await fs.mkdir(cacheRoot, { recursive: true })
    tmpRoot = await fs.mkdtemp(path.join(cacheRoot, 'pw-e2e-'))
    const userDataDir = path.join(tmpRoot, 'user-data')
    repoDir = path.join(tmpRoot, 'erj-real-git-repo')
    await fs.mkdir(userDataDir, { recursive: true })
    await fs.writeFile(
      path.join(userDataDir, 'credentials.json'),
      JSON.stringify({
        encrypted: false,
        payload: Buffer.from('e2e-real-desktop-jwt', 'utf8').toString('base64'),
      }),
      'utf8',
    )
    await createRealGitRepository(repoDir)

    mockGateway = await startLocalMockGateway()

    const packagedExe = path.resolve(
      process.cwd(),
      'release',
      '0.1.0',
      'win-unpacked',
      'ERJ Code.exe',
    )
    harness = await launchPackagedDesktop({
      packagedExe,
      userDataDir,
      repoDir,
    })
  })

  test.afterAll(async () => {
    if (harness) {
      await harness.close()
      harness = null
    }
    if (mockGateway) {
      await mockGateway.close()
      mockGateway = null
    }
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined)
    }
  })

  test('真实加载 app.asar、打开本地 Git 仓库、切分支/新建分支、运行 node-pty 终端并采集双主题窗口截图', async () => {
    expect(harness).not.toBeNull()
    expect(mockGateway).not.toBeNull()
    const win = harness!.page
    const gateway = mockGateway!
    console.log(`[E2E] 桌面附着通道: ${harness!.mode}`)

    const pageErrors: string[] = []
    win.on('pageerror', (err) => {
      console.error(`[E2E pageerror] ${err.message}`)
      pageErrors.push(err.message)
    })
    win.on('console', (msg) => {
      if (msg.type() === 'error') {
        console.error(`[E2E console.error] ${msg.text()}`)
      }
    })

    await win.waitForLoadState('domcontentloaded')
    if (process.env['ERJ_E2E_DEV'] !== '1') {
      expect(win.url()).toContain('app.asar/dist/index.html')
    }

    // 注入本地模拟网关与主题配置，使用 Playwright 原生 reload() 完整重载进入真实鉴权桌面模式
    await win.evaluate((apiBase) => {
      localStorage.setItem('erj_code_api_base', apiBase)
      localStorage.setItem('erj_code_jwt_fallback', 'e2e-real-desktop-jwt')
      localStorage.setItem(
        'erj_code_appearance_v1',
        JSON.stringify({
          themePreference: 'dark',
          contrast: 'default',
          sessionDetailMode: 'default',
          uiFontPreset: 'Instrument Sans',
          codeFontSize: 14,
          fontScaleVersion: 2,
          lightAccent: '#2F75C3',
          darkAccent: '#2F71E3',
        }),
      )
    }, gateway.baseUrl)
    await win.reload({ waitUntil: 'domcontentloaded' })

    await expect(win.locator('.workbench-shell')).toBeVisible()
    await expect(win.locator('.session-ctx-bar')).toBeVisible()
    await expect(win.locator('.empty-greeting')).toContainText('luoyang')

    // 1. 走真实 Preload -> ipcMain(erj-code:select-workspace) -> UtilityProcess 打开本地 Git 仓库
    await win.locator('.ctx-pill.is-project').click()
    await win.locator('.is-project-panel .ctx-menu-item.is-action').click()

    await expect(win.locator('.ctx-pill.is-project')).toContainText('erj-real-git-repo')
    await expect(win.locator('.ctx-pill.is-branch')).toContainText('master')
    await expect(win.locator('.project-hub .project-head')).toContainText('erj-real-git-repo')

    // 展开右侧文件树抽屉，核验真实磁盘目录与源码文件加载
    await win.locator('.overview-rail .overview-row', { hasText: '文件' }).click()
    await expect(win.locator('.inline-tree-wrap')).toContainText('package.json')
    await expect(win.locator('.inline-tree-wrap')).toContainText('src')

    // 2. 真实 Git 切换至既有分支 feat/existing-branch，并校验磁盘 .git/HEAD 真实切换
    await win.locator('.ctx-pill.is-branch').click()
    await win
      .locator('.is-branch-panel .ctx-menu-item', { hasText: 'feat/existing-branch' })
      .click()
    await expect(win.locator('.ctx-pill.is-branch')).toContainText('feat/existing-branch')
    await expect(win.locator('.is-branch-panel')).toBeHidden()
    expect(readDiskGitBranch(repoDir)).toBe('feat/existing-branch')

    // 新建并切换至新分支 feat/e2e-new-branch，校验磁盘真实创建分支
    await win.locator('.ctx-pill.is-branch').click()
    const branchInput = win.locator('.is-branch-panel .ctx-inline-input')
    await expect(branchInput).toBeVisible()
    await branchInput.fill('feat/e2e-new-branch')
    const createBranchBtn = win.locator('.is-branch-panel .ctx-menu-item.is-action')
    await expect(createBranchBtn).toBeEnabled()
    await createBranchBtn.click()
    await expect(win.locator('.ctx-pill.is-branch')).toContainText('feat/e2e-new-branch')
    expect(readDiskGitBranch(repoDir)).toBe('feat/e2e-new-branch')

    // 3. 打开真实集成终端，验证 app.asar.unpacked 中的 node-pty 驱动加载与真实 Shell 双向执行
    await win.locator('button[title="显示 / 隐藏集成终端 (Ctrl+J)"]').click()
    await expect(win.locator('.bottom-dock')).toBeVisible()
    await expect(win.locator('.bottom-dock .backend-tag')).toHaveText('node-pty')

    // 等待 ConPTY PowerShell 完成 UTF-8 初始化后发送拼接输出命令（兼验中文 UTF-8 与零乱码/零 PSReadLine 报错）
    await win.waitForTimeout(1600)
    await win.locator('.xterm-host').click()
    await win.keyboard.type('Write-Output ("ERJ_PTY_" + "UTF8正常_9527")', { delay: 15 })
    await win.keyboard.press('Enter')

    await expect
      .poll(
        async () => {
          const text = await win.locator('.xterm-rows').innerText().catch(() => '')
          return text
        },
        { timeout: 15_000 },
      )
      .toContain('ERJ_PTY_UTF8正常_9527')

    const finalTermText = await win.locator('.xterm-rows').innerText()
    expect(finalTermText).not.toContain('HistorySavePath')
    expect(finalTermText).not.toContain('ưm')

    // 4. 采集真实 Electron 桌面窗口深色（#070708）与浅色（#FFFFFF）双主题全屏截图
    const screenshotDir =
      process.env['ERJ_E2E_SCREENSHOT_DIR'] ||
      path.join(process.cwd(), 'node_modules', '.cache', 'playwright-screenshots')
    await fs.mkdir(screenshotDir, { recursive: true })

    const darkBg = await win.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      bg: getComputedStyle(document.body).backgroundColor,
    }))
    expect(darkBg.theme).toBe('dark')
    expect(darkBg.bg).toBe('rgb(7, 7, 8)')
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_packaged_dark.png') })

    await win.locator('button[title*="切换为浅色主题"]').click()
    await expect
      .poll(async () =>
        win.evaluate(() => ({
          theme: document.documentElement.getAttribute('data-theme'),
          bg: getComputedStyle(document.body).backgroundColor,
        })),
      )
      .toEqual({ theme: 'light', bg: 'rgb(255, 255, 255)' })

    await win.waitForTimeout(250)
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_packaged_light.png') })

    expect(pageErrors).toEqual([])
  })
})
