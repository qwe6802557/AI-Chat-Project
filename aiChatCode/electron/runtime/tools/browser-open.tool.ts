import { parseAllowedBrowserUrl } from '../browser/browser-bridge.types'
import type { ILocalTool } from './tool.interface'

/**
 * 打开、刷新、回退或关闭内置受控 Chromium 调试页面
 */
export const browserOpenTool: ILocalTool = {
  name: 'browser_open',
  title: '内置浏览器导航',
  readonly: false,
  source: 'builtin',
  definition: {
    type: 'function',
    function: {
      name: 'browser_open',
      description:
        '打开或控制内置 Chromium 调试浏览器（零外部依赖，支持本地 dev server 验收与前端排障）。默认静默后台运行不抢占焦点；仅允许 http:// 与 https:// 地址。',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['goto', 'reload', 'back', 'close'],
            description: '导航动作，默认 goto；close 用于关闭当前会话调试窗口',
          },
          url: {
            type: 'string',
            description: '目标页面地址（action=goto 时必填，仅允许 http:// 或 https://）',
          },
          viewportWidth: {
            type: 'number',
            description: '可选视口宽度（320–2560，默认 1280；移动端验收可设 390）',
          },
          viewportHeight: {
            type: 'number',
            description: '可选视口高度（240–1600，默认 800；移动端验收可设 844）',
          },
          waitUntil: {
            type: 'string',
            enum: ['domcontentloaded', 'load', 'networkidle'],
            description: '页面就绪等待条件，默认 load',
          },
          timeoutMs: {
            type: 'number',
            description: '加载超时上限（毫秒，2000–45000，默认 20000）',
          },
          showWindow: {
            type: 'boolean',
            description: '是否展示受控浏览器窗口（默认 false 静默运行）',
          },
          clearStorage: {
            type: 'boolean',
            description: '导航前是否清空隔离分区的 Cookie 与 LocalStorage',
          },
        },
      },
    },
  },
  async execute(args, ctx) {
    if (!ctx.browserController) {
      return {
        ok: false,
        summary: '当前环境未挂载内置浏览器引擎',
        content: '内置 Chromium 调试浏览器仅在 ERJ Code 桌面端运行时可用。',
      }
    }

    const rawAction = typeof args.action === 'string' ? args.action.trim() : 'goto'
    const action = (
      rawAction === 'reload' || rawAction === 'back' || rawAction === 'close'
        ? rawAction
        : 'goto'
    ) as 'goto' | 'reload' | 'back' | 'close'
    const url = typeof args.url === 'string' ? args.url.trim() : ''

    if (action === 'goto' && !parseAllowedBrowserUrl(url)) {
      return {
        ok: false,
        summary: '目标 URL 非法或协议被禁止',
        content: 'browser_open(action="goto") 需要合法的 http:// 或 https:// 地址。',
      }
    }

    const sessionId = ctx.runtimeSessionId || ctx.sessionId || 'default'
    const res = await ctx.browserController.open({
      sessionId,
      action,
      url: url || undefined,
      viewport:
        typeof args.viewportWidth === 'number' || typeof args.viewportHeight === 'number'
          ? {
              width: typeof args.viewportWidth === 'number' ? args.viewportWidth : undefined,
              height: typeof args.viewportHeight === 'number' ? args.viewportHeight : undefined,
            }
          : undefined,
      waitUntil:
        args.waitUntil === 'domcontentloaded' || args.waitUntil === 'networkidle'
          ? args.waitUntil
          : 'load',
      timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
      showWindow: typeof args.showWindow === 'boolean' ? args.showWindow : undefined,
      clearStorage: args.clearStorage === true,
    })

    if (res.closed) {
      return {
        ok: true,
        summary: '已关闭调试浏览器窗口',
        content: res.message || '已关闭当前会话的内置调试浏览器窗口。',
        browserSessionActive: false,
        browserWindowVisible: false,
      }
    }

    const errTotal = res.errorDigest.consoleErrorCount + res.errorDigest.networkErrorCount
    const lines = [
      `页面已就绪 (${res.loadDurationMs}ms)`,
      `- URL: ${res.url}`,
      `- 标题: ${res.title || '(无标题)'}`,
      `- 视口: ${res.viewport.width}×${res.viewport.height}${res.statusCode ? ` · HTTP ${res.statusCode}` : ''}`,
      `- 加载期报错摘要: Console 报错 ${res.errorDigest.consoleErrorCount} 条 · 异常网络请求 ${res.errorDigest.networkErrorCount} 条`,
    ]
    if (res.errorDigest.recentErrors.length > 0) {
      lines.push('', '近期报错明细:')
      for (const errLine of res.errorDigest.recentErrors) {
        lines.push(`  - ${errLine}`)
      }
    }

    return {
      ok: true,
      summary:
        errTotal > 0
          ? `${res.title || res.url} (捕获 ${errTotal} 条报错)`
          : `${res.title || res.url} (${res.loadDurationMs}ms)`,
      content: lines.join('\n'),
      browserSessionActive: true,
      browserWindowVisible: res.windowVisible,
    }
  },
}
