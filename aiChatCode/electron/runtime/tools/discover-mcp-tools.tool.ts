import type { ILocalTool } from './tool.interface'

/**
 * MCP 工具按需延迟发现元工具：当已挂载外部 MCP 工具总数超过阈值时，
 * 避免全量 JSON Schema 撑爆上下文窗口，由模型按关键词或服务名按需激活目标工具完整定义
 */
export const discoverMcpToolsTool: ILocalTool = {
  name: 'discover_mcp_tools',
  title: '发现并激活 MCP 工具',
  readonly: true,
  definition: {
    type: 'function',
    function: {
      name: 'discover_mcp_tools',
      description:
        '当外部 MCP 工具数量较多进入按需延迟加载模式时，按关键词、服务名或精确工具名检索并激活对应 MCP 工具的完整参数 Schema，激活后在下一步可直接调用。',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: '检索关键词（匹配工具名、服务名或描述，忽略大小写）',
          },
          serverName: {
            type: 'string',
            description: '可选：限定目标 MCP 服务名称',
          },
          toolNames: {
            type: 'array',
            items: { type: 'string' },
            description: '可选：直接按精确工具名列表激活（支持完整 mcp__ 前缀名或原始工具名）',
          },
          limit: {
            type: 'number',
            description: '单次最多激活的工具数量（默认 8，上限 15）',
          },
        },
      },
    },
  },
  async execute(args, ctx) {
    if (!ctx.mcpDiscoveryService) {
      return {
        ok: false,
        summary: 'MCP 延迟发现服务未就绪',
        content: '当前运行上下文未挂载 MCP 工具延迟发现服务。',
      }
    }
    const query = typeof args.query === 'string' ? args.query.trim() : undefined
    const serverName = typeof args.serverName === 'string' ? args.serverName.trim() : undefined
    const toolNames = Array.isArray(args.toolNames)
      ? args.toolNames.map((v) => String(v ?? '').trim()).filter(Boolean)
      : undefined
    const rawLimit = typeof args.limit === 'number' ? Math.trunc(args.limit) : 8
    const limit = Math.max(1, Math.min(15, rawLimit || 8))

    return ctx.mcpDiscoveryService.discover({
      query,
      serverName,
      toolNames,
      limit,
    })
  },
}
