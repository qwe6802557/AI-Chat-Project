import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import OpenAI from 'openai';
import type { AiProvider } from '../../ai-provider/entities/ai-provider.entity';
import { normalizeAndValidateBaseUrl } from '../../ai-provider/utils/provider-url.util';
import type {
  IProviderAdapter,
  ProviderHealthCheckResult,
} from './provider-adapter.interface';
import type {
  ChatMessage,
  CompletionChunk,
  CompletionOptions,
  CompletionResponse,
} from '../types/completion.types';
import {
  buildPromptCacheAndEffortEnhancement,
  isPromptCacheOrEffortRejectedError,
} from '../utils/prompt-cache-and-effort.util';

export interface UpstreamModelDescriptor {
  id: string;
  ownedBy?: string;
}

const readReasoningField = (carrier: unknown): string => {
  if (!carrier || typeof carrier !== 'object') {
    return '';
  }

  const record = carrier as Record<string, unknown>;
  if (typeof record.reasoning_content === 'string') {
    return record.reasoning_content;
  }
  if (typeof record.reasoning === 'string') {
    return record.reasoning;
  }
  return '';
};

/**
 * 判断模型上游是否已弃用 temperature 参数（实测 Anthropic Claude 5.x 如 haiku-5.5 会拒绝 temperature）
 */
const shouldOmitTemperature = (model: string): boolean => {
  return /^anthropic\/claude-(haiku|sonnet|opus|fable)-5(\.|$)/i.test(
    model.trim(),
  );
};

/**
 * 提取 OpenAI 兼容 usage 中的缓存命中输入 Token 数
 */
const readCachedPromptTokens = (usage: unknown): number | undefined => {
  if (!usage || typeof usage !== 'object') {
    return undefined;
  }
  const record = usage as Record<string, unknown>;
  const details = record.prompt_tokens_details as
    | Record<string, unknown>
    | undefined;
  const cached =
    typeof details?.cached_tokens === 'number'
      ? details.cached_tokens
      : typeof record.cache_read_input_tokens === 'number'
        ? record.cache_read_input_tokens
        : undefined;
  return cached !== undefined && cached > 0 ? cached : undefined;
};

const normalizeOpenAiError = (
  providerName: string,
  error: unknown,
  context: 'request' | 'health-check',
): Error => {
  if (error instanceof OpenAI.APIError) {
    if (error.status === 401 || error.status === 403) {
      return new Error(`${providerName} 鉴权失败 (${error.status})：API Key 无效或权限不足`);
    }
    if (context === 'health-check' && error.status === 404) {
      return new Error(
        `${providerName} 未提供兼容 /models 接口 (404)，请核对 Base URL 是否包含 /v1`,
      );
    }
    return new Error(`${providerName} 上游异常 (${error.status ?? 'API'}): ${error.message}`);
  }

  const message = error instanceof Error ? error.message : String(error);
  return error instanceof Error ? error : new Error(message);
};

/**
 * 通用动态 OpenAI 兼容协议适配器，支持流式思维链、多模态看图、Tool Calling 与探活
 */
export class OpenAICompatibleAdapter implements IProviderAdapter {
  readonly providerName: string;
  readonly isConfigured: boolean;
  private readonly logger: Logger;
  private readonly client: OpenAI;
  /** 记录对显式 cache_control / reasoning_effort 返回 400 的模型键，避免重复试错 */
  private readonly unsupportedEnhancementModels = new Set<string>();

  constructor(options: {
    providerName: string;
    baseUrl: string;
    apiKey: string;
    client?: OpenAI;
  }) {
    this.providerName = options.providerName;
    this.logger = new Logger(`OpenAICompatibleAdapter:${options.providerName}`);
    this.client =
      options.client ??
      new OpenAI({
        apiKey: options.apiKey,
        baseURL: options.baseUrl,
      });
    this.isConfigured = Boolean(options.baseUrl.trim() && options.apiKey.trim());
  }

  async createChatCompletion(
    messages: ChatMessage[],
    model: string,
    options?: CompletionOptions,
  ): Promise<CompletionResponse> {
    const modelKey = model.trim().toLowerCase();
    const skipEnhancements = this.unsupportedEnhancementModels.has(modelKey);
    const enhanced = buildPromptCacheAndEffortEnhancement({
      model,
      messages,
      options,
      skipEnhancements,
    });
    const buildBody = (useEnhanced: boolean): Record<string, unknown> => ({
      model,
      messages: (useEnhanced ? enhanced.messages : messages) as OpenAI.Chat.ChatCompletionMessageParam[],
      ...(!shouldOmitTemperature(model)
        ? { temperature: options?.temperature ?? 0.7 }
        : {}),
      max_tokens: options?.maxTokens ?? 8192,
      stream: false,
      ...((useEnhanced ? enhanced.tools : options?.tools)?.length
        ? { tools: useEnhanced ? enhanced.tools : options?.tools }
        : {}),
      ...(options?.toolChoice ? { tool_choice: options.toolChoice } : {}),
      ...(useEnhanced && enhanced.reasoningEffort
        ? { reasoning_effort: enhanced.reasoningEffort }
        : {}),
    });

    try {
      this.logger.log(`调用 ${this.providerName} 模型: ${model}`);
      const completion = await this.client.chat.completions.create(
        buildBody(enhanced.hasEnhancements) as unknown as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming,
        options?.abortSignal ? { signal: options.abortSignal } : undefined,
      );

      return this.transformResponse(completion, model);
    } catch (error) {
      if (
        enhanced.hasEnhancements &&
        error instanceof OpenAI.APIError &&
        isPromptCacheOrEffortRejectedError(error.status, error.message)
      ) {
        this.unsupportedEnhancementModels.add(modelKey);
        this.logger.warn(
          `${this.providerName} 模型 ${model} 不兼容 cache_control/reasoning_effort，自动剥离重试`,
        );
        const completion = await this.client.chat.completions.create(
          buildBody(false) as unknown as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming,
          options?.abortSignal ? { signal: options.abortSignal } : undefined,
        );
        return this.transformResponse(completion, model);
      }
      throw normalizeOpenAiError(this.providerName, error, 'request');
    }
  }

  async createStreamChatCompletion(
    messages: ChatMessage[],
    model: string,
    options?: CompletionOptions,
  ): Promise<AsyncIterable<CompletionChunk>> {
    const modelKey = model.trim().toLowerCase();
    const skipEnhancements = this.unsupportedEnhancementModels.has(modelKey);
    const enhanced = buildPromptCacheAndEffortEnhancement({
      model,
      messages,
      options,
      skipEnhancements,
    });
    const buildStreamPayload = (
      useEnhanced: boolean,
      includeUsageOption: boolean,
    ): Record<string, unknown> => ({
      model,
      messages: (useEnhanced ? enhanced.messages : messages) as OpenAI.Chat.ChatCompletionMessageParam[],
      ...(!shouldOmitTemperature(model)
        ? { temperature: options?.temperature ?? 0.7 }
        : {}),
      max_tokens: options?.maxTokens ?? 8192,
      stream: true,
      ...(includeUsageOption ? { stream_options: { include_usage: true } } : {}),
      ...((useEnhanced ? enhanced.tools : options?.tools)?.length
        ? { tools: useEnhanced ? enhanced.tools : options?.tools }
        : {}),
      ...(options?.toolChoice ? { tool_choice: options.toolChoice } : {}),
      ...(useEnhanced && enhanced.reasoningEffort
        ? { reasoning_effort: enhanced.reasoningEffort }
        : {}),
    });

    try {
      this.logger.log(`调用 ${this.providerName} 流式模型: ${model}`);
      const stream = await this.client.chat.completions.create(
        buildStreamPayload(
          enhanced.hasEnhancements,
          true,
        ) as unknown as OpenAI.Chat.ChatCompletionCreateParamsStreaming,
        options?.abortSignal ? { signal: options.abortSignal } : undefined,
      );
      return this.transformStream(stream);
    } catch (error) {
      if (
        enhanced.hasEnhancements &&
        error instanceof OpenAI.APIError &&
        isPromptCacheOrEffortRejectedError(error.status, error.message)
      ) {
        this.unsupportedEnhancementModels.add(modelKey);
        this.logger.warn(
          `${this.providerName} 流式模型 ${model} 不兼容 cache_control/reasoning_effort，自动剥离重试`,
        );
        const fallbackStream = await this.client.chat.completions.create(
          buildStreamPayload(
            false,
            true,
          ) as unknown as OpenAI.Chat.ChatCompletionCreateParamsStreaming,
          options?.abortSignal ? { signal: options.abortSignal } : undefined,
        );
        return this.transformStream(fallbackStream);
      }
      if (
        error instanceof OpenAI.APIError &&
        error.status === 400 &&
        /stream_options|include_usage/i.test(error.message)
      ) {
        const stream = await this.client.chat.completions.create(
          buildStreamPayload(
            enhanced.hasEnhancements && !this.unsupportedEnhancementModels.has(modelKey),
            false,
          ) as unknown as OpenAI.Chat.ChatCompletionCreateParamsStreaming,
          options?.abortSignal ? { signal: options.abortSignal } : undefined,
        );
        return this.transformStream(stream);
      }

      throw normalizeOpenAiError(this.providerName, error, 'request');
    }
  }

  async healthCheck(options?: {
    timeoutMs?: number;
  }): Promise<ProviderHealthCheckResult> {
    const startTime = Date.now();
    const models = await this.listModels(options);
    return {
      status: 'up',
      responseTimeMs: Date.now() - startTime,
      modelCount: models.length,
      sampleModelId: models[0]?.id,
    };
  }

  /**
   * 零 Token 拉取上游可用模型清单
   */
  async listModels(options?: {
    timeoutMs?: number;
  }): Promise<UpstreamModelDescriptor[]> {
    const abortController = new AbortController();
    const timeoutMs = options?.timeoutMs ?? 8000;
    const timeoutHandle = setTimeout(() => abortController.abort(), timeoutMs);

    try {
      const page = await this.client.models.list({
        signal: abortController.signal,
      });

      const deduped = new Map<string, UpstreamModelDescriptor>();
      for (const item of page.data || []) {
        const id = typeof item?.id === 'string' ? item.id.trim() : '';
        if (!id || deduped.has(id)) {
          continue;
        }
        deduped.set(id, {
          id,
          ownedBy: typeof item.owned_by === 'string' ? item.owned_by : undefined,
        });
      }

      return Array.from(deduped.values()).sort((a, b) =>
        a.id.localeCompare(b.id),
      );
    } catch (error) {
      throw normalizeOpenAiError(this.providerName, error, 'health-check');
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  private transformResponse(
    completion: OpenAI.Chat.ChatCompletion,
    fallbackModel: string,
  ): CompletionResponse {
    const firstChoice = completion.choices?.[0];
    const message = firstChoice?.message;
    const promptTokens = completion.usage?.prompt_tokens || 0;
    const completionTokens = completion.usage?.completion_tokens || 0;
    const totalTokens =
      completion.usage?.total_tokens || promptTokens + completionTokens;
    const cachedPromptTokens = readCachedPromptTokens(completion.usage);
    const rawReasoning = readReasoningField(message);

    return {
      content: typeof message?.content === 'string' ? message.content : '',
      model: completion.model || fallbackModel,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
        ...(cachedPromptTokens !== undefined ? { cachedPromptTokens } : {}),
      },
      reasoning: rawReasoning
        ? {
            mode: 'raw',
            source: 'provider_block',
            content: rawReasoning,
          }
        : null,
      toolCalls: message?.tool_calls as CompletionResponse['toolCalls'],
    };
  }

  private async *transformStream(
    stream: AsyncIterable<OpenAI.Chat.ChatCompletionChunk>,
  ): AsyncIterable<CompletionChunk> {
    let hasEmittedReasoningStart = false;

    for await (const chunk of stream) {
      const firstChoice = chunk.choices?.[0];
      const delta = firstChoice?.delta;
      const finishReason = firstChoice?.finish_reason ?? undefined;
      const reasoningDelta = readReasoningField(delta);

      if (reasoningDelta) {
        if (!hasEmittedReasoningStart) {
          hasEmittedReasoningStart = true;
          yield {
            type: 'reasoning_start',
            reasoning: {
              mode: 'raw',
              source: 'provider_block',
              content: '',
            },
          };
        }

        yield {
          type: 'reasoning_delta',
          delta: { content: reasoningDelta },
          reasoning: {
            mode: 'raw',
            source: 'provider_block',
            content: reasoningDelta,
          },
        };
      }

      const contentDelta = typeof delta?.content === 'string' ? delta.content : '';
      const hasToolCalls =
        Array.isArray(delta?.tool_calls) && delta.tool_calls.length > 0;

      if (contentDelta || hasToolCalls || finishReason) {
        if (hasEmittedReasoningStart && (contentDelta || hasToolCalls)) {
          hasEmittedReasoningStart = false;
          yield {
            type: 'reasoning_done',
            reasoning: {
              mode: 'raw',
              source: 'provider_block',
              content: '',
            },
          };
        }

        yield {
          type: 'answer_delta',
          delta: {
            content: contentDelta,
            role: typeof delta?.role === 'string' ? delta.role : undefined,
            tool_calls: delta?.tool_calls as CompletionChunk['delta'] extends infer D
              ? D extends { tool_calls?: infer T }
                ? T
                : never
              : never,
          },
          finish_reason: finishReason,
        };
      }

      if (chunk.usage) {
        if (hasEmittedReasoningStart) {
          hasEmittedReasoningStart = false;
          yield {
            type: 'reasoning_done',
            reasoning: {
              mode: 'raw',
              source: 'provider_block',
              content: '',
            },
          };
        }

        const promptTokens = chunk.usage.prompt_tokens || 0;
        const completionTokens = chunk.usage.completion_tokens || 0;
        const cachedPromptTokens = readCachedPromptTokens(chunk.usage);
        yield {
          type: 'done',
          delta: {},
          usage: {
            promptTokens,
            completionTokens,
            totalTokens: chunk.usage.total_tokens || promptTokens + completionTokens,
            ...(cachedPromptTokens !== undefined ? { cachedPromptTokens } : {}),
          },
          finish_reason: finishReason,
        };
      }
    }

    if (hasEmittedReasoningStart) {
      yield {
        type: 'reasoning_done',
        reasoning: {
          mode: 'raw',
          source: 'provider_block',
          content: '',
        },
      };
    }
  }
}

/**
 * 动态 OpenAI 兼容适配器实例注册表，按凭据指纹缓存并在变更时失效
 */
@Injectable()
export class DynamicOpenAIAdapterRegistry {
  private readonly cache = new Map<
    string,
    { fingerprint: string; adapter: OpenAICompatibleAdapter }
  >();

  isConfigured(provider: AiProvider): boolean {
    return (
      provider.adapterType === 'openai_compatible' &&
      Boolean(provider.baseUrl?.trim() && provider.apiKey?.trim())
    );
  }

  getOrCreate(provider: AiProvider): OpenAICompatibleAdapter {
    if (provider.adapterType !== 'openai_compatible') {
      throw new BadRequestException(
        `供应商 ${provider.name} 非动态 OpenAI 兼容模式`,
      );
    }

    const baseUrl = normalizeAndValidateBaseUrl(provider.baseUrl || '');
    const apiKey = typeof provider.apiKey === 'string' ? provider.apiKey.trim() : '';
    if (!apiKey) {
      throw new BadRequestException(
        `动态供应商 ${provider.name} 未配置有效 API Key`,
      );
    }

    const fingerprint = crypto
      .createHash('sha256')
      .update(`${baseUrl}\n${apiKey}`)
      .digest('hex');

    const cached = this.cache.get(provider.id);
    if (cached && cached.fingerprint === fingerprint) {
      return cached.adapter;
    }

    const adapter = new OpenAICompatibleAdapter({
      providerName: provider.name,
      baseUrl,
      apiKey,
    });
    this.cache.set(provider.id, { fingerprint, adapter });
    return adapter;
  }

  createEphemeral(params: {
    providerName: string;
    baseUrl: string;
    apiKey: string;
  }): OpenAICompatibleAdapter {
    const baseUrl = normalizeAndValidateBaseUrl(params.baseUrl);
    const apiKey = params.apiKey.trim();
    if (!apiKey) {
      throw new BadRequestException('API Key 不能为空');
    }

    return new OpenAICompatibleAdapter({
      providerName: params.providerName,
      baseUrl,
      apiKey,
    });
  }

  invalidate(providerId: string): void {
    this.cache.delete(providerId);
  }
}
