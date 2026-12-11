import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Response } from 'express';
import { startSseHeartbeat } from '../../common/utils/sse-heartbeat.util';
import { AIClientService } from '../chat/services/ai-client.service';
import { AiModelService } from '../ai-provider/ai-model.service';
import { OpenAiChatCompletionDto } from './dto/openai-chat-completion.dto';
import type { ChatMessage } from '../chat/types/completion.types';
import { sanitizeAssistantContent } from '../chat/utils/assistant-content.util';
import { resolveEffectiveSupportsVision } from '../chat/utils/vision-profile.util';
import { resolveModelReasoningProfile } from '../chat/utils/reasoning-profile.util';

@Injectable()
export class OpenaiGatewayService {
  private readonly logger = new Logger(OpenaiGatewayService.name);
  private readonly defaultFallbackModel = 'glm-4-flash';

  constructor(
    private readonly aiClientService: AIClientService,
    private readonly aiModelService: AiModelService,
  ) {}

  /**
   * 校验并解析网关请求的模型 ID（保留兼容别名映射，未启用或未知模型直接拒绝）
   */
  async resolveModelId(requestedModel?: string): Promise<string> {
    const trimmed =
      typeof requestedModel === 'string' ? requestedModel.trim() : '';
    if (!trimmed) {
      throw new BadRequestException('model 参数不能为空');
    }

    const lower = trimmed.toLowerCase();

    if (
      lower.includes('deepseek-reasoner') ||
      lower.includes('deepseek-r1') ||
      lower === 'r1'
    ) {
      return 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B';
    }

    if (
      lower.includes('qwen2.5-coder') ||
      lower.includes('qwen-coder') ||
      lower === 'coder'
    ) {
      return 'Qwen/Qwen2.5-Coder-7B-Instruct';
    }

    if (
      lower === 'deepseek-chat' ||
      lower === 'gpt-3.5-turbo' ||
      lower === 'gpt-4o-mini' ||
      lower === 'default'
    ) {
      return this.defaultFallbackModel;
    }

    const existing = await this.aiModelService.findByModelIdOrNull(
      trimmed,
      true,
    );
    if (
      existing &&
      existing.isActive &&
      (existing.provider ? existing.provider.isActive !== false : true)
    ) {
      return trimmed;
    }

    this.logger.warn(`拒绝未知或未启用的网关模型请求: "${trimmed}"`);
    throw new BadRequestException(
      `模型 "${trimmed}" 不存在或已停用，请刷新模型列表后重试`,
    );
  }

  /**
   * 获取兼容 OpenAI 的模型列表（含能力与展示扩展元数据）
   */
  async getModelsList() {
    const activeModels = await this.aiModelService.findActiveModels(
      true,
      'chat',
    );
    const now = Math.floor(Date.now() / 1000);

    const modelEntries = activeModels
      .filter((m) => m.isActive !== false && m.provider?.isActive !== false)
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

    // 补充常用别名模型，方便外部客户端直接选择
    const aliasEntries = [
      { id: 'deepseek-chat', owned_by: 'alias' },
      { id: 'deepseek-reasoner', owned_by: 'alias' },
      { id: 'gpt-3.5-turbo', owned_by: 'alias' },
    ].map((a) => ({
      id: a.id,
      object: 'model',
      created: now,
      owned_by: a.owned_by,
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
   * 处理非流式请求 (stream: false)
   */
  async handleNonStream(dto: OpenAiChatCompletionDto) {
    const targetModel = await this.resolveModelId(dto.model);
    const messages: ChatMessage[] = dto.messages.map((m) => ({
      role: m.role as any,
      content: m.content,
    }));

    const completion = await this.aiClientService.createChatCompletion(
      targetModel,
      messages,
      {
        temperature: dto.temperature ?? 0.7,
        maxTokens: dto.max_tokens ?? 2048,
      },
    );

    return {
      id: `chatcmpl-${randomUUID()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: targetModel,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: sanitizeAssistantContent(completion.content || ''),
          },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: completion.usage?.promptTokens || 0,
        completion_tokens: completion.usage?.completionTokens || 0,
        total_tokens: completion.usage?.totalTokens || 0,
      },
    };
  }

  /**
   * 处理 SSE 流式请求 (stream: true)
   */
  async handleStream(dto: OpenAiChatCompletionDto, res: Response) {
    const targetModel = await this.resolveModelId(dto.model);
    const messages: ChatMessage[] = dto.messages.map((m) => ({
      role: m.role as any,
      content: m.content,
    }));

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

    // 开启 SSE 响应头并禁用缓冲
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
    }

    const stopHeartbeat = startSseHeartbeat(res);
    const chunkId = `chatcmpl-${randomUUID()}`;
    const created = Math.floor(Date.now() / 1000);

    try {
      const stream = await this.aiClientService.createStreamChatCompletion(
        targetModel,
        messages,
        {
          temperature: dto.temperature ?? 0.7,
          maxTokens: dto.max_tokens ?? 2048,
          abortSignal: abortController.signal,
        },
      );

      for await (const chunk of stream) {
        if (clientClosed || (res as any).writableEnded) {
          break;
        }
        // 纯净写作模式：仅输出最终正文增量（过滤推理思考标签与 reasoning 块），保证云笔记内容纯净
        if (
          chunk.type === 'answer_delta' ||
          (!chunk.type && chunk.delta?.content)
        ) {
          const contentDelta = chunk.delta?.content;
          if (contentDelta) {
            const payload = {
              id: chunkId,
              object: 'chat.completion.chunk',
              created,
              model: targetModel,
              choices: [
                {
                  index: 0,
                  delta: {
                    content: contentDelta,
                  },
                  finish_reason: null,
                },
              ],
            };
            res.write(`data: ${JSON.stringify(payload)}\n\n`);
            if (typeof (res as any).flush === 'function') {
              (res as any).flush();
            }
          }
        }
      }

      if (clientClosed || (res as any).writableEnded) {
        return;
      }

      // 发送最终 stop 帧与 [DONE] 标识
      const finalPayload = {
        id: chunkId,
        object: 'chat.completion.chunk',
        created,
        model: targetModel,
        choices: [
          {
            index: 0,
            delta: {},
            finish_reason: 'stop',
          },
        ],
      };
      res.write(`data: ${JSON.stringify(finalPayload)}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (err: any) {
      if (clientClosed || abortController.signal.aborted) {
        return;
      }
      this.logger.error(`OpenAI 网关流式生成异常: ${err.message}`, err.stack);
      if (!res.headersSent) {
        res.status(500).json({
          error: {
            message: err.message || 'Upstream LLM error',
            type: 'api_error',
            code: 'internal_error',
          },
        });
      } else if (!(res as any).writableEnded) {
        res.write(
          `data: ${JSON.stringify({
            error: { message: err.message || 'Stream generation failed' },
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
