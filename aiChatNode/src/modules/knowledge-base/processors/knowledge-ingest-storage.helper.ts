import type { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import type { EntityManager } from 'typeorm';
import type { KnowledgeAssetType } from '../entities/knowledge-asset.entity';
import type {
  DocumentParseStage,
  DocumentParseStatus,
} from '../entities/knowledge-document.entity';
import type { RecursiveChunkerService } from '../services/recursive-chunker.service';
import { toPgVectorLiteral } from '../utils/pg-vector.util';

/**
 * 文档在后台解析过程中被用户删除时抛出的中断异常
 */
export class DocumentDeletedError extends Error {
  constructor(documentId: string) {
    super(`文档 [${documentId}] 已被删除，终止解析`);
    this.name = 'DocumentDeletedError';
  }
}

export interface PreparedAssetRecord {
  id: string;
  knowledgeBaseId: string;
  documentId: string;
  userId: string;
  assetType: KnowledgeAssetType;
  pageNumber: number | null;
  storagePath: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface PreparedChunkRecord {
  chunkIndex: number;
  content: string;
  charCount: number;
  metadata: Record<string, unknown>;
}

export interface IngestBaseMetadata {
  docTitle: string;
  fileName: string;
  fileType: string;
}

export type ReportIngestProgressFn = (params: {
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
}) => Promise<void>;

/**
 * 将视觉模型抽取的文本切分并追加为 `visual` 类型切片
 */
export function appendVisualChunks(
  chunkerService: RecursiveChunkerService,
  target: PreparedChunkRecord[],
  params: {
    searchableText: string;
    baseMetadata: IngestBaseMetadata;
    assetId: string;
    assetType: KnowledgeAssetType;
    visualType: string;
    pageNumber?: number;
    caption?: string;
    width: number;
    height: number;
  },
): void {
  const pieces =
    params.searchableText.length > 1200
      ? chunkerService.splitText(params.searchableText, {
          chunkSize: 800,
          overlap: 120,
        })
      : [
          {
            chunkIndex: 0,
            content: params.searchableText,
            charCount: params.searchableText.length,
          },
        ];

  for (const piece of pieces) {
    target.push({
      chunkIndex: target.length,
      content: piece.content,
      charCount: piece.charCount,
      metadata: {
        ...params.baseMetadata,
        chunkType: 'visual',
        assetId: params.assetId,
        assetType: params.assetType,
        visualType: params.visualType,
        ...(params.pageNumber !== undefined
          ? { pageNumber: params.pageNumber }
          : {}),
        ...(params.caption ? { caption: params.caption } : {}),
        width: params.width,
        height: params.height,
      },
    });
  }
}

/**
 * 有限并发任务调度器，用于控制多模态视觉抽取并发度
 */
export async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (cursor < items.length) {
        const currentIndex = cursor;
        cursor += 1;
        await worker(items[currentIndex], currentIndex);
      }
    },
  );
  await Promise.all(workers);
}

/**
 * 批量写入知识库视觉资产记录
 */
export async function insertKnowledgeAssetBatch(
  em: EntityManager,
  assets: PreparedAssetRecord[],
): Promise<void> {
  if (assets.length === 0) return;

  const now = new Date();
  const valuesSql: string[] = [];
  const sqlParams: unknown[] = [];

  for (const asset of assets) {
    const base = sqlParams.length;
    valuesSql.push(
      `($${base + 1}::uuid, $${base + 2}::uuid, $${base + 3}::uuid, $${base + 4}::uuid, $${base + 5}::varchar, $${base + 6}::int, $${base + 7}::varchar, $${base + 8}::varchar, $${base + 9}::int, $${base + 10}::int, $${base + 11}::int, $${base + 12}::timestamptz)`,
    );
    sqlParams.push(
      asset.id,
      asset.knowledgeBaseId,
      asset.documentId,
      asset.userId,
      asset.assetType,
      asset.pageNumber,
      asset.storagePath,
      asset.mimeType,
      asset.width,
      asset.height,
      asset.sizeBytes,
      now,
    );
  }

  await em.query(
    `
      INSERT INTO "knowledge_assets" (
        "id", "knowledgeBaseId", "documentId", "userId",
        "assetType", "pageNumber", "storagePath", "mimeType",
        "width", "height", "sizeBytes", "createdAt"
      ) VALUES ${valuesSql.join(', ')}
    `,
    sqlParams,
  );
}

/**
 * 批量写入知识库文本/视觉切片及其 1024 维 pgvector 向量
 */
export async function insertKnowledgeChunkBatch(
  em: EntityManager,
  params: {
    documentId: string;
    knowledgeBaseId: string;
    userId: string;
    chunks: PreparedChunkRecord[];
    embeddings: number[][];
  },
): Promise<void> {
  if (params.chunks.length === 0) return;

  const now = new Date();
  const valuesSql: string[] = [];
  const sqlParams: unknown[] = [];

  params.chunks.forEach((chunk, idx) => {
    const base = sqlParams.length;
    const vectorLiteral = toPgVectorLiteral(params.embeddings[idx]);
    valuesSql.push(
      `($${base + 1}::uuid, $${base + 2}::uuid, $${base + 3}::uuid, $${base + 4}::uuid, $${base + 5}::int, $${base + 6}::text, $${base + 7}::int, $${base + 8}::boolean, $${base + 9}::jsonb, $${base + 10}::vector(1024), $${base + 11}::timestamptz, $${base + 12}::timestamptz)`,
    );
    sqlParams.push(
      randomUUID(),
      params.documentId,
      params.knowledgeBaseId,
      params.userId,
      chunk.chunkIndex,
      chunk.content,
      chunk.charCount,
      true,
      JSON.stringify(chunk.metadata),
      vectorLiteral,
      now,
      now,
    );
  });

  await em.query(
    `
      INSERT INTO "knowledge_chunks" (
        "id", "documentId", "knowledgeBaseId", "userId",
        "chunkIndex", "content", "charCount", "isEnabled",
        "metadata", "embedding", "createdAt", "updatedAt"
      ) VALUES ${valuesSql.join(', ')}
    `,
    sqlParams,
  );
}

/**
 * 在事务内幂等替换文档的视觉资产、切片向量并更新文档完成状态
 */
export async function saveDocumentIngestInTransaction(
  em: EntityManager,
  params: {
    documentId: string;
    knowledgeBaseId: string;
    userId: string;
    hasAssetService: boolean;
    preparedAssets: PreparedAssetRecord[];
    preparedChunks: PreparedChunkRecord[];
    embeddings: number[][];
    totalCharCount: number;
    insertBatchSize: number;
    DocumentEntity: new () => unknown;
  },
): Promise<{ saved: boolean; oldAssetPaths: string[] }> {
  const oldAssetPaths: string[] = [];
  const currentDoc = await em.findOne(params.DocumentEntity, {
    where: { id: params.documentId, userId: params.userId },
  });
  if (!currentDoc) {
    return { saved: false, oldAssetPaths };
  }

  if (params.hasAssetService) {
    const existingAssets: Array<{ storagePath?: string }> = await em.query(
      'SELECT "storagePath" FROM "knowledge_assets" WHERE "documentId" = $1',
      [params.documentId],
    );
    for (const row of existingAssets || []) {
      if (row?.storagePath) oldAssetPaths.push(row.storagePath);
    }
  }

  await em.query('DELETE FROM "knowledge_chunks" WHERE "documentId" = $1', [
    params.documentId,
  ]);
  if (params.hasAssetService) {
    await em.query('DELETE FROM "knowledge_assets" WHERE "documentId" = $1', [
      params.documentId,
    ]);
  }

  if (params.preparedAssets.length > 0) {
    await insertKnowledgeAssetBatch(em, params.preparedAssets);
  }

  for (
    let offset = 0;
    offset < params.preparedChunks.length;
    offset += params.insertBatchSize
  ) {
    const batch = params.preparedChunks.slice(
      offset,
      offset + params.insertBatchSize,
    );
    await insertKnowledgeChunkBatch(em, {
      documentId: params.documentId,
      knowledgeBaseId: params.knowledgeBaseId,
      userId: params.userId,
      chunks: batch,
      embeddings: params.embeddings.slice(
        offset,
        offset + params.insertBatchSize,
      ),
    });
  }

  await em.update(params.DocumentEntity, params.documentId, {
    status: 'completed',
    stage: 'completed',
    progress: 100,
    chunkCount: params.preparedChunks.length,
    charCount: params.totalCharCount,
    errorMessage: null,
    filePath: null,
  });

  return { saved: true, oldAssetPaths };
}

/**
 * 安全删除上传阶段的临时文件，忽略 ENOENT
 */
export async function removeIngestTempFile(
  filePath: string | null,
  logger: Logger,
): Promise<void> {
  if (!filePath) return;
  try {
    await fs.unlink(filePath);
  } catch (error: unknown) {
    const nodeErr = error as NodeJS.ErrnoException;
    if (nodeErr?.code !== 'ENOENT') {
      logger.warn(
        `清理临时文件失败 [${filePath}]: ${nodeErr?.message || String(error)}`,
      );
    }
  }
}
