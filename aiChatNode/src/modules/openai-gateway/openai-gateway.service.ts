import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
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
import { inspectGatewayMessagesPayload } from '../chat/utils/gateway-payload.util';
import { CreditsService } from '../credits/credits.service';
import {
  CreditBusinessType,
  type UserCreditsSnapshot,
} from '../credits/types/credits.types';
import { EmbeddingService } from '../knowledge-base/services/embedding.service';
import { TraceContextService } from '../observability/services/trace-context.service';
import type { OpenAiChatCompletionDto } from './dto/openai-chat-completion.dto';
import type { OpenAiEmbeddingDto } from './dto/openai-embedding.dto';
import type { GatewayClientPrincipal } from './guards/gateway-auth.guard';
import {
  buildGatewayModelsList,
  buildGatewayReserveChargeInput,
  buildNonStreamCompletionResponse,
  computeGatewayActualCredits,
  computeGatewayReserveCredits,
  DEFAULT_GATEWAY_OUTPUT_BUDGET,
  ensureVisionSupportedIfImagesPresent,
  estimateGatewayPromptTokens,
  normalizeGatewayMessages,
  resolveGatewayModelDetails,
} from './helpers/gateway-policy.helper';
import {
  bindGatewayStreamAbort,
  consumeGatewayCompletionStream,
  type GatewayStreamResponse,
  initGatewaySseHeaders,
  resolveEffectiveStreamUsage,
  resolveGatewayStreamOutcome,
  writeGatewaySseCompletionTail,
  writeGatewaySseError,
} from './helpers/gateway-stream-writer.helper';

interface PreparedGatewayRequest {
  targetModelId: string;
  model: AiModel | null;
  messages: ChatMessage[];
  outputTokenBudget: number;
  estimatedPromptTokens: number;
  billable: boolean;
  clientRequestId: string;
  billingMode: string;
}

@Injectable()
export class OpenaiGatewayService {
  private static readonly MAX_EMBEDDING_BATCH = 64;
  private static readonly MAX_EMBEDDING_TEXT_CHARS = 4000;
  private static readonly GATEWAY_EMBEDDING_MODEL = 'BAAI/bge-m3';
  private readonly logger = new Logger(OpenaiGatewayService.name);

  constructor(
    private readonly aiClientService: AIClientService,
    private readonly aiModelService: AiModelService,
    @Optional() private readonly creditsService?: CreditsService,
    @Optional() private readonly apiKeysService?: ApiKeysService,
    @Optional() private readonly traceContext?: TraceContextService,
    @Optional() private readonly embeddingService?: EmbeddingService,
  ) {}

  /**
   * 校验并解析网关请求的模型 ID，同时验证 API Key 白名单与视觉支持
   */
  async resolveModelId(
    requestedModel?: string,
    principal?: GatewayClientPrincipal,
  ): Promise<string> {
    const resolved = await resolveGatewayModelDetails(
      this.aiModelService,
      this.logger,
      requestedModel,
      principal,
    );
    return resolved.targetModelId;
  }

  private async prepareGatewayRequest(
    dto: OpenAiChatCompletionDto,
    principal?: GatewayClientPrincipal,
  ): Promise<PreparedGatewayRequest> {
    const { targetModelId, model } = await resolveGatewayModelDetails(
      this.aiModelService,
      this.logger,
      dto.model,
      principal,
    );
    const messages = normalizeGatewayMessages(dto);
    const payloadStats = inspectGatewayMessagesPayload(messages, dto.tools);
    ensureVisionSupportedIfImagesPresent(
      payloadStats.imageCount,
      model,
      targetModelId,
    );

    const outputTokenBudget = dto.max_tokens ?? DEFAULT_GATEWAY_OUTPUT_BUDGET;
    const estimatedPromptTokens = estimateGatewayPromptTokens(
      payloadStats.textChars,
      payloadStats.imageCount,
    );
    const billable = Boolean(
      principal &&
        !principal.isLegacyKey &&
        principal.id &&
        this.creditsService,
    );
    const clientRequestId = `gw_${randomUUID()}`;
    const { billingMode, reserveCredits } = computeGatewayReserveCredits({
      model,
      estimatedPromptTokens,
      outputTokenBudget,
    });

    if (billable && principal) {
      await this.creditsService!.reserveChatCharge(
        buildGatewayReserveChargeInput({
          userId: principal.id,
          apiKeyId: principal.apiKeyId,
          clientRequestId,
          targetModelId,
          billingMode,
          reserveCredits,
          model,
        }),
      );
    }

    return {
      targetModelId,
      model,
      messages,
      outputTokenBudget,
      estimatedPromptTokens,
      billable,
      clientRequestId,
      billingMode,
    };
  }

  private async captureChargeAndRecordUsage(
    req: PreparedGatewayRequest,
    principal: GatewayClientPrincipal | undefined,
    usage: CompletionUsageStats,
  ): Promise<number> {
    const actualCredits = req.billable
      ? computeGatewayActualCredits({
          model: req.model,
          billingMode: req.billingMode,
          usage,
        })
      : 0;

    if (req.billable && principal) {
      await this.creditsService!.captureChatCharge({
        userId: principal.id,
        clientRequestId: req.clientRequestId,
        totalCredits: actualCredits,
        businessType: CreditBusinessType.API_GATEWAY,
      });
      this.traceContext?.ensureMinimumTraceCredits(actualCredits);
    }

    if (principal?.apiKeyId && this.apiKeysService) {
      await this.apiKeysService
        .recordKeyUsage(principal.apiKeyId, {
          creditsDelta: actualCredits,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          clientIp: principal.clientIp,
        })
        .catch((err) =>
          this.logger.warn(`记录 API Key 统计失败: ${(err as Error).message}`),
        );
    }
    return actualCredits;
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
    return buildGatewayModelsList(activeModels, principal);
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
   * 处理兼容 OpenAI 的文本向量化请求（单条走 L1/L2 缓存，多条自动分批，个人 Key 仅计量不扣积分）
   */
  async handleEmbeddings(
    dto: OpenAiEmbeddingDto,
    principal?: GatewayClientPrincipal,
  ) {
    if (!this.embeddingService) {
      throw new ServiceUnavailableException('当前服务未启用向量嵌入引擎');
    }

    const rawInput = dto?.input;
    let inputs: string[];
    let isSingleQuery = false;

    if (typeof rawInput === 'string') {
      const normalized = rawInput
        .slice(0, OpenaiGatewayService.MAX_EMBEDDING_TEXT_CHARS)
        .trim();
      if (!normalized) {
        throw new BadRequestException('input 不能为空');
      }
      inputs = [normalized];
      isSingleQuery = true;
    } else if (Array.isArray(rawInput)) {
      if (rawInput.length === 0) {
        throw new BadRequestException('input 数组不能为空');
      }
      if (rawInput.length > OpenaiGatewayService.MAX_EMBEDDING_BATCH) {
        throw new BadRequestException(
          `单次向量请求最多支持 ${OpenaiGatewayService.MAX_EMBEDDING_BATCH} 条文本`,
        );
      }
      inputs = rawInput.map((item) => {
        if (typeof item !== 'string') {
          throw new BadRequestException('input 数组中的每项都必须是字符串');
        }
        return (
          item.slice(0, OpenaiGatewayService.MAX_EMBEDDING_TEXT_CHARS).trim() ||
          ' '
        );
      });
    } else {
      throw new BadRequestException('input 必须是字符串或字符串数组');
    }

    const vectors = isSingleQuery
      ? [await this.embeddingService.embedQuery(inputs[0])]
      : await this.embeddingService.embedDocuments(inputs, 16);

    const totalChars = inputs.reduce((acc, text) => acc + text.length, 0);
    const promptTokens = Math.max(1, Math.ceil(totalChars / 2));

    if (principal?.apiKeyId && this.apiKeysService) {
      await this.apiKeysService
        .recordKeyUsage(principal.apiKeyId, {
          creditsDelta: 0,
          promptTokens,
          completionTokens: 0,
          clientIp: principal.clientIp,
        })
        .catch((err) =>
          this.logger.warn(
            `记录 Embedding API Key 统计失败: ${(err as Error).message}`,
          ),
        );
    }

    return {
      object: 'list' as const,
      data: vectors.map((embedding, index) => ({
        object: 'embedding' as const,
        index,
        embedding,
      })),
      model: OpenaiGatewayService.GATEWAY_EMBEDDING_MODEL,
      usage: {
        prompt_tokens: promptTokens,
        total_tokens: promptTokens,
      },
    };
  }

  /**
   * 处理非流式请求 (stream: false)
   */
  async handleNonStream(
    dto: OpenAiChatCompletionDto,
    principal?: GatewayClientPrincipal,
  ) {
    const req = await this.prepareGatewayRequest(dto, principal);

    try {
      return await this.runWithOptionalTrace(
        principal,
        req.targetModelId,
        async () => {
          const completion = await this.aiClientService.createChatCompletion(
            req.targetModelId,
            req.messages,
            {
              temperature: dto.temperature ?? 0.7,
              maxTokens: req.outputTokenBudget,
              tools: dto.tools,
              toolChoice: dto.tool_choice,
            },
          );

          const promptTokens =
            completion.usage?.promptTokens || req.estimatedPromptTokens;
          const completionTokens = completion.usage?.completionTokens || 0;
          const effectiveUsage: CompletionUsageStats = {
            promptTokens,
            completionTokens,
            totalTokens:
              completion.usage?.totalTokens || promptTokens + completionTokens,
            cachedPromptTokens: completion.usage?.cachedPromptTokens,
          };

          await this.captureChargeAndRecordUsage(
            req,
            principal,
            effectiveUsage,
          );

          return buildNonStreamCompletionResponse({
            id: `chatcmpl-${randomUUID()}`,
            targetModelId: req.targetModelId,
            completion,
            includeReasoning: dto.include_reasoning,
          });
        },
      );
    } catch (error) {
      if (req.billable && principal) {
        await this.creditsService!.releaseChatCharge({
          userId: principal.id,
          clientRequestId: req.clientRequestId,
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
    const req = await this.prepareGatewayRequest(dto, principal);
    let settled = false;
    const releaseSafely = async (reason: string) => {
      if (!req.billable || !principal || settled) return;
      settled = true;
      await this.creditsService!.releaseChatCharge({
        userId: principal.id,
        clientRequestId: req.clientRequestId,
        failureReason: reason,
        businessType: CreditBusinessType.API_GATEWAY,
      }).catch((err) =>
        this.logger.warn(`释放网关预占积分失败: ${(err as Error).message}`),
      );
    };

    const abortHandle = bindGatewayStreamAbort(res);
    initGatewaySseHeaders(res);
    const stopHeartbeat = startSseHeartbeat(res);
    const chunkId = `chatcmpl-${randomUUID()}`;
    const created = Math.floor(Date.now() / 1000);

    try {
      await this.runWithOptionalTrace(
        principal,
        req.targetModelId,
        async () => {
          const runStream = async (recorder?: {
            setOutput: (output: unknown) => void;
            setUsage: (usage: {
              promptTokens?: number;
              completionTokens?: number;
              estimatedCredits?: number;
            }) => void;
          }) => {
            const stream =
              await this.aiClientService.createStreamChatCompletion(
                req.targetModelId,
                req.messages,
                {
                  temperature: dto.temperature ?? 0.7,
                  maxTokens: req.outputTokenBudget,
                  tools: dto.tools,
                  toolChoice: dto.tool_choice,
                  abortSignal: abortHandle.signal,
                },
              );
            const metrics = await consumeGatewayCompletionStream({
              stream,
              res,
              chunkId,
              created,
              targetModelId: req.targetModelId,
              includeReasoning: dto.include_reasoning,
              isClientClosed: abortHandle.isClosed,
            });
            if (abortHandle.isClosed() || res.writableEnded) {
              await releaseSafely('客户端中止 API 网关 SSE 流，返还预占积分');
              this.traceContext?.markCurrentTraceOutcome(
                'aborted',
                '客户端断开连接',
              );
              return;
            }
            const effectiveUsage = resolveEffectiveStreamUsage(
              metrics,
              req.estimatedPromptTokens,
            );
            const { hasValidOutput, finishReason } =
              resolveGatewayStreamOutcome(metrics);
            if (!hasValidOutput && req.billable) {
              await releaseSafely('上游未返回有效内容，返还预占积分');
            } else {
              settled = true;
              const actualCredits = await this.captureChargeAndRecordUsage(
                req,
                principal,
                effectiveUsage,
              );
              recorder?.setUsage({
                promptTokens: effectiveUsage.promptTokens,
                completionTokens: effectiveUsage.completionTokens,
                estimatedCredits: actualCredits,
              });
              recorder?.setOutput(
                `answerChars=${metrics.emittedAnswerChars}, toolCalls=${metrics.emittedToolCallCount}`,
              );
            }
            writeGatewaySseCompletionTail(res, {
              chunkId,
              created,
              targetModelId: req.targetModelId,
              finishReason,
              includeUsage: dto.stream_options?.include_usage,
              usage: effectiveUsage,
            });
          };

          if (this.traceContext && principal?.id) {
            await this.traceContext.withSpan(
              {
                spanType: 'llm',
                name: `Gateway SSE · ${req.targetModelId}`,
                modelId: req.targetModelId,
                input: req.messages.slice(-2),
                metadata: {
                  apiKeyId: principal.apiKeyId,
                  keyPrefix: principal.keyPrefix,
                },
              },
              runStream,
            );
          } else {
            await runStream();
          }
        },
      );
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Upstream LLM error';
      await releaseSafely(`API 网关流式调用异常: ${errMsg}`);
      if (abortHandle.isClosed() || abortHandle.signal.aborted) return;
      this.logger.error(
        `OpenAI 网关流式生成异常: ${errMsg}`,
        err instanceof Error ? err.stack : undefined,
      );
      writeGatewaySseError(res, errMsg);
    } finally {
      stopHeartbeat();
      abortHandle.cleanup();
    }
  }
}
