import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { startSseHeartbeat } from '../../common/utils/sse-heartbeat.util';
import { AiModelService } from '../ai-provider/ai-model.service';
import type { AiModel } from '../ai-provider/entities/ai-model.entity';
import {
  ApiKeysService,
  type ApiKeySummaryView,
} from '../api-keys/api-keys.service';
import { AIClientService } from '../chat/services/ai-client.service';
import type {
  ChatMessage,
  CompletionUsageStats,
} from '../chat/types/completion.types';
import { sanitizeAssistantContent } from '../chat/utils/assistant-content.util';
import {
  calculateActualChargeCredits,
  calculateReserveCredits,
} from '../chat/utils/chat-pricing.util';
import {
  GATEWAY_PAYLOAD_LIMITS,
  inspectGatewayMessagesPayload,
} from '../chat/utils/gateway-payload.util';
import { resolveModelReasoningProfile } from '../chat/utils/reasoning-profile.util';
import { resolveEffectiveSupportsVision } from '../chat/utils/vision-profile.util';
import { CreditsService } from '../credits/credits.service';
import {
  CreditBusinessType,
  DEFAULT_CHAT_MODEL_CREDIT_COST,
  type UserCreditsSnapshot,
} from '../credits/types/credits.types';
import { TraceContextService } from '../observability/services/trace-context.service';
import type { OpenAiChatCompletionDto } from './dto/openai-chat-completion.dto';
import type { GatewayClientPrincipal } from './guards/gateway-auth.guard';

interface ResolvedGatewayModel {
  targetModelId: string;
  model: AiModel | null;
}

type GatewayStreamResponse = Response & {
  flushHeaders?: () => void;
  flush?: () => void;
};

@Injectable()
export class OpenaiGatewayService {
  private readonly logger = new Logger(OpenaiGatewayService.name);
  private readonly defaultFallbackModel = 'glm-4-flash';
  private static readonly DEFAULT_OUTPUT_BUDGET = 2048;

  constructor(
    private readonly aiClientService: AIClientService,
    private readonly aiModelService: AiModelService,
    @Optional() private readonly creditsService?: CreditsService,
    @Optional() private readonly apiKeysService?: ApiKeysService,
    @Optional() private readonly traceContext?: TraceContextService,
  ) {}

  private isModelAllowedForPrincipal(
    principal: GatewayClientPrincipal | undefined,
    candidateIds: string[],
  ): boolean {
    const allowed = principal?.allowedModels;
    if (!allowed || allowed.length === 0) {
      return true;
    }
    const allowedSet = new Set(allowed.map((id) => id.trim()));
    return candidateIds.some((id) => allowedSet.has(id.trim()));
  }

  /**
   * 校验并解析网关请求的模型 ID，同时验证 API Key 白名单与视觉支持
   */
  async resolveModelId(
    requestedModel?: string,
    principal?: GatewayClientPrincipal,
  ): Promise<string> {
    const resolved = await this.resolveModelDetails(requestedModel, principal);
    return resolved.targetModelId;
  }

  private async resolveModelDetails(
    requestedModel?: string,
    principal?: GatewayClientPrincipal,
  ): Promise<ResolvedGatewayModel> {
    const trimmed =
      typeof requestedModel === 'string' ? requestedModel.trim() : '';
    if (!trimmed) {
      throw new BadRequestException('model 参数不能为空');
    }

    const lower = trimmed.toLowerCase();
    let mappedId = trimmed;

    if (
      lower.includes('deepseek-reasoner') ||
      lower.includes('deepseek-r1') ||
      lower === 'r1'
    ) {
      mappedId = 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B';
    } else if (
      lower.includes('qwen2.5-coder') ||
      lower.includes('qwen-coder') ||
      lower === 'coder'
    ) {
      mappedId = 'Qwen/Qwen2.5-Coder-7B-Instruct';
    } else if (
      lower === 'deepseek-chat' ||
      lower === 'gpt-3.5-turbo' ||
      lower === 'gpt-4o-mini' ||
      lower === 'default'
    ) {
      mappedId = this.defaultFallbackModel;
    }

    if (!this.isModelAllowedForPrincipal(principal, [trimmed, mappedId])) {
      throw new ForbiddenException({
        error: {
          message: `Current API key is not permitted to access model "${trimmed}".`,
          type: 'invalid_request_error',
          code: 'model_not_allowed',
        },
      });
    }

    const existing = await this.aiModelService.findByModelIdOrNull(
      mappedId,
      true,
    );

    // 别名直连场景允许在测试 mock 未返回别名表记录时继续使用兼容行为，但禁止调用显式停用的模型
    if (mappedId !== trimmed) {
      if (
        existing &&
        (!existing.isActive ||
          (existing.provider && existing.provider.isActive === false))
      ) {
        throw new BadRequestException(
          `模型 "${trimmed}" 当前不可用，请刷新模型列表后重试`,
        );
      }
      return { targetModelId: mappedId, model: existing };
    }

    if (
      existing &&
      existing.isActive &&
      (existing.provider ? existing.provider.isActive !== false : true)
    ) {
      return { targetModelId: trimmed, model: existing };
    }

    this.logger.warn(`拒绝未知或未启用的网关模型请求: "${trimmed}"`);
    throw new BadRequestException(
      `模型 "${trimmed}" 不存在或已停用，请刷新模型列表后重试`,
    );
  }

  private normalizeChatMessages(dto: OpenAiChatCompletionDto): ChatMessage[] {
    return dto.messages.map((m) => ({
      role: m.role as ChatMessage['role'],
      content: (m.content ?? '') as ChatMessage['content'],
      ...(m.name ? { name: m.name } : {}),
      ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
      ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
    }));
  }

  private ensureVisionSupportedIfImagesPresent(
    imageCount: number,
    model: AiModel | null,
    targetModelId: string,
  ): void {
    if (imageCount <= 0 || !model) return;
    const canSeeImages = resolveEffectiveSupportsVision({
      providerName: model.provider?.name,
      adapterType: model.provider?.adapterType,
      modelId: model.modelId,
      category: model.category,
      supportsVision: model.supportsVision,
    });
    if (!canSeeImages) {
      throw new BadRequestException(
        `模型 "${model.modelName || targetModelId}" 不支持图像输入，请切换视觉模型`,
      );
    }
  }

  private shouldBillPrincipal(
    principal?: GatewayClientPrincipal,
  ): principal is GatewayClientPrincipal {
    return Boolean(
      principal &&
        !principal.isLegacyKey &&
        principal.id &&
        this.creditsService,
    );
  }

  private computeReserveCredits(params: {
    model: AiModel | null;
    estimatedPromptTokens: number;
    outputTokenBudget: number;
  }): { billingMode: string; reserveCredits: number } {
    const billingMode = params.model?.billingMode || 'flat_per_request';
    const pricingRule = params.model?.plazaMeta?.pricingRule || null;
    const reserveCredits = calculateReserveCredits({
      promptTokens: params.estimatedPromptTokens,
      outputTokenBudget: params.outputTokenBudget,
      billingMode,
      reserveCredits: Number(params.model?.creditCost ?? 0),
      defaultFlatCredits: DEFAULT_CHAT_MODEL_CREDIT_COST,
      inputPrice: Number(params.model?.inputPrice ?? 0),
      outputPrice: Number(params.model?.outputPrice ?? 0),
      pricingRule,
    });
    return { billingMode, reserveCredits };
  }

  private computeActualCredits(params: {
    model: AiModel | null;
    billingMode: string;
    usage: CompletionUsageStats;
  }): number {
    return (
      calculateActualChargeCredits({
        usage: params.usage,
        billingMode: params.billingMode,
        reserveCredits: Number(params.model?.creditCost ?? 0),
        defaultFlatCredits: DEFAULT_CHAT_MODEL_CREDIT_COST,
        inputPrice: Number(params.model?.inputPrice ?? 0),
        outputPrice: Number(params.model?.outputPrice ?? 0),
        pricingRule: params.model?.plazaMeta?.pricingRule || null,
      }) ?? 0
    );
  }

  private async runWithOptionalTrace<T>(
    principal: GatewayClientPrincipal | undefined,
    modelId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (!this.traceContext || !principal?.id) {
      return fn();
    }
    return this.traceContext.runWithTrace(
      {
        userId: principal.id,
        source: 'api_gateway',
        apiKeyId: principal.apiKeyId,
        title: `API 网关 · ${modelId}${principal.keyPrefix ? ` (${principal.keyPrefix})` : ''}`,
      },
      async () => fn(),
    );
  }

  /**
   * 获取兼容 OpenAI 的模型列表（按 Key 模型白名单过滤并附带能力元数据）
   */
  async getModelsList(principal?: GatewayClientPrincipal) {
    const activeModels = await this.aiModelService.findActiveModels(
      true,
      'chat',
    );
    const now = Math.floor(Date.now() / 1000);

    const modelEntries = activeModels
      .filter((m) => m.isActive !== false && m.provider?.isActive !== false)
      .filter((m) => this.isModelAllowedForPrincipal(principal, [m.modelId]))
      .map((m) => {
        const providerName = m.provider?.name || 'system';
        const adapterType = m.provider?.adapterType || 'builtin';
        const supportsVision = resolveEffectiveSupportsVision({
          providerName,
          adapterType,
          modelId: m.modelId,
          category: m.category,
          supportsVision: m.supportsVision,
        });
        const reasoningProfile = resolveModelReasoningProfile({
          providerName,
          adapterType,
          supportsReasoning: m.supportsReasoning,
          modelId: m.modelId,
        });

        return {
          id: m.modelId,
          object: 'model',
          created: now,
          owned_by: providerName,
          permission: [],
          root: m.modelId,
          parent: null,
          display_name: m.modelName || m.modelId,
          description: m.description || '',
          supports_vision: supportsVision,
          supports_reasoning: reasoningProfile.capability !== 'none',
          sort_order: Number.isFinite(Number(m.sortOrder))
            ? Number(m.sortOrder)
            : 100,
        };
      });

    const aliasMap: Array<{ id: string; target: string }> = [
      { id: 'deepseek-chat', target: this.defaultFallbackModel },
      {
        id: 'deepseek-reasoner',
        target: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
      },
      { id: 'gpt-3.5-turbo', target: this.defaultFallbackModel },
    ];

    const aliasEntries = aliasMap
      .filter((a) => this.isModelAllowedForPrincipal(principal, [a.id]))
      .map((a) => ({
        id: a.id,
        object: 'model',
        created: now,
        owned_by: 'alias',
        permission: [],
        root: a.id,
        parent: null,
      }));

    return {
      object: 'list',
      data: [...modelEntries, ...aliasEntries],
    };
  }

  /**
   * 查询当前 API Key 用量汇总与关联账户可用积分余额
   */
  async getUsageSummary(principal?: GatewayClientPrincipal) {
    const emptySnapshot: UserCreditsSnapshot = {
      total: 0,
      consumed: 0,
      remaining: 0,
      reserved: 0,
    };
    const credits =
      principal?.id && this.creditsService
        ? await this.creditsService.getSnapshotForUser(principal.id)
        : emptySnapshot;

    let keySummary: ApiKeySummaryView | null = null;
    if (principal?.apiKeyId && principal.id && this.apiKeysService) {
      const list = await this.apiKeysService.listKeys(principal.id);
      keySummary = list.find((k) => k.id === principal.apiKeyId) || null;
    }

    return {
      key: keySummary,
      isLegacyKey: Boolean(principal?.isLegacyKey ?? true),
      credits,
      allowedModels: principal?.allowedModels ?? null,
    };
  }

  /**
   * 处理非流式请求 (stream: false)
   */
  async handleNonStream(
    dto: OpenAiChatCompletionDto,
    principal?: GatewayClientPrincipal,
  ) {
    const { targetModelId, model } = await this.resolveModelDetails(
      dto.model,
      principal,
    );
    const messages = this.normalizeChatMessages(dto);
    const payloadStats = inspectGatewayMessagesPayload(messages, dto.tools);
    this.ensureVisionSupportedIfImagesPresent(
      payloadStats.imageCount,
      model,
      targetModelId,
    );

    const outputTokenBudget =
      dto.max_tokens ?? OpenaiGatewayService.DEFAULT_OUTPUT_BUDGET;
    const estimatedPromptTokens = Math.max(
      1,
      Math.ceil(payloadStats.textChars / 3.5) +
        payloadStats.imageCount *
          GATEWAY_PAYLOAD_LIMITS.ESTIMATED_TOKENS_PER_IMAGE,
    );

    const billable = this.shouldBillPrincipal(principal);
    const clientRequestId = `gw_${randomUUID()}`;
    const { billingMode, reserveCredits } = this.computeReserveCredits({
      model,
      estimatedPromptTokens,
      outputTokenBudget,
    });

    if (billable) {
      await this.creditsService!.reserveChatCharge({
        userId: principal.id,
        clientRequestId,
        modelId: targetModelId,
        billingMode,
        creditCost: reserveCredits,
        businessType: CreditBusinessType.API_GATEWAY,
        ruleSnapshot: {
          source: 'api_gateway',
          businessType: CreditBusinessType.API_GATEWAY,
          apiKeyId: principal.apiKeyId,
          billingMode,
          creditCost: Number(model?.creditCost ?? 0),
          inputPrice: Number(model?.inputPrice ?? 0),
          outputPrice: Number(model?.outputPrice ?? 0),
        },
      });
    }

    try {
      const responsePayload = await this.runWithOptionalTrace(
        principal,
        targetModelId,
        async () => {
          const completion = await this.aiClientService.createChatCompletion(
            targetModelId,
            messages,
            {
              temperature: dto.temperature ?? 0.7,
              maxTokens: outputTokenBudget,
              tools: dto.tools,
              toolChoice: dto.tool_choice,
            },
          );

          const effectiveUsage: CompletionUsageStats = {
            promptTokens:
              completion.usage?.promptTokens || estimatedPromptTokens,
            completionTokens: completion.usage?.completionTokens || 0,
            totalTokens:
              completion.usage?.totalTokens ||
              (completion.usage?.promptTokens || estimatedPromptTokens) +
                (completion.usage?.completionTokens || 0),
            cachedPromptTokens: completion.usage?.cachedPromptTokens,
          };

          const actualCredits = billable
            ? this.computeActualCredits({
                model,
                billingMode,
                usage: effectiveUsage,
              })
            : 0;

          if (billable) {
            await this.creditsService!.captureChatCharge({
              userId: principal.id,
              clientRequestId,
              totalCredits: actualCredits,
              businessType: CreditBusinessType.API_GATEWAY,
            });
            this.traceContext?.ensureMinimumTraceCredits(actualCredits);
          }

          if (principal?.apiKeyId && this.apiKeysService) {
            await this.apiKeysService
              .recordKeyUsage(principal.apiKeyId, {
                creditsDelta: actualCredits,
                promptTokens: effectiveUsage.promptTokens,
                completionTokens: effectiveUsage.completionTokens,
                clientIp: principal.clientIp,
              })
              .catch((err) =>
                this.logger.warn(
                  `记录 API Key 统计失败: ${(err as Error).message}`,
                ),
              );
          }

          const hasToolCalls =
            Array.isArray(completion.toolCalls) &&
            completion.toolCalls.length > 0;

          return {
            id: `chatcmpl-${randomUUID()}`,
            object: 'chat.completion',
            created: Math.floor(Date.now() / 1000),
            model: targetModelId,
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: sanitizeAssistantContent(completion.content || ''),
                  ...(hasToolCalls ? { tool_calls: completion.toolCalls } : {}),
                  ...(dto.include_reasoning && completion.reasoning?.content
                    ? { reasoning_content: completion.reasoning.content }
                    : {}),
                },
                finish_reason: hasToolCalls ? 'tool_calls' : 'stop',
              },
            ],
            usage: {
              prompt_tokens: completion.usage?.promptTokens || 0,
              completion_tokens: completion.usage?.completionTokens || 0,
              total_tokens: completion.usage?.totalTokens || 0,
            },
          };
        },
      );

      return responsePayload;
    } catch (error) {
      if (billable) {
        await this.creditsService!.releaseChatCharge({
          userId: principal.id,
          clientRequestId,
          failureReason: `API 网关调用失败: ${(error as Error).message}`,
          businessType: CreditBusinessType.API_GATEWAY,
        }).catch(() => undefined);
      }
      throw error;
    }
  }

  /**
   * 处理 SSE 流式请求 (stream: true)
   */
  async handleStream(
    dto: OpenAiChatCompletionDto,
    res: GatewayStreamResponse,
    principal?: GatewayClientPrincipal,
  ) {
    const { targetModelId, model } = await this.resolveModelDetails(
      dto.model,
      principal,
    );
    const messages = this.normalizeChatMessages(dto);
    const payloadStats = inspectGatewayMessagesPayload(messages, dto.tools);
    this.ensureVisionSupportedIfImagesPresent(
      payloadStats.imageCount,
      model,
      targetModelId,
    );

    const outputTokenBudget =
      dto.max_tokens ?? OpenaiGatewayService.DEFAULT_OUTPUT_BUDGET;
    const estimatedPromptTokens = Math.max(
      1,
      Math.ceil(payloadStats.textChars / 3.5) +
        payloadStats.imageCount *
          GATEWAY_PAYLOAD_LIMITS.ESTIMATED_TOKENS_PER_IMAGE,
    );

    const billable = this.shouldBillPrincipal(principal);
    const clientRequestId = `gw_${randomUUID()}`;
    const { billingMode, reserveCredits } = this.computeReserveCredits({
      model,
      estimatedPromptTokens,
      outputTokenBudget,
    });

    if (billable) {
      await this.creditsService!.reserveChatCharge({
        userId: principal.id,
        clientRequestId,
        modelId: targetModelId,
        billingMode,
        creditCost: reserveCredits,
        businessType: CreditBusinessType.API_GATEWAY,
        ruleSnapshot: {
          source: 'api_gateway',
          businessType: CreditBusinessType.API_GATEWAY,
          apiKeyId: principal.apiKeyId,
          billingMode,
          creditCost: Number(model?.creditCost ?? 0),
          inputPrice: Number(model?.inputPrice ?? 0),
          outputPrice: Number(model?.outputPrice ?? 0),
        },
      });
    }

    let settled = false;
    const releaseSafely = async (reason: string) => {
      if (!billable || settled) return;
      settled = true;
      await this.creditsService!.releaseChatCharge({
        userId: principal.id,
        clientRequestId,
        failureReason: reason,
        businessType: CreditBusinessType.API_GATEWAY,
      }).catch((err) =>
        this.logger.warn(`释放网关预占积分失败: ${(err as Error).message}`),
      );
    };

    const abortController = new AbortController();
    let clientClosed = false;
    const onClientClose = () => {
      clientClosed = true;
      abortController.abort();
    };
    if (typeof res.on === 'function') {
      res.on('close', onClientClose);
      res.on('error', onClientClose);
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const stopHeartbeat = startSseHeartbeat(res);
    const chunkId = `chatcmpl-${randomUUID()}`;
    const created = Math.floor(Date.now() / 1000);

    try {
      await this.runWithOptionalTrace(principal, targetModelId, async () => {
        const executeStream = async (recorder?: {
          setOutput: (output: unknown) => void;
          setUsage: (usage: {
            promptTokens?: number;
            completionTokens?: number;
            estimatedCredits?: number;
          }) => void;
        }) => {
          const stream = await this.aiClientService.createStreamChatCompletion(
            targetModelId,
            messages,
            {
              temperature: dto.temperature ?? 0.7,
              maxTokens: outputTokenBudget,
              tools: dto.tools,
              toolChoice: dto.tool_choice,
              abortSignal: abortController.signal,
            },
          );

          let emittedAnswerChars = 0;
          let emittedReasoningChars = 0;
          let emittedToolCallChars = 0;
          let emittedToolCallCount = 0;
          let lastFinishReason: string | null = null;
          let latestUsage: CompletionUsageStats | null = null;

          for await (const chunk of stream) {
            if (clientClosed || res.writableEnded) {
              break;
            }
            if (chunk.finish_reason) {
              lastFinishReason = chunk.finish_reason;
            }
            if (chunk.usage) {
              latestUsage = chunk.usage;
            }

            if (dto.include_reasoning && chunk.type === 'reasoning_delta') {
              const reasoningText =
                chunk.delta?.content || chunk.reasoning?.content || '';
              if (reasoningText) {
                emittedReasoningChars += reasoningText.length;
                const payload = {
                  id: chunkId,
                  object: 'chat.completion.chunk',
                  created,
                  model: targetModelId,
                  choices: [
                    {
                      index: 0,
                      delta: { reasoning_content: reasoningText },
                      finish_reason: null,
                    },
                  ],
                };
                res.write(`data: ${JSON.stringify(payload)}\n\n`);
                if (typeof res.flush === 'function') {
                  res.flush();
                }
              }
              continue;
            }

            const deltaPayload: Record<string, unknown> = {};
            if (
              Array.isArray(chunk.delta?.tool_calls) &&
              chunk.delta.tool_calls.length > 0
            ) {
              emittedToolCallCount += chunk.delta.tool_calls.length;
              emittedToolCallChars += JSON.stringify(
                chunk.delta.tool_calls,
              ).length;
              deltaPayload.tool_calls = chunk.delta.tool_calls;
            }
            if (
              (chunk.type === 'answer_delta' || !chunk.type) &&
              typeof chunk.delta?.content === 'string' &&
              chunk.delta.content.length > 0
            ) {
              emittedAnswerChars += chunk.delta.content.length;
              deltaPayload.content = chunk.delta.content;
            }

            if (Object.keys(deltaPayload).length > 0) {
              const payload = {
                id: chunkId,
                object: 'chat.completion.chunk',
                created,
                model: targetModelId,
                choices: [
                  {
                    index: 0,
                    delta: deltaPayload,
                    finish_reason: null,
                  },
                ],
              };
              res.write(`data: ${JSON.stringify(payload)}\n\n`);
              if (typeof res.flush === 'function') {
                res.flush();
              }
            }
          }

          if (clientClosed || res.writableEnded) {
            await releaseSafely('客户端中止 API 网关 SSE 流，返还预占积分');
            this.traceContext?.markCurrentTraceOutcome(
              'aborted',
              '客户端断开连接',
            );
            return;
          }

          const effectiveUsage: CompletionUsageStats = latestUsage ?? {
            promptTokens: estimatedPromptTokens,
            completionTokens: Math.max(
              0,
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
                0,
                Math.ceil(
                  (emittedAnswerChars +
                    emittedReasoningChars +
                    emittedToolCallChars) /
                    3.5,
                ),
              ),
          };

          const hasValidOutput =
            emittedAnswerChars > 0 ||
            emittedToolCallCount > 0 ||
            emittedReasoningChars > 0;

          if (!hasValidOutput && billable) {
            await releaseSafely('上游未返回有效内容，返还预占积分');
          } else {
            const actualCredits = billable
              ? this.computeActualCredits({
                  model,
                  billingMode,
                  usage: effectiveUsage,
                })
              : 0;

            if (billable) {
              settled = true;
              await this.creditsService!.captureChatCharge({
                userId: principal.id,
                clientRequestId,
                totalCredits: actualCredits,
                businessType: CreditBusinessType.API_GATEWAY,
              });
              this.traceContext?.ensureMinimumTraceCredits(actualCredits);
            }

            if (principal?.apiKeyId && this.apiKeysService) {
              await this.apiKeysService
                .recordKeyUsage(principal.apiKeyId, {
                  creditsDelta: actualCredits,
                  promptTokens: effectiveUsage.promptTokens,
                  completionTokens: effectiveUsage.completionTokens,
                  clientIp: principal.clientIp,
                })
                .catch((err) =>
                  this.logger.warn(
                    `记录 API Key 统计失败: ${(err as Error).message}`,
                  ),
                );
            }

            recorder?.setUsage({
              promptTokens: effectiveUsage.promptTokens,
              completionTokens: effectiveUsage.completionTokens,
              estimatedCredits: actualCredits,
            });
            recorder?.setOutput(
              `answerChars=${emittedAnswerChars}, toolCalls=${emittedToolCallCount}`,
            );
          }

          const finishReason =
            emittedToolCallCount > 0
              ? lastFinishReason || 'tool_calls'
              : lastFinishReason || 'stop';

          const finalPayload = {
            id: chunkId,
            object: 'chat.completion.chunk',
            created,
            model: targetModelId,
            choices: [
              {
                index: 0,
                delta: {},
                finish_reason: finishReason,
              },
            ],
          };
          res.write(`data: ${JSON.stringify(finalPayload)}\n\n`);

          if (dto.stream_options?.include_usage) {
            const usageChunk = {
              id: chunkId,
              object: 'chat.completion.chunk',
              created,
              model: targetModelId,
              choices: [],
              usage: {
                prompt_tokens: effectiveUsage.promptTokens,
                completion_tokens: effectiveUsage.completionTokens,
                total_tokens: effectiveUsage.totalTokens,
              },
            };
            res.write(`data: ${JSON.stringify(usageChunk)}\n\n`);
          }

          res.write('data: [DONE]\n\n');
          res.end();
        };

        if (this.traceContext && principal?.id) {
          await this.traceContext.withSpan(
            {
              spanType: 'llm',
              name: `Gateway SSE · ${targetModelId}`,
              modelId: targetModelId,
              input: messages.slice(-2),
              metadata: {
                apiKeyId: principal.apiKeyId,
                keyPrefix: principal.keyPrefix,
              },
            },
            async (recorder) => executeStream(recorder),
          );
        } else {
          await executeStream();
        }
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Upstream LLM error';
      const errStack = err instanceof Error ? err.stack : undefined;
      await releaseSafely(`API 网关流式调用异常: ${errMsg}`);
      if (clientClosed || abortController.signal.aborted) {
        return;
      }
      this.logger.error(`OpenAI 网关流式生成异常: ${errMsg}`, errStack);
      if (!res.headersSent) {
        res.status(500).json({
          error: {
            message: errMsg,
            type: 'api_error',
            code: 'internal_error',
          },
        });
      } else if (!res.writableEnded) {
        res.write(
          `data: ${JSON.stringify({
            error: { message: errMsg || 'Stream generation failed' },
          })}\n\n`,
        );
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } finally {
      stopHeartbeat();
      if (typeof res.off === 'function') {
        res.off('close', onClientClose);
        res.off('error', onClientClose);
      }
    }
  }
}
