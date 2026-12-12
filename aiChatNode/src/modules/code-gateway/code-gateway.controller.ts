import {
  Body,
  Controller,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { startSseHeartbeat } from '../../common/utils/sse-heartbeat.util';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CodeGatewayService } from './code-gateway.service';
import { CreateCodeCompletionDto } from './dto/code-completion.dto';

/**
 * ERJ Code 桌面编码工作台专属流式推理控制器
 * 保持与云笔记 /v1 网关隔离，采用用户级 JWT 鉴权与阶梯按量积分结算
 */
@ApiTags('ERJ Code 桌面推理网关')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('code-gateway')
export class CodeGatewayController {
  constructor(private readonly codeGatewayService: CodeGatewayService) {}

  @Post('completions')
  @ApiOperation({
    summary: '桌面编码 Agent 流式推理代理（支持 tools / reasoning / 积分结算）',
  })
  async streamCompletions(
    @Body() dto: CreateCodeCompletionDto,
    @Res() res: Response,
    @CurrentUser('id') currentUserId?: string,
  ): Promise<void> {
    if (!currentUserId) {
      throw new ForbiddenException('未授权，请先登录');
    }

    const abortController = new AbortController();
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };

    if (typeof res.on === 'function') {
      res.on('close', onClientClose);
      res.on('error', onClientClose);
    }

    let headersApplied = false;
    const heartbeatRef: { stop: (() => void) | null } = { stop: null };

    const ensureSseHeaders = () => {
      if (headersApplied || res.headersSent) return;
      headersApplied = true;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof (res as unknown as { flushHeaders?: () => void }).flushHeaders === 'function') {
        (res as unknown as { flushHeaders: () => void }).flushHeaders();
      }
      heartbeatRef.stop = startSseHeartbeat(res);
    };

    try {
      await this.codeGatewayService.streamCompletion({
        userId: currentUserId,
        dto,
        abortSignal: abortController.signal,
        onEvent: (event) => {
          ensureSseHeaders();
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify(event)}\n\n`);
          }
        },
      });

      if (!res.writableEnded) {
        ensureSseHeaders();
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (error: unknown) {
      const status =
        error instanceof HttpException
          ? error.getStatus()
          : HttpStatus.BAD_REQUEST;
      const message =
        error instanceof Error ? error.message : '编码推理请求校验失败';

      if (!res.headersSent) {
        res.status(status).json({
          code: 1,
          data: null,
          message,
        });
      } else if (!res.writableEnded) {
        res.write(
          `data: ${JSON.stringify({ type: 'error', error: message })}\n\n`,
        );
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } finally {
      heartbeatRef.stop?.();
      if (typeof res.off === 'function') {
        res.off('close', onClientClose);
        res.off('error', onClientClose);
      }
    }
  }
}
