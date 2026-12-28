import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  AckRemoteCommandDto,
  CreateRemoteApprovalDto,
  DecideRemoteApprovalDto,
  DesktopHeartbeatDto,
  SteerRemoteSessionDto,
  SyncRemoteSessionDto,
  UpdateImTargetDto,
} from './dto/code-control.dto';
import { CodeControlImService } from './services/code-control-im.service';
import { CodeControlStreamService } from './services/code-control-stream.service';
import { CodeControlService } from './services/code-control.service';

@ApiTags('ERJ Code 跨端远程控制面')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('code-control')
export class CodeControlController {
  constructor(
    private readonly codeControlService: CodeControlService,
    private readonly streamService: CodeControlStreamService,
    private readonly imService: CodeControlImService,
  ) {}

  private assertUserId(userId?: string): string {
    if (!userId) {
      throw new ForbiddenException('未授权，请先登录');
    }
    return userId;
  }

  @Post('desktop/heartbeat')
  @ApiOperation({ summary: '桌面端上报心跳并刷新在线状态' })
  heartbeat(
    @Body() dto: DesktopHeartbeatDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.codeControlService.upsertDesktopHeartbeat(
      this.assertUserId(userId),
      dto,
    );
  }

  @Post('desktop/sessions/sync')
  @ApiOperation({ summary: '桌面端同步编码会话实时进度与变更摘要' })
  syncSession(
    @Body() dto: SyncRemoteSessionDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.codeControlService.syncRemoteSession(
      this.assertUserId(userId),
      dto,
    );
  }

  @Post('desktop/approvals')
  @ApiOperation({ summary: '桌面端提交高危工具或 Plan 蓝图审批请求' })
  createApproval(
    @Body() dto: CreateRemoteApprovalDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.codeControlService.createApprovalRequest(
      this.assertUserId(userId),
      dto,
    );
  }

  @Get('desktop/commands/stream')
  @ApiOperation({
    summary: '桌面端订阅可靠下行控制指令 SSE 流（支持 afterSeq 补发）',
  })
  async streamDesktopCommands(
    @Query('deviceKey') deviceKey: string,
    @Query('afterSeq') afterSeqRaw: string | undefined,
    @Res() res: Response,
    @CurrentUser('id') userId?: string,
  ): Promise<void> {
    const uid = this.assertUserId(userId);
    const device = await this.codeControlService.requireDeviceByKey(
      uid,
      deviceKey || '',
    );
    const afterSeq = afterSeqRaw ? Number.parseInt(afterSeqRaw, 10) : 0;

    await this.streamService.attachDesktopCommandStream({
      deviceId: device.id,
      res,
      loadPendingCommands: () =>
        this.codeControlService.listPendingCommandsAfterSeq(
          uid,
          device.id,
          afterSeq,
        ),
    });
  }

  @Post('desktop/commands/:commandId/ack')
  @ApiOperation({ summary: '桌面端确认已消费并执行下行控制指令' })
  ackCommand(
    @Param('commandId') commandId: string,
    @Body() dto: AckRemoteCommandDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.codeControlService.ackCommand(
      this.assertUserId(userId),
      commandId,
      dto,
    );
  }

  @Get('overview')
  @ApiOperation({
    summary: '获取在线设备、活跃/历史会话、待审批队列与已绑定 IM 目标',
  })
  getOverview(@CurrentUser('id') userId?: string) {
    return this.codeControlService.getOverview(this.assertUserId(userId));
  }

  @Get('sessions/:id')
  @ApiOperation({ summary: '获取单条远程编码会话详情与审批/指令记录' })
  getSessionDetail(
    @Param('id') sessionId: string,
    @CurrentUser('id') userId?: string,
  ) {
    return this.codeControlService.getSessionDetail(
      this.assertUserId(userId),
      sessionId,
    );
  }

  @Get('events/stream')
  @ApiOperation({ summary: '移动端订阅远程控制面实时状态事件 SSE 流' })
  async streamMobileEvents(
    @Res() res: Response,
    @CurrentUser('id') userId?: string,
  ): Promise<void> {
    const uid = this.assertUserId(userId);
    await this.streamService.attachMobileEventStream({
      userId: uid,
      res,
      loadInitialSnapshot: () => this.codeControlService.getOverview(uid),
    });
  }

  @Post('approvals/:id/decide')
  @ApiOperation({ summary: '移动端裁决待审批高危工具或 Plan 架构蓝图' })
  decideApproval(
    @Param('id') approvalId: string,
    @Body() dto: DecideRemoteApprovalDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.codeControlService.decideApproval(
      this.assertUserId(userId),
      approvalId,
      dto,
      'mobile',
    );
  }

  @Post('sessions/:id/steer')
  @ApiOperation({ summary: '移动端向运行中的编码会话发送实时干预指令 (Steer)' })
  steerSession(
    @Param('id') sessionId: string,
    @Body() dto: SteerRemoteSessionDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.codeControlService.steerSession(
      this.assertUserId(userId),
      sessionId,
      dto.message,
      'mobile',
    );
  }

  @Post('sessions/:id/stop')
  @ApiOperation({ summary: '移动端中止运行中的编码会话' })
  stopSession(
    @Param('id') sessionId: string,
    @CurrentUser('id') userId?: string,
  ) {
    return this.codeControlService.stopSession(
      this.assertUserId(userId),
      sessionId,
      'mobile',
    );
  }

  @Post('im-targets/pair-code')
  @ApiOperation({ summary: '签发 5 分钟有效期的 6 位一次性 IM 绑定配对码' })
  generatePairCode(@CurrentUser('id') userId?: string) {
    return this.imService.generatePairCode(this.assertUserId(userId));
  }

  @Patch('im-targets/:id')
  @ApiOperation({ summary: '更新已绑定 IM 通知目标的启用状态或完工推送开关' })
  updateImTarget(
    @Param('id') id: string,
    @Body() dto: UpdateImTargetDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.imService.updateImTarget(this.assertUserId(userId), id, dto);
  }

  @Delete('im-targets/:id')
  @ApiOperation({ summary: '解除已绑定的 IM 通知目标授权' })
  deleteImTarget(@Param('id') id: string, @CurrentUser('id') userId?: string) {
    return this.imService.deleteImTarget(this.assertUserId(userId), id);
  }
}
