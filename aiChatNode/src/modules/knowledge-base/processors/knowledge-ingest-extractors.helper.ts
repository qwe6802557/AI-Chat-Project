import { UnrecoverableError } from 'bullmq';
import type { KnowledgeAssetType } from '../entities/knowledge-asset.entity';
import type { DocumentParserService } from '../services/document-parser.service';
import type {
  KnowledgeAssetService,
  WrittenAssetFileResult,
} from '../services/knowledge-asset.service';
import type { KnowledgeVisionService } from '../services/knowledge-vision.service';
import type { PdfVisualRouterService } from '../services/pdf-visual-router.service';
import type { RecursiveChunkerService } from '../services/recursive-chunker.service';
import {
  appendVisualChunks,
  type IngestBaseMetadata,
  type PreparedAssetRecord,
  type PreparedChunkRecord,
  type ReportIngestProgressFn,
  runWithConcurrency,
} from './knowledge-ingest-storage.helper';

interface PendingVisualTask {
  assetType: KnowledgeAssetType;
  pageNumber?: number;
  pageTextHint?: string;
  writtenAsset: WrittenAssetFileResult;
}

export interface IngestExtractionContext {
  documentId: string;
  knowledgeBaseId: string;
  userId: string;
  fileName: string;
  fileBuffer: Buffer;
  baseMetadata: IngestBaseMetadata;
  createdStoragePaths: string[];
  preparedAssets: PreparedAssetRecord[];
  preparedChunks: PreparedChunkRecord[];
  reportProgress: ReportIngestProgressFn;
  chunkerService: RecursiveChunkerService;
}

function requireAssetService(
  service?: KnowledgeAssetService,
): KnowledgeAssetService {
  if (!service) {
    throw new UnrecoverableError('视觉资产存储服务未初始化');
  }
  return service;
}

function requireVisionService(
  service?: KnowledgeVisionService,
): KnowledgeVisionService {
  if (!service) {
    throw new UnrecoverableError('视觉解析模型服务未初始化');
  }
  return service;
}

/**
 * 处理独立图片文档的标准化转存、视觉内容抽取与视觉切片生成
 */
export async function extractStandaloneImageContent(
  ctx: IngestExtractionContext,
  deps: {
    assetService?: KnowledgeAssetService;
    visionService?: KnowledgeVisionService;
  },
): Promise<number> {
  const assetService = requireAssetService(deps.assetService);
  const visionService = requireVisionService(deps.visionService);
  const writtenAsset = await assetService.writeNormalizedAssetFile({
    userId: ctx.userId,
    documentId: ctx.documentId,
    buffer: ctx.fileBuffer,
  });
  ctx.createdStoragePaths.push(writtenAsset.storagePath);

  await ctx.reportProgress({
    documentId: ctx.documentId,
    knowledgeBaseId: ctx.knowledgeBaseId,
    userId: ctx.userId,
    status: 'processing',
    stage: 'vision_extracting',
    progress: 15,
    processedVisuals: 0,
    totalVisuals: 1,
  });

  const extraction = await visionService.extractVisualContent({
    imageBuffer: writtenAsset.buffer,
    mimeType: writtenAsset.mimeType,
    fileName: ctx.fileName,
  });

  await ctx.reportProgress({
    documentId: ctx.documentId,
    knowledgeBaseId: ctx.knowledgeBaseId,
    userId: ctx.userId,
    status: 'processing',
    stage: 'vision_extracting',
    progress: 45,
    processedVisuals: 1,
    totalVisuals: 1,
  });

  ctx.preparedAssets.push({
    id: writtenAsset.assetId,
    knowledgeBaseId: ctx.knowledgeBaseId,
    documentId: ctx.documentId,
    userId: ctx.userId,
    assetType: 'standalone_image',
    pageNumber: null,
    storagePath: writtenAsset.storagePath,
    mimeType: writtenAsset.mimeType,
    width: writtenAsset.width,
    height: writtenAsset.height,
    sizeBytes: writtenAsset.sizeBytes,
  });

  await ctx.reportProgress({
    documentId: ctx.documentId,
    knowledgeBaseId: ctx.knowledgeBaseId,
    userId: ctx.userId,
    status: 'processing',
    stage: 'chunking',
    progress: 50,
  });

  appendVisualChunks(ctx.chunkerService, ctx.preparedChunks, {
    searchableText: extraction.searchableText,
    baseMetadata: ctx.baseMetadata,
    assetId: writtenAsset.assetId,
    assetType: 'standalone_image',
    visualType: extraction.visualType,
    caption: extraction.title,
    width: writtenAsset.width,
    height: writtenAsset.height,
  });
  return extraction.searchableText.length;
}

/**
 * 处理 PDF 文档的按页图文混合路由：富文本页切片 + 图像/扫描页并发视觉解析
 */
export async function extractPdfVisualPagesContent(
  ctx: IngestExtractionContext,
  deps: {
    pdfVisualRouter: PdfVisualRouterService;
    assetService?: KnowledgeAssetService;
    visionService?: KnowledgeVisionService;
    visionConcurrency: number;
  },
): Promise<number> {
  const routeResult = await deps.pdfVisualRouter.inspectAndRenderPages(
    ctx.fileBuffer,
  );
  const visualTasks: PendingVisualTask[] = [];
  const pageResults = new Map<
    number,
    { text: string; task?: PendingVisualTask }
  >();

  for (const page of routeResult.pages) {
    let task: PendingVisualTask | undefined;
    if (page.renderedPngBuffer) {
      const assetService = requireAssetService(deps.assetService);
      const writtenAsset = await assetService.writeNormalizedAssetFile({
        userId: ctx.userId,
        documentId: ctx.documentId,
        buffer: page.renderedPngBuffer,
      });
      ctx.createdStoragePaths.push(writtenAsset.storagePath);
      task = {
        assetType: 'pdf_page',
        pageNumber: page.pageNumber,
        pageTextHint: page.text,
        writtenAsset,
      };
      visualTasks.push(task);
    }
    pageResults.set(page.pageNumber, { text: page.text, task });
  }

  const visualExtractionMap = new Map<
    number,
    { searchableText: string; visualType: string; title: string }
  >();

  if (visualTasks.length > 0) {
    const visionService = requireVisionService(deps.visionService);
    const totalVisuals = visualTasks.length;
    let completedVisuals = 0;

    await ctx.reportProgress({
      documentId: ctx.documentId,
      knowledgeBaseId: ctx.knowledgeBaseId,
      userId: ctx.userId,
      status: 'processing',
      stage: 'vision_extracting',
      progress: 15,
      processedVisuals: 0,
      totalVisuals,
    });

    await runWithConcurrency(
      visualTasks,
      deps.visionConcurrency,
      async (task) => {
        const extraction = await visionService.extractVisualContent({
          imageBuffer: task.writtenAsset.buffer,
          mimeType: task.writtenAsset.mimeType,
          fileName: ctx.fileName,
          pageNumber: task.pageNumber,
          pageTextHint: task.pageTextHint,
        });

        ctx.preparedAssets.push({
          id: task.writtenAsset.assetId,
          knowledgeBaseId: ctx.knowledgeBaseId,
          documentId: ctx.documentId,
          userId: ctx.userId,
          assetType: task.assetType,
          pageNumber: task.pageNumber ?? null,
          storagePath: task.writtenAsset.storagePath,
          mimeType: task.writtenAsset.mimeType,
          width: task.writtenAsset.width,
          height: task.writtenAsset.height,
          sizeBytes: task.writtenAsset.sizeBytes,
        });

        if (task.pageNumber !== undefined) {
          visualExtractionMap.set(task.pageNumber, {
            searchableText: extraction.searchableText,
            visualType: extraction.visualType,
            title: extraction.title,
          });
        }

        completedVisuals += 1;
        const pct = Math.min(
          45,
          15 + Math.round((completedVisuals / totalVisuals) * 30),
        );
        await ctx.reportProgress({
          documentId: ctx.documentId,
          knowledgeBaseId: ctx.knowledgeBaseId,
          userId: ctx.userId,
          status: 'processing',
          stage: 'vision_extracting',
          progress: pct,
          processedVisuals: completedVisuals,
          totalVisuals,
        });
      },
    );
  }

  await ctx.reportProgress({
    documentId: ctx.documentId,
    knowledgeBaseId: ctx.knowledgeBaseId,
    userId: ctx.userId,
    status: 'processing',
    stage: 'chunking',
    progress: 50,
  });

  let totalCharCount = 0;
  for (const page of routeResult.pages) {
    const visualMeta = visualExtractionMap.get(page.pageNumber);
    const pageEntry = pageResults.get(page.pageNumber);
    const hasRichText = page.text.trim().length >= 80;

    if (!visualMeta || hasRichText) {
      const textChunks = ctx.chunkerService.splitText(page.text);
      for (const tc of textChunks) {
        ctx.preparedChunks.push({
          chunkIndex: ctx.preparedChunks.length,
          content: tc.content,
          charCount: tc.charCount,
          metadata: {
            ...ctx.baseMetadata,
            chunkType: 'text',
            pageNumber: page.pageNumber,
          },
        });
        totalCharCount += tc.charCount;
      }
    }

    if (visualMeta && pageEntry?.task) {
      appendVisualChunks(ctx.chunkerService, ctx.preparedChunks, {
        searchableText: visualMeta.searchableText,
        baseMetadata: ctx.baseMetadata,
        assetId: pageEntry.task.writtenAsset.assetId,
        assetType: 'pdf_page',
        visualType: visualMeta.visualType,
        pageNumber: page.pageNumber,
        caption: visualMeta.title,
        width: pageEntry.task.writtenAsset.width,
        height: pageEntry.task.writtenAsset.height,
      });
      totalCharCount += visualMeta.searchableText.length;
    }
  }
  return totalCharCount;
}

/**
 * 处理纯文本文档（TXT/MD/DOCX/无视觉路由 PDF）的文本解析与切片
 */
export async function extractPlainDocumentContent(
  ctx: IngestExtractionContext,
  parserService: DocumentParserService,
): Promise<number> {
  const parsed = await parserService.parseBuffer(ctx.fileBuffer, ctx.fileName);

  await ctx.reportProgress({
    documentId: ctx.documentId,
    knowledgeBaseId: ctx.knowledgeBaseId,
    userId: ctx.userId,
    status: 'processing',
    stage: 'chunking',
    progress: 50,
  });

  const textChunks = ctx.chunkerService.splitText(parsed.text);
  for (const tc of textChunks) {
    ctx.preparedChunks.push({
      chunkIndex: ctx.preparedChunks.length,
      content: tc.content,
      charCount: tc.charCount,
      metadata: {
        ...ctx.baseMetadata,
        chunkType: 'text',
      },
    });
  }
  return parsed.charCount;
}
