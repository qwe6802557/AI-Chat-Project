import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  HybridRagService,
  type RagSearchResult,
} from '../../knowledge-base/services/hybrid-rag.service';
import { KnowledgeAssetService } from '../../knowledge-base/services/knowledge-asset.service';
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
