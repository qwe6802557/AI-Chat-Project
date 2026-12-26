import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { AiModelService } from '../ai-provider/ai-model.service';
import { AIClientService } from '../chat/services/ai-client.service';
import type {
  ChatMessage,
  CompletionUsageStats,
} from '../chat/types/completion.types';
import {
  calculateActualChargeCredits,
  calculateReserveCredits,
} from '../chat/utils/chat-pricing.util';
import {
  GATEWAY_PAYLOAD_LIMITS,
  inspectGatewayMessagesPayload,
} from '../chat/utils/gateway-payload.util';
import { resolveEffectiveSupportsVision } from '../chat/utils/vision-profile.util';
import { CreditsService } from '../credits/credits.service';
import { DEFAULT_CHAT_MODEL_CREDIT_COST } from '../credits/types/credits.types';
import type { CreateCodeCompletionDto } from './dto/code-completion.dto';

export interface CodeGatewayStreamPayload {
  type:
    | 'reasoning_start'
    | 'reasoning_delta'
    | 'reasoning_done'
    | 'answer_delta'
    | 'tool_call_delta'
    | 'failover_notice'
    | 'done'
    | 'error';
  content?: string;
  reasoning?: Record<string, unknown> | null;
  toolCalls?: unknown[];
  failover?: Record<string, unknown>;
  finishReason?: string | null;
  usage?: CompletionUsageStats | null;
  charge?: Record<string, unknown> | null;
  creditsSnapshot?: Record<string, unknown> | null;
  error?: string;
}

/**
 * ERJ Code 桌面端流式推理代理服务
 * - 复用 AiModelService / AIClientService / chat-pricing.util / CreditsService
 * - 完整透传 tools / tool_calls / reasoning / usage，且执行预占-实扣-中断退费闭环
 */
@Injectable()
export class CodeGatewayService {
  private readonly logger = new Logger(CodeGatewayService.name);
  private static readonly MAX_DEFAULT_OUTPUT_TOKENS = 16384;
  private static readonly FALLBACK_OUTPUT_TOKENS = 8192;

  constructor(
    private readonly aiModelService: AiModelService,
    private readonly aiClientService: AIClientService,
    private readonly creditsService: CreditsService,
  ) {}

  /**
   * 执行单轮编码推理流并完成积分预占与最终结算/释放
   */
  async streamCompletion(params: {
    userId: string;
    dto: CreateCodeCompletionDto;
    abortSignal: AbortSignal;
    onEvent: (event: CodeGatewayStreamPayload) => void;
  }): Promise<void> {
    const { userId, dto, abortSignal, onEvent } = params;
    const modelId = dto.model.trim();
    const model = await this.aiModelService.findByModelIdOrNull(modelId, true);

    if (
      !model ||
      !model.isActive ||
      model.category !== 'chat' ||
      (model.provider && model.provider.isActive === false)
    ) {
      throw new BadRequestException(
        `模型 "${modelId}" 不存在、非对话模型或已停用，请刷新模型列表`,
      );
    }

    const messages: ChatMessage[] = dto.messages.map((m) => ({
      role: m.role,
      content: (m.content ?? '') as ChatMessage['content'],
      ...(m.name ? { name: m.name } : {}),
      ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
      ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
    }));

    const payloadStats = inspectGatewayMessagesPayload(messages, dto.tools);

    if (payloadStats.imageCount > 0) {
      const canSeeImages = resolveEffectiveSupportsVision({
        providerName: model.provider?.name,
        adapterType: model.provider?.adapterType,
        modelId: model.modelId,
        category: model.category,
        supportsVision: model.supportsVision,
      });
      if (!canSeeImages) {
        throw new BadRequestException(
          `当前模型 "${model.modelName || model.modelId}" 不支持图像视觉输入，请切换至支持视觉的模型后重试`,
        );
      }
    }

    const outputTokenBudget =
      dto.maxTokens ??
      Math.min(
        model.maxOutput > 0
          ? model.maxOutput
          : CodeGatewayService.FALLBACK_OUTPUT_TOKENS,
        CodeGatewayService.MAX_DEFAULT_OUTPUT_TOKENS,
      );

    const estimatedPromptTokens = Math.max(
      1,
      Math.ceil(payloadStats.textChars / 3.5) +
        payloadStats.imageCount *
          GATEWAY_PAYLOAD_LIMITS.ESTIMATED_TOKENS_PER_IMAGE,
    );

    const billingMode = model.billingMode || 'flat_per_request';
    const pricingRule = model.plazaMeta?.pricingRule || null;
    const reserveCredits = calculateReserveCredits({
      promptTokens: estimatedPromptTokens,
      outputTokenBudget,
      billingMode,
      reserveCredits: Number(model.creditCost ?? 0),
      defaultFlatCredits: DEFAULT_CHAT_MODEL_CREDIT_COST,
      inputPrice: Number(model.inputPrice ?? 0),
      outputPrice: Number(model.outputPrice ?? 0),
      pricingRule,
    });

    await this.creditsService.reserveChatCharge({
      userId,
      clientRequestId: dto.clientRequestId,
      sessionId: dto.sessionId,
      modelId: model.modelId,
      billingMode,
      creditCost: reserveCredits,
      ruleSnapshot: {
        source: 'code_gateway',
        billingMode,
        creditCost: Number(model.creditCost ?? 0),
        inputPrice: Number(model.inputPrice ?? 0),
        outputPrice: Number(model.outputPrice ?? 0),
      },
    });

    let settled = false;
    let emittedAnswerChars = 0;
    let emittedReasoningChars = 0;
    let emittedToolCallChars = 0;
    let emittedToolCallCount = 0;
    let lastFinishReason: string | null = null;
    let latestUsage: CompletionUsageStats | null = null;

    const releaseSafely = async (reason: string) => {
      if (settled) return null;
      settled = true;
      try {
        return await this.creditsService.releaseChatCharge({
          userId,
          clientRequestId: dto.clientRequestId,
          sessionId: dto.sessionId,
          failureReason: reason,
        });
      } catch (releaseErr) {
        this.logger.error(
          `释放编码网关预占积分失败 (${dto.clientRequestId}): ${(releaseErr as Error).message}`,
        );
        return null;
      }
    };

    try {
      const stream = await this.aiClientService.createStreamChatCompletion(
        model.modelId,
        messages,
        {
          temperature: dto.temperature,
          maxTokens: outputTokenBudget,
          tools: dto.tools,
          toolChoice: dto.toolChoice,
          reasoningEffort: dto.reasoningEffort,
          promptCacheHint: dto.promptCacheHint,
          abortSignal,
        },
      );

      for await (const chunk of stream) {
        if (abortSignal.aborted) {
          break;
        }

        if (chunk.finish_reason) {
          lastFinishReason = chunk.finish_reason;
        }

        if (chunk.usage) {
          latestUsage = chunk.usage;
        }

        if (chunk.type === 'failover_notice' && chunk.failover) {
          onEvent({
            type: 'failover_notice',
            failover: { ...chunk.failover },
          });
          continue;
        }

        if (chunk.type === 'reasoning_start') {
          onEvent({
            type: 'reasoning_start',
            reasoning: chunk.reasoning ? { ...chunk.reasoning } : undefined,
          });
          continue;
        }

        if (chunk.type === 'reasoning_delta') {
          const text = chunk.delta?.content || chunk.reasoning?.content || '';
          if (text) {
            emittedReasoningChars += text.length;
            onEvent({
              type: 'reasoning_delta',
              content: text,
              reasoning: chunk.reasoning ? { ...chunk.reasoning } : undefined,
            });
          }
          continue;
        }

        if (chunk.type === 'reasoning_done') {
          onEvent({
            type: 'reasoning_done',
            reasoning: chunk.reasoning ? { ...chunk.reasoning } : null,
          });
          continue;
        }

        if (
          Array.isArray(chunk.delta?.tool_calls) &&
          chunk.delta.tool_calls.length > 0
        ) {
          emittedToolCallCount += chunk.delta.tool_calls.length;
          emittedToolCallChars += JSON.stringify(chunk.delta.tool_calls).length;
          onEvent({
            type: 'tool_call_delta',
            toolCalls: chunk.delta.tool_calls,
          });
        }

        if (
          (chunk.type === 'answer_delta' || !chunk.type) &&
          typeof chunk.delta?.content === 'string' &&
          chunk.delta.content.length > 0
        ) {
          emittedAnswerChars += chunk.delta.content.length;
          onEvent({
            type: 'answer_delta',
            content: chunk.delta.content,
          });
        }
      }

      if (abortSignal.aborted) {
        await releaseSafely('客户端中止编码推理流，返还预占积分');
        return;
      }

      const hasValidOutput =
        emittedAnswerChars > 0 ||
        emittedToolCallCount > 0 ||
        emittedReasoningChars > 0;

      if (!hasValidOutput) {
        const released =
          await releaseSafely('上游未返回有效内容，返还预占积分');
        onEvent({
          type: 'error',
          error: '模型未返回有效回复或工具指令，预占积分已全额退还',
          creditsSnapshot: released?.creditsSnapshot
            ? { ...released.creditsSnapshot }
            : null,
        });
        return;
      }

      // 若上游未在流尾回传 usage，按字符量保守估算用于按量结算
      const effectiveUsage: CompletionUsageStats = latestUsage ?? {
        promptTokens: estimatedPromptTokens,
        completionTokens: Math.max(
          1,
          Math.ceil(
            (emittedAnswerChars +
              emittedReasoningChars +
              emittedToolCallChars) /
              3.5,
          ),
        ),
        totalTokens:
          estimatedPromptTokens +
          Math.max(
            1,
            Math.ceil(
              (emittedAnswerChars +
                emittedReasoningChars +
                emittedToolCallChars) /
                3.5,
            ),
          ),
      };

      const actualCredits = calculateActualChargeCredits({
        usage: effectiveUsage,
        billingMode,
        reserveCredits: Number(model.creditCost ?? 0),
        defaultFlatCredits: DEFAULT_CHAT_MODEL_CREDIT_COST,
        inputPrice: Number(model.inputPrice ?? 0),
        outputPrice: Number(model.outputPrice ?? 0),
        pricingRule,
      });

      settled = true;
      const captured = await this.creditsService.captureChatCharge({
        userId,
        clientRequestId: dto.clientRequestId,
        sessionId: dto.sessionId,
        totalCredits: actualCredits,
      });

      onEvent({
        type: 'done',
        finishReason: lastFinishReason || 'stop',
        usage: effectiveUsage,
        charge: { ...captured.charge },
        creditsSnapshot: { ...captured.creditsSnapshot },
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : '编码推理流发生未知错误';
      const released = await releaseSafely(
        abortSignal.aborted
          ? '客户端中止编码推理流，返还预占积分'
          : `编码推理异常: ${message}`,
      );
      if (!abortSignal.aborted) {
        this.logger.error(`编码推理网关异常: ${message}`);
        onEvent({
          type: 'error',
          error: message,
          creditsSnapshot: released?.creditsSnapshot
            ? { ...released.creditsSnapshot }
            : null,
        });
      }
    }
  }
}
