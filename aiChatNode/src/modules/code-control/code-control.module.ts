import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisModule } from '../../common/redis/redis.module';
import { ChannelModule } from '../channel/channel.module';
import { CodeControlController } from './code-control.controller';
import { CodeRemoteApproval } from './entities/code-remote-approval.entity';
import { CodeRemoteCommand } from './entities/code-remote-command.entity';
import { CodeRemoteDevice } from './entities/code-remote-device.entity';
import { CodeRemoteImTarget } from './entities/code-remote-im-target.entity';
import { CodeRemoteSession } from './entities/code-remote-session.entity';
import { CodeControlImService } from './services/code-control-im.service';
import { CodeControlStreamService } from './services/code-control-stream.service';
import { CodeControlService } from './services/code-control.service';

/**
 * ERJ Code 跨端任务中枢与离位审批控制面模块（仅挂载于 API 主进程，与 IM 驱动池同进程协同）
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      CodeRemoteDevice,
      CodeRemoteSession,
      CodeRemoteApproval,
      CodeRemoteCommand,
      CodeRemoteImTarget,
    ]),
    RedisModule,
    forwardRef(() => ChannelModule),
  ],
  controllers: [CodeControlController],
  providers: [
    CodeControlStreamService,
    CodeControlService,
    CodeControlImService,
  ],
  exports: [CodeControlService, CodeControlImService],
})
export class CodeControlModule {}
