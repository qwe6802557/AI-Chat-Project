import type { ILocalTool } from './tool.interface'

/**
 * 捕获内置调试浏览器页面或元素截图，落盘归档并在视觉模型下直接回流看图
 */
export const browserScreenshotTool: ILocalTool = {
  name: 'browser_screenshot',
  title: '页面视觉截屏',
  readonly: true,
  source: 'builtin',
  definition: {
    type: 'function',
    function: {
      name: 'browser_screenshot',
      description:
        '截取内置调试浏览器当前视口、整页或指定元素的渲染画面。支持视觉模型时将自动通过图像通道直喂模型核对排版与样式；同时落盘并在工具卡片渲染可点击预览缩略图。',
      parameters: {
        type: 'object',
        properties: {
          ref: {
            type: 'string',
            description: '可选元素句柄（如 "@e8"），仅截取该元素区域',
          },
          selector: {
            type: 'string',
            description: '可选 CSS 选择器，仅截取匹配元素区域',
          },
          fullPage: {
            type: 'boolean',
            description: '为 true 时截取超出视口的完整滚动页面（默认 false 仅截当前视口）',
          },
          format: {
            type: 'string',
            enum: ['jpeg', 'png'],
            description: '图像编码格式，默认 jpeg（体积更轻、速度更快）',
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
    const res = await ctx.browserController.screenshot({
      sessionId,
      ref: typeof args.ref === 'string' ? args.ref : undefined,
      selector: typeof args.selector === 'string' ? args.selector : undefined,
      fullPage: args.fullPage === true,
      format: args.format === 'png' ? 'png' : 'jpeg',
    })

    const ext = res.mimeType === 'image/png' ? 'png' : 'jpg'
    const fileName = `browser-shot-${Date.now()}.${ext}`
    const dataUrl = `data:${res.mimeType};base64,${res.dataBase64}`

    let persistedFileName = fileName
    if (ctx.saveBrowserScreenshot) {
      try {
        const saved = await ctx.saveBrowserScreenshot({
          name: fileName,
          mimeType: res.mimeType,
          dataBase64: res.dataBase64,
          width: res.width,
          height: res.height,
          url: res.url,
        })
        if (saved?.attachmentFileName) {
          persistedFileName = saved.attachmentFileName
        }
      } catch {
        // 落盘失败不影响当轮实时预览与视觉回传
      }
    }

    const sizeKb = Math.max(1, Math.round(res.sizeBytes / 1024))
    const canSeeVision = ctx.modelSupportsVision !== false
    const guidance = canSeeVision
      ? '截图已捕获并通过视觉通道回传，请直接查看紧随其后的图像观察消息以核对页面布局、样式渲染、文案与视觉状态。'
      : '截图已捕获并保存至工具步骤卡片供用户查看；由于当前所选模型不支持直接图像视觉输入，未向模型注入图像帧，请优先结合 browser_snapshot 与 browser_console_network 排查页面结构与报错。'

    return {
      ok: true,
      summary: `${res.width}×${res.height} · ${sizeKb} KB`,
      content: [
        `已完成页面截屏 (${res.width}×${res.height}, ${sizeKb} KB, ${res.mimeType})`,
        `- URL: ${res.url}`,
        `- 标题: ${res.title || '(无标题)'}`,
        `- ${guidance}`,
      ].join('\n'),
      browserSessionActive: true,
      browserWindowVisible: res.windowVisible,
      browserScreenshot: {
        attachmentFileName: persistedFileName,
        name: fileName,
        mimeType: res.mimeType,
        sizeBytes: res.sizeBytes,
        width: res.width,
        height: res.height,
        url: res.url,
        previewDataUrl: dataUrl,
      },
      ...(canSeeVision
        ? {
            visionImage: {
              dataUrl,
              mimeType: res.mimeType,
              width: res.width,
              height: res.height,
              url: res.url,
              title: res.title,
              name: fileName,
            },
          }
        : {}),
    }
  },
}
