import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  Res,
  Header,
  HttpStatus,
  HttpException,
  UseGuards,
  ForbiddenException,
  Param,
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
import { ResponseDto } from '../../common/dto/response.dto';
import { startSseHeartbeat } from '../../common/utils/sse-heartbeat.util';
import { ChatService } from './chat.service';
import { CreateChatDto, DecideApprovalDto, SteerChatDto } from './dto';
import { ActiveStreamRegistry } from './services/active-stream.registry';
import { ChatStreamRunManagerService } from './services/chat-stream-run-manager.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@ApiTags('聊天消息')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@Controller('chat')
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly activeStreamRegistry: ActiveStreamRegistry,
    private readonly runManager: ChatStreamRunManagerService,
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
    const detachOnDisconnect = createChatDto.detachOnDisconnect !== false;

    let started: { runId: string; sessionId: string };
    try {
      started = await this.runManager.startRun(createChatDto, currentUserId);
    } catch (error: unknown) {
      const errorData = JSON.stringify({
        error: this.runManager.formatStreamErrorMessage(error),
      });
      if (!res.writableEnded) {
        if (!res.headersSent) {
          const status =
            error instanceof HttpException
              ? error.getStatus()
              : HttpStatus.INTERNAL_SERVER_ERROR;
          res.status(status);
        }
        res.setHeader('Content-Type', 'text/event-stream');
        res.write(`data: ${errorData}\n\n`);
        res.end();
      }
      return;
    }

    this.applySseHeaders(res);
    const stopHeartbeat = startSseHeartbeat(res);

    await new Promise<void>((resolve) => {
      let settled = false;
      let subscription: ReturnType<
        ChatStreamRunManagerService['subscribeToLocalRun']
      > = null;

      const finish = (closeResponse: boolean) => {
        if (settled) return;
        settled = true;
        subscription?.unsubscribe();
        stopHeartbeat();
        if (typeof res.off === 'function') {
          res.off('close', onClientClose);
          res.off('error', onClientClose);
        }
        if (closeResponse && !res.writableEnded) {
          res.end();
        }
        resolve();
      };

      const onClientClose = () => {
        finish(false);
        if (!detachOnDisconnect) {
          void this.runManager.cancelBySession(
            started.sessionId,
            currentUserId,
            '客户端中断流式响应，释放预占积分',
          );
        }
      };

      res.on('close', onClientClose);
      res.on('error', onClientClose);

      subscription = this.runManager.subscribeToLocalRun(started.runId, {
        replayFromSnapshot: false,
        afterSeq: 0,
        onEvent: (evt) => {
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify(evt.payload)}\n\n`);
          }
        },
        onEnd: () => {
          finish(true);
        },
      });

      if (!subscription) {
        finish(true);
      }
    });
  }

  /**
   * 查询当前用户正在后台运行的全部流式会话摘要（用于页面刷新恢复与侧边栏状态提示）
   */
  @Get('runs/active')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: '获取当前用户活跃的后台流式任务列表',
    description:
      '返回当前用户所有正在生成或等待审批的后台会话摘要，供前端侧边栏实时状态与 F5 断线恢复使用。',
  })
  @ApiResponse({ status: 200, description: '获取成功' })
  async getActiveRuns(@CurrentUser('id') currentUserId?: string) {
    if (!currentUserId) {
      throw new ForbiddenException('未授权，请先登录');
    }
    const runs = await this.runManager.listActiveRunsForUser(currentUserId);
    return ResponseDto.success(runs, '获取成功');
  }

  /**
   * 断线重连并订阅指定会话的后台流式运行（首帧下发 run_snapshot，随后无缝续传实时增量）
   */
  @Get('sessions/:sessionId/stream')
  @ApiOperation({
    summary: '重连订阅指定会话的后台流式生成',
    description:
      '适用于切换会话、刷新浏览器或弱网重连后恢复正在运行中的对话流。首帧推送完整快照，之后推送增量事件直至结束。',
  })
  @ApiQuery({
    name: 'afterSeq',
    required: false,
    description: '客户端已收到的最大事件序号（可选）',
  })
  async subscribeSessionStream(
    @Param('sessionId') sessionId: string,
    @Res() res: Response,
    @Query('afterSeq') afterSeqRaw?: string,
    @CurrentUser('id') currentUserId?: string,
  ) {
    if (!currentUserId) {
      throw new ForbiddenException('未授权，请先登录');
    }

    const parsedSeq = afterSeqRaw ? Number.parseInt(afterSeqRaw, 10) : 0;
    const afterSeq =
      Number.isInteger(parsedSeq) && parsedSeq > 0 ? parsedSeq : 0;

    this.applySseHeaders(res);
    const stopHeartbeat = startSseHeartbeat(res);

    await new Promise<void>((resolve) => {
      let settled = false;
      let unsubscribeFn: (() => void) | null = null;

      const finish = (closeResponse: boolean) => {
        if (settled) return;
        settled = true;
        unsubscribeFn?.();
        stopHeartbeat();
        if (typeof res.off === 'function') {
          res.off('close', onClientClose);
          res.off('error', onClientClose);
        }
        if (closeResponse && !res.writableEnded) {
          res.end();
        }
        resolve();
      };

      const onClientClose = () => {
        // 重连订阅端断开连接仅退订，绝不取消后台任务
        finish(false);
      };

      res.on('close', onClientClose);
      res.on('error', onClientClose);

      void this.runManager
        .subscribeBySession(sessionId, currentUserId, {
          afterSeq,
          onEvent: (evt) => {
            if (!res.writableEnded) {
              res.write(`data: ${JSON.stringify(evt.payload)}\n\n`);
            }
          },
          onEnd: () => {
            finish(true);
          },
        })
        .then((sub) => {
          if (settled) {
            sub?.unsubscribe();
            return;
          }
          if (!sub) {
            if (!res.writableEnded) {
              res.write(
                `data: ${JSON.stringify({
                  type: 'run_not_found',
                  sessionId,
                })}\n\n`,
              );
            }
            finish(true);
            return;
          }
          unsubscribeFn = sub.unsubscribe;
        })
        .catch((error: unknown) => {
          if (!res.writableEnded) {
            res.write(
              `data: ${JSON.stringify({
                type: 'error',
                sessionId,
                error: this.runManager.formatStreamErrorMessage(error),
              })}\n\n`,
            );
          }
          finish(true);
        });
    });
  }

  /**
   * 显式取消指定会话正在运行的后台生成任务并返还预占积分
   */
  @Post('sessions/:sessionId/cancel')
  @ApiOperation({
    summary: '显式停止指定会话的后台流式生成',
    description:
      '真正中止服务端上游模型推理与工具执行循环，并安全退还该次请求的预占积分。',
  })
  @ApiResponse({ status: 200, description: '取消指令已受理' })
  async cancelSessionStream(
    @Param('sessionId') sessionId: string,
    @CurrentUser('id') currentUserId?: string,
  ) {
    if (!currentUserId) {
      throw new ForbiddenException('未授权，请先登录');
    }
    const result = await this.runManager.cancelBySession(
      sessionId,
      currentUserId,
    );
    return ResponseDto.success(
      {
        sessionId,
        ...result,
      },
      result.cancelled
        ? '已停止流式生成并释放预占积分'
        : '该会话当前无进行中的生成任务',
    );
  }

  private applySseHeaders(res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // 禁用 Nginx 缓冲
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
