import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { RedisService } from '../../../common/redis/redis.service';

interface SiliconFlowEmbeddingItem {
  index: number;
  embedding: number[];
}

interface SiliconFlowEmbeddingResponse {
  data?: SiliconFlowEmbeddingItem[];
}

interface QueryEmbeddingCacheEntry {
  vector: number[];
  expiresAt: number;
}

/**
 * 文本向量化嵌入服务 (基于 SiliconFlow BAAI/bge-m3, 1024 维)
 */
@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly modelName = 'BAAI/bge-m3';
  static readonly VECTOR_DIMENSION = 1024;
  static readonly QUERY_CACHE_TTL_MS = 10 * 60 * 1000;
  static readonly QUERY_CACHE_TTL_SECONDS = 600;
  static readonly QUERY_CACHE_MAX_ENTRIES = 256;
  private static readonly REDIS_QUERY_KEY_PREFIX = 'emb:q:v1:';

  private readonly queryMemoryCache = new Map<
    string,
    QueryEmbeddingCacheEntry
  >();
  private readonly inflightQueries = new Map<string, Promise<number[]>>();

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly redisService?: RedisService,
  ) {
    this.apiKey =
      this.configService.get<string>('SILICONFLOW_API_KEY') ||
      process.env.SILICONFLOW_API_KEY ||
      '';
    const rawUrl =
      this.configService.get<string>('SILICONFLOW_BASE_URL') ||
      process.env.SILICONFLOW_BASE_URL ||
      'https://api.siliconflow.cn/v1';
    this.baseUrl = rawUrl.replace(/\/+$/, '');
  }

  /**
   * 单文本查询语义向量计算（带 L1 LRU + L2 Redis 10 分钟短缓存与同 Query 并发去重）
   */
  async embedQuery(text: string): Promise<number[]> {
    const normalized = text.trim();
    const cacheHash = this.buildQueryCacheHash(normalized);

    const memoryHit = this.readMemoryCache(cacheHash);
    if (memoryHit) {
      return [...memoryHit];
    }

    const inflight = this.inflightQueries.get(cacheHash);
    if (inflight) {
      const sharedVector = await inflight;
      return [...sharedVector];
    }

    const promise = this.resolveAndCacheQueryVector(text, cacheHash);
    this.inflightQueries.set(cacheHash, promise);
    try {
      const vector = await promise;
      return [...vector];
    } finally {
      this.inflightQueries.delete(cacheHash);
    }
  }

  private buildQueryCacheHash(normalizedText: string): string {
    return createHash('sha256')
      .update(`${this.modelName}\0${normalizedText}`)
      .digest('hex');
  }

  private readMemoryCache(cacheHash: string): number[] | null {
    const entry = this.queryMemoryCache.get(cacheHash);
    if (!entry) return null;

    if (entry.expiresAt <= Date.now()) {
      this.queryMemoryCache.delete(cacheHash);
      return null;
    }

    // 刷新 Map 迭代顺序以维持 LRU 语义
    this.queryMemoryCache.delete(cacheHash);
    this.queryMemoryCache.set(cacheHash, entry);
    return entry.vector;
  }

  private writeMemoryCache(cacheHash: string, vector: number[]): void {
    if (this.queryMemoryCache.has(cacheHash)) {
      this.queryMemoryCache.delete(cacheHash);
    }
    while (
      this.queryMemoryCache.size >= EmbeddingService.QUERY_CACHE_MAX_ENTRIES
    ) {
      const oldest = this.queryMemoryCache.keys().next();
      if (oldest.done) break;
      this.queryMemoryCache.delete(oldest.value);
    }
    this.queryMemoryCache.set(cacheHash, {
      vector: [...vector],
      expiresAt: Date.now() + EmbeddingService.QUERY_CACHE_TTL_MS,
    });
  }

  private async resolveAndCacheQueryVector(
    rawText: string,
    cacheHash: string,
  ): Promise<number[]> {
    const redisKey = `${EmbeddingService.REDIS_QUERY_KEY_PREFIX}${cacheHash}`;
    if (this.redisService?.isReady()) {
      try {
        const cachedRaw = await this.redisService.get(redisKey);
        if (cachedRaw) {
          const parsed: unknown = JSON.parse(cachedRaw);
          if (
            Array.isArray(parsed) &&
            parsed.length === EmbeddingService.VECTOR_DIMENSION &&
            typeof parsed[0] === 'number'
          ) {
            const vec = parsed as number[];
            this.writeMemoryCache(cacheHash, vec);
            return vec;
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`读取 Redis Query Embedding 缓存失败: ${msg}`);
      }
    }

    const results = await this.embedDocuments([rawText]);
    const vector = results[0];
    this.writeMemoryCache(cacheHash, vector);

    if (this.redisService?.isReady()) {
      try {
        await this.redisService.set(redisKey, JSON.stringify(vector), {
          EX: EmbeddingService.QUERY_CACHE_TTL_SECONDS,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`写入 Redis Query Embedding 缓存失败: ${msg}`);
      }
    }

    return vector;
  }

  /**
   * 批量文本向量计算（支持自动切分 batch 批次并回调进度）
   */
  async embedDocuments(
    texts: string[],
    batchSize = 16,
    onBatchComplete?: (
      processed: number,
      total: number,
    ) => Promise<void> | void,
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    if (!this.apiKey) {
      this.logger.error('未配置 SILICONFLOW_API_KEY，无法调用 Embedding 服务');
      throw new Error('未配置 SILICONFLOW_API_KEY，无法计算向量');
    }

    const allEmbeddings: number[][] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const batchVectors = await this.callSiliconFlowApi(batch);
      allEmbeddings.push(...batchVectors);
      if (onBatchComplete) {
        await onBatchComplete(allEmbeddings.length, texts.length);
      }
    }

    return allEmbeddings;
  }

  /**
   * 调用 SiliconFlow OpenAI 兼容 Embedding 端点
   */
  private async callSiliconFlowApi(inputs: string[]): Promise<number[][]> {
    const url = `${this.baseUrl}/embeddings`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.modelName,
        input: inputs,
        encoding_format: 'float',
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      this.logger.error(
        `SiliconFlow Embedding API 调用失败 [${response.status}]: ${errText}`,
      );
      throw new Error(
        `Embedding 服务响应异常 (${response.status}): ${errText}`,
      );
    }

    const data = (await response.json()) as SiliconFlowEmbeddingResponse;
    if (!data?.data || !Array.isArray(data.data)) {
      throw new Error('Embedding API 返回格式不合法');
    }

    // 保证按照 index 严格排序
    const sorted = [...data.data].sort((a, b) => a.index - b.index);
    return sorted.map((item) => {
      const vec: number[] = item.embedding;
      return this.normalizeVector(vec);
    });
  }

  /**
   * 向量 L2 范数归一化，确保点积精确等于余弦相似度
   */
  private normalizeVector(v: number[]): number[] {
    let sumSquares = 0;
    for (let i = 0; i < v.length; i++) {
      sumSquares += v[i] * v[i];
    }
    const norm = Math.sqrt(sumSquares);
    if (norm === 0) return v;
    return v.map((val) => val / norm);
  }
}
