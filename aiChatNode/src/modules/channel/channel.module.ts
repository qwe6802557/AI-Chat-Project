import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChannelConfig } from './entities/channel-config.entity';
import { AgentRole } from './entities/agent-role.entity';
import { ChannelMessage } from './entities/channel-message.entity';
import { ChannelManagerService } from './channel-manager.service';
import { ChannelMetricsService } from './channel-metrics.service';
import { ChannelController } from './channel.controller';
import { ChannelDriverPoolService } from './services/channel-driver-pool.service';
import { ChannelInboundPipelineService } from './services/channel-inbound-pipeline.service';
import { ChannelInstanceService } from './services/channel-instance.service';
import { ChannelRoleService } from './services/channel-role.service';
import { ChannelSchemaMigratorService } from './services/channel-schema-migrator.service';
import { ChannelSessionMemoryService } from './services/channel-session-memory.service';
import { ChatModule } from '../chat/chat.module';
import { AiProviderModule } from '../ai-provider/ai-provider.module';
import { CreditsModule } from '../credits/credits.module';
import { UserModule } from '../user/user.module';
import { KnowledgeBaseModule } from '../knowledge-base/knowledge-base.module';
import { RedisModule } from '../../common/redis/redis.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { CloudNotesIntegrationModule } from '../cloud-notes-integration/cloud-notes-integration.module';
import { CodeControlModule } from '../code-control/code-control.module';

/**
 * 智能助理通道模块 (支持多实例与角色解耦、运行指标监控、知识库RAG及会话记忆审计)
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([ChannelConfig, AgentRole, ChannelMessage]),
    forwardRef(() => ChatModule),
    forwardRef(() => WorkflowModule),
    AiProviderModule,
    CreditsModule,
    UserModule,
    KnowledgeBaseModule,
    RedisModule,
    CloudNotesIntegrationModule,
    forwardRef(() => CodeControlModule),
  ],
  controllers: [ChannelController],
  providers: [
    ChannelSessionMemoryService,
    ChannelRoleService,
    ChannelInboundPipelineService,
    ChannelSchemaMigratorService,
    ChannelDriverPoolService,
    ChannelInstanceService,
    ChannelManagerService,
    ChannelMetricsService,
  ],
  exports: [ChannelManagerService, ChannelMetricsService],
})
export class ChannelModule {}
