import type { ILocalTool } from './tool.interface'

/**
 * 按需语义召回云端工程长期记忆工具
 */
export const recallCloudMemoryTool: ILocalTool = {
  name: 'recall_cloud_memory',
  title: '召回云端长期记忆',
  readonly: true,
  source: 'cloud',
  definition: {
    type: 'function',
    function: {
      name: 'recall_cloud_memory',
      description:
        '按关键词或语义问题召回用户在当前项目或全局沉淀的历史架构决策、排障经验与编码偏好。',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: '要回忆的上下文问题或关键词',
          },
          scope: {
            type: 'string',
            enum: ['workspace', 'all'],
            description: 'workspace（默认，仅当前仓库与通用工程记忆）/ all（含主站日常记忆）',
          },
          limit: {
            type: 'number',
            description: '最大返回条数（1~12，默认 6）',
          },
        },
        required: ['query'],
      },
    },
  },
  async execute(args, ctx) {
    if (!ctx.cloudSyncClient || !ctx.cloudSyncClient.hasCredentials()) {
      return {
        ok: false,
        summary: '未登录云端账号，无法召回记忆',
        content: '当前未登录主站云端账号，无法访问云端长期记忆服务。',
      }
    }

    const query = typeof args.query === 'string' ? args.query.trim() : ''
    if (!query) {
      return {
        ok: false,
        summary: '缺少查询关键词 query',
        content: '调用 recall_cloud_memory 时必须传入非空 query 参数',
      }
    }

    const rawLimit = typeof args.limit === 'number' ? args.limit : 6
    const limit = Math.max(1, Math.min(12, Math.floor(rawLimit)))
    const includeGlobalChatMemory =
      args.scope === 'all' ? true : Boolean(ctx.includeGlobalChatMemory)

    try {
      const res = await ctx.cloudSyncClient.recallCodeMemories(
        {
          query,
          workspaceKey: ctx.workspaceKey,
          includeCoreProfile: false,
          includeGlobalChatMemory,
          limit,
        },
        undefined,
        ctx.abortSignal,
      )

      if (!res.recalledMemories || res.recalledMemories.length === 0) {
        return {
          ok: true,
          summary: `未召回相关历史记忆 (${query})`,
          content: `未检索到与 "${query}" 高度相关的云端工程记忆。`,
        }
      }

      const lines = res.recalledMemories.map((m) => {
        const tag =
          m.source === 'chat' ? '主站记忆' : m.workspaceKey ? '当前项目' : '通用工程'
        const scoreStr = typeof m.score === 'number' ? ` · 相关度 ${m.score.toFixed(2)}` : ''
        return `- [${m.dateKey} · ${tag} · ${m.category}${scoreStr}] ${m.content}`
      })

      return {
        ok: true,
        summary: `召回 ${res.recalledMemories.length} 条云端记忆`,
        content: `已召回以下相关历史记忆：\n${lines.join('\n')}`,
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        summary: `召回云端记忆失败: ${msg}`,
        content: `召回云端记忆失败：${msg}`,
      }
    }
  },
}
