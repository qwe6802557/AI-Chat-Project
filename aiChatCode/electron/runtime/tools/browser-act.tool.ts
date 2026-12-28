import type { BrowserActAction } from '../browser/browser-bridge.types'
import type { ILocalTool } from './tool.interface'

const VALID_ACTIONS = new Set<BrowserActAction>([
  'click',
  'fill',
  'type',
  'press',
  'select',
  'hover',
  'scroll',
  'wait',
])

/**
 * 在内置受控浏览器中执行真实 CDP 鼠键交互、表单填写、滚动与等待
 */
export const browserActTool: ILocalTool = {
  name: 'browser_act',
  title: '页面交互操作',
  readonly: false,
  source: 'builtin',
  definition: {
    type: 'function',
    function: {
      name: 'browser_act',
      description:
        '对内置调试浏览器中的页面元素执行点击、表单填写、键入、按键、下拉选择、悬停、滚动或等待。优先使用 browser_snapshot 返回的 @eN 句柄定位，操作后会自动回报新产生的 Console/Network 报错增量。',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['click', 'fill', 'type', 'press', 'select', 'hover', 'scroll', 'wait'],
            description: '交互动作类型',
          },
          ref: {
            type: 'string',
            description: '来自 browser_snapshot 的元素短句柄（如 "@e12"）',
          },
          selector: {
            type: 'string',
            description: '备用 CSS 选择器（无 ref 时使用，或用于 wait 等待选择器出现）',
          },
          text: {
            type: 'string',
            description: 'fill/type 填入的文本、select 目标选项文案/值，或 wait 等待出现的页面文案',
          },
          key: {
            type: 'string',
            description: 'press 按键名或组合键（如 "Enter"、"Escape"、"Tab"、"Control+a"）',
          },
          deltaY: {
            type: 'number',
            description: 'scroll 纵向滚动像素偏移（正数向下、负数向上，默认 520）',
          },
          scrollTo: {
            type: 'string',
            enum: ['top', 'bottom'],
            description: 'scroll 快捷滚动至顶部或底部',
          },
          waitMs: {
            type: 'number',
            description: 'wait 等待时长或超时上限（毫秒，50–15000）',
          },
          clearFirst: {
            type: 'boolean',
            description: 'fill 时是否先清空原值（默认 true）',
          },
        },
        required: ['action'],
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

    const rawAction = typeof args.action === 'string' ? args.action.trim() : ''
    if (!VALID_ACTIONS.has(rawAction as BrowserActAction)) {
      return {
        ok: false,
        summary: `不支持的交互动作: ${rawAction}`,
        content: 'action 必须为 click / fill / type / press / select / hover / scroll / wait 之一。',
      }
    }

    const sessionId = ctx.runtimeSessionId || ctx.sessionId || 'default'
    const res = await ctx.browserController.act({
      sessionId,
      action: rawAction as BrowserActAction,
      ref: typeof args.ref === 'string' ? args.ref : undefined,
      selector: typeof args.selector === 'string' ? args.selector : undefined,
      text: typeof args.text === 'string' ? args.text : undefined,
      key: typeof args.key === 'string' ? args.key : undefined,
      deltaY: typeof args.deltaY === 'number' ? args.deltaY : undefined,
      scrollTo:
        args.scrollTo === 'top' || args.scrollTo === 'bottom' ? args.scrollTo : undefined,
      waitMs: typeof args.waitMs === 'number' ? args.waitMs : undefined,
      clearFirst: typeof args.clearFirst === 'boolean' ? args.clearFirst : undefined,
    })

    const errTotal = res.errorDigest.consoleErrorCount + res.errorDigest.networkErrorCount
    const lines = [
      res.summary,
      `- 当前 URL: ${res.url}${res.navigated ? ' (已发生跳转)' : ''}`,
      `- 标题: ${res.title || '(无标题)'}`,
      `- 交互后新增报错: Console ${res.errorDigest.consoleErrorCount} 条 · Network ${res.errorDigest.networkErrorCount} 条`,
    ]
    if (res.errorDigest.recentErrors.length > 0) {
      lines.push('', '新增报错明细:')
      for (const errLine of res.errorDigest.recentErrors) {
        lines.push(`  - ${errLine}`)
      }
    }

    return {
      ok: true,
      summary: errTotal > 0 ? `${res.summary} · 新增 ${errTotal} 条报错` : res.summary,
      content: lines.join('\n'),
      browserSessionActive: true,
      browserWindowVisible: res.windowVisible,
    }
  },
}
