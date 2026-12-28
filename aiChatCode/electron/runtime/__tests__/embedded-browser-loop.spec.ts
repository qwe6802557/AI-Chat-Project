import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CodeCompletionRequest } from '@erj/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeEvent } from '../../ipc/protocol'
import {
  AgentLoopEngine,
  BROWSER_VISION_OBS_PREFIX,
  decayHistoricalBrowserVisionMessages,
} from '../agent/agent-loop.engine'
import type {
  BrowserActParams,
  BrowserConsoleNetworkParams,
  BrowserOpenParams,
  BrowserScreenshotParams,
  BrowserSnapshotParams,
  IBrowserController,
} from '../browser/browser-bridge.types'
import {
  attachBrowserHost,
  createParentPortBrowserClient,
  type ParentPortBrowserTarget,
  type UtilityProcessBrowserHostTarget,
} from '../browser/parent-port-browser.client'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider, LlmStreamCallbacks } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { PermissionPolicyEngine } from '../security/permission-policy'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

const tempDirs: string[] = []

async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

const TINY_JPEG_BASE64 = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')

function createLoopbackBrowserChannel(): {
  hostProc: UtilityProcessBrowserHostTarget
  parentPort: ParentPortBrowserTarget
} {
  const hostListeners: Array<(msg: unknown) => void> = []
  const portListeners: Array<(evt: { data: unknown }) => void> = []

  const hostProc: UtilityProcessBrowserHostTarget = {
    on(_event, listener) {
      hostListeners.push(listener)
    },
    postMessage(message) {
      for (const fn of portListeners) {
        fn({ data: message })
      }
    },
  }

  const parentPort: ParentPortBrowserTarget = {
    on(_event, listener) {
      portListeners.push(listener)
    },
    postMessage(message) {
      for (const fn of hostListeners) {
        fn(message)
      }
    },
  }

  return { hostProc, parentPort }
}

function createFakeBrowserController(): {
  controller: IBrowserController
  openSpy: ReturnType<typeof vi.fn>
  screenshotSpy: ReturnType<typeof vi.fn>
  closeSpy: ReturnType<typeof vi.fn>
} {
  let shotCounter = 0
  let currentUrl = 'http://localhost:5174/'
  let visible = false

  const openSpy = vi.fn(async (params: BrowserOpenParams) => {
    if (params.action === 'close') {
      return {
        ok: true,
        closed: true,
        url: '',
        title: '',
        loadDurationMs: 0,
        viewport: { width: 0, height: 0 },
        windowVisible: false,
        errorDigest: { consoleErrorCount: 0, networkErrorCount: 0, recentErrors: [] },
      }
    }
    if (params.url) currentUrl = params.url
    if (typeof params.showWindow === 'boolean') visible = params.showWindow
    return {
      ok: true,
      url: currentUrl,
      title: '测试页',
      statusCode: 200,
      loadDurationMs: 42,
      viewport: {
        width: params.viewport?.width ?? 1280,
        height: params.viewport?.height ?? 800,
      },
      windowVisible: visible,
      errorDigest: { consoleErrorCount: 0, networkErrorCount: 0, recentErrors: [] },
    }
  })

  const screenshotSpy = vi.fn(async (_params: BrowserScreenshotParams) => {
    shotCounter += 1
    return {
      ok: true,
      url: `${currentUrl}?shot=${shotCounter}`,
      title: `测试页 #${shotCounter}`,
      width: 1280,
      height: 800,
      mimeType: 'image/jpeg' as const,
      sizeBytes: 1200,
      dataBase64: TINY_JPEG_BASE64,
      windowVisible: visible,
    }
  })

  const closeSpy = vi.fn(async () => ({ closed: true }))

  const controller: IBrowserController = {
    open: openSpy,
    snapshot: vi.fn(async (_params: BrowserSnapshotParams) => ({
      ok: true,
      url: currentUrl,
      title: '测试页',
      viewport: { width: 1280, height: 800 },
      snapshotGen: 1,
      elementCount: 2,
      truncated: false,
      treeText: '[@e1] button "提交" [10,20,80x32]',
      windowVisible: visible,
    })),
    act: vi.fn(async (params: BrowserActParams) => ({
      ok: true,
      action: params.action,
      summary: `已执行 ${params.action}`,
      url: currentUrl,
      title: '测试页',
      navigated: false,
      windowVisible: visible,
      errorDigest: { consoleErrorCount: 0, networkErrorCount: 0, recentErrors: [] },
    })),
    inspectConsoleNetwork: vi.fn(async (_params: BrowserConsoleNetworkParams) => ({
      ok: true,
      url: currentUrl,
      title: '测试页',
      consoleEntries: [
        { id: 1, timestamp: Date.now(), level: 'error' as const, text: 'TypeError: boom' },
      ],
      networkEntries: [
        {
          requestId: 'req-1',
          timestamp: Date.now(),
          method: 'GET',
          url: `${currentUrl}api/broken`,
          status: 500,
          statusText: 'Internal Server Error',
          durationMs: 18,
        },
      ],
      totalConsoleCount: 1,
      totalNetworkCount: 1,
    })),
    screenshot: screenshotSpy,
    setWindowVisible: vi.fn(async (_sid: string, nextVisible: boolean) => {
      visible = nextVisible
      return { visible, active: true }
    }),
    getSessionState: vi.fn(async () => ({
      active: true,
      url: currentUrl,
      title: '测试页',
      visible,
    })),
    closeSession: closeSpy,
    disposeAll: vi.fn(async () => undefined),
  }

  return { controller, openSpy, screenshotSpy, closeSpy }
}

describe('P1-1 内置零依赖浏览器调试闭环', () => {
  it('parentPort 浏览器跨进程桥应正确路由所有控制动作并维护最近 URL 缓存', async () => {
    const { hostProc, parentPort } = createLoopbackBrowserChannel()
    const { controller } = createFakeBrowserController()
    attachBrowserHost(hostProc, controller)

    const client = createParentPortBrowserClient(parentPort, 5_000)!
    expect(client).toBeDefined()

    const openRes = await client.open({
      sessionId: 'sess-bridge',
      url: 'http://localhost:5174/dashboard',
    })
    expect(openRes.ok).toBe(true)
    expect(client.getLastKnownUrl?.('sess-bridge')).toBe('http://localhost:5174/dashboard')

    const snap = await client.snapshot({ sessionId: 'sess-bridge' })
    expect(snap.elementCount).toBe(2)

    const vis = await client.setWindowVisible('sess-bridge', true)
    expect(vis).toEqual({ visible: true, active: true })

    const logs = await client.inspectConsoleNetwork({
      sessionId: 'sess-bridge',
      onlyErrors: true,
    })
    expect(logs.consoleEntries[0]?.text).toContain('TypeError')
    expect(logs.networkEntries[0]?.status).toBe(500)

    await client.closeSession('sess-bridge')
    expect(client.getLastKnownUrl?.('sess-bridge')).toBeUndefined()
  })

  it('PermissionPolicyEngine 应对高危非 HTTP 协议强制拒绝，并区分本机回环与公网外站审批级别', () => {
    const engine = new PermissionPolicyEngine()

    for (const dangerous of [
      'file:///C:/Windows/win.ini',
      'javascript:alert(1)',
      'chrome://settings',
      'data:text/html,<h1>x</h1>',
      'erjcode://task/123',
    ]) {
      const verdict = engine.evaluate(
        'browser_open',
        { url: dangerous },
        { permissionMode: 'turbo' },
      )
      expect(verdict.decision).toBe('deny')
      expect(verdict.level).toBe('critical')
    }

    // 本机回环：balanced 自动放行，strict 需确认
    expect(
      engine.evaluate(
        'browser_open',
        { url: 'http://localhost:5174/login' },
        { permissionMode: 'balanced' },
      ).decision,
    ).toBe('auto')
    expect(
      engine.evaluate(
        'browser_open',
        { url: 'http://127.0.0.1:3000/health' },
        { permissionMode: 'strict' },
      ).decision,
    ).toBe('ask')

    // 公网外站：balanced 需审批，turbo 自动放行
    expect(
      engine.evaluate(
        'browser_open',
        { url: 'https://example.com/' },
        { permissionMode: 'balanced' },
      ).decision,
    ).toBe('ask')
    expect(
      engine.evaluate(
        'browser_open',
        { url: 'https://example.com/' },
        { permissionMode: 'turbo' },
      ).decision,
    ).toBe('auto')

    // browser_act 根据当前活跃页面来源区分本机与外网
    expect(
      engine.evaluate(
        'browser_act',
        { action: 'click', ref: '@e1' },
        { permissionMode: 'balanced', activeBrowserUrl: 'http://localhost:5174/' },
      ).decision,
    ).toBe('auto')
    expect(
      engine.evaluate(
        'browser_act',
        { action: 'click', ref: '@e1' },
        { permissionMode: 'balanced', activeBrowserUrl: 'https://example.com/checkout' },
      ).decision,
    ).toBe('ask')

    // 只读观察工具默认自动放行
    for (const roTool of ['browser_snapshot', 'browser_console_network', 'browser_screenshot']) {
      expect(engine.evaluate(roTool, {}, { permissionMode: 'strict' }).decision).toBe('auto')
    }
  })

  it('视觉模型下应将 browser_screenshot 转为 role=user 多模态尾消息，并在多步循环中衰减至最多保留 2 张', async () => {
    const workspaceDir = await createTempDir('erj-br-ws-')
    const storageDir = await createTempDir('erj-br-store-')
    const checkpointsDir = await createTempDir('erj-br-cp-')

    const { hostProc, parentPort } = createLoopbackBrowserChannel()
    const { controller } = createFakeBrowserController()
    attachBrowserHost(hostProc, controller)
    const browserClient = createParentPortBrowserClient(parentPort, 5_000)!

    const toolRegistry = new ToolRegistryService()
    const sessionStore = new SessionStoreService(storageDir)
    const checkpointService = new CheckpointService(checkpointsDir)
    const terminalManager = new TerminalManagerService()
    const events: RuntimeEvent[] = []

    const capturedRequests: CodeCompletionRequest[] = []
    let callIdx = 0
    const mockProvider: ILlmProvider = {
      name: 'mock-vision',
      async streamCompletion(req: CodeCompletionRequest, callbacks: LlmStreamCallbacks) {
        capturedRequests.push(structuredClone(req))
        callIdx += 1
        if (callIdx === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'tc_open',
                name: 'browser_open',
                arguments: JSON.stringify({ url: 'http://localhost:5174/' }),
              },
              {
                id: 'tc_shot_1',
                name: 'browser_screenshot',
                arguments: '{}',
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 500, completionTokens: 60, totalTokens: 560 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        if (callIdx === 2) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [{ id: 'tc_shot_2', name: 'browser_screenshot', arguments: '{}' }],
            finishReason: 'tool_calls',
            usage: { promptTokens: 500, completionTokens: 60, totalTokens: 560 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        if (callIdx === 3) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [{ id: 'tc_shot_3', name: 'browser_screenshot', arguments: '{}' }],
            finishReason: 'tool_calls',
            usage: { promptTokens: 500, completionTokens: 60, totalTokens: 560 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        const finalAnswer = '已完成 3 轮页面截图视觉验收。'
        callbacks.onAnswerDelta?.(finalAnswer)
        return {
          answer: finalAnswer,
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 500, completionTokens: 60, totalTokens: 560 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const engine = new AgentLoopEngine(
      toolRegistry,
      checkpointService,
      terminalManager,
      sessionStore,
      (evt) => events.push(evt),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      browserClient,
    )

    await engine.executeRun({
      sessionId: 'sess-vision-1',
      prompt: '打开本地页面并连续截图核对视觉',
      modelId: 'claude-sonnet-4-5',
      modelSupportsVision: true,
      mode: 'agent',
      provider: mockProvider,
      workspaceGuard: new WorkspaceGuard(workspaceDir),
      permissionMode: 'balanced',
    })

    // 首次请求应暴露全部 5 个内置浏览器工具
    const firstToolNames = (capturedRequests[0]?.tools || []).map((t) => t.function.name)
    expect(firstToolNames).toEqual(
      expect.arrayContaining([
        'browser_open',
        'browser_snapshot',
        'browser_act',
        'browser_console_network',
        'browser_screenshot',
      ]),
    )

    // 第 4 次请求（经历 3 次截图）中仅应保留最近 2 张真实 image_url，第 1 张已衰减为纯文本占位
    const finalMessages = capturedRequests[3]?.messages || []
    const liveImageMsgs = finalMessages.filter(
      (m) =>
        m.role === 'user' &&
        Array.isArray(m.content) &&
        m.content.some((p) => p && typeof p === 'object' && p.type === 'image_url'),
    )
    const decayedTextMsgs = finalMessages.filter(
      (m) =>
        m.role === 'user' &&
        typeof m.content === 'string' &&
        m.content.includes(BROWSER_VISION_OBS_PREFIX) &&
        m.content.includes('历史截图帧已自动省略'),
    )
    expect(liveImageMsgs).toHaveLength(2)
    expect(decayedTextMsgs).toHaveLength(1)

    // 会话持久化 JSON 应剥离 toolSteps[].browserScreenshot.previewDataUrl，而磁盘附件真实存在
    const persisted = await sessionStore.loadSession(workspaceDir, 'sess-vision-1')
    const assistantMsg = persisted?.messages.find((m) => m.role === 'assistant')
    const shotStep = assistantMsg?.toolSteps?.find((s) => s.name === 'browser_screenshot')
    expect(shotStep?.browserScreenshot?.attachmentFileName).toBeTruthy()
    expect(shotStep?.browserScreenshot?.previewDataUrl).toBeUndefined()
    const hydrated = await sessionStore.readImageAttachmentDataUrl(
      workspaceDir,
      'sess-vision-1',
      shotStep!.browserScreenshot!.attachmentFileName,
      'image/jpeg',
    )
    expect(hydrated).toMatch(/^data:image\/jpeg;base64,/)
  })

  it('纯文本模型 (modelSupportsVision=false) 调用 browser_screenshot 时应落盘保存但跳过 image_url 注入防 400', async () => {
    const workspaceDir = await createTempDir('erj-br-txt-ws-')
    const storageDir = await createTempDir('erj-br-txt-store-')
    const checkpointsDir = await createTempDir('erj-br-txt-cp-')

    const { controller } = createFakeBrowserController()
    const toolRegistry = new ToolRegistryService()
    const sessionStore = new SessionStoreService(storageDir)
    const checkpointService = new CheckpointService(checkpointsDir)
    const terminalManager = new TerminalManagerService()

    const capturedRequests: CodeCompletionRequest[] = []
    let step = 0
    const mockProvider: ILlmProvider = {
      name: 'mock-text-only',
      async streamCompletion(req: CodeCompletionRequest, callbacks: LlmStreamCallbacks) {
        capturedRequests.push(structuredClone(req))
        step += 1
        if (step === 1) {
          return {
            answer: '',
            reasoning: '',
            toolCalls: [{ id: 'tc_shot_only', name: 'browser_screenshot', arguments: '{}' }],
            finishReason: 'tool_calls',
            usage: { promptTokens: 200, completionTokens: 40, totalTokens: 240 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        const finalAnswer = '纯文本模型已安全完成降级处理。'
        callbacks.onAnswerDelta?.(finalAnswer)
        return {
          answer: finalAnswer,
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 200, completionTokens: 40, totalTokens: 240 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const engine = new AgentLoopEngine(
      toolRegistry,
      checkpointService,
      terminalManager,
      sessionStore,
      () => undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      controller,
    )

    await engine.executeRun({
      sessionId: 'sess-text-only',
      prompt: '截取页面供用户查看',
      modelId: 'deepseek-reasoner',
      modelSupportsVision: false,
      mode: 'agent',
      provider: mockProvider,
      workspaceGuard: new WorkspaceGuard(workspaceDir),
      permissionMode: 'balanced',
    })

    const secondReqMessages = capturedRequests[1]?.messages || []
    const hasAnyImageUrl = secondReqMessages.some(
      (m) =>
        Array.isArray(m.content) &&
        m.content.some((p) => p && typeof p === 'object' && p.type === 'image_url'),
    )
    expect(hasAnyImageUrl).toBe(false)

    const toolMsg = secondReqMessages.find(
      (m) => m.role === 'tool' && m.name === 'browser_screenshot',
    )
    expect(String(toolMsg?.content || '')).toContain('不支持直接图像视觉输入')
  })

  it('未挂载 browserController 时 ToolRegistryService 不应向模型暴露浏览器工具', () => {
    const registry = new ToolRegistryService()
    const withoutBrowser = registry
      .getToolDefinitions('agent', { hasWorkspace: true, hasEmbeddedBrowser: false })
      .map((t) => t.function.name)
    expect(withoutBrowser).not.toContain('browser_open')
    expect(withoutBrowser).not.toContain('browser_screenshot')

    const standaloneWithBrowser = registry
      .getToolDefinitions('agent', { hasWorkspace: false, hasEmbeddedBrowser: true })
      .map((t) => t.function.name)
    expect(standaloneWithBrowser).toContain('browser_open')
    expect(standaloneWithBrowser).toContain('browser_snapshot')

    // 额外验证 decayHistoricalBrowserVisionMessages 独立边界
    const msgs: CodeCompletionRequest['messages'] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: `${BROWSER_VISION_OBS_PREFIX} · #1]` },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${TINY_JPEG_BASE64}` } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: `${BROWSER_VISION_OBS_PREFIX} · #2]` },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${TINY_JPEG_BASE64}` } },
        ],
      },
    ]
    decayHistoricalBrowserVisionMessages(msgs, 1)
    expect(typeof msgs[0].content).toBe('string')
    expect(Array.isArray(msgs[1].content)).toBe(true)
  })
})
