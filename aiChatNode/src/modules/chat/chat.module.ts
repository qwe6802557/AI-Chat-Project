import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatController } from './chat.controller';
import { ChatSessionController } from './chat-session.controller';
import { ChatService } from './chat.service';
import { ChatSessionService } from './chat-session.service';
import { AIClientService } from './services/ai-client.service';
import { AiAdapterRouterService } from './services/ai-adapter-router.service';
import { ProviderCircuitHealthService } from './services/provider-circuit-health.service';
import { ModelFailoverResolverService } from './services/model-failover-resolver.service';
import { ReasoningStreamNormalizerService } from './services/reasoning-stream-normalizer.service';
import { ProviderProbeService } from './services/provider-probe.service';
import { AgentExecutorService } from './services/agent-executor.service';
import { ApprovalManagerService } from './services/approval-manager.service';
import { SwarmOrchestratorService } from './services/swarm-orchestrator.service';
import { ActiveStreamRegistry } from './services/active-stream.registry';
import { ChatStreamRunManagerService } from './services/chat-stream-run-manager.service';
import { StreamRunRedisStoreService } from './services/stream-run-redis-store.service';
import { StreamRunConsumerService } from './services/stream-run-consumer.service';
import { AgentStreamExecutorService } from './services/agent-stream-executor.service';
import { ChatBillingCoordinatorService } from './services/chat-billing-coordinator.service';
import { ChatContextAssemblerService } from './services/chat-context-assembler.service';
import { ChatRagHydratorService } from './services/chat-rag-hydrator.service';
import { ChatHistoryQueryService } from './services/chat-history-query.service';
import { ChatTurnOrchestratorService } from './services/chat-turn-orchestrator.service';
import { ChatTurnPreparerService } from './services/chat-turn-preparer.service';
import { ClaudeAdapter } from './adapters/claude.adapter';
import { ZaiwenAdapter } from './adapters/zaiwen.adapter';
import { Grok2APIAdapter } from './adapters/grok2api.adapter';
import { ZhipuAdapter } from './adapters/zhipu.adapter';
import { SiliconFlowAdapter } from './adapters/siliconflow.adapter';
import { OFMAdapter } from './adapters/ofm.adapter';
import { XfyunMaaSAdapter } from './adapters/xfyun-maas.adapter';
import { GeminiAdapter } from './adapters/gemini.adapter';
import { DynamicOpenAIAdapterRegistry } from './adapters/openai-compatible.adapter';
import { ChatMessage } from './entities/chat.entity';
import { ChatSession } from './entities/chat-session.entity';
import { ChatAttachment } from './entities/chat-attachment.entity';
import { AgentRole } from '../channel/entities/agent-role.entity';
import { RedisModule } from '../../common/redis/redis.module';
import { UserModule } from '../user/user.module';
import { AiProviderModule } from '../ai-provider/ai-provider.module';
import { CreditsModule } from '../credits/credits.module';
import { FilesModule } from '../files/files.module';
import { WebSearchModule } from '../web-search/web-search.module';
import { ToolsModule } from '../tools/tools.module';
import { KnowledgeBaseModule } from '../knowledge-base/knowledge-base.module';
import { MemoryModule } from '../memory/memory.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { CloudNotesIntegrationModule } from '../cloud-notes-integration/cloud-notes-integration.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ChatMessage,
      ChatSession,
      ChatAttachment,
      AgentRole,
    ]),
    UserModule,
    forwardRef(() => AiProviderModule),
    CreditsModule,
    FilesModule,
    RedisModule,
    WebSearchModule,
    ToolsModule,
    forwardRef(() => KnowledgeBaseModule),
    forwardRef(() => MemoryModule),
    forwardRef(() => WorkflowModule),
    forwardRef(() => CloudNotesIntegrationModule),
  ],
  controllers: [ChatController, ChatSessionController],
  providers: [
    ChatService,
    ChatSessionService,
    ChatBillingCoordinatorService,
    ChatContextAssemblerService,
    ChatRagHydratorService,
    ChatHistoryQueryService,
    ChatTurnPreparerService,
    ChatTurnOrchestratorService,
    AIClientService,
    AiAdapterRouterService,
    ProviderCircuitHealthService,
    ModelFailoverResolverService,
    ReasoningStreamNormalizerService,
    ProviderProbeService,
    ClaudeAdapter,
    ZaiwenAdapter,
    Grok2APIAdapter,
    ZhipuAdapter,
    SiliconFlowAdapter,
    OFMAdapter,
    XfyunMaaSAdapter,
    GeminiAdapter,
    DynamicOpenAIAdapterRegistry,
    AgentExecutorService,
    ApprovalManagerService,
    SwarmOrchestratorService,
    ActiveStreamRegistry,
    ChatStreamRunManagerService,
    StreamRunRedisStoreService,
    StreamRunConsumerService,
    AgentStreamExecutorService,
  ],
  exports: [
    ChatService,
    ChatSessionService,
    AIClientService,
    GeminiAdapter,
    DynamicOpenAIAdapterRegistry,
    AgentExecutorService,
    ApprovalManagerService,
    SwarmOrchestratorService,
    ActiveStreamRegistry,
    ChatStreamRunManagerService,
    AgentStreamExecutorService,
  ],
})
export class ChatModule {}
