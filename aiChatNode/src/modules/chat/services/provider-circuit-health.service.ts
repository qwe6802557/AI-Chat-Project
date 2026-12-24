import { Injectable, Logger } from '@nestjs/common';
import { IProviderAdapter } from '../adapters/provider-adapter.interface';
import { AiProviderService } from '../../ai-provider/ai-provider.service';
import { RedisService } from '../../../common/redis/redis.service';
import { AiAdapterRouterService } from './ai-adapter-router.service';

export interface CircuitBreakerState {
  failureCount: number;
  circuitOpenUntil: number;
}

export interface ProviderHealthStatus {
  providerId: string;
  name: string;
  isActive: boolean;
  isConfigured: boolean;
  status: 'up' | 'down';
  cached: boolean;
  checkedAt: string;
  message?: string;
  responseTimeMs?: number;
  modelCount?: number;
  sampleModelId?: string;
}

/** 安全提取未知异常的可读消息 */
export function formatUnknownError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (error === null || error === undefined) {
    return '未知异常';
  }
  try {
    return JSON.stringify(error) || '未知异常';
  } catch {
    return '未知异常';
  }
}

/** 安全提取异常上的 HTTP 状态码 */
export function extractErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const record = error as Record<string, unknown>;
  if (typeof record.status === 'number') {
    return record.status;
  }
  if (typeof record.statusCode === 'number') {
    return record.statusCode;
  }
  const response = record.response;
  if (response && typeof response === 'object') {
    const responseStatus = (response as Record<string, unknown>).status;
    if (typeof responseStatus === 'number') {
      return responseStatus;
    }
  }
  return undefined;
}

/** 安全提取嵌套的上游错误消息（如 error.error.message） */
export function extractNestedErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const nested = (error as Record<string, unknown>).error;
    if (nested && typeof nested === 'object') {
      const nestedMsg = (nested as Record<string, unknown>).message;
      if (typeof nestedMsg === 'string' && nestedMsg.trim()) {
        return nestedMsg;
      }
    }
  }
  return formatUnknownError(error);
}

const QUOTA_OR_ORDER_KEYWORDS = [
  'no valid authorization',
  'lacks an active order',
  'insufficient quota',
  'order is invalid',
  'quota exceeded',
  '缺少有效模型订单',
  '免费额度已过期',
  '未授权该模型',
  '额度不足',
];

const TRANSIENT_ERROR_KEYWORDS = [
  'rate limit',
  'too many requests',
  '429',
  '502 bad gateway',
  '503 service unavailable',
  '504 gateway timeout',
  'overloaded',
  'econnrefused',
  'etimedout',
  'fetch failed',
  'network error',
  ...QUOTA_OR_ORDER_KEYWORDS,
];

/**
 * 供应商熔断器、瞬时异常识别与 Redis 健康检查缓存服务
 */
@Injectable()
export class ProviderCircuitHealthService {
  private readonly logger = new Logger(ProviderCircuitHealthService.name);
  private readonly circuitBreakers = new Map<string, CircuitBreakerState>();
  private static readonly CIRCUIT_FAILURE_THRESHOLD = 3;
  private static readonly CIRCUIT_COOLING_PERIOD_MS = 60 * 1000;
  private static readonly DEFAULT_HEALTH_CACHE_TTL_SECONDS = 60;

  constructor(
    private readonly aiProviderService: AiProviderService,
    private readonly redisService: RedisService,
    private readonly adapterRouter: AiAdapterRouterService,
  ) {}

  /** 判断指定供应商当前是否处于熔断冷却态 */
  isProviderCircuitOpen(providerName: string): boolean {
    const state = this.circuitBreakers.get(providerName.toLowerCase());
    if (!state) return false;
    return Date.now() < state.circuitOpenUntil;
  }

  /** 记录供应商异常失败，并在连续失败达到阈值时触发熔断 */
  recordProviderFailure(providerName: string): void {
    const key = providerName.toLowerCase();
    const current = this.circuitBreakers.get(key) || {
      failureCount: 0,
      circuitOpenUntil: 0,
    };
    current.failureCount++;
    if (
      current.failureCount >=
      ProviderCircuitHealthService.CIRCUIT_FAILURE_THRESHOLD
    ) {
      current.circuitOpenUntil =
        Date.now() + ProviderCircuitHealthService.CIRCUIT_COOLING_PERIOD_MS;
      this.logger.warn(
        `[熔断防护] 供应商 ${providerName} 连续故障 ${current.failureCount} 次，触发熔断，冷却至 ${new Date(current.circuitOpenUntil).toISOString()}`,
      );
    }
    this.circuitBreakers.set(key, current);
  }

  /** 记录供应商调用成功并重置熔断计数器 */
  recordProviderSuccess(providerName: string): void {
    const key = providerName.toLowerCase();
    const current = this.circuitBreakers.get(key);
    if (current && (current.failureCount > 0 || current.circuitOpenUntil > 0)) {
      this.circuitBreakers.set(key, { failureCount: 0, circuitOpenUntil: 0 });
      this.logger.log(
        `[熔断防护] 供应商 ${providerName} 调用成功，重置熔断状态`,
      );
    }
  }

  /** 判定错误是否属于上游 429 速率/并发限流异常 */
  isRateLimitError(error: unknown): boolean {
    if (!error) return false;
    if (extractErrorStatus(error) === 429) return true;
    const msg = formatUnknownError(error).toLowerCase();
    return (
      msg.includes('429') ||
      msg.includes('rate limit') ||
      msg.includes('too many requests')
    );
  }

  /** 判定错误是否属于可降级切换的上游瞬时或授权/额度异常 */
  isTransientProviderError(error: unknown): boolean {
    if (!error) return false;
    const msg = formatUnknownError(error).toLowerCase();
    const status = extractErrorStatus(error);

    if (status === 429 || status === 502 || status === 503 || status === 504) {
      return true;
    }

    if (
      status === 403 &&
      QUOTA_OR_ORDER_KEYWORDS.some((kw) => msg.includes(kw))
    ) {
      return true;
    }

    return TRANSIENT_ERROR_KEYWORDS.some((kw) => msg.includes(kw));
  }

  private buildProviderHealthCacheKey(providerId: string): string {
    return `health:provider:${providerId}`;
  }

  private async getCachedProviderHealth(
    providerId: string,
  ): Promise<ProviderHealthStatus | null> {
    try {
      const cachedValue = await this.redisService.get(
        this.buildProviderHealthCacheKey(providerId),
      );
      if (!cachedValue) {
        return null;
      }

      const parsedValue = JSON.parse(cachedValue) as ProviderHealthStatus;
      if (
        !parsedValue ||
        typeof parsedValue !== 'object' ||
        typeof parsedValue.providerId !== 'string' ||
        typeof parsedValue.name !== 'string' ||
        typeof parsedValue.status !== 'string' ||
        typeof parsedValue.checkedAt !== 'string'
      ) {
        return null;
      }

      return { ...parsedValue, cached: true };
    } catch (error) {
      this.logger.warn(
        `读取 provider 健康检查缓存失败: ${formatUnknownError(error)}`,
      );
      return null;
    }
  }

  private async setCachedProviderHealth(
    providerId: string,
    value: ProviderHealthStatus,
    ttlSeconds: number,
  ): Promise<void> {
    try {
      await this.redisService.set(
        this.buildProviderHealthCacheKey(providerId),
        JSON.stringify(value),
        { EX: ttlSeconds },
      );
    } catch (error) {
      this.logger.warn(
        `写入 provider 健康检查缓存失败: ${formatUnknownError(error)}`,
      );
    }
  }

  /** 批量探测供应商健康状态并写入 Redis 短缓存 */
  async checkProvidersHealth(options?: {
    activeOnly?: boolean;
    timeoutMs?: number;
    cacheTtlSeconds?: number;
    bypassCache?: boolean;
  }): Promise<ProviderHealthStatus[]> {
    const providers = await this.aiProviderService.findAllWithSecrets(false);
    const targetProviders =
      options?.activeOnly === false
        ? providers
        : providers.filter((provider) => provider.isActive);
    const cacheTtlSeconds =
      options?.cacheTtlSeconds ??
      ProviderCircuitHealthService.DEFAULT_HEALTH_CACHE_TTL_SECONDS;

    return Promise.all(
      targetProviders.map(async (provider) => {
        let adapter: IProviderAdapter;
        try {
          adapter = this.adapterRouter.resolveAdapter(provider);
        } catch (error) {
          const result: ProviderHealthStatus = {
            providerId: provider.id,
            name: provider.name,
            isActive: provider.isActive,
            isConfigured: false,
            status: 'down',
            cached: false,
            checkedAt: new Date().toISOString(),
            message: formatUnknownError(error),
          };
          await this.setCachedProviderHealth(
            provider.id,
            result,
            cacheTtlSeconds,
          );
          return result;
        }

        if (!options?.bypassCache) {
          const cachedResult = await this.getCachedProviderHealth(provider.id);
          if (cachedResult) return cachedResult;
        }

        try {
          const result = await adapter.healthCheck({
            timeoutMs: options?.timeoutMs,
          });
          const healthStatus: ProviderHealthStatus = {
            providerId: provider.id,
            name: provider.name,
            isActive: provider.isActive,
            isConfigured: adapter.isConfigured,
            cached: false,
            checkedAt: new Date().toISOString(),
            ...result,
          };
          await this.setCachedProviderHealth(
            provider.id,
            healthStatus,
            cacheTtlSeconds,
          );
          return healthStatus;
        } catch (error) {
          const result: ProviderHealthStatus = {
            providerId: provider.id,
            name: provider.name,
            isActive: provider.isActive,
            isConfigured: adapter.isConfigured,
            status: 'down',
            cached: false,
            checkedAt: new Date().toISOString(),
            message: formatUnknownError(error),
          };
          await this.setCachedProviderHealth(
            provider.id,
            result,
            cacheTtlSeconds,
          );
          return result;
        }
      }),
    );
  }

  /** 清理供应商动态客户端缓存与健康检查缓存 */
  async invalidateProviderCache(providerId: string): Promise<void> {
    this.adapterRouter.invalidateDynamicAdapter(providerId);
    try {
      await this.redisService.del(this.buildProviderHealthCacheKey(providerId));
    } catch {
      // 忽略缓存清理异常
    }
  }
}
