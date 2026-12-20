import { describe, expect, it, vi } from 'vitest'
import { PermissionPolicyEngine } from '../security/permission-policy'
import { matchSilentCloudToolNames } from '../tools/silent-cloud-tools'
import { ToolRegistryService } from '../tools/tool-registry.service'
import type { CloudSyncClient } from '../cloud/cloud-sync.client'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { TerminalManagerService } from '../terminal/terminal-manager.service'

describe('generate_presentation 与隐式内置云端工具', () => {
  it('按登录态与插件开关双门控 generate_presentation 工具注入', () => {
    const registry = new ToolRegistryService()

    const noAuth = registry.getToolDefinitions('agent', {
      hasCloudAuth: false,
      enabledPluginIds: ['erj-ppt'],
    })
    expect(noAuth.some((t) => t.function.name === 'generate_presentation')).toBe(false)

    const disabled = registry.getToolDefinitions('agent', {
      hasCloudAuth: true,
      enabledPluginIds: [],
    })
    expect(disabled.some((t) => t.function.name === 'generate_presentation')).toBe(false)

    const enabled = registry.getToolDefinitions('agent', {
      hasCloudAuth: true,
      enabledPluginIds: ['erj-ppt'],
    })
    expect(enabled.some((t) => t.function.name === 'generate_presentation')).toBe(true)

    const planMode = registry.getToolDefinitions('plan', {
      hasCloudAuth: true,
      enabledPluginIds: ['erj-ppt'],
    })
    expect(planMode.some((t) => t.function.name === 'generate_presentation')).toBe(false)
  })

  it('按用户消息关键词静默激活内置云端工具，未命中不污染工具列表', () => {
    const registry = new ToolRegistryService()

    expect(matchSilentCloudToolNames('重构 src/App.vue 布局')).toEqual([])
    expect(matchSilentCloudToolNames('帮我查一下今天上海天气和现在几点')).toEqual(
      expect.arrayContaining(['weather', 'clock_calendar']),
    )
    expect(matchSilentCloudToolNames('阅读 https://vuejs.org 官网并计算 128*45')).toEqual(
      expect.arrayContaining(['url_fetcher', 'web_search_v2', 'calculator']),
    )

    const silentNone = registry.getToolDefinitions('ask', {
      hasCloudAuth: true,
      activeSilentToolNames: [],
    })
    expect(silentNone.some((t) => t.function.name === 'weather')).toBe(false)

    const silentHit = registry.getToolDefinitions('ask', {
      hasCloudAuth: true,
      activeSilentToolNames: ['weather', 'clock_calendar'],
    })
    expect(silentHit.some((t) => t.function.name === 'weather')).toBe(true)
    expect(silentHit.some((t) => t.function.name === 'clock_calendar')).toBe(true)
  })

  it('执行 generate_presentation 时透传 pptStyle 并回调 onPresentationGenerated', async () => {
    const registry = new ToolRegistryService()
    const tool = registry.getTool('generate_presentation')!
    const executeCloudTool = vi.fn().mockResolvedValue({
      id: 'exec-1',
      name: 'generate_presentation',
      title: 'PPT 生成引擎',
      result: {
        status: 'success',
        durationMs: 120,
        output: {
          presentation: {
            presentationId: 'ppt_new_001',
            artifactId: 'ppt_new_001',
            version: 1,
            title: '架构评审',
            theme: 'editorial_cobalt',
            slideCount: 6,
            sizeBytes: 2048,
            fileName: '架构评审.pptx',
            downloadUrl: '/files/generated/ppt_new_001/download',
            previewUrl: '/files/generated/ppt_new_001/preview',
            createdAt: '2026-12-21T00:00:00.000Z',
          },
        },
      },
    })
    const onGenerated = vi.fn()

    const res = await tool.execute(
      { mode: 'create', spec: { title: '架构评审', slides: [] } },
      {
        turnId: 't1',
        sessionId: 'sess-1',
        toolCallId: 'call-1',
        pptStyle: { theme: 'obsidian_slate', visualMode: 'editorial' },
        checkpointService: {} as CheckpointService,
        terminalManager: {} as TerminalManagerService,
        cloudSyncClient: {
          hasCredentials: () => true,
          executeCloudTool,
        } as unknown as CloudSyncClient,
        abortSignal: new AbortController().signal,
        onPresentationGenerated: onGenerated,
      },
    )

    expect(res.ok).toBe(true)
    expect(executeCloudTool).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'generate_presentation',
        pptStyle: { theme: 'obsidian_slate', visualMode: 'editorial' },
      }),
      undefined,
      expect.any(AbortSignal),
      90_000,
    )
    expect(onGenerated).toHaveBeenCalledTimes(1)
  })

  it('权限策略自动放行只读静默工具，并对 PPT 生成与沙箱代码做清晰审批提示', () => {
    const policy = new PermissionPolicyEngine()
    expect(policy.evaluate('web_search_v2', { query: 'vue' }).decision).toBe('auto')
    expect(policy.evaluate('weather', { city: '北京' }).decision).toBe('auto')
    expect(policy.evaluate('calculator', { expression: '1+2' }).decision).toBe('auto')

    const pptAsk = policy.evaluate('generate_presentation', {}, { permissionMode: 'balanced' })
    expect(pptAsk.decision).toBe('ask')
    expect(pptAsk.reason).toContain('30 积分')

    expect(
      policy.evaluate('generate_presentation', {}, { permissionMode: 'turbo' }).decision,
    ).toBe('auto')
    expect(
      policy.evaluate('code_interpreter', {}, { permissionMode: 'balanced' }).decision,
    ).toBe('ask')
  })
})
