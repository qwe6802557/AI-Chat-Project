import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  HybridRagService,
  type RagSearchResult,
} from '../../knowledge-base/services/hybrid-rag.service';
import { KnowledgeAssetService } from '../../knowledge-base/services/knowledge-asset.service';
import { CloudNotesIntegrationService } from '../../cloud-notes-integration/cloud-notes-integration.service';
import type {
  CloudNotesGraphContextResponse,
  CloudNotesRagCitation,
} from '../../cloud-notes-integration/helpers/cloud-notes-client.helper';
import type { SearchSource } from '../../web-search/types/web-search.types';
import type { MultimodalContent } from '../types/completion.types';

/**
 * 聊天 RAG 检索与引用源签名水合服务
 * 负责知识库混合检索、视觉切片附图预算控制、落库脱敏与回放签名重建
 */
@Injectable()
export class ChatRagHydratorService {
  private readonly logger = new Logger(ChatRagHydratorService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly ragService: HybridRagService,
    @Optional()
    private readonly knowledgeAssetService?: KnowledgeAssetService,
    @Optional()
    private readonly cloudNotesIntegrationService?: CloudNotesIntegrationService,
  ) {}

  /** 剥离带过期时间的短期签名 URL，历史回放时基于稳定的 assetId 重新签发 */
  sanitizeSourcesForStorage(
    sources?: SearchSource[] | null,
  ): SearchSource[] | null {
    if (!sources || sources.length === 0) return null;
    return sources.map((source) => {
      if (!source.visualAssetUrl) return source;
      const cloned = { ...source };
      delete cloned.visualAssetUrl;
      return cloned;
    });
  }

  /** 为历史引用来源重新签发视觉资产访问 URL */
  hydrateSourcesWithSignedUrls(
    sources?: SearchSource[] | null,
  ): SearchSource[] | null {
    const assetService = this.knowledgeAssetService;
    if (!sources || sources.length === 0) return sources ?? null;
    if (!assetService) return sources;

    return sources.map((source) => {
      if (!source.assetId) return source;
      return {
        ...source,
        visualAssetUrl: assetService.buildSignedAssetUrl(source.assetId),
      };
    });
  }

  private resolveRagChatImageLimit(): number {
    const raw =
      this.configService.get<string>('KNOWLEDGE_CHAT_MAX_IMAGES') ||
      process.env.KNOWLEDGE_CHAT_MAX_IMAGES;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.min(6, Math.floor(parsed));
    }
    return 3;
  }

  /** 检索知识库并生成 RAG 增强提示词、多模态附图与证据溯源 */
  async resolveKnowledgeBaseContext(params: {
    userId: string;
    message: string;
    knowledgeBaseIds?: string[];
    supportsVision?: boolean;
    existingImageCount?: number;
  }): Promise<{
    promptText: string;
    sources: SearchSource[];
    visualParts: MultimodalContent[];
  }> {
    if (!params.knowledgeBaseIds?.length) {
      return { promptText: '', sources: [], visualParts: [] };
    }

    try {
      const ragResults = await this.ragService.search({
        userId: params.userId,
        query: params.message,
        knowledgeBaseIds: params.knowledgeBaseIds,
        limit: 5,
      });

      if (ragResults.length === 0) {
        return { promptText: '', sources: [], visualParts: [] };
      }

      const maxRagImages = this.resolveRagChatImageLimit();
      const maxSlots = params.supportsVision
        ? Math.max(
            0,
            Math.min(maxRagImages, 6 - (params.existingImageCount ?? 0)),
          )
        : 0;

      const visualParts: MultimodalContent[] = [];
      const injectedAssetIds = new Set<string>();
      const injectedSourceIndexes = new Set<number>();

      if (maxSlots > 0 && this.knowledgeAssetService) {
        for (let idx = 0; idx < ragResults.length; idx++) {
          if (injectedAssetIds.size >= maxSlots) break;
          const item = ragResults[idx];
          if (!item.assetId || injectedAssetIds.has(item.assetId)) {
            continue;
          }

          const dataUrl = await this.knowledgeAssetService.readAssetAsDataUrl(
            item.assetId,
            params.userId,
          );
          if (!dataUrl) {
            continue;
          }

          injectedAssetIds.add(item.assetId);
          injectedSourceIndexes.add(idx);
          const figureOrder = injectedAssetIds.size;
          const pageSuffix = item.pageNumber ? ` 第 ${item.pageNumber} 页` : '';

          visualParts.push({
            type: 'text',
            text: `[知识库参考附图 ${figureOrder}，对应引用 [${idx + 1}] 《${item.documentTitle}》${pageSuffix}]`,
          });
          visualParts.push({
            type: 'image_url',
            image_url: { url: dataUrl, detail: 'auto' },
          });
        }
      }

      const sources: SearchSource[] = ragResults.map((r, idx) => ({
        id: idx + 1,
        title: r.documentTitle,
        url: '',
        snippet: r.content,
        score: r.score,
        isKnowledgeBase: true,
        knowledgeBaseId: r.knowledgeBaseId,
        documentId: r.documentId,
        chunkId: r.chunkId,
        chunkIndex: r.chunkIndex,
        hitSource: r.hitSource,
        denseScore: r.denseScore,
        rerankScore: r.rerankScore,
        matchedTerms: r.matchedTerms,
        highlights: r.highlights,
        chunkType: r.chunkType,
        assetId: r.assetId,
        assetType: r.assetType as SearchSource['assetType'],
        visualType: r.visualType as SearchSource['visualType'],
        pageNumber: r.pageNumber,
        visualAssetUrl: r.visualAssetUrl,
        visualInjected: Boolean(
          r.assetId &&
            (injectedSourceIndexes.has(idx) || injectedAssetIds.has(r.assetId)),
        ),
      }));

      const promptText = this.buildRagContextPrompt(
        ragResults,
        visualParts.length > 0,
      );
      return { promptText, sources, visualParts };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`知识库检索执行失败: ${msg}`);
      return { promptText: '', sources: [], visualParts: [] };
    }
  }

  /**
   * 实时检索用户绑定的囧人云笔记（1024 维混合检索 + Top 2 笔记 1-hop 双链关联摘要）
   */
  async resolveCloudNotesContext(params: {
    userId: string;
    message: string;
    enabled?: boolean;
    citationOffset?: number;
  }): Promise<{
    promptText: string;
    sources: SearchSource[];
    rawCitations: CloudNotesRagCitation[];
    graphMap: Map<string, CloudNotesGraphContextResponse>;
    warning?: string;
  }> {
    if (!params.enabled || !this.cloudNotesIntegrationService) {
      return {
        promptText: '',
        sources: [],
        rawCitations: [],
        graphMap: new Map(),
      };
    }

    try {
      const searchRes = await this.cloudNotesIntegrationService.searchForUser(
        params.userId,
        {
          query: params.message,
          limit: 5,
          timeoutMs: 12000,
        },
      );

      if (!searchRes.citations.length) {
        return {
          promptText: '',
          sources: [],
          rawCitations: [],
          graphMap: new Map(),
          warning: searchRes.warning,
        };
      }

      const uniqueTopNoteIds = Array.from(
        new Set(
          searchRes.citations.map((c) => String(c.noteId)).filter(Boolean),
        ),
      ).slice(0, 2);

      const graphMap = new Map<string, CloudNotesGraphContextResponse>();
      if (uniqueTopNoteIds.length > 0) {
        const settled = await Promise.allSettled(
          uniqueTopNoteIds.map(async (noteId) => {
            const graph =
              await this.cloudNotesIntegrationService!.readNoteGraphForUser(
                params.userId,
                noteId,
                4000,
              );
            return [noteId, graph] as const;
          }),
        );
        for (const item of settled) {
          if (item.status === 'fulfilled') {
            graphMap.set(item.value[0], item.value[1]);
          }
        }
      }

      const offset = Math.max(0, params.citationOffset ?? 0);
      const baseOrigin = (searchRes.baseUrl || '').replace(/\/+$/, '');
      const sources: SearchSource[] = searchRes.citations.map((c, idx) => ({
        id: offset + idx + 1,
        title: c.noteTitle || '未命名云笔记',
        url: baseOrigin
          ? `${baseOrigin}/?noteId=${encodeURIComponent(c.noteId)}`
          : '',
        snippet: c.content,
        sitename: `云笔记 · ${c.notebookName || '默认笔记本'}`,
        score: c.similarity || c.score,
        isKnowledgeBase: true,
        isCloudNote: true,
        cloudNoteId: String(c.noteId),
        chunkId: String(c.chunkId || ''),
        hitSource: 'hybrid',
      }));

      const promptText = this.buildCloudNotesContextPrompt(
        searchRes.citations,
        graphMap,
        offset,
      );
      return {
        promptText,
        sources,
        rawCitations: searchRes.citations,
        graphMap,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`云笔记实时挂载检索失败（已优雅降级）: ${msg}`);
      return {
        promptText: '',
        sources: [],
        rawCitations: [],
        graphMap: new Map(),
        warning: msg,
      };
    }
  }

  /** 构造云笔记实时检索 + 1-hop 双链关联上下文提示词 */
  buildCloudNotesContextPrompt(
    citations: CloudNotesRagCitation[],
    graphMap: Map<string, CloudNotesGraphContextResponse>,
    citationOffset = 0,
  ): string {
    const blocks = citations.map((c, i) => {
      const indexNum = citationOffset + i + 1;
      const simPct = Math.round((c.similarity || 0) * 100);
      const graph = graphMap.get(String(c.noteId));
      const linkHints: string[] = [];
      if (graph?.outlinks?.length) {
        linkHints.push(
          `出链：${graph.outlinks
            .slice(0, 4)
            .map((l) => `[[${l.title}]](id:${l.id})`)
            .join('、')}`,
        );
      }
      if (graph?.backlinks?.length) {
        linkHints.push(
          `反链：${graph.backlinks
            .slice(0, 4)
            .map((l) => `[[${l.title}]](id:${l.id})`)
            .join('、')}`,
        );
      }
      const graphLine =
        linkHints.length > 0 ? `\n[双链关联] ${linkHints.join(' | ')}` : '';
      return `[${indexNum}] 《${c.noteTitle}》(noteId: ${c.noteId} | ${c.notebookName} | 路径: ${c.headerPath} | 相似度 ${simPct}%)${graphLine}\n${c.content}`;
    });

    return `【个人云笔记实时检索资料（含双链关联）】：
以下是实时检索自用户个人云笔记（非加密区）的最新高相关片段：
${blocks.join('\n\n')}

【云笔记使用指引】：
1. 优先结合上述真实笔记片段作答，并在引用论断处使用角标 [${citationOffset + 1}] 等标注来源；
2. 若切片内容不足或需要展开某个关联双链笔记，可调用工具 cloud_notes_read_graph(noteId) 读取完整正文与 1-hop 图谱上下文。`;
  }

  /** 构造 RAG 结构化上下文与防幻觉指令 */
  buildRagContextPrompt(
    results: RagSearchResult[],
    hasVisualAttachments = false,
  ): string {
    const docChunks = results
      .map(
        (r, i) =>
          `[${i + 1}] 《${r.documentTitle}》（匹配度 ${(r.score * 100).toFixed(0)}%）:\n${r.content}`,
      )
      .join('\n\n');

    const visualGuideline = hasVisualAttachments
      ? '\n3. 随附的知识库参考附图已按引用编号标注，请结合原图细节与文字切片中的精确数值综合分析作答。'
      : '';

    return `【关联知识库资料】：
以下是从您关联的知识库中检索出的真实参考切片：
${docChunks}

【回答指引】：
1. 优先依据上述知识库资料回答问题，并在引用的论断或信息末尾使用引用角标标注来源，如 [1] 或 [2]；
2. 若参考资料未包含回答所需的内容，请明确指出“在当前知识库中未检索到相关内容”，切勿编造虚假信息。${visualGuideline}`;
  }
}
