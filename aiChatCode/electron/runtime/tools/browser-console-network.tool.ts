import type { ILocalTool } from './tool.interface'

/**
 * 查看内置受控浏览器捕获的 Console 日志、未捕获异常与 Network 请求详情
 */
export const browserConsoleNetworkTool: ILocalTool = {
  name: 'browser_console_network',
  title: '控制台与网络日志',
  readonly: true,
  source: 'builtin',
  definition: {
    type: 'function',
    function: {
      name: 'browser_console_network',
      description:
        '检查内置调试浏览器实时捕获的控制台日志、未捕获异常（pageerror）与网络请求状态（支持只看报错、按 URL 过滤，以及传入 requestId 钻取单个接口的脱敏请求头与响应体）。',
      parameters: {
        type: 'object',
        properties: {
          scope: {
            type: 'string',
            enum: ['all', 'console', 'network'],
            description: '查看范围，默认 all',
          },
          onlyErrors: {
            type: 'boolean',
            description: '为 true 时仅返回 error/warn/exception 控制台日志及 HTTP >= 400 或失败请求',
          },
          urlFilter: {
            type: 'string',
            description: '可选 URL 子串过滤（如 "/api/"）',
          },
          requestId: {
            type: 'string',
            description: '可选单条网络请求 ID，用于钻取该请求的脱敏头信息与响应正文',
          },
          limit: {
            type: 'number',
            description: '每类最多返回条数（1–100，默认 40）',
          },
          clear: {
            type: 'boolean',
            description: '读取后是否清空对应日志缓冲区',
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
    const scope =
      args.scope === 'console' || args.scope === 'network' ? args.scope : 'all'
    const res = await ctx.browserController.inspectConsoleNetwork({
      sessionId,
      scope,
      onlyErrors: args.onlyErrors === true,
      urlFilter: typeof args.urlFilter === 'string' ? args.urlFilter : undefined,
      requestId: typeof args.requestId === 'string' ? args.requestId : undefined,
      limit: typeof args.limit === 'number' ? args.limit : undefined,
      clear: args.clear === true,
    })

    const sections: string[] = [
      `调试日志快照 · ${res.url} (总计 Console ${res.totalConsoleCount} 条 · Network ${res.totalNetworkCount} 条)`,
    ]

    if (scope === 'all' || scope === 'console') {
      sections.push(`\n### Console & Exceptions (${res.consoleEntries.length} 条)`)
      if (res.consoleEntries.length === 0) {
        sections.push('(无匹配日志)')
      } else {
        for (const c of res.consoleEntries) {
          const loc = c.sourceUrl
            ? ` (${c.sourceUrl}${c.lineNumber ? `:${c.lineNumber}` : ''})`
            : ''
          sections.push(`- [${c.level}] ${c.text}${loc}`)
        }
      }
    }

    if (scope === 'all' || scope === 'network') {
      sections.push(`\n### Network Requests (${res.networkEntries.length} 条)`)
      if (res.networkEntries.length === 0) {
        sections.push('(无匹配请求)')
      } else {
        for (const n of res.networkEntries) {
          const statusLabel = n.failed
            ? `FAILED(${n.errorText || 'error'})`
            : n.status !== undefined
              ? `${n.status}${n.statusText ? ` ${n.statusText}` : ''}`
              : 'PENDING'
          const dur = n.durationMs !== undefined ? ` · ${n.durationMs}ms` : ''
          sections.push(`- [${n.requestId}] ${n.method} ${statusLabel} ${n.url}${dur}`)
        }
      }
    }

    if (res.requestDetail) {
      const d = res.requestDetail
      sections.push(
        `\n### Request Detail (${d.requestId})`,
        `- ${d.method} ${d.url}`,
        `- 状态: ${d.status ?? 'N/A'} ${d.statusText || d.errorText || ''} · MIME: ${d.mimeType || 'unknown'}`,
      )
      if (d.requestHeaders) {
        sections.push(`- Request Headers: ${JSON.stringify(d.requestHeaders)}`)
      }
      if (d.responseHeaders) {
        sections.push(`- Response Headers: ${JSON.stringify(d.responseHeaders)}`)
      }
      if (d.responseBody !== undefined) {
        sections.push(
          `- Response Body${d.bodyTruncated ? ' (已截断至 4000 字符)' : ''}:\n\`\`\`\n${d.responseBody}\n\`\`\``,
        )
      }
    }

    return {
      ok: true,
      summary: `Console ${res.consoleEntries.length} 条 · Network ${res.networkEntries.length} 条`,
      content: sections.join('\n'),
      browserSessionActive: true,
    }
  },
}
