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
  /** 单次编码推理请求最多允许携带的图片块数量（当前轮 + 历史保留轮） */
  private static readonly MAX_IMAGES_PER_REQUEST = 8;
  /** 单张图片 Base64 字符串长度上限（约对应 1.5MB 原始文件） */
  private static readonly MAX_SINGLE_IMAGE_BASE64_CHARS = 2 * 1024 * 1024;
  /** 单次请求全部图片 Base64 总长度上限（为文本与工具 Schema 预留 5MB 请求体余量） */
  private static readonly MAX_TOTAL_IMAGE_BASE64_CHARS = 4.2 * 1024 * 1024;
  /** 单张图像预占估算 Token 预算，避免将 Base64 字符误按文本计费导致预占虚高 */
  private static readonly ESTIMATED_TOKENS_PER_IMAGE = 1200;
  private static readonly ALLOWED_IMAGE_DATA_URI_RE =
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

  constructor(
    private readonly aiModelService: AiModelService,
    private readonly aiClientService: AIClientService,
    private readonly creditsService: CreditsService,
  ) {}

  /**
   * 校验消息中的视觉图像块并分离统计纯文本字符量与图片张数
   */
  private inspectMessagesPayload(
    messages: ChatMessage[],
    tools?: Array<Record<string, unknown>>,
  ): {
    textChars: number;
    imageCount: number;
    totalImageBase64Chars: number;
  } {
    let textChars = tools ? JSON.stringify(tools).length : 0;
    let imageCount = 0;
    let totalImageBase64Chars = 0;

    for (const msg of messages) {
      if (msg.tool_calls) {
        textChars += JSON.stringify(msg.tool_calls).length;
      }

      if (typeof msg.content === 'string') {
        textChars += msg.content.length;
        continue;
      }

      if (!Array.isArray(msg.content)) {
        continue;
      }

      for (const rawPart of msg.content) {
        if (!rawPart || typeof rawPart !== 'object') {
          continue;
        }
        const part = rawPart as unknown as Record<string, unknown>;
        if (part.type === 'text' && typeof part.text === 'string') {
          textChars += part.text.length;
          continue;
        }
        if (part.type === 'image_url') {
          const imageObj = part.image_url as
            | { url?: unknown; detail?: unknown }
            | undefined;
          const url = typeof imageObj?.url === 'string' ? imageObj.url.trim() : '';
          if (!url) {
            throw new BadRequestException('图片消息块缺少有效的 image_url.url');
          }

          imageCount += 1;
          if (imageCount > CodeGatewayService.MAX_IMAGES_PER_REQUEST) {
            throw new BadRequestException(
              `单次编码推理最多支持携带 ${CodeGatewayService.MAX_IMAGES_PER_REQUEST} 张图片`,
            );
          }

          if (url.startsWith('data:')) {
            if (!CodeGatewayService.ALLOWED_IMAGE_DATA_URI_RE.test(url)) {
              throw new BadRequestException(
                '仅支持 PNG、JPEG、WebP 或 GIF 格式的 Base64 图片输入',
              );
            }
            if (url.length > CodeGatewayService.MAX_SINGLE_IMAGE_BASE64_CHARS) {
              throw new BadRequestException(
                '单张图片体积超过网关限制，请压缩后再发送',
              );
            }
            totalImageBase64Chars += url.length;
            if (
              totalImageBase64Chars >
              CodeGatewayService.MAX_TOTAL_IMAGE_BASE64_CHARS
            ) {
              throw new BadRequestException(
                '本次携带的图片总体积超过网关限制，请减少张数或压缩后再发送',
              );
            }
          } else if (!/^https?:\/\//i.test(url)) {
            throw new BadRequestException('不支持的图片地址协议，仅允许 Data URI 或 HTTP(S)');
          }
          continue;
        }

        textChars += JSON.stringify(part).length;
      }
    }

    return {
      textChars,
      imageCount,
      totalImageBase64Chars,
    };
  }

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

    const payloadStats = this.inspectMessagesPayload(messages, dto.tools);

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
        payloadStats.imageCount * CodeGatewayService.ESTIMATED_TOKENS_PER_IMAGE,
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
        const released = await releaseSafely('上游未返回有效内容，返还预占积分');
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
            (emittedAnswerChars + emittedReasoningChars + emittedToolCallChars) /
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
