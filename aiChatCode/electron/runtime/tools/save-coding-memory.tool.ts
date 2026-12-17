import type { SharedMemoryCategory } from '@erj/shared'
import { sanitizeMemoryDigestText } from '../cloud/coding-memory.sanitizer'
import type { ILocalTool } from './tool.interface'

const VALID_CATEGORIES = new Set<SharedMemoryCategory>([
  'decision',
  'fact',
  'preference',
  'todo',
])

/**
 * 显式沉淀高价值工程决策与规范至云端项目记忆（写前强制脱敏）
 */
export const saveCodingMemoryTool: ILocalTool = {
  name: 'save_coding_memory',
  title: '沉淀云端工程记忆',
  readonly: false,
  source: 'cloud',
  definition: {
    type: 'function',
    function: {
      name: 'save_coding_memory',
      description:
        '将当前已达成的高价值技术决策、项目约定、排障根因或用户明确编码偏好沉淀到云端长期记忆库。严禁写入大段源码或密钥。',
      parameters: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            enum: ['decision', 'fact', 'preference', 'todo'],
            description: '记忆分类：decision / fact / preference / todo',
          },
          content: {
            type: 'string',
            description: '简洁完整的一句话工程结论（10~300 字，不含密钥或大段源码）',
          },
          globalScope: {
            type: 'boolean',
            description: '可选，true 表示写入跨项目通用工程记忆；false（默认）绑定当前项目作用域',
          },
        },
        required: ['category', 'content'],
      },
    },
  },
  async execute(args, ctx) {
    if (!ctx.cloudSyncClient || !ctx.cloudSyncClient.hasCredentials()) {
      return {
        ok: false,
        summary: '未登录云端账号，无法保存记忆',
        content: '当前未登录主站云端账号，无法将记忆同步至云端。',
      }
    }

    const rawCategory = typeof args.category === 'string' ? args.category.trim() : 'decision'
    const category: SharedMemoryCategory = VALID_CATEGORIES.has(
      rawCategory as SharedMemoryCategory,
    )
      ? (rawCategory as SharedMemoryCategory)
      : 'decision'

    const rawContent = typeof args.content === 'string' ? args.content : ''
    const sanitized = sanitizeMemoryDigestText(rawContent).slice(0, 800)
    if (sanitized.length < 4) {
      return {
        ok: false,
        summary: '记忆内容过短或脱敏后为空',
        content: '请提供至少 4 个字符的有效工程结论内容（避免包含纯代码块或密钥）',
      }
    }

    const useGlobal = Boolean(args.globalScope)
    const workspaceKey =
      useGlobal || !ctx.workspaceKey || ctx.workspaceKey === 'standalone'
        ? null
        : ctx.workspaceKey

    try {
      const res = await ctx.cloudSyncClient.createDailyMemory(
        {
          category,
          content: sanitized,
          source: 'code',
          workspaceKey,
        },
        undefined,
        ctx.abortSignal,
      )
      const actionLabel = res.action === 'merged' ? '已语义合并更新' : '已新增沉淀'
      const scopeLabel = workspaceKey ? '当前项目' : '通用工程'
      return {
        ok: true,
        summary: `${actionLabel}（${scopeLabel} · ${category}）`,
        content: `${actionLabel}至云端记忆库 [${scopeLabel} · ${category}]：${res.item.content}`,
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        summary: `保存云端记忆失败: ${msg}`,
        content: `保存云端记忆失败：${msg}`,
      }
    }
  },
}
