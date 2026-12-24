import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job, UnrecoverableError } from 'bullmq';
import { promises as fs } from 'node:fs';
import { EntityManager, Repository } from 'typeorm';
import {
  DocumentProgressEvent,
  KNOWLEDGE_INGEST_QUEUE,
  KnowledgeIngestJobData,
} from '../constants/knowledge-queue.constants';
import { KnowledgeBase } from '../entities/knowledge-base.entity';
import { KnowledgeChunk } from '../entities/knowledge-chunk.entity';
import {
  DocumentParseStage,
  DocumentParseStatus,
  KnowledgeDocument,
} from '../entities/knowledge-document.entity';
import { DocumentParserService } from '../services/document-parser.service';
import { EmbeddingService } from '../services/embedding.service';
import { KnowledgeAssetService } from '../services/knowledge-asset.service';
import { KnowledgeProgressService } from '../services/knowledge-progress.service';
import { KnowledgeVisionService } from '../services/knowledge-vision.service';
import { PdfVisualRouterService } from '../services/pdf-visual-router.service';
import { RecursiveChunkerService } from '../services/recursive-chunker.service';
import {
  extractPdfVisualPagesContent,
  extractPlainDocumentContent,
  extractStandaloneImageContent,
  type IngestExtractionContext,
} from './knowledge-ingest-extractors.helper';
import {
  DocumentDeletedError,
  type PreparedAssetRecord,
  type PreparedChunkRecord,
  removeIngestTempFile,
  saveDocumentIngestInTransaction,
} from './knowledge-ingest-storage.helper';

/**
 * 知识库文档与多模态图像后台解析、分块与向量入库 Worker
 */
@Processor(KNOWLEDGE_INGEST_QUEUE, { concurrency: 2 })
export class KnowledgeIngestProcessor extends WorkerHost {
  private readonly logger = new Logger(KnowledgeIngestProcessor.name);
  private static readonly INSERT_BATCH_SIZE = 50;
  private static readonly VISION_CONCURRENCY = 2;

  constructor(
    @InjectRepository(KnowledgeBase)
    private readonly kbRepo: Repository<KnowledgeBase>,
    @InjectRepository(KnowledgeDocument)
    private readonly docRepo: Repository<KnowledgeDocument>,
    @InjectRepository(KnowledgeChunk)
    private readonly chunkRepo: Repository<KnowledgeChunk>,
    private readonly parserService: DocumentParserService,
    private readonly chunkerService: RecursiveChunkerService,
    private readonly embeddingService: EmbeddingService,
    private readonly progressService: KnowledgeProgressService,
    @Optional()
    private readonly assetService?: KnowledgeAssetService,
    @Optional()
    private readonly visionService?: KnowledgeVisionService,
    @Optional()
    private readonly pdfVisualRouter?: PdfVisualRouterService,
  ) {
    super();
  }

  async process(job: Job<KnowledgeIngestJobData>): Promise<void> {
    const { documentId, knowledgeBaseId, userId } = job.data;
    let docFilePath: string | null = null;
    const createdStoragePaths: string[] = [];

    try {
      const initialDoc = await this.docRepo.findOne({
        where: { id: documentId, userId },
      });
      if (!initialDoc) return;

      docFilePath = initialDoc.filePath;
      if (!docFilePath) {
        throw new UnrecoverableError('缺少待解析的原文件路径，请重新上传文档');
      }

      await this.assertAndReportProgress({
        documentId,
        knowledgeBaseId,
        userId,
        status: 'processing',
        stage: 'parsing',
        progress: 10,
      });

      const fileBuffer = await fs.readFile(docFilePath);
      const docKind = DocumentParserService.resolveDocumentKind(
        initialDoc.fileName,
      );
      const preparedAssets: PreparedAssetRecord[] = [];
      const preparedChunks: PreparedChunkRecord[] = [];
      const extractionCtx: IngestExtractionContext = {
        documentId,
        knowledgeBaseId,
        userId,
        fileName: initialDoc.fileName,
        fileBuffer,
        baseMetadata: {
          docTitle: initialDoc.title,
          fileName: initialDoc.fileName,
          fileType: initialDoc.fileType,
        },
        createdStoragePaths,
        preparedAssets,
        preparedChunks,
        reportProgress: (params) => this.assertAndReportProgress(params),
        chunkerService: this.chunkerService,
      };

      const totalCharCount =
        docKind === 'image'
          ? await extractStandaloneImageContent(extractionCtx, {
              assetService: this.assetService,
              visionService: this.visionService,
            })
          : docKind === 'pdf' && this.pdfVisualRouter
            ? await extractPdfVisualPagesContent(extractionCtx, {
                pdfVisualRouter: this.pdfVisualRouter,
                assetService: this.assetService,
                visionService: this.visionService,
                visionConcurrency: KnowledgeIngestProcessor.VISION_CONCURRENCY,
              })
            : await extractPlainDocumentContent(
                extractionCtx,
                this.parserService,
              );

      if (preparedChunks.length === 0) {
        throw new UnrecoverableError('切片后未提取到有效文本或视觉内容');
      }

      const embeddings = await this.embedPreparedChunks({
        documentId,
        knowledgeBaseId,
        userId,
        preparedChunks,
      });

      await this.assertAndReportProgress({
        documentId,
        knowledgeBaseId,
        userId,
        status: 'processing',
        stage: 'saving',
        progress: 90,
        processedChunks: preparedChunks.length,
        totalChunks: preparedChunks.length,
      });

      const { saved, oldAssetPaths } = await this.docRepo.manager.transaction(
        (em: EntityManager) =>
          saveDocumentIngestInTransaction(em, {
            documentId,
            knowledgeBaseId,
            userId,
            hasAssetService: Boolean(this.assetService),
            preparedAssets,
            preparedChunks,
            embeddings,
            totalCharCount,
            insertBatchSize: KnowledgeIngestProcessor.INSERT_BATCH_SIZE,
            DocumentEntity: KnowledgeDocument,
          }),
      );

      if (!saved) {
        await removeIngestTempFile(docFilePath, this.logger);
        await this.assetService?.removeAssetFiles(createdStoragePaths);
        return;
      }

      if (oldAssetPaths.length > 0) {
        await this.assetService?.removeAssetFiles(oldAssetPaths);
      }

      await this.recalculateStats(knowledgeBaseId);
      await removeIngestTempFile(docFilePath, this.logger);

      await this.progressService.publish({
        type: 'completed',
        documentId,
        knowledgeBaseId,
        userId,
        status: 'completed',
        stage: 'completed',
        progress: 100,
        processedChunks: preparedChunks.length,
        totalChunks: preparedChunks.length,
        chunkCount: preparedChunks.length,
        charCount: totalCharCount,
        errorMessage: null,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      await this.handleProcessError({
        error,
        job,
        documentId,
        knowledgeBaseId,
        userId,
        docFilePath,
        createdStoragePaths,
      });
    }
  }

  private async embedPreparedChunks(params: {
    documentId: string;
    knowledgeBaseId: string;
    userId: string;
    preparedChunks: PreparedChunkRecord[];
  }): Promise<number[][]> {
    const chunkTexts = params.preparedChunks.map((c) => c.content);
    await this.assertAndReportProgress({
      documentId: params.documentId,
      knowledgeBaseId: params.knowledgeBaseId,
      userId: params.userId,
      status: 'processing',
      stage: 'embedding',
      progress: 50,
      processedChunks: 0,
      totalChunks: chunkTexts.length,
    });

    const embeddings = await this.embeddingService.embedDocuments(
      chunkTexts,
      16,
      async (processed, total) => {
        const pct = Math.min(85, 50 + Math.round((processed / total) * 35));
        await this.assertAndReportProgress({
          documentId: params.documentId,
          knowledgeBaseId: params.knowledgeBaseId,
          userId: params.userId,
          status: 'processing',
          stage: 'embedding',
          progress: pct,
          processedChunks: processed,
          totalChunks: total,
        });
      },
    );

    if (embeddings.length !== params.preparedChunks.length) {
      throw new Error(
        `向量数量 (${embeddings.length}) 与切片数量 (${params.preparedChunks.length}) 不一致`,
      );
    }
    return embeddings;
  }

  private async handleProcessError(params: {
    error: unknown;
    job: Job<KnowledgeIngestJobData>;
    documentId: string;
    knowledgeBaseId: string;
    userId: string;
    docFilePath: string | null;
    createdStoragePaths: string[];
  }): Promise<void> {
    const { error, job, documentId, knowledgeBaseId, userId } = params;
    if (params.createdStoragePaths.length > 0) {
      await this.assetService?.removeAssetFiles(params.createdStoragePaths);
    }

    if (error instanceof DocumentDeletedError) {
      await removeIngestTempFile(params.docFilePath, this.logger);
      await this.assetService?.cleanupDocumentAssetFiles(userId, documentId);
      return;
    }

    const reason = error instanceof Error ? error.message : String(error);
    const maxAttempts = job.opts.attempts ?? 1;
    const isFinalFailure =
      error instanceof UnrecoverableError ||
      job.attemptsMade + 1 >= maxAttempts;

    if (isFinalFailure) {
      this.logger.error(
        `文档 [${documentId}] 解析入库最终失败: ${reason}`,
        error instanceof Error ? error.stack : undefined,
      );
      const existing = await this.docRepo.findOne({
        where: { id: documentId, userId },
      });
      if (existing) {
        await this.docRepo.update(documentId, {
          status: 'failed',
          stage: 'failed',
          errorMessage: reason || '文档切片或向量化失败',
        });
        await this.progressService.publish({
          type: 'failed',
          documentId,
          knowledgeBaseId,
          userId,
          status: 'failed',
          stage: 'failed',
          progress: existing.progress ?? 0,
          errorMessage: reason || '文档切片或向量化失败',
          updatedAt: new Date().toISOString(),
        });
      }
    } else {
      this.logger.warn(
        `文档 [${documentId}] 第 ${job.attemptsMade + 1} 次解析失败，等待重试: ${reason}`,
      );
    }

    throw error;
  }

  private async assertAndReportProgress(params: {
    documentId: string;
    knowledgeBaseId: string;
    userId: string;
    status: DocumentParseStatus;
    stage: DocumentParseStage;
    progress: number;
    processedChunks?: number;
    totalChunks?: number;
    processedVisuals?: number;
    totalVisuals?: number;
  }): Promise<void> {
    const result = await this.docRepo.update(
      { id: params.documentId, userId: params.userId },
      {
        status: params.status,
        stage: params.stage,
        progress: params.progress,
      },
    );
    if (!result.affected) {
      throw new DocumentDeletedError(params.documentId);
    }

    const event: DocumentProgressEvent = {
      type: 'progress',
      documentId: params.documentId,
      knowledgeBaseId: params.knowledgeBaseId,
      userId: params.userId,
      status: params.status,
      stage: params.stage,
      progress: params.progress,
      processedChunks: params.processedChunks,
      totalChunks: params.totalChunks,
      processedVisuals: params.processedVisuals,
      totalVisuals: params.totalVisuals,
      updatedAt: new Date().toISOString(),
    };
    await this.progressService.publish(event);
  }

  private async recalculateStats(kbId: string): Promise<void> {
    const docCount = await this.docRepo.count({
      where: { knowledgeBaseId: kbId, status: 'completed' },
    });
    const chunkCount = await this.chunkRepo.count({
      where: { knowledgeBaseId: kbId },
    });

    await this.kbRepo.update(kbId, {
      documentCount: docCount,
      chunkCount,
    });
  }
}
