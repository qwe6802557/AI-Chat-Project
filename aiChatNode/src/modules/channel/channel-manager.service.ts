import {
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RedisService } from '../../common/redis/redis.service';
import { AiModelService } from '../ai-provider/ai-model.service';
import { AIClientService } from '../chat/services/ai-client.service';
import { AgentExecutorService } from '../chat/services/agent-executor.service';
import { SwarmOrchestratorService } from '../chat/services/swarm-orchestrator.service';
import type { ChatMessage } from '../chat/types/completion.types';
import { CreditsService } from '../credits/credits.service';
import { HybridRagService } from '../knowledge-base/services/hybrid-rag.service';
import { TraceContextService } from '../observability/services/trace-context.service';
import { WorkflowService } from '../workflow/services/workflow.service';
import { CodeControlImService } from '../code-control/services/code-control-im.service';
import {
  ChannelMetricsService,
  type ChannelMetrics,
} from './channel-metrics.service';
import { ChannelStatusInfo } from './drivers/channel-driver.interface';
import { AgentRole } from './entities/agent-role.entity';
import { ChannelConfig, ChannelType } from './entities/channel-config.entity';
import { ChannelMessage } from './entities/channel-message.entity';
import {
  ChannelDriverPoolService,
  type DriverPoolCallbacks,
} from './services/channel-driver-pool.service';
import { ChannelInboundPipelineService } from './services/channel-inbound-pipeline.service';
import {
  ChannelInstanceService,
  INITIAL_CHANNELS,
  type CreateChannelInstancePayload,
  type UpdateChannelInstancePayload,
} from './services/channel-instance.service';
import {
  ChannelRoleService,
  type CreateAgentRolePayload,
  type UpdateAgentRolePayload,
} from './services/channel-role.service';
import { ChannelSchemaMigratorService } from './services/channel-schema-migrator.service';
import {
  ChannelSessionMemoryService,
  type ChannelSessionSummary,
} from './services/channel-session-memory.service';

export { INITIAL_CHANNELS };

/**
 * 智能助理多通道中枢管理服务（薄门面：统一对外契约，委派实例/驱动池/记忆/角色/入站/迁移子服务）
 */
@Injectable()
export class ChannelManagerService implements OnModuleInit {
  private readonly sessionMemoryService: ChannelSessionMemoryService;
  private readonly roleService: ChannelRoleService;
  private readonly inboundPipelineService: ChannelInboundPipelineService;
  private readonly schemaMigratorService: ChannelSchemaMigratorService;
  private readonly driverPoolService: ChannelDriverPoolService;
  private readonly instanceService: ChannelInstanceService;

  constructor(
    @InjectRepository(ChannelConfig)
    private readonly channelRepo: Repository<ChannelConfig>,
    @InjectRepository(AgentRole)
    private readonly roleRepo: Repository<AgentRole>,
    @InjectRepository(ChannelMessage)
    private readonly messageRepo: Repository<ChannelMessage>,
    private readonly aiClientService: AIClientService,
    private readonly aiModelService: AiModelService,
    private readonly creditsService: CreditsService,
    private readonly ragService: HybridRagService,
    private readonly redisService: RedisService,
    private readonly channelMetricsService: ChannelMetricsService,
    private readonly agentExecutorService: AgentExecutorService,
    @Optional()
    private readonly swarmOrchestratorService?: SwarmOrchestratorService,
    @Optional()
    @Inject(forwardRef(() => WorkflowService))
    private readonly workflowService?: WorkflowService,
    @Optional()
    private readonly traceContext?: TraceContextService,
    @Optional() sessionMemoryService?: ChannelSessionMemoryService,
    @Optional() roleService?: ChannelRoleService,
    @Optional() inboundPipelineService?: ChannelInboundPipelineService,
    @Optional() schemaMigratorService?: ChannelSchemaMigratorService,
    @Optional() driverPoolService?: ChannelDriverPoolService,
    @Optional() instanceService?: ChannelInstanceService,
    @Optional()
    @Inject(forwardRef(() => CodeControlImService))
    codeControlImService?: CodeControlImService,
  ) {
    this.sessionMemoryService =
      sessionMemoryService ??
      new ChannelSessionMemoryService(
        this.channelRepo,
        this.messageRepo,
        this.redisService,
      );
    this.roleService =
      roleService ?? new ChannelRoleService(this.roleRepo, this.channelRepo);
    this.inboundPipelineService =
      inboundPipelineService ??
      new ChannelInboundPipelineService(
        this.channelRepo,
        this.roleRepo,
        this.messageRepo,
        this.aiModelService,
        this.creditsService,
        this.ragService,
        this.channelMetricsService,
        this.agentExecutorService,
        this.sessionMemoryService,
        this.swarmOrchestratorService,
        this.workflowService,
        this.traceContext,
        undefined,
        codeControlImService,
      );
    this.schemaMigratorService =
      schemaMigratorService ??
      new ChannelSchemaMigratorService(
        this.channelRepo,
        this.roleRepo,
        this.roleService,
      );
    this.driverPoolService =
      driverPoolService ?? new ChannelDriverPoolService(this.channelRepo);
    this.instanceService =
      instanceService ??
      new ChannelInstanceService(this.channelRepo, this.driverPoolService);
  }

  private get driverCallbacks(): DriverPoolCallbacks {
    return {
      onInbound: (instanceId, channelType, fromId, content, contextToken) =>
        this.handleInboundMessage(
          instanceId,
          channelType,
          fromId,
          content,
          contextToken,
        ),
      onPersistCredentials: async (userId, instanceId, creds) => {
        await this.updateInstanceSettings(userId, instanceId, {
          credentials: creds,
        });
      },
    };
  }

  async onModuleInit() {
    await this.schemaMigratorService.migrateSchemaIfNeeded();
    await this.driverPoolService.restoreActiveDrivers(this.driverCallbacks);
  }

  loadSessionMemory(
    userId: string,
    instanceId: string,
    fromId: string,
  ): Promise<ChatMessage[]> {
    return this.sessionMemoryService.loadSessionMemory(
      userId,
      instanceId,
      fromId,
    );
  }

  saveSessionMemory(
    userId: string,
    instanceId: string,
    fromId: string,
    history: ChatMessage[],
  ): Promise<void> {
    return this.sessionMemoryService.saveSessionMemory(
      userId,
      instanceId,
      fromId,
      history,
    );
  }

  clearSessionMemory(
    userId: string,
    instanceId: string,
    fromId: string,
  ): Promise<{ success: boolean; message: string }> {
    return this.sessionMemoryService.clearSessionMemory(
      userId,
      instanceId,
      fromId,
    );
  }

  getInstanceSessions(
    userId: string,
    instanceId: string,
    query?: { search?: string; limit?: number },
  ): Promise<ChannelSessionSummary[]> {
    return this.sessionMemoryService.getInstanceSessions(
      userId,
      instanceId,
      query,
    );
  }

  getSessionMessages(
    userId: string,
    instanceId: string,
    fromId: string,
    query?: { page?: number; limit?: number },
  ): Promise<{ list: ChannelMessage[]; total: number }> {
    return this.sessionMemoryService.getSessionMessages(
      userId,
      instanceId,
      fromId,
      query,
    );
  }

  getRoles(userId: string): Promise<AgentRole[]> {
    return this.roleService.getRoles(userId);
  }

  createRole(userId: string, dto: CreateAgentRolePayload): Promise<AgentRole> {
    return this.roleService.createRole(userId, dto);
  }

  async updateRole(
    userId: string,
    roleId: string,
    dto: UpdateAgentRolePayload,
  ): Promise<AgentRole> {
    const saved = await this.roleService.updateRole(userId, roleId, dto);
    await this.driverPoolService.syncRoleToDrivers(saved);
    return saved;
  }

  deleteRole(userId: string, roleId: string): Promise<void> {
    return this.roleService.deleteRole(userId, roleId);
  }

  cleanupDuplicateMigratedRoles(userId: string) {
    return this.roleService.cleanupDuplicateMigratedRoles(userId);
  }

  getAllInstances(userId: string): Promise<ChannelStatusInfo[]> {
    return this.instanceService.getAllInstances(userId, this.driverCallbacks);
  }

  createInstance(
    userId: string,
    dto: CreateChannelInstancePayload,
  ): Promise<ChannelStatusInfo> {
    return this.instanceService.createInstance(
      userId,
      dto,
      this.driverCallbacks,
    );
  }

  deleteInstance(userId: string, instanceId: string): Promise<void> {
    return this.instanceService.deleteInstance(userId, instanceId);
  }

  toggleInstance(
    userId: string,
    instanceId: string,
    enabled: boolean,
  ): Promise<ChannelStatusInfo> {
    return this.instanceService.toggleInstance(
      userId,
      instanceId,
      enabled,
      this.driverCallbacks,
    );
  }

  updateInstanceSettings(
    userId: string,
    instanceId: string,
    payload: UpdateChannelInstancePayload,
  ): Promise<ChannelStatusInfo> {
    return this.instanceService.updateInstanceSettings(
      userId,
      instanceId,
      payload,
      this.driverCallbacks,
    );
  }

  getInstanceStatus(
    userId: string,
    instanceId: string,
  ): Promise<ChannelStatusInfo> {
    return this.instanceService.getInstanceStatus(
      userId,
      instanceId,
      this.driverCallbacks,
    );
  }

  getWeixinQrCode(
    userId: string,
    instanceId?: string,
  ): Promise<{ qrCodeUrl: string; status: string }> {
    return this.instanceService.getWeixinQrCode(
      userId,
      this.driverCallbacks,
      instanceId,
    );
  }

  getAllChannels(userId: string): Promise<ChannelStatusInfo[]> {
    return this.getAllInstances(userId);
  }

  async toggleChannel(
    userId: string,
    channelType: string,
    enabled: boolean,
  ): Promise<ChannelStatusInfo> {
    const config = await this.channelRepo.findOne({
      where: { userId, channelType: channelType as ChannelType },
    });
    if (!config) throw new NotFoundException(`通道 ${channelType} 不存在`);
    return this.toggleInstance(userId, config.id, enabled);
  }

  async updateSettings(
    userId: string,
    channelType: string,
    payload: {
      boundModelId?: string | null;
      systemPrompt?: string | null;
      credentials?: Record<string, unknown>;
    },
  ): Promise<ChannelStatusInfo> {
    const config = await this.channelRepo.findOne({
      where: { userId, channelType: channelType as ChannelType },
    });
    if (!config) throw new NotFoundException(`通道 ${channelType} 不存在`);
    return this.updateInstanceSettings(userId, config.id, payload);
  }

  async getInstanceMetrics(
    userId: string,
    instanceId: string,
  ): Promise<ChannelMetrics> {
    const config = await this.channelRepo.findOne({
      where: { id: instanceId, userId },
    });
    if (!config) throw new NotFoundException('通道实例不存在或无权限');
    return this.channelMetricsService.getMetrics(instanceId);
  }

  /**
   * 通过指定已启用通道实例向已授权 IM 会话主动推送系统通知并留存零积分审计记录
   */
  async sendProactiveMessage(params: {
    userId: string;
    instanceId: string;
    targetFromId: string;
    content: string;
  }): Promise<boolean> {
    const config = await this.channelRepo.findOne({
      where: { id: params.instanceId, userId: params.userId },
    });
    if (!config || !config.isEnabled) {
      return false;
    }
    const driver = this.driverPoolService.getDriver(params.instanceId);
    if (!driver) {
      return false;
    }
    const sent = await driver.sendMessage(params.targetFromId, params.content);
    if (sent) {
      await this.messageRepo
        .save(
          this.messageRepo.create({
            userId: params.userId,
            instanceId: params.instanceId,
            channelType: config.channelType,
            fromId: params.targetFromId,
            senderName: 'ERJ Code 远程控制面',
            roleId: null,
            roleName: null,
            modelId: null,
            senderType: 'system',
            content: params.content,
            costCredits: 0,
            ragSources: null,
            metadata: { source: 'code_control' },
          }),
        )
        .catch(() => undefined);
    }
    return sent;
  }

  private handleInboundMessage(
    instanceId: string,
    channelType: string,
    fromId: string,
    content: string,
    contextToken?: string,
  ): Promise<string | null> {
    return this.inboundPipelineService.handleInboundMessage(
      instanceId,
      channelType,
      fromId,
      content,
      contextToken,
    );
  }
}
