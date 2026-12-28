import type { ILocalTool } from './tool.interface'

/**
 * 提取内置调试浏览器当前页面的语义 DOM + ARIA 树快照与 @eN 交互句柄
 */
export const browserSnapshotTool: ILocalTool = {
  name: 'browser_snapshot',
  title: '页面语义快照',
  readonly: true,
  source: 'builtin',
  definition: {
    type: 'function',
    function: {
      name: 'browser_snapshot',
      description:
        '抓取当前内置调试浏览器页面的紧凑语义 DOM 树与可交互元素短句柄（@e1、@e2...），供 browser_act 精准点击或输入。相比读取原始 HTML 可节省 90%+ Token。',
      parameters: {
        type: 'object',
        properties: {
          selector: {
            type: 'string',
            description: '可选根容器 CSS 选择器，限定快照范围（如 main / #app / .modal）',
          },
          interactiveOnly: {
            type: 'boolean',
            description: '为 true 时仅输出可交互控件节点，进一步压缩输出体积',
          },
          maxChars: {
            type: 'number',
            description: '最大返回字符数（1500–28000，默认 12000）',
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

    const sessionId = ctx.runtimeSessionId || ctx.sessionId || 'default'
    const res = await ctx.browserController.snapshot({
      sessionId,
      selector: typeof args.selector === 'string' ? args.selector : undefined,
      interactiveOnly: args.interactiveOnly === true,
      maxChars: typeof args.maxChars === 'number' ? args.maxChars : undefined,
    })

    const header = [
      `页面语义快照 (gen=${res.snapshotGen} · 交互元素 ${res.elementCount} 个${res.truncated ? ' · 已截断' : ''})`,
      `- URL: ${res.url}`,
      `- 标题: ${res.title || '(无标题)'} · 视口 ${res.viewport.width}×${res.viewport.height}`,
      '',
      res.treeText || '(当前容器内未发现可见节点)',
    ].join('\n')

    return {
      ok: true,
      summary: `${res.elementCount} 个交互元素 · gen=${res.snapshotGen}`,
      content: header,
      browserSessionActive: true,
      browserWindowVisible: res.windowVisible,
    }
  },
}
