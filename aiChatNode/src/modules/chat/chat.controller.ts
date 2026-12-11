import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  Res,
  HttpStatus,
  HttpException,
  UseGuards,
  ForbiddenException,
  Param,
  Optional,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiQuery,
  ApiBearerAuth,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { startSseHeartbeat } from '../../common/utils/sse-heartbeat.util';
import { ChatService } from './chat.service';
import { CreateChatDto, DecideApprovalDto, SteerChatDto } from './dto';
import { ActiveStreamRegistry } from './services/active-stream.registry';
import { TraceContextService } from '../observability/services/trace-context.service';
import type { SwarmTimelineEvent } from './services/swarm-orchestrator.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type {
  CompletionChunk,
  CompletionUsageStats,
} from './types/completion.types';

@ApiTags('聊天消息')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@Controller('chat')
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly activeStreamRegistry: ActiveStreamRegistry,
    @Optional()
    private readonly traceContext?: TraceContextService,
  ) {}

  /**
   * 创建聊天对话
   */
  @Post('create')
  @ApiOperation({
    summary: '发送聊天消息',
    description:
      '发送聊天消息给 AI。如果不提供 sessionId，系统会自动创建新会话。' +
      '系统会自动加载该会话的历史消息（最近 10 条）作为上下文。',
  })
  @ApiBody({ type: CreateChatDto })
  @ApiResponse({
    status: 200,
    description: '发送成功',
    schema: {
      example: {
        code: 0,
        data: {
          id: 'message-uuid',
          sessionId: 'session-uuid',
          message:
            'NestJS 是一个用于构建高效、可扩展的 Node.js 服务器端应用程序的框架...',
          model: 'gpt-4o',
          usage: {
            promptTokens: 15,
            completionTokens: 50,
            totalTokens: 65,
          },
          createdAt: '2025-11-16T21:10:53.000Z',
        },
        message: '操作成功',
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: '参数错误',
    schema: {
      example: {
        code: 1,
        data: null,
        message: '用户不存在',
      },
    },
  })
  @ApiResponse({
    status: 500,
    description: 'OpenAI API 错误',
    schema: {
      example: {
        code: 1,
        data: null,
        message: 'OpenAI API Error: 403 预扣费额度失败',
      },
    },
  })
  async create(
    @Body() createChatDto: CreateChatDto,
    @CurrentUser('id') currentUserId?: string,
  ) {
    if (!currentUserId) {
      throw new ForbiddenException('未授权，请先登录');
    }

    if (createChatDto.userId && createChatDto.userId !== currentUserId) {
      throw new ForbiddenException('无权以他人身份发送消息');
    }

    createChatDto.userId = currentUserId;
    return this.chatService.create(createChatDto);
  }

  /**
   * 创建流式聊天对话
   */
  @Post('stream')
  @ApiOperation({
    summary: '发送流式聊天消息',
    description:
      '发送聊天消息给 AI，使用 SSE 返回流式响应。' +
      '适用于需要逐字显示 AI 回复的场景。',
  })
  @ApiBody({ type: CreateChatDto })
  @ApiResponse({
    status: 200,
    description: '流式传输成功',
    schema: {
      type: 'string',
      example:
        'data: {"delta":"你好","finish_reason":null}\n\ndata: {"delta":"！","finish_reason":null}\n\ndata: {"delta":"","finish_reason":"stop"}',
    },
  })
  async createStream(
    @Body() createChatDto: CreateChatDto,
    @Res() res: Response,
    @CurrentUser('id') currentUserId?: string,
  ) {
    if (!currentUserId) {
      throw new ForbiddenException('未授权，请先登录');
    }

    if (createChatDto.userId && createChatDto.userId !== currentUserId) {
      throw new ForbiddenException('无权以他人身份发送消息');
    }

    createChatDto.userId = currentUserId;

    const streamStartTime = Date.now();
    const abortController = new AbortController();
    let clientClosed = false;
    const onClose = () => {
      clientClosed = true;
      abortController.abort();
    };
    res.on('close', onClose);
    res.on('error', onClose);

    // 设置 SSE 响应头
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // 禁用 Nginx 缓冲

    let sessionId = createChatDto.sessionId || '';
    let userId = createChatDto.userId || '';
    let userMessage = createChatDto.message;
    let modelId = createChatDto.model || '';
    let clientRequestId = createChatDto.clientRequestId || '';
    let attachmentIds: string[] = [];
    let chargeFinalized = false;
    let hasActiveCharge = false;

    const executeStreamCycle = async (activeTraceId: string | null) => {
      let stopHeartbeat: (() => void) | null = null;
      try {
        // 获取流和上下文信息
        const streamContext = await this.chatService.createStream(
          createChatDto,
          {
            abortSignal: abortController.signal,
          },
        );
        stopHeartbeat = startSseHeartbeat(res);
        const { stream } = streamContext;
        sessionId = streamContext.sessionId;
        userId = streamContext.userId;
        userMessage = streamContext.userMessage;
        modelId = streamContext.modelId;
        clientRequestId = streamContext.clientRequestId;
        attachmentIds = streamContext.attachmentIds;
        hasActiveCharge = true;

        if (activeTraceId && !res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({
              type: 'trace_started',
              sessionId,
              traceId: activeTraceId,
            })}\n\n`,
          );
        }

        if (streamContext.searchResult && !res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({
              type: 'search_start',
              sessionId,
              query: streamContext.searchResult.query,
            })}\n\n`,
          );
          if (streamContext.searchResult.sources.length > 0) {
            res.write(
              `data: ${JSON.stringify({
                type: 'search_sources',
                sessionId,
                sources: streamContext.searchResult.sources,
              })}\n\n`,
            );
          }
        }

        let fullMessage = '';
        let finalFinishReason: string | null = null;
        let finalUsage: CompletionUsageStats | undefined;
        let finalReasoning:
          | {
              mode: 'summary' | 'raw' | 'omitted';
              source:
                | 'provider_summary'
                | 'provider_block'
                | 'extracted_tag'
                | 'none';
              title?: string;
              content: string;
            }
          | null
          | undefined;
        let reasoningBuffer = '';
        let activeFailover: Record<string, unknown> | null = null;
        const collectedTimeline: SwarmTimelineEvent[] = [];
        let finalCharge:
          | {
              id: string;
              clientRequestId: string;
              modelId: string;
              billingMode: string;
              credits: number;
              status: string;
            }
          | undefined;
        let finalCreditsSnapshot:
          | {
              total: number;
              consumed: number;
              remaining: number;
              reserved: number;
            }
          | undefined;

        // 遍历流式响应
        for await (const chunk of stream) {
          if (clientClosed) break;

          if (chunk.finish_reason) {
            finalFinishReason = chunk.finish_reason;
          }
          if (chunk.usage) {
            finalUsage = chunk.usage;
          }

          let sseData: Record<string, unknown> | null = null;

          switch ((chunk as CompletionChunk).type) {
            case 'failover_notice':
              activeFailover = (chunk.failover as any) || null;
              if (chunk.failover?.activeModelId) {
                modelId = chunk.failover.activeModelId;
              }
              sseData = {
                type: 'failover_notice',
                sessionId,
                failover: chunk.failover,
              };
              break;
            case 'tool_call_start':
              sseData = {
                type: 'tool_call_start',
                sessionId,
                toolCall: chunk.toolCall,
              };
              break;
            case 'tool_call_result':
              sseData = {
                type: 'tool_call_result',
                sessionId,
                toolCall: chunk.toolCall,
              };
              break;
            case 'tool_approval_required':
              sseData = {
                type: 'tool_approval_required',
                sessionId,
                toolCall: chunk.toolCall,
              };
              break;
            case 'agent_timeline_event': {
              const timelineEvt = chunk.timelineEvent as
                | SwarmTimelineEvent
                | undefined;
              if (timelineEvt?.id) {
                const idx = collectedTimeline.findIndex(
                  (t) => t.id === timelineEvt.id,
                );
                if (idx >= 0) {
                  collectedTimeline[idx] = timelineEvt;
                } else {
                  collectedTimeline.push(timelineEvt);
                }
              }
              sseData = {
                type: 'agent_timeline_event',
                sessionId,
                timelineEvent: timelineEvt,
              };
              break;
            }
            case 'steer_applied':
              sseData = {
                type: 'steer_applied',
                sessionId,
                steer: chunk.steer,
              };
              break;
            case 'memory_recalled':
              sseData = {
                type: 'memory_recalled',
                sessionId,
                memoryRecall: chunk.memoryRecall,
              };
              break;
            case 'reasoning_start':
              finalReasoning = {
                mode: chunk.reasoning?.mode || 'raw',
                source: chunk.reasoning?.source || 'extracted_tag',
                title: chunk.reasoning?.title,
                content: '',
              };
              sseData = {
                type: 'reasoning_start',
                sessionId,
                reasoning: {
                  mode: finalReasoning.mode,
                  source: finalReasoning.source,
                  title: finalReasoning.title,
                },
              };
              break;
            case 'reasoning_delta': {
              const delta =
                chunk.delta?.content || (chunk as any).reasoning?.content || '';
              reasoningBuffer += delta;
              if (finalReasoning) {
                finalReasoning.content = reasoningBuffer;
              }
              sseData = {
                type: 'reasoning_delta',
                sessionId,
                delta,
              };
              break;
            }
            case 'reasoning_done':
              if (finalReasoning) {
                finalReasoning.content = reasoningBuffer;
              }
              sseData = {
                type: 'reasoning_done',
                sessionId,
              };
              break;
            case 'answer_delta':
            default: {
              const delta = chunk.delta?.content || '';
              if (delta) {
                fullMessage += delta;
                sseData = {
                  type: 'answer_delta',
                  delta,
                  finish_reason: chunk.finish_reason,
                  sessionId,
                  usage: chunk.usage,
                };
              }
              break;
            }
          }

          if (!res.writableEnded && sseData) {
            res.write(`data: ${JSON.stringify(sseData)}\n\n`);
          }
        }

        if (clientClosed) {
          if (hasActiveCharge && clientRequestId && !chargeFinalized) {
            await this.chatService.releaseReservedChatChargeSafely({
              userId,
              clientRequestId,
              sessionId,
              failureReason: '客户端中断流式响应，释放预占积分',
            });
          }
          return;
        }

        const durationMs = Date.now() - streamStartTime;

        // 防止模型未输出正文（如思考耗尽 max_tokens 或工具收口异常）时静默落库空回复并扣费
        if (!fullMessage.trim()) {
          const emptyReason = this.resolveEmptyStreamReason({
            finishReason: finalFinishReason,
            hasReasoning: reasoningBuffer.trim().length > 0,
            hasToolExecutions: Boolean(streamContext.toolExecutions?.length),
          });

          if (
            hasActiveCharge &&
            userId &&
            clientRequestId &&
            !chargeFinalized
          ) {
            await this.chatService.releaseReservedChatChargeSafely({
              userId,
              clientRequestId,
              sessionId,
              failureReason: emptyReason,
            });
            chargeFinalized = true;
          }

          this.traceContext?.markCurrentTraceOutcome('failed', emptyReason);

          if (!res.writableEnded) {
            res.write(
              `data: ${JSON.stringify({
                traceId: activeTraceId || null,
                error: emptyReason,
              })}\n\n`,
            );
            res.end();
          }
          return;
        }

        if (finalFinishReason || fullMessage) {
          const finalizeResult =
            activeTraceId || collectedTimeline.length > 0
              ? await this.chatService.saveStreamMessage(
                  userId,
                  sessionId,
                  clientRequestId,
                  userMessage,
                  fullMessage,
                  finalReasoning || null,
                  modelId,
                  finalUsage,
                  attachmentIds,
                  durationMs,
                  streamContext.searchResult?.sources || null,
                  streamContext.toolExecutions || null,
                  activeTraceId,
                  collectedTimeline.length > 0 ? collectedTimeline : null,
                )
              : await this.chatService.saveStreamMessage(
                  userId,
                  sessionId,
                  clientRequestId,
                  userMessage,
                  fullMessage,
                  finalReasoning || null,
                  modelId,
                  finalUsage,
                  attachmentIds,
                  durationMs,
                  streamContext.searchResult?.sources || null,
                  streamContext.toolExecutions || null,
                );
          chargeFinalized = true;
          finalCharge = finalizeResult.charge;
          finalCreditsSnapshot = finalizeResult.creditsSnapshot;
        }

        if (!res.writableEnded && (finalFinishReason || finalUsage)) {
          const finalData = JSON.stringify({
            type: 'done',
            delta: '',
            finish_reason: finalFinishReason,
            sessionId,
            traceId: activeTraceId || null,
            message: fullMessage,
            reasoning: finalReasoning || null,
            model: modelId,
            failover: activeFailover || null,
            usage: finalUsage,
            durationMs,
            charge: finalCharge,
            creditsSnapshot: finalCreditsSnapshot,
            sources: streamContext.searchResult?.sources || null,
            toolCalls: streamContext.toolExecutions || null,
            agentTimeline:
              collectedTimeline.length > 0 ? collectedTimeline : null,
          });
          res.write(`data: ${finalData}\n\n`);
        }

        // 结束响应
        if (!res.writableEnded) {
          res.end();
        }
      } catch (error: unknown) {
        if (clientClosed || abortController.signal.aborted) {
          return;
        }

        if (hasActiveCharge && userId && clientRequestId && !chargeFinalized) {
          await this.chatService.releaseReservedChatChargeSafely({
            userId,
            clientRequestId,
            sessionId,
            failureReason:
              error instanceof Error
                ? error.message
                : '流式请求失败，释放预占积分',
          });
        }

        // 需在首次写入响应体之前设置 HTTP 状态码，避免 ERR_HTTP_HEADERS_SENT
        const errorData = JSON.stringify({
          traceId: activeTraceId || null,
          error: this.formatStreamErrorMessage(error),
        });

        if (!res.writableEnded) {
          if (!res.headersSent) {
            const status =
              error instanceof HttpException
                ? error.getStatus()
                : HttpStatus.INTERNAL_SERVER_ERROR;
            res.status(status);
          }
          res.write(`data: ${errorData}\n\n`);
          res.end();
        }
      } finally {
        stopHeartbeat?.();
        if (typeof res.off === 'function') {
          res.off('close', onClose);
          res.off('error', onClose);
        }
      }
    };

    if (this.traceContext) {
      await this.traceContext.runWithTrace(
        {
          userId: currentUserId,
          source: createChatDto.workflowId ? 'workflow_chat' : 'web_chat',
          workflowId: createChatDto.workflowId || null,
          roleId: createChatDto.roleId || null,
          sessionId: createChatDto.sessionId || null,
          title: createChatDto.message?.slice(0, 80) || 'Web 对话',
        },
        async (traceId) => executeStreamCycle(traceId),
      );
    } else {
      await executeStreamCycle(null);
    }
  }

  /**
   * 依据流结束原因与上下文构造空正文诊断提示
   */
  private resolveEmptyStreamReason(params: {
    finishReason: string | null;
    hasReasoning: boolean;
    hasToolExecutions: boolean;
  }): string {
    if (params.finishReason === 'length' && params.hasReasoning) {
      return '模型思考过程已耗尽输出长度上限，未能生成正文，请重试或切换模型';
    }
    if (params.finishReason === 'length') {
      return '模型输出已达长度上限且未返回正文，请精简问题后重试';
    }
    if (params.hasToolExecutions) {
      return '工具已执行完成，但模型未返回最终回答正文，请点击重新生成';
    }
    return '模型本次未返回有效正文内容，请稍后重试或切换模型';
  }

  /**
   * 将上游流式异常收敛为面向用户的中文错误提示
   */
  private formatStreamErrorMessage(error: unknown): string {
    const rawMessage =
      error instanceof Error ? error.message : String(error ?? '');
    const status =
      (
        error as {
          status?: number;
          statusCode?: number;
          response?: { status?: number };
        }
      )?.status ??
      (error as { statusCode?: number })?.statusCode ??
      (error as { response?: { status?: number } })?.response?.status;

    if (/[\u4e00-\u9fa5]/.test(rawMessage)) {
      return rawMessage;
    }

    if (
      status === 403 ||
      /no valid authorization|lacks an active order|insufficient quota|order is invalid/i.test(
        rawMessage,
      )
    ) {
      return '模型服务授权失败（403）：当前 API Key 缺少有效模型订单、额度不足或未授权该模型，请检查供应商控制台配置';
    }

    if (status === 401) {
      return '模型服务鉴权失败（401）：请检查供应商 API Key 配置';
    }

    if (status === 429) {
      return '模型服务请求频率超限（429），请稍后重试';
    }

    if (status === 502 || status === 503 || status === 504) {
      return '上游模型服务暂时不可用，请稍后重试';
    }

    return rawMessage || '流式请求失败';
  }

  /**
   * 获取聊天历史
   */
  @Get('history')
  @ApiOperation({
    summary: '获取聊天历史',
    description: '获取指定会话或用户的聊天历史记录。优先使用 sessionId 查询。',
  })
  @ApiQuery({
    name: 'sessionId',
    required: false,
    description: '会话 ID（推荐使用）',
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  })
  @ApiQuery({
    name: 'userId',
    required: false,
    description: '用户 ID（已废弃，建议使用 sessionId）',
    example: '627d8c93-877d-486d-9bd1-9c1a3e9141e8',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: '返回记录数量限制',
    example: 50,
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: '获取成功',
    schema: {
      example: {
        code: 0,
        data: [
          {
            id: 'message-uuid-1',
            userId: '627d8c93-877d-486d-9bd1-9c1a3e9141e8',
            sessionId: 'session-uuid',
            userMessage: '你好',
            aiMessage: '你好！有什么可以帮助你的吗？',
            model: 'gpt-4o',
            usage: {
              promptTokens: 10,
              completionTokens: 20,
              totalTokens: 30,
            },
            createdAt: '2025-11-16T21:10:53.000Z',
          },
        ],
        message: '操作成功',
      },
    },
  })
  async getHistory(
    @CurrentUser('id') currentUserId?: string,
    @Query('userId') userId?: string,
    @Query('sessionId') sessionId?: string,
    @Query('limit') limit?: number,
  ) {
    if (!currentUserId) {
      throw new ForbiddenException('未授权，请先登录');
    }

    if (userId && userId !== currentUserId) {
      throw new ForbiddenException('无权查看他人聊天历史');
    }

    // 优先使用 sessionId 查询
    if (sessionId) {
      return this.chatService.getSessionHistory(
        currentUserId,
        sessionId,
        limit,
      );
    }

    return this.chatService.getUserChatHistory(currentUserId, limit);
  }

  /**
   * 高危工具审批裁决
   */
  @Post('approval/:approvalId/decide')
  @ApiOperation({
    summary: '高危工具审批裁决',
    description:
      '对挂起的高危工具执行流提交允许 (approved) 或 拒绝 (rejected) 裁决',
  })
  async decideApproval(
    @Param('approvalId') approvalId: string,
    @Body() body: DecideApprovalDto,
    @CurrentUser('id') userId: string,
  ) {
    const result = await this.chatService.decideApproval(
      approvalId,
      body.decision,
      userId,
      body.reason,
    );
    return {
      code: 0,
      data: result,
      message: '审批裁决已生效',
    };
  }

  /**
   * 对正在运行的流式会话进行即时干预 (Steering)
   */
  @Post('sessions/:sessionId/steer')
  @ApiOperation({
    summary: '对正在运行的流式会话进行即时干预',
    description:
      '在 Agent 多步执行或流式吐字期间，注入高优先级的用户即时干预指导，无需打断流式连接。',
  })
  @ApiResponse({
    status: 200,
    description: '干预指令接收成功',
  })
  async steerSession(
    @Param('sessionId') sessionId: string,
    @Body() steerDto: SteerChatDto,
    @CurrentUser('id') currentUserId?: string,
  ) {
    if (!currentUserId) {
      throw new HttpException(
        { code: 1, message: '用户未登录', data: null },
        HttpStatus.UNAUTHORIZED,
      );
    }

    const activeStream = this.activeStreamRegistry.get(sessionId);
    if (!activeStream) {
      throw new HttpException(
        { code: 1, message: '该会话当前未在进行流式生成或已结束', data: null },
        HttpStatus.BAD_REQUEST,
      );
    }

    if (activeStream.userId !== currentUserId) {
      throw new ForbiddenException('无权对此会话进行即时干预');
    }

    const success = this.activeStreamRegistry.steer(
      sessionId,
      steerDto.message,
      steerDto.type,
    );
    return {
      code: 0,
      message: success
        ? '即时干预指令已发送，将在下一检查点生效'
        : '即时干预指令发送失败',
      data: {
        sessionId,
        steerMessage: steerDto.message,
        timestamp: Date.now(),
      },
    };
  }
}
