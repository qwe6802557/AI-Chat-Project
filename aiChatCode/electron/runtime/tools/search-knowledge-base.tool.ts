import type { CloudRagCitationItem } from '../../ipc/protocol'
import type { ILocalTool } from './tool.interface'

/**
 * 云端知识库混合检索工具（Agent / Plan / Ask 全模式只读可用）
 */
export const searchKnowledgeBaseTool: ILocalTool = {
  name: 'search_knowledge_base',
  title: '检索云端 RAG 知识库',
  readonly: true,
  source: 'cloud',
  definition: {
    type: 'function',
    function: {
      name: 'search_knowledge_base',
      description:
        '检索当前项目绑定的云端知识库（pgvector + pg_trgm + Rerank 混合检索）。若未绑定默认知识库且未指定 knowledgeBaseIds，将先返回可用知识库列表而非盲搜全库。',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: '检索关键词或语义问题描述',
          },
          knowledgeBaseIds: {
            type: 'array',
            items: { type: 'string' },
            description: '可选，显式限定检索的知识库 ID 列表（留空则优先使用当前项目已绑定的知识库）',
          },
          documentIds: {
            type: 'array',
            items: { type: 'string' },
            description: '可选，限定检索的文档 ID 列表',
          },
          limit: {
            type: 'number',
            description: '返回最大切片数（1~10，默认 5）',
          },
          mode: {
            type: 'string',
            enum: ['hybrid', 'dense', 'sparse'],
            description: '检索模式：hybrid（默认）/ dense / sparse',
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
        summary: '未登录云端账号，无法检索知识库',
        content: '当前未登录主站云端账号，请先在左下角登录账号后再使用云端知识库检索。',
      }
    }

    const query = typeof args.query === 'string' ? args.query.trim() : ''
    if (!query) {
      return {
        ok: false,
        summary: '缺少检索查询词 query',
        content: '调用 search_knowledge_base 时必须传入非空 query 参数',
      }
    }

    const explicitKbIds = Array.isArray(args.knowledgeBaseIds)
      ? args.knowledgeBaseIds.map((id) => String(id).trim()).filter(Boolean)
      : []
    const explicitDocIds = Array.isArray(args.documentIds)
      ? args.documentIds.map((id) => String(id).trim()).filter(Boolean)
      : []

    const boundOrMentionKbIds = Array.from(
      new Set([...(ctx.explicitMentionKbIds || []), ...(ctx.boundKnowledgeBaseIds || [])]),
    )
    const effectiveKbIds = explicitKbIds.length > 0 ? explicitKbIds : boundOrMentionKbIds
    const effectiveDocIds =
      explicitDocIds.length > 0 ? explicitDocIds : ctx.explicitMentionDocIds || []

    try {
      const kbList = await ctx.cloudSyncClient.listKnowledgeBases(undefined, ctx.abortSignal)
      const kbNameMap = new Map(kbList.map((kb) => [kb.id, kb.name]))

      // 严格遵循设计约束：项目未绑定库且未显式指定库/文档时，先返回可用清单不盲搜全库
      if (effectiveKbIds.length === 0 && effectiveDocIds.length === 0) {
        if (kbList.length === 0) {
          return {
            ok: true,
            summary: '当前账号暂无云端知识库',
            content: '当前云端账号尚未创建任何知识库，请先前往主站创建并解析文档。',
          }
        }
        const catalogText = kbList
          .map(
            (kb) =>
              `- ${kb.name} (id: ${kb.id}, 文档: ${kb.documentCount ?? 0}, 切片: ${kb.chunkCount ?? 0})${kb.description ? ` — ${kb.description}` : ''}`,
          )
          .join('\n')
        return {
          ok: true,
          summary: `未绑定默认库，已返回 ${kbList.length} 个可用知识库清单`,
          content:
            `当前项目尚未绑定默认知识库，未自动跨全库检索。\n` +
            `可用知识库列表：\n${catalogText}\n\n` +
            `若需检索其中指定库，可传入 knowledgeBaseIds 再次调用 search_knowledge_base，或提示用户在工作台「云端协同 -> 知识库挂载」中绑定。`,
        }
      }

      const rawLimit = typeof args.limit === 'number' ? args.limit : 5
      const limit = Math.max(1, Math.min(10, Math.floor(rawLimit)))
      const mode =
        args.mode === 'dense' || args.mode === 'sparse' ? args.mode : 'hybrid'

      const hits = await ctx.cloudSyncClient.searchKnowledgeBases(
        {
          query,
          knowledgeBaseIds: effectiveKbIds,
          documentIds: effectiveDocIds,
          limit,
          mode,
          enableRerank: true,
        },
        undefined,
        ctx.abortSignal,
      )

      if (hits.length === 0) {
        return {
          ok: true,
          summary: `未命中匹配切片 (${query})`,
          content: `在指定知识库中检索 "${query}" 未返回高相关切片，可尝试更换关键词或改用 sparse/dense 模式。`,
          cloudCitations: [],
        }
      }

      const citations: CloudRagCitationItem[] = hits.map((hit) => ({
        chunkId: hit.chunkId,
        documentId: hit.documentId,
        documentTitle: hit.documentTitle || '未命名文档',
        knowledgeBaseId: hit.knowledgeBaseId,
        knowledgeBaseName:
          hit.knowledgeBaseName || kbNameMap.get(hit.knowledgeBaseId) || '云端知识库',
        chunkIndex: hit.chunkIndex,
        content: hit.content,
        score: Number(hit.score ?? 0),
        hitSource: hit.hitSource || mode,
        highlights: hit.highlights,
        pageNumber: hit.pageNumber ?? null,
      }))

      const formatted = citations
        .map(
          (c, idx) =>
            `### 命中 #${idx + 1} · ${c.knowledgeBaseName} / ${c.documentTitle} (切片 #${c.chunkIndex}, chunkId: ${c.chunkId}, 相关度: ${c.score.toFixed(3)})\n${c.content}`,
        )
        .join('\n\n')

      return {
        ok: true,
        summary: `命中 ${citations.length} 条云端切片`,
        content: `已命中 ${citations.length} 条高相关切片（如需展开完整上下文请调用 read_knowledge_chunk_context）：\n\n${formatted}`,
        cloudCitations: citations,
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        summary: `知识库检索失败: ${msg}`,
        content: `云端知识库检索异常：${msg}`,
      }
    }
  },
}
