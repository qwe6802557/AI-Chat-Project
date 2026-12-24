import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CompletionChunk,
  CompletionResponse,
  CompletionUsageStats,
} from '../types/completion.types';
import {
  extractAssistantContent,
  type ExtractedAssistantReasoning,
} from '../utils/assistant-content.util';
import {
  resolveReasoningPanelTitle,
  type ModelReasoningProfile,
} from '../utils/reasoning-profile.util';
import { calculateUsageCostBreakdown } from '../utils/chat-pricing.util';
import type { AiModelTieredPricingRule } from '../../ai-provider/types/model-plaza.types';

export interface UsagePricingParams {
  inputPrice: number;
  outputPrice: number;
  pricingRule?: AiModelTieredPricingRule | null;
}

/**
 * 跨模型思维链响应/流式归一化与估算费用装饰服务
 */
@Injectable()
export class ReasoningStreamNormalizerService {
  private readonly logger = new Logger(ReasoningStreamNormalizerService.name);
  private readonly thinkTagPattern = /<think\b|<\/think>/i;

  constructor(private readonly configService: ConfigService) {}

  /** 计算用量统计并附加预估输入/输出/总费用 */
  buildUsageWithEstimatedCost(
    usage: CompletionUsageStats,
    pricing: UsagePricingParams,
  ): CompletionUsageStats {
    const promptTokens = Number(usage.promptTokens || 0);
    const completionTokens = Number(usage.completionTokens || 0);
    const totalTokens =
      Number(usage.totalTokens || 0) || promptTokens + completionTokens;
    const breakdown = calculateUsageCostBreakdown({
      promptTokens,
      completionTokens,
      cachedPromptTokens: usage.cachedPromptTokens,
      inputPrice: Number(pricing.inputPrice || 0),
      outputPrice: Number(pricing.outputPrice || 0),
      pricingRule: pricing.pricingRule,
    });

    return {
      promptTokens,
      completionTokens,
      totalTokens,
      ...(usage.cachedPromptTokens !== undefined
        ? { cachedPromptTokens: usage.cachedPromptTokens }
        : {}),
      estimatedInputCost: breakdown.estimatedInputCost,
      estimatedOutputCost: breakdown.estimatedOutputCost,
      estimatedTotalCost: breakdown.estimatedTotalCost,
    };
  }

  /** 为流式用量分片补充预估费用信息 */
  async *decorateStreamWithEstimatedCost(
    stream: AsyncIterable<CompletionChunk>,
    pricing: UsagePricingParams,
  ): AsyncIterable<CompletionChunk> {
    for await (const chunk of stream) {
      if (!chunk.usage) {
        yield chunk;
        continue;
      }

      yield {
        ...chunk,
        usage: this.buildUsageWithEstimatedCost(chunk.usage, pricing),
      };
    }
  }

  private isReasoningDebugEnabled(): boolean {
    return this.configService.get<string>('REASONING_DEBUG_ENABLED') === 'true';
  }

  private getReasoningDebugSnippetLength(): number {
    const configuredValue = Number(
      this.configService.get<string>('REASONING_DEBUG_SNIPPET_LENGTH') || '200',
    );
    if (!Number.isFinite(configuredValue) || configuredValue <= 0) {
      return 200;
    }
    return Math.min(Math.floor(configuredValue), 2000);
  }

  private logReasoningDebug(
    event: 'non-stream' | 'stream',
    profile: ModelReasoningProfile,
    content: string,
    debugLogger?: Logger,
  ): void {
    if (
      !this.isReasoningDebugEnabled() ||
      !this.thinkTagPattern.test(content)
    ) {
      return;
    }

    const snippet = content
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, this.getReasoningDebugSnippetLength());
    const targetLogger = debugLogger ?? this.logger;
    targetLogger.log(
      `[reasoning-debug][${event}] model=${profile.modelId} capability=${profile.capability} integration=${profile.integration} containsThink=true snippet=${snippet}`,
    );
  }

  private normalizeReasoningForProfile(
    reasoning: ExtractedAssistantReasoning | null,
    profile: ModelReasoningProfile,
  ): CompletionResponse['reasoning'] {
    if (!reasoning || !reasoning.content || profile.capability === 'none') {
      return null;
    }

    if (profile.capability === 'summary' && reasoning.mode !== 'summary') {
      return null;
    }

    return {
      ...reasoning,
      title: resolveReasoningPanelTitle(reasoning.mode, profile.strategy),
    };
  }

  /** 归一化非流式响应中的思考链标签与标题 */
  normalizeCompletionResponse(
    completion: CompletionResponse,
    profile: ModelReasoningProfile,
    debugLogger?: Logger,
  ): CompletionResponse {
    this.logReasoningDebug(
      'non-stream',
      profile,
      completion.content,
      debugLogger,
    );
    const extracted = extractAssistantContent(completion.content);
    const candidateReasoning: ExtractedAssistantReasoning | null = completion
      .reasoning?.content
      ? {
          mode: completion.reasoning.mode || 'raw',
          source: completion.reasoning.source || 'provider_block',
          content: completion.reasoning.content,
        }
      : extracted.reasoning;

    return {
      ...completion,
      content: extracted.answer,
      reasoning: this.normalizeReasoningForProfile(candidateReasoning, profile),
    };
  }

  /** 归一化流式输出中的思考链事件与内联 <think> 标签 */
  async *normalizeStreamWithReasoning(
    stream: AsyncIterable<CompletionChunk>,
    profile: ModelReasoningProfile,
    debugLogger?: Logger,
  ): AsyncIterable<CompletionChunk> {
    let rawContent = '';
    let emittedAnswer = '';
    let emittedReasoning = '';
    let reasoningStarted = false;
    let reasoningCompleted = false;
    let latestReasoningMeta: CompletionResponse['reasoning'] = null;
    let hasLoggedThink = false;

    for await (const chunk of stream) {
      if (
        chunk.type === 'reasoning_start' ||
        chunk.type === 'reasoning_delta' ||
        chunk.type === 'reasoning_done'
      ) {
        if (profile.capability === 'none') {
          continue;
        }
        const mode = chunk.reasoning?.mode || 'raw';
        const title =
          chunk.reasoning?.title ||
          resolveReasoningPanelTitle(mode, profile.strategy);
        yield {
          ...chunk,
          reasoning: chunk.reasoning
            ? { ...chunk.reasoning, title }
            : { mode, source: 'provider_block', title },
        };
        continue;
      }

      if (chunk.type && chunk.type !== 'answer_delta') {
        yield chunk;
        continue;
      }

      const rawDelta = chunk.delta?.content || '';
      if (!rawDelta) {
        yield chunk;
        continue;
      }

      rawContent += rawDelta;
      if (!hasLoggedThink && this.thinkTagPattern.test(rawContent)) {
        hasLoggedThink = true;
        this.logReasoningDebug('stream', profile, rawContent, debugLogger);
      }

      const extracted = extractAssistantContent(rawContent);
      latestReasoningMeta = this.normalizeReasoningForProfile(
        extracted.reasoning,
        profile,
      );
      const reasoningContent = extracted.reasoning?.content || '';
      const answerContent = extracted.answer;

      if (latestReasoningMeta && reasoningContent && !reasoningStarted) {
        reasoningStarted = true;
        yield {
          type: 'reasoning_start',
          reasoning: {
            mode: latestReasoningMeta.mode,
            source: latestReasoningMeta.source,
            title: latestReasoningMeta.title,
          },
        };
      }

      const visibleReasoningContent = latestReasoningMeta?.content || '';
      const reasoningDelta = visibleReasoningContent.slice(
        emittedReasoning.length,
      );
      if (reasoningDelta && latestReasoningMeta) {
        emittedReasoning = visibleReasoningContent;
        yield {
          type: 'reasoning_delta',
          delta: { content: reasoningDelta },
          reasoning: {
            mode: latestReasoningMeta.mode,
            source: latestReasoningMeta.source,
            title: latestReasoningMeta.title,
          },
        };
      }

      if (reasoningStarted && !reasoningCompleted && !extracted.reasoningOpen) {
        reasoningCompleted = true;
        yield {
          type: 'reasoning_done',
          reasoning: latestReasoningMeta,
        };
      }

      const answerDelta = answerContent.slice(emittedAnswer.length);
      if (answerDelta) {
        emittedAnswer = answerContent;
        yield {
          ...chunk,
          type: 'answer_delta',
          delta: { ...chunk.delta, content: answerDelta },
        };
      }
    }
  }
}
