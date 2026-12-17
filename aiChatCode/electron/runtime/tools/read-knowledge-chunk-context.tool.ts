import type { CloudRagCitationItem } from '../../ipc/protocol'
import type { ILocalTool } from './tool.interface'

/**
 * 读取知识库命中切片前后邻接上下文窗口工具
 */
export const readKnowledgeChunkContextTool: ILocalTool = {
  name: 'read_knowledge_chunk_context',
  title: '读取知识库切片上下文',
  readonly: true,
  source: 'cloud',
  definition: {
    type: 'function',
    function: {
      name: 'read_knowledge_chunk_context',
      description: '读取指定知识库切片及其前后邻接切片的完整上下文窗口，用于确认完整设计或接口细节。',
      parameters: {
        type: 'object',
        properties: {
          chunkId: {
            type: 'string',
            description: 'search_knowledge_base 返回结果中的 chunkId',
          },
          window: {
            type: 'number',
            description: '前后邻接切片窗口数（1~4，默认 2）',
          },
        },
        required: ['chunkId'],
      },
    },
  },
  async execute(args, ctx) {
    if (!ctx.cloudSyncClient || !ctx.cloudSyncClient.hasCredentials()) {
      return {
        ok: false,
        summary: '未登录云端账号，无法读取切片上下文',
        content: '当前未登录主站云端账号，无法访问云端切片上下文接口。',
      }
    }

    const chunkId = typeof args.chunkId === 'string' ? args.chunkId.trim() : ''
    if (!chunkId) {
      return {
        ok: false,
        summary: '缺少参数 chunkId',
        content: '调用 read_knowledge_chunk_context 时必须传入 chunkId',
      }
    }

    const rawWindow = typeof args.window === 'number' ? args.window : 2
    const window = Math.max(1, Math.min(4, Math.floor(rawWindow)))

    try {
      const res = await ctx.cloudSyncClient.getKnowledgeChunkContext(
        chunkId,
        window,
        undefined,
        ctx.abortSignal,
      )

      const allChunks = [
        ...res.prevChunks.map((c) => ({ ...c, isTarget: false })),
        { ...res.targetChunk, isTarget: true },
        ...res.nextChunks.map((c) => ({ ...c, isTarget: false })),
      ]

      const body = allChunks
        .map(
          (c) =>
            `${c.isTarget ? '>>> [目标命中]' : '---'} 切片 #${c.chunkIndex}\n${c.content}`,
        )
        .join('\n\n')

      const citation: CloudRagCitationItem = {
        chunkId: res.targetChunk.id,
        documentId: res.document.id,
        documentTitle: res.document.title || res.document.fileName,
        knowledgeBaseId: res.document.knowledgeBaseId,
        knowledgeBaseName: '云端知识库',
        chunkIndex: res.targetChunk.chunkIndex,
        content: res.targetChunk.content,
        score: 1,
        hitSource: 'context',
        pageNumber: res.targetChunk.pageNumber ?? null,
      }

      return {
        ok: true,
        summary: `${res.document.title || res.document.fileName} · 切片 #${res.targetChunk.chunkIndex} (±${res.window})`,
        content: `文档：${res.document.title || res.document.fileName} (${res.document.fileType})\n\n${body}`,
        cloudCitations: [citation],
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        summary: `读取切片上下文失败: ${msg}`,
        content: `读取切片上下文异常：${msg}`,
      }
    }
  },
}
