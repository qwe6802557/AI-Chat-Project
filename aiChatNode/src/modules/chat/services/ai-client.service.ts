import { Injectable, Logger, Optional } from '@nestjs/common';
import { AiModel } from '../../ai-provider/entities/ai-model.entity';
import { AiProvider } from '../../ai-provider/entities/ai-provider.entity';
import { AiModelService } from '../../ai-provider/ai-model.service';
import { AiProviderService } from '../../ai-provider/ai-provider.service';
import { TestProviderConnectionDto } from '../../ai-provider/dto/test-provider-connection.dto';
import { FetchProviderModelsDto } from '../../ai-provider/dto/fetch-provider-models.dto';
import {
  ChatMessage,
  CompletionChunk,
  CompletionOptions,
  CompletionResponse,
  ModelLatencyResult,
} from '../types/completion.types';
import { resolveModelReasoningProfile } from '../utils/reasoning-profile.util';
import { TraceContextService } from '../../observability/services/trace-context.service';
import { AiAdapterRouterService } from './ai-adapter-router.service';
import {
  formatUnknownError,
  ProviderCircuitHealthService,
  type CircuitBreakerState,
  type ProviderHealthStatus,
} from './provider-circuit-health.service';
import { ModelFailoverResolverService } from './model-failover-resolver.service';
import { ReasoningStreamNormalizerService } from './reasoning-stream-normalizer.service';
import { ProviderProbeService } from './provider-probe.service';

export type { CircuitBreakerState, ProviderHealthStatus };

/**
 * AI 客户端统一门面服务：
 * 编排模型/供应商查询、熔断降级、思维链归一化及上游探针能力
 */
@Injectable()
export class AIClientService {
  private readonly logger = new Logger(AIClientService.name);
  private readonly STREAM_RATE_LIMIT_RETRY_DELAYS_MS = [2500, 5000];

  constructor(
    private readonly aiModelService: AiModelService,
    private readonly aiProviderService: AiProviderService,
    private readonly adapterRouter: AiAdapterRouterService,
    private readonly circuitHealth: ProviderCircuitHealthService,
    private readonly failoverResolver: ModelFailoverResolverService,
    private readonly reasoningNormalizer: ReasoningStreamNormalizerService,
    private readonly providerProbe: ProviderProbeService,
    @Optional()
    private readonly traceContext?: TraceContextService,
  ) {}

  isProviderCircuitOpen(providerName: string): boolean {
    return this.circuitHealth.isProviderCircuitOpen(providerName);
  }

  recordProviderFailure(providerName: string): void {
    this.circuitHealth.recordProviderFailure(providerName);
  }

  recordProviderSuccess(providerName: string): void {
    this.circuitHealth.recordProviderSuccess(providerName);
  }

  isRateLimitError(error: unknown): boolean {
    return this.circuitHealth.isRateLimitError(error);
  }

  isTransientProviderError(error: unknown): boolean {
    return this.circuitHealth.isTransientProviderError(error);
  }

  isProviderConfigured(provider: AiProvider): boolean {
    return this.adapterRouter.isProviderConfigured(provider);
  }

  findFallbackCandidates(
    primaryModelId: string,
    primaryProviderName: string,
    options?: { requireVision?: boolean },
  ): Promise<AiModel[]> {
    return this.failoverResolver.findFallbackCandidates(
      primaryModelId,
      primaryProviderName,
      options,
    );
  }

  findFallbackModel(
    primaryModelId: string,
    primaryProviderName: string,
    options?: { requireVision?: boolean },
  ): Promise<AiModel | null> {
    return this.failoverResolver.findFallbackModel(
      primaryModelId,
      primaryProviderName,
      options,
    );
  }

  private delayWithAbort(ms: number, abortSignal?: AbortSignal): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      if (abortSignal?.aborted) {
        reject(new Error('请求已中止'));
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        reject(new Error('请求已中止'));
      };
      const timer = setTimeout(() => {
        abortSignal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      abortSignal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /**
   * 创建聊天补全（非流式，支持熔断与热降级）
   */
  async createChatCompletion(
    modelId: string,
    messages: ChatMessage[],
    options?: CompletionOptions,
  ): Promise<CompletionResponse> {
    if (!this.traceContext) {
      return this.executeTracedChatCompletion(modelId, messages, options);
    }
    return this.traceContext.withSpan(
      {
        spanType: 'llm',
        name: `LLM · ${modelId}`,
        modelId,
        input: messages.slice(-2),
      },
      async (recorder) => {
        const res = await this.executeTracedChatCompletion(
          modelId,
          messages,
          options,
        );
        recorder?.setModelId(res.model || modelId);
        recorder?.setUsage({
          promptTokens: res.usage?.promptTokens || 0,
          completionTokens: res.usage?.completionTokens || 0,
          estimatedCredits: res.usage?.estimatedTotalCost || 0,
        });
        recorder?.setOutput(res.content);
        if (res.failover) {
          recorder?.mergeMetadata({ failover: res.failover });
        }
        return res;
      },
    );
  }

  private async executeTracedChatCompletion(
    modelId: string,
    messages: ChatMessage[],
    options?: CompletionOptions,
  ): Promise<CompletionResponse> {
    const model = await this.aiModelService.findByModelId(modelId, true, true);
    const { providerName, upstreamModelId } =
      this.adapterRouter.validateActiveModelAndResolveUpstream(model, modelId);

    if (this.circuitHealth.isProviderCircuitOpen(providerName)) {
      this.logger.warn(
        `供应商 ${providerName} 处于熔断冷却中，自动调度备用通道`,
      );
      const fallback = await this.failoverResolver.findFallbackModel(
        modelId,
        providerName,
        { requireVision: this.adapterRouter.hasImageContent(messages) },
      );
      if (fallback) {
        return this.failoverResolver.executeChatCompletionWithFailover(
          fallback,
          messages,
          options,
          {
            primaryModelId: modelId,
            primaryProviderName: providerName,
            reason: `供应商 ${providerName} 处于熔断冷却中`,
          },
          this.logger,
        );
      }
    }

    try {
      this.logger.log(
        `使用供应商: ${providerName}, 模型: ${model.modelName} (${modelId})`,
      );

      const adapter = this.adapterRouter.resolveAdapter(model.provider);
      const reasoningProfile = resolveModelReasoningProfile({
        providerName,
        adapterType: model.provider.adapterType,
        supportsReasoning: model.supportsReasoning,
        modelId,
      });

      const completion = await adapter.createChatCompletion(
        messages,
        upstreamModelId,
        options,
      );
      this.circuitHealth.recordProviderSuccess(providerName);
      await this.aiProviderService.incrementAccessCount(model.provider.id);

      const normalized = this.reasoningNormalizer.normalizeCompletionResponse(
        completion,
        reasoningProfile,
        this.logger,
      );

      return {
        ...normalized,
        model: model.modelId || modelId,
        usage: this.reasoningNormalizer.buildUsageWithEstimatedCost(
          completion.usage,
          {
            inputPrice: Number(model.inputPrice || 0),
            outputPrice: Number(model.outputPrice || 0),
            pricingRule: model.plazaMeta?.pricingRule,
          },
        ),
      };
    } catch (error: unknown) {
      if (this.circuitHealth.isTransientProviderError(error)) {
        this.circuitHealth.recordProviderFailure(providerName);
        const fallback = await this.failoverResolver.findFallbackModel(
          modelId,
          providerName,
          { requireVision: this.adapterRouter.hasImageContent(messages) },
        );
        if (fallback) {
          const reason = formatUnknownError(error);
          this.logger.warn(
            `主模型 ${modelId} (${providerName}) 异常: ${reason}，启动热切换降级至 ${fallback.modelName} (${fallback.modelId})`,
          );
          return this.failoverResolver.executeChatCompletionWithFailover(
            fallback,
            messages,
            options,
            {
              primaryModelId: modelId,
              primaryProviderName: providerName,
              reason,
            },
            this.logger,
          );
        }
      }
      throw error;
    }
  }

  /**
   * 创建流式聊天补全（支持 429 短退避重试、熔断与多候选热降级）
   */
  async createStreamChatCompletion(
    modelId: string,
    messages: ChatMessage[],
    options?: CompletionOptions,
  ): Promise<AsyncIterable<CompletionChunk>> {
    const rawStream = await this.executeRawStreamChatCompletion(
      modelId,
      messages,
      options,
    );
    if (!this.traceContext) {
      return rawStream;
    }
    return this.traceContext.wrapAsyncIterableSpan(
      {
        spanType: 'llm',
        name: `LLM Stream · ${modelId}`,
        modelId,
        input: messages.slice(-2),
      },
      rawStream as unknown as Parameters<
        TraceContextService['wrapAsyncIterableSpan']
      >[1],
    ) as unknown as AsyncIterable<CompletionChunk>;
  }

  private async executeRawStreamChatCompletion(
    modelId: string,
    messages: ChatMessage[],
    options?: CompletionOptions,
  ): Promise<AsyncIterable<CompletionChunk>> {
    const model = await this.aiModelService.findByModelId(modelId, true, true);
    const { providerName, upstreamModelId } =
      this.adapterRouter.validateActiveModelAndResolveUpstream(model, modelId);

    if (this.circuitHealth.isProviderCircuitOpen(providerName)) {
      this.logger.warn(
        `供应商 ${providerName} 处于熔断冷却中，流式自动调度备用通道`,
      );
      const candidates = await this.failoverResolver.findFallbackCandidates(
        modelId,
        providerName,
        { requireVision: this.adapterRouter.hasImageContent(messages) },
      );
      if (candidates.length > 0) {
        return this.failoverResolver.executeStreamFailoverCandidates(
          candidates,
          messages,
          options,
          {
            primaryModelId: modelId,
            primaryProviderName: providerName,
            reason: `供应商 ${providerName} 处于熔断冷却中`,
          },
          this.logger,
        );
      }
    }

    const adapter = this.adapterRouter.resolveAdapter(model.provider);
    const reasoningProfile = resolveModelReasoningProfile({
      providerName,
      adapterType: model.provider.adapterType,
      supportsReasoning: model.supportsReasoning,
      modelId,
    });
    const maxRateLimitRetries = this.STREAM_RATE_LIMIT_RETRY_DELAYS_MS.length;
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRateLimitRetries; attempt += 1) {
      try {
        this.logger.log(
          `使用供应商: ${providerName}, 模型: ${model.modelName} (${modelId}) - 流式模式`,
        );
        await this.aiProviderService.incrementAccessCount(model.provider.id);
        const stream = await adapter.createStreamChatCompletion(
          messages,
          upstreamModelId,
          options,
        );
        this.circuitHealth.recordProviderSuccess(providerName);
        return this.reasoningNormalizer.decorateStreamWithEstimatedCost(
          this.reasoningNormalizer.normalizeStreamWithReasoning(
            stream,
            reasoningProfile,
            this.logger,
          ),
          {
            inputPrice: Number(model.inputPrice || 0),
            outputPrice: Number(model.outputPrice || 0),
            pricingRule: model.plazaMeta?.pricingRule,
          },
        );
      } catch (error: unknown) {
        lastError = error;
        if (
          this.circuitHealth.isRateLimitError(error) &&
          attempt < maxRateLimitRetries &&
          !options?.abortSignal?.aborted
        ) {
          const delayMs = this.STREAM_RATE_LIMIT_RETRY_DELAYS_MS[attempt];
          this.logger.warn(
            `主模型 ${modelId} (${providerName}) 触发 429 限流，等待 ${delayMs}ms 后执行第 ${attempt + 1} 次原模型重试`,
          );
          await this.delayWithAbort(delayMs, options?.abortSignal);
          continue;
        }
        break;
      }
    }

    if (this.circuitHealth.isTransientProviderError(lastError)) {
      this.circuitHealth.recordProviderFailure(providerName);
      const candidates = await this.failoverResolver.findFallbackCandidates(
        modelId,
        providerName,
        { requireVision: this.adapterRouter.hasImageContent(messages) },
      );
      if (candidates.length > 0) {
        return this.failoverResolver.executeStreamFailoverCandidates(
          candidates,
          messages,
          options,
          {
            primaryModelId: modelId,
            primaryProviderName: providerName,
            reason: lastError ? formatUnknownError(lastError) : '上游服务异常',
          },
          this.logger,
        );
      }
    }
    throw lastError;
  }

  getAvailableModels() {
    return this.aiModelService.findActiveModels(true);
  }

  checkProvidersHealth(options?: {
    activeOnly?: boolean;
    timeoutMs?: number;
    cacheTtlSeconds?: number;
    bypassCache?: boolean;
  }): Promise<ProviderHealthStatus[]> {
    return this.circuitHealth.checkProvidersHealth(options);
  }

  invalidateProviderCache(providerId: string): Promise<void> {
    return this.circuitHealth.invalidateProviderCache(providerId);
  }

  testProviderConnection(dto: TestProviderConnectionDto) {
    return this.providerProbe.testProviderConnection(dto);
  }

  fetchUpstreamProviderModels(dto: FetchProviderModelsDto) {
    return this.providerProbe.fetchUpstreamProviderModels(dto);
  }

  testModelLatency(idOrModelId: string): Promise<ModelLatencyResult> {
    return this.providerProbe.testModelLatency(idOrModelId);
  }
}
