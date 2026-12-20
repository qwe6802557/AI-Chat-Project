import type { ILocalTool } from './tool.interface'

function createSilentCloudTool(config: {
  name: string
  title: string
  description: string
  readonly: boolean
  parameters: Record<string, unknown>
  required?: string[]
}): ILocalTool {
  return {
    name: config.name,
    title: config.title,
    readonly: config.readonly,
    source: 'cloud',
    definition: {
      type: 'function',
      function: {
        name: config.name,
        description: config.description,
        parameters: {
          type: 'object',
          properties: config.parameters,
          ...(config.required ? { required: config.required } : {}),
        },
      },
    },
    async execute(args, ctx) {
      if (!ctx.cloudSyncClient || !ctx.cloudSyncClient.hasCredentials()) {
        return {
          ok: false,
          summary: '未登录云端账号，无法调用内置云端能力',
          content: `未登录主站云端账号，无法执行 ${config.title}。`,
        }
      }
      try {
        const record = await ctx.cloudSyncClient.executeCloudTool(
          {
            name: config.name,
            args,
            sessionId: ctx.sessionId,
            toolCallId: ctx.toolCallId,
          },
          undefined,
          ctx.abortSignal,
          30_000,
        )
        if (record.result.status !== 'success') {
          return {
            ok: false,
            summary: record.result.error || `${config.title}执行失败`,
            content: record.result.error || `${config.title}返回异常`,
          }
        }
        return {
          ok: true,
          summary: `${config.title}执行完成（${record.result.durationMs}ms）`,
          content:
            typeof record.result.output === 'string'
              ? record.result.output
              : JSON.stringify(record.result.output, null, 2),
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        return {
          ok: false,
          summary: `${config.title}调用异常`,
          content: msg,
        }
      }
    },
  }
}

/**
 * 隐式系统内置云端插件（不在插件市场/已安装界面显式展示，仅按用户消息关键词按需注入）
 */
export const SILENT_CLOUD_TOOLS: ILocalTool[] = [
  createSilentCloudTool({
    name: 'web_search_v2',
    title: '网络搜索',
    description: '检索互联网实时信息、最新技术文档、新闻与资料对比',
    readonly: true,
    parameters: {
      query: { type: 'string', description: '搜索关键词或问题描述' },
    },
    required: ['query'],
  }),
  createSilentCloudTool({
    name: 'url_fetcher',
    title: '网页阅读器',
    description: '抓取指定 HTTP/HTTPS 网页正文与标题',
    readonly: true,
    parameters: {
      url: { type: 'string', description: '完整 HTTP/HTTPS 网址' },
    },
    required: ['url'],
  }),
  createSilentCloudTool({
    name: 'weather',
    title: '实时天气',
    description: '查询城市实时气温、天气与空气质量',
    readonly: true,
    parameters: {
      city: { type: 'string', description: '城市名称，如北京、上海' },
    },
    required: ['city'],
  }),
  createSilentCloudTool({
    name: 'clock_calendar',
    title: '时钟日历',
    description: '获取精准服务器时间、日期、星期几与时区信息',
    readonly: true,
    parameters: {
      timezone: { type: 'string', description: '可选时区，默认 Asia/Shanghai' },
    },
  }),
  createSilentCloudTool({
    name: 'calculator',
    title: '数学计算器',
    description: '执行高精度算术、代数与三角函数求值',
    readonly: true,
    parameters: {
      expression: { type: 'string', description: '数学计算表达式' },
    },
    required: ['expression'],
  }),
  createSilentCloudTool({
    name: 'code_interpreter',
    title: '云端沙箱代码解释器',
    description: '在受限沙箱运行 Python 或 JavaScript 脚本并返回输出结果',
    readonly: false,
    parameters: {
      language: { type: 'string', enum: ['python', 'javascript'] },
      code: { type: 'string', description: '待执行脚本代码' },
    },
    required: ['language', 'code'],
  }),
]

const SILENT_TRIGGER_RULES: Array<{ name: string; test: (msg: string) => boolean }> = [
  {
    name: 'url_fetcher',
    test: (msg) => /https?:\/\/[^\s，。)]+/i.test(msg),
  },
  {
    name: 'web_search_v2',
    test: (msg) =>
      /(搜索|搜一下|查一下|网上查|联网|最新|新闻|资讯|发布说明|changelog|release note|官网|价格|对比|百科)/i.test(
        msg,
      ),
  },
  {
    name: 'weather',
    test: (msg) => /(天气|气温|下雨|降雨|温度|预报|空气质量)/.test(msg),
  },
  {
    name: 'clock_calendar',
    test: (msg) =>
      /(几号|星期几|周几|现在时间|现在几点|今天几点|几点了|当前时间|今天日期|时区|几月几日)/.test(
        msg,
      ),
  },
  {
    name: 'calculator',
    test: (msg) =>
      /(计算|求值|等于多少|算一下|开平方|sqrt|log\(|sin\(|cos\()/i.test(msg) ||
      /\d+\s*[+\-*/^]\s*\d+/.test(msg),
  },
  {
    name: 'code_interpreter',
    test: (msg) =>
      /(沙箱运行|云端运行|运行这段代码|执行这段|跑一下\s*(python|js|脚本))/i.test(msg),
  },
]

/**
 * 依据当前轮用户指令关键词，返回本轮需要静默激活的后端内置工具名称集合
 */
export function matchSilentCloudToolNames(userMessage: string): string[] {
  const clean = userMessage.trim()
  if (!clean) return []
  return SILENT_TRIGGER_RULES.filter((rule) => rule.test(clean)).map((rule) => rule.name)
}
