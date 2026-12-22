import {
  Injectable,
  Logger,
  OnModuleInit,
  NotFoundException,
  BadRequestException,
  Optional,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { ChannelConfig, ChannelType } from './entities/channel-config.entity';
import { AgentRole, AgentTeamConfig } from './entities/agent-role.entity';
import { ChannelMessage, type ChannelRagSourceItem } from './entities/channel-message.entity';
import {
  IChannelDriver,
  ChannelStatusInfo,
} from './drivers/channel-driver.interface';
import { WeixinDriver } from './drivers/weixin.driver';
import { QqDriver } from './drivers/qq.driver';
import { FeishuDriver } from './drivers/feishu.driver';
import { DingtalkDriver } from './drivers/dingtalk.driver';
import { WecomDriver } from './drivers/wecom.driver';
import { AIClientService } from '../chat/services/ai-client.service';
import { AgentExecutorService } from '../chat/services/agent-executor.service';
import { SwarmOrchestratorService } from '../chat/services/swarm-orchestrator.service';
import { WorkflowService } from '../workflow/services/workflow.service';
import { TraceContextService } from '../observability/services/trace-context.service';
import { AiModelService } from '../ai-provider/ai-model.service';
import { CreditsService } from '../credits/credits.service';
import { CreditBusinessType } from '../credits/types/credits.types';
import { ChatMessage } from '../chat/types/completion.types';
import { HybridRagService, type RagSearchResult } from '../knowledge-base/services/hybrid-rag.service';
import { RedisService } from '../../common/redis/redis.service';
import { ChannelMetricsService, type ChannelMetrics } from './channel-metrics.service';

export const INITIAL_CHANNELS: { channelType: ChannelType; name: string }[] = [
  { channelType: 'weixin', name: '微信 (iLink Bot)' },
  { channelType: 'feishu', name: '飞书机器人' },
  { channelType: 'dingtalk', name: '钉钉机器人' },
  { channelType: 'wecom_bot', name: '企微智能机器人' },
  { channelType: 'qq', name: 'QQ 机器人' },
];

/**
 * 智能助理多通道中枢管理服务 (多实例池化 + 角色解耦架构)
 */
@Injectable()
export class ChannelManagerService implements OnModuleInit {
  private readonly logger = new Logger(ChannelManagerService.name);
  // 驱动实例池: Map<instanceId, IChannelDriver>
  private readonly drivers = new Map<string, IChannelDriver>();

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
  ) {}

  async onModuleInit() {
    await this.migrateSchemaIfNeeded();
    await this.restoreActiveDrivers();
  }

  // ================= 会话记忆持久化与对话审计 =================

  private getSessionRedisKey(userId: string, instanceId: string, fromId: string): string {
    return `channel:memory:${userId}:${instanceId}:${fromId}`;
  }

  /**
   * 从 Redis 或 PostgreSQL 中加载多轮会话记忆
   */
  async loadSessionMemory(userId: string, instanceId: string, fromId: string): Promise<ChatMessage[]> {
    const redisKey = this.getSessionRedisKey(userId, instanceId, fromId);
    try {
      const cached = await this.redisService.get(redisKey);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (err: any) {
      this.logger.warn(`读取Redis会话记忆失败: ${err.message}`);
    }

    // Redis 未命中时，从 PostgreSQL 中回溯最近 10 条
    try {
      const recentMsgs = await this.messageRepo.find({
        where: { instanceId, fromId },
        order: { createdAt: 'DESC' },
        take: 10,
      });

      const history: ChatMessage[] = recentMsgs.reverse().map((m) => ({
        role: m.senderType === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      }));

      if (history.length > 0) {
        await this.redisService.set(redisKey, JSON.stringify(history), { EX: 604800 }).catch(() => {});
      }
      return history;
    } catch (err: any) {
      this.logger.warn(`从数据库回溯会话记忆失败: ${err.message}`);
      return [];
    }
  }

  /**
   * 写入最新多轮会话记忆至 Redis 缓存 (7天有效期)
   */
  async saveSessionMemory(userId: string, instanceId: string, fromId: string, history: ChatMessage[]): Promise<void> {
    const redisKey = this.getSessionRedisKey(userId, instanceId, fromId);
    const windowed = history.slice(-10);
    try {
      await this.redisService.set(redisKey, JSON.stringify(windowed), { EX: 604800 });
    } catch (err: any) {
      this.logger.warn(`写入Redis会话记忆失败: ${err.message}`);
    }
  }

  /**
   * 清除指定外部联系人的上下文记忆 (仅清空 Redis 记忆窗口，保留持久化审计记录)
   */
  async clearSessionMemory(
    userId: string,
    instanceId: string,
    fromId: string,
  ): Promise<{ success: boolean; message: string }> {
    const config = await this.channelRepo.findOne({ where: { id: instanceId, userId } });
    if (!config) throw new NotFoundException('通道实例不存在或无权限');

    const redisKey = this.getSessionRedisKey(userId, instanceId, fromId);
    await this.redisService.del(redisKey);
    return { success: true, message: '会话上下文记忆已清空' };
  }

  /**
   * 聚合查询通道实例下的全部外部会话联系人概览
   */
  async getInstanceSessions(
    userId: string,
    instanceId: string,
    query?: { search?: string; limit?: number },
  ): Promise<
    {
      fromId: string;
      senderName: string | null;
      totalMessages: number;
      totalCredits: number;
      lastMessageAt: Date;
      lastContent: string;
      lastSenderType: string;
    }[]
  > {
    const config = await this.channelRepo.findOne({ where: { id: instanceId, userId } });
    if (!config) throw new NotFoundException('通道实例不存在或无权限');

    const limit = Math.min(Math.max(query?.limit || 50, 1), 200);
    const search = (query?.search || '').trim();

    let qb = this.messageRepo
      .createQueryBuilder('m')
      .select('m.fromId', 'fromId')
      .addSelect('MAX(m.senderName)', 'senderName')
      .addSelect('COUNT(m.id)::int', 'totalMessages')
      .addSelect('COALESCE(SUM(m.costCredits), 0)::int', 'totalCredits')
      .addSelect('MAX(m.createdAt)', 'lastMessageAt')
      .where('m.instanceId = :instanceId', { instanceId })
      .groupBy('m.fromId')
      .orderBy('"lastMessageAt"', 'DESC')
      .limit(limit);

    if (search) {
      qb = qb.andWhere('(m.fromId ILIKE :search OR m.senderName ILIKE :search)', {
        search: `%${search}%`,
      });
    }

    const rawList = await qb.getRawMany();

    const results: {
      fromId: string;
      senderName: string | null;
      totalMessages: number;
      totalCredits: number;
      lastMessageAt: Date;
      lastContent: string;
      lastSenderType: string;
    }[] = [];
    for (const raw of rawList) {
      const latest = await this.messageRepo.findOne({
        where: { instanceId, fromId: raw.fromId },
        order: { createdAt: 'DESC' },
        select: ['content', 'senderType'],
      });

      results.push({
        fromId: raw.fromId,
        senderName: raw.senderName || null,
        totalMessages: Number(raw.totalMessages || 0),
        totalCredits: Number(raw.totalCredits || 0),
        lastMessageAt: raw.lastMessageAt,
        lastContent: latest?.content || '',
        lastSenderType: latest?.senderType || 'user',
      });
    }

    return results;
  }

  /**
   * 分页获取指定外部联系人与通道实例的对话消息流水
   */
  async getSessionMessages(
    userId: string,
    instanceId: string,
    fromId: string,
    query?: { page?: number; limit?: number },
  ): Promise<{ list: ChannelMessage[]; total: number }> {
    const config = await this.channelRepo.findOne({ where: { id: instanceId, userId } });
    if (!config) throw new NotFoundException('通道实例不存在或无权限');

    const page = Math.max(query?.page || 1, 1);
    const limit = Math.min(Math.max(query?.limit || 50, 1), 200);

    const [list, total] = await this.messageRepo.findAndCount({
      where: { instanceId, fromId },
      order: { createdAt: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { list, total };
  }

  /**
   * 获取或按需实例化通道实例专属驱动
   */
  private getOrCreateDriver(config: ChannelConfig): IChannelDriver | undefined {
    const key = config.id;
    if (this.drivers.has(key)) {
      return this.drivers.get(key);
    }

    let driver: IChannelDriver | undefined;

    if (config.channelType === 'weixin') {
      driver = new WeixinDriver(
        (_ch, fromId, content) => this.handleInboundMessage(config.id, 'weixin', fromId, content),
        async (creds) => {
          await this.updateInstanceSettings(config.userId, config.id, { credentials: creds });
          const updated = await this.channelRepo.findOne({ where: { id: config.id } });
          if (updated) {
            updated.isEnabled = true;
            updated.status = 'connected';
            await this.channelRepo.save(updated);
          }
        },
      );
    } else if (config.channelType === 'qq') {
      driver = new QqDriver(
        (_ch, fromId, content) => this.handleInboundMessage(config.id, 'qq', fromId, content),
        async (creds) => {
          await this.updateInstanceSettings(config.userId, config.id, { credentials: creds });
        },
      );
    } else if (config.channelType === 'feishu') {
      driver = new FeishuDriver(
        (_ch, fromId, content) => this.handleInboundMessage(config.id, 'feishu', fromId, content),
        async (creds) => {
          await this.updateInstanceSettings(config.userId, config.id, { credentials: creds });
        },
      );
    } else if (config.channelType === 'dingtalk') {
      driver = new DingtalkDriver(
        (_ch, fromId, content, contextToken) =>
          this.handleInboundMessage(config.id, 'dingtalk', fromId, content, contextToken),
        async (creds) => {
          await this.updateInstanceSettings(config.userId, config.id, { credentials: creds });
        },
      );
    } else if (config.channelType === 'wecom_bot') {
      driver = new WecomDriver(
        (_ch, fromId, content, contextToken) =>
          this.handleInboundMessage(config.id, 'wecom_bot', fromId, content, contextToken),
        async (creds) => {
          await this.updateInstanceSettings(config.userId, config.id, { credentials: creds });
        },
      );
    }

    if (driver) {
      if ('configure' in driver && typeof (driver as any).configure === 'function') {
        (driver as any).configure({
          boundModelId: config.role?.boundModelId || config.boundModelId,
          systemPrompt: config.role?.systemPrompt || config.systemPrompt,
          credentials: config.credentials,
        });
      }
      this.drivers.set(key, driver);
    }
    return driver;
  }

  // ================= 角色管理 (AgentRole CRUD) =================

  /**
   * 获取用户的所有智能体角色列表
   */
  async getRoles(userId: string): Promise<AgentRole[]> {
    await this.initUserDefaultRoleIfNeeded(userId);
    return this.roleRepo.find({
      where: { userId },
      order: { isDefault: 'DESC', createdAt: 'ASC' },
    });
  }

  /**
   * 创建新智能体角色
   */
  async createRole(
    userId: string,
    dto: {
      name: string;
      description?: string | null;
      avatar?: string | null;
      boundModelId?: string | null;
      systemPrompt?: string | null;
      knowledgeBaseIds?: string[] | null;
      enabledTools?: string[] | null;
      isDefault?: boolean;
      isTeam?: boolean;
      teamConfig?: AgentTeamConfig | null;
    },
  ): Promise<AgentRole> {
    if (!dto.name || !dto.name.trim()) {
      throw new BadRequestException('角色名称不能为空');
    }

    const role = this.roleRepo.create({
      userId,
      name: dto.name.trim(),
      description: dto.description || null,
      avatar: dto.avatar || null,
      boundModelId: dto.boundModelId || null,
      systemPrompt: dto.systemPrompt || null,
      isDefault: !!dto.isDefault,
      isTeam: !!dto.isTeam,
      teamConfig: dto.teamConfig || null,
      knowledgeBaseIds: Array.isArray(dto.knowledgeBaseIds) ? dto.knowledgeBaseIds : [],
      enabledTools: Array.isArray(dto.enabledTools) ? dto.enabledTools : [],
    });

    return this.roleRepo.save(role);
  }

  /**
   * 更新智能体角色
   */
  async updateRole(
    userId: string,
    roleId: string,
    dto: {
      name?: string;
      description?: string | null;
      avatar?: string | null;
      boundModelId?: string | null;
      systemPrompt?: string | null;
      knowledgeBaseIds?: string[] | null;
      enabledTools?: string[] | null;
      isDefault?: boolean;
      isTeam?: boolean;
      teamConfig?: AgentTeamConfig | null;
    },
  ): Promise<AgentRole> {
    const role = await this.roleRepo.findOne({ where: { id: roleId, userId } });
    if (!role) throw new NotFoundException(`角色 ${roleId} 不存在`);

    if (dto.name !== undefined) role.name = dto.name.trim();
    if (dto.description !== undefined) role.description = dto.description;
    if (dto.avatar !== undefined) role.avatar = dto.avatar;
    if (dto.boundModelId !== undefined) role.boundModelId = dto.boundModelId;
    if (dto.systemPrompt !== undefined) role.systemPrompt = dto.systemPrompt;
    if (dto.knowledgeBaseIds !== undefined) {
      role.knowledgeBaseIds = Array.isArray(dto.knowledgeBaseIds) ? dto.knowledgeBaseIds : [];
    }
    if (dto.enabledTools !== undefined) {
      role.enabledTools = Array.isArray(dto.enabledTools) ? dto.enabledTools : [];
    }
    if (dto.isDefault !== undefined) role.isDefault = dto.isDefault;
    if (dto.isTeam !== undefined) role.isTeam = !!dto.isTeam;
    if (dto.teamConfig !== undefined) role.teamConfig = dto.teamConfig;

    const saved = await this.roleRepo.save(role);

    // 同步刷新已挂载此角色的活跃驱动配置
    await this.syncRoleToDrivers(saved);

    return saved;
  }

  /**
   * 删除智能体角色
   */
  async deleteRole(userId: string, roleId: string): Promise<void> {
    const role = await this.roleRepo.findOne({ where: { id: roleId, userId } });
    if (!role) throw new NotFoundException(`角色 ${roleId} 不存在`);

    // 将绑定到该角色的通道实例解除关联
    await this.channelRepo.update({ roleId }, { roleId: null });
    await this.roleRepo.delete(roleId);
  }

  /**
   * 判定角色是否为旧通道自动迁移生成的历史记录
   */
  private isMigratedLegacyRole(role: Pick<AgentRole, 'description'>): boolean {
    const desc = (role.description || '').trim();
    return desc.includes('从旧通道[') || desc.includes('自动迁移的角色设定');
  }

  /**
   * 安全清理当前用户历史重复自动迁移产生的冗余角色：
   * - 绝不删除自定义角色、默认助理或 Swarm 协同团队
   * - 同签名重复迁移角色仅保留 1 条代表项（优先保留已被通道实例绑定的记录）
   * - 自动将指向被清理重复项的通道实例重绑至保留项，零断链
   */
  async cleanupDuplicateMigratedRoles(userId: string): Promise<{
    removedCount: number;
    keptCount: number;
    remainingTotal: number;
  }> {
    const [roles, channels] = await Promise.all([
      this.roleRepo.find({
        where: { userId },
        order: { createdAt: 'DESC' },
      }),
      this.channelRepo.find({
        where: { userId },
        select: ['id', 'roleId'],
      }),
    ]);

    const boundRoleIds = new Set(
      channels.map((ch) => ch.roleId).filter((id): id is string => Boolean(id)),
    );

    const groups = new Map<string, AgentRole[]>();
    for (const role of roles) {
      if (role.isDefault || role.isTeam || !this.isMigratedLegacyRole(role)) {
        continue;
      }
      const signature = [
        (role.name || '').trim(),
        (role.boundModelId || '').trim(),
        (role.systemPrompt || '').trim().slice(0, 120),
      ].join('::');
      const list = groups.get(signature) || [];
      list.push(role);
      groups.set(signature, list);
    }

    const allDuplicateIds: string[] = [];
    let keptCount = 0;

    for (const group of groups.values()) {
      keptCount += 1;
      if (group.length <= 1) continue;

      // 优先保留当前已被通道实例绑定的角色，其次保留最新一条
      const keeper = group.find((r) => boundRoleIds.has(r.id)) || group[0]!;
      const duplicateIds = group.filter((r) => r.id !== keeper.id).map((r) => r.id);
      if (duplicateIds.length === 0) continue;

      await this.channelRepo.update(
        { userId, roleId: In(duplicateIds) },
        { roleId: keeper.id },
      );
      allDuplicateIds.push(...duplicateIds);
    }

    if (allDuplicateIds.length > 0) {
      await this.roleRepo.delete({ userId, id: In(allDuplicateIds) });
      this.logger.log(
        `[AgentRole] 用户 ${userId} 安全清理 ${allDuplicateIds.length} 条重复迁移角色，保留 ${keptCount} 条唯一迁移配置`,
      );
    }

    return {
      removedCount: allDuplicateIds.length,
      keptCount,
      remainingTotal: Math.max(0, roles.length - allDuplicateIds.length),
    };
  }

  /**
   * 角色更新后，同步刷新已加载驱动的配置
   */
  private async syncRoleToDrivers(role: AgentRole) {
    const boundConfigs = await this.channelRepo.find({
      where: { roleId: role.id, isEnabled: true },
    });
    for (const conf of boundConfigs) {
      const driver = this.drivers.get(conf.id);
      if (driver && 'configure' in driver) {
        (driver as any).configure({
          boundModelId: role.boundModelId || conf.boundModelId,
          systemPrompt: role.systemPrompt || conf.systemPrompt,
          credentials: conf.credentials,
        });
      }
    }
  }

  // ================= 通道多实例管理 (Channel Instances) =================

  /**
   * 获取指定用户的全部接入通道实例列表
   */
  async getAllInstances(userId: string): Promise<ChannelStatusInfo[]> {
    await this.initUserConfigs(userId);
    const configs = await this.channelRepo.find({
      where: { userId },
      relations: ['role'],
      order: { createdAt: 'ASC' },
    });

    const results: ChannelStatusInfo[] = [];

    for (const conf of configs) {
      const driver = this.getOrCreateDriver(conf);
      const effectiveModelId = conf.role?.boundModelId || conf.boundModelId || null;
      const effectiveSystemPrompt = conf.role?.systemPrompt || conf.systemPrompt || null;

      if (driver) {
        const liveStatus = await driver.getStatus();
        const isConnected = conf.isEnabled && liveStatus.status === 'connected';
        const liveMasked = liveStatus.credentialsMasked || {};
        const hasLiveMasked = Object.values(liveMasked).some((v) => Boolean(v));
        results.push({
          ...liveStatus,
          id: conf.id,
          channelType: conf.channelType,
          name: conf.name,
          instanceName: conf.instanceName || conf.name,
          roleId: conf.roleId || null,
          roleName: conf.role?.name || null,
          workflowId: conf.workflowId || null,
          isEnabled: conf.isEnabled,
          status: isConnected ? 'connected' : conf.isEnabled ? liveStatus.status : 'disconnected',
          boundModelId: effectiveModelId,
          systemPrompt: effectiveSystemPrompt,
          credentialsMasked: hasLiveMasked ? liveMasked : this.maskCredentials(conf.credentials),
        });
      } else {
        results.push({
          id: conf.id,
          channelType: conf.channelType,
          name: conf.name,
          instanceName: conf.instanceName || conf.name,
          roleId: conf.roleId || null,
          roleName: conf.role?.name || null,
          workflowId: conf.workflowId || null,
          isEnabled: conf.isEnabled,
          status: conf.isEnabled ? 'connecting' : 'disconnected',
          loginStatus: 'idle',
          boundModelId: effectiveModelId,
          systemPrompt: effectiveSystemPrompt,
          credentialsMasked: this.maskCredentials(conf.credentials),
        });
      }
    }

    return results;
  }

  /**
   * 为指定渠道新建一个机器人实例 (如飞书客服Bot、飞书研发Bot)
   */
  async createInstance(
    userId: string,
    dto: {
      channelType: ChannelType;
      instanceName?: string;
      roleId?: string | null;
      workflowId?: string | null;
      credentials?: Record<string, any>;
    },
  ): Promise<ChannelStatusInfo> {
    const meta = INITIAL_CHANNELS.find((c) => c.channelType === dto.channelType);
    const channelName = meta?.name || dto.channelType;
    const instanceName = dto.instanceName?.trim() || `${channelName} (实例)`;

    const config = this.channelRepo.create({
      userId,
      channelType: dto.channelType,
      name: channelName,
      instanceName,
      roleId: dto.roleId || null,
      workflowId: dto.workflowId || null,
      isEnabled: false,
      status: 'disconnected',
      credentials: dto.credentials || {},
      metadata: {},
    });

    const saved = await this.channelRepo.save(config);
    return this.getInstanceStatus(userId, saved.id);
  }

  /**
   * 删除指定的通道实例 (同时停用驱动并释放连接)
   */
  async deleteInstance(userId: string, instanceId: string): Promise<void> {
    const config = await this.channelRepo.findOne({ where: { id: instanceId, userId } });
    if (!config) throw new NotFoundException(`实例 ${instanceId} 不存在`);

    // 停用并移除驱动
    const driver = this.drivers.get(instanceId);
    if (driver) {
      try {
        await driver.stop();
      } catch (err: any) {
        this.logger.warn(`停止待销毁实例[${instanceId}]驱动失败: ${err.message}`);
      }
      this.drivers.delete(instanceId);
    }

    await this.channelRepo.delete(instanceId);
  }

  /**
   * 切换指定通道实例的启停状态
   */
  async toggleInstance(userId: string, instanceId: string, enabled: boolean): Promise<ChannelStatusInfo> {
    const config = await this.channelRepo.findOne({
      where: { id: instanceId, userId },
      relations: ['role'],
    });
    if (!config) throw new NotFoundException(`通道实例 ${instanceId} 不存在`);

    config.isEnabled = enabled;
    config.status = enabled ? 'connecting' : 'disconnected';
    if (!enabled && config.credentials) {
      delete config.credentials.token;
      delete config.credentials.botId;
      delete config.credentials.connectedAt;
    }
    await this.channelRepo.save(config);

    const driver = this.getOrCreateDriver(config);
    if (driver) {
      if (enabled) {
        if ('configure' in driver) {
          (driver as any).configure({
            boundModelId: config.role?.boundModelId || config.boundModelId,
            systemPrompt: config.role?.systemPrompt || config.systemPrompt,
            credentials: config.credentials,
          });
        }
        await driver.start();
      } else {
        await driver.stop();
      }
    }

    return this.getInstanceStatus(userId, instanceId);
  }

  /**
   * 更新通道实例配置 (名称、绑定角色、凭证等)
   */
  async updateInstanceSettings(
    userId: string,
    instanceId: string,
    payload: {
      instanceName?: string;
      roleId?: string | null;
      workflowId?: string | null;
      boundModelId?: string | null;
      systemPrompt?: string | null;
      credentials?: Record<string, any>;
    },
  ): Promise<ChannelStatusInfo> {
    const config = await this.channelRepo.findOne({
      where: { id: instanceId, userId },
      relations: ['role'],
    });
    if (!config) throw new NotFoundException(`通道实例 ${instanceId} 不存在`);

    if (payload.instanceName !== undefined) config.instanceName = payload.instanceName.trim();
    if (payload.roleId !== undefined) config.roleId = payload.roleId;
    if (payload.workflowId !== undefined) config.workflowId = payload.workflowId;
    if (payload.boundModelId !== undefined) config.boundModelId = payload.boundModelId;
    if (payload.systemPrompt !== undefined) config.systemPrompt = payload.systemPrompt;
    if (payload.credentials !== undefined) {
      config.credentials = { ...(config.credentials || {}), ...payload.credentials };
    }

    await this.channelRepo.save(config);

    // 重新拉取带新角色的实体
    const fresh = await this.channelRepo.findOne({
      where: { id: instanceId },
      relations: ['role'],
    });

    const driver = this.getOrCreateDriver(fresh || config);
    if (driver && 'configure' in driver) {
      (driver as any).configure({
        boundModelId: fresh?.role?.boundModelId || fresh?.boundModelId,
        systemPrompt: fresh?.role?.systemPrompt || fresh?.systemPrompt,
        credentials: fresh?.credentials,
      });
    }

    return this.getInstanceStatus(userId, instanceId);
  }

  /**
   * 获取单个实例的即时状态对象
   */
  async getInstanceStatus(userId: string, instanceId: string): Promise<ChannelStatusInfo> {
    const conf = await this.channelRepo.findOne({
      where: { id: instanceId, userId },
      relations: ['role'],
    });
    if (!conf) throw new NotFoundException(`通道实例 ${instanceId} 不存在`);

    const driver = this.getOrCreateDriver(conf);
    const effectiveModelId = conf.role?.boundModelId || conf.boundModelId || null;
    const effectiveSystemPrompt = conf.role?.systemPrompt || conf.systemPrompt || null;

    if (driver) {
      const liveStatus = await driver.getStatus();
      const isConnected = conf.isEnabled && liveStatus.status === 'connected';
      const liveMasked = liveStatus.credentialsMasked || {};
      const hasLiveMasked = Object.values(liveMasked).some((v) => Boolean(v));
      return {
        ...liveStatus,
        id: conf.id,
        channelType: conf.channelType,
        name: conf.name,
        instanceName: conf.instanceName || conf.name,
        roleId: conf.roleId || null,
        roleName: conf.role?.name || null,
        workflowId: conf.workflowId || null,
        isEnabled: conf.isEnabled,
        status: isConnected ? 'connected' : conf.isEnabled ? liveStatus.status : 'disconnected',
        boundModelId: effectiveModelId,
        systemPrompt: effectiveSystemPrompt,
        credentialsMasked: hasLiveMasked ? liveMasked : this.maskCredentials(conf.credentials),
      };
    }

    return {
      id: conf.id,
      channelType: conf.channelType,
      name: conf.name,
      instanceName: conf.instanceName || conf.name,
      roleId: conf.roleId || null,
      roleName: conf.role?.name || null,
      workflowId: conf.workflowId || null,
      isEnabled: conf.isEnabled,
      status: conf.status,
      boundModelId: effectiveModelId,
      systemPrompt: effectiveSystemPrompt,
      credentialsMasked: this.maskCredentials(conf.credentials),
    };
  }

  /**
   * 获取指定用户的微信扫码授权二维码 (可指定实例，默认第一个微信实例)
   */
  async getWeixinQrCode(userId: string, instanceId?: string): Promise<{ qrCodeUrl: string; status: string }> {
    let conf: ChannelConfig | null = null;
    if (instanceId) {
      conf = await this.channelRepo.findOne({ where: { id: instanceId, userId } });
    } else {
      conf = await this.channelRepo.findOne({ where: { userId, channelType: 'weixin' } });
    }

    if (!conf) throw new NotFoundException('未找到可用的微信通道实例');

    const driver = this.getOrCreateDriver(conf);
    if (!driver || !(driver instanceof WeixinDriver)) {
      throw new NotFoundException('微信通道驱动未就绪');
    }
    return driver.getQrCode();
  }

  // ================= 向后兼容兼容方法 =================

  async getAllChannels(userId: string): Promise<ChannelStatusInfo[]> {
    return this.getAllInstances(userId);
  }

  async toggleChannel(userId: string, channelType: string, enabled: boolean): Promise<ChannelStatusInfo> {
    const config = await this.channelRepo.findOne({
      where: { userId, channelType: channelType as ChannelType },
    });
    if (!config) throw new NotFoundException(`通道 ${channelType} 不存在`);
    return this.toggleInstance(userId, config.id, enabled);
  }

  async updateSettings(
    userId: string,
    channelType: string,
    payload: { boundModelId?: string | null; systemPrompt?: string | null; credentials?: Record<string, any> },
  ): Promise<ChannelStatusInfo> {
    const config = await this.channelRepo.findOne({
      where: { userId, channelType: channelType as ChannelType },
    });
    if (!config) throw new NotFoundException(`通道 ${channelType} 不存在`);
    return this.updateInstanceSettings(userId, config.id, payload);
  }

  // ================= 核心长连接恢复与入站分发 =================

  /**
   * 服务启动时恢复所有用户的已激活驱动
   */
  private async restoreActiveDrivers() {
    try {
      const configs = await this.channelRepo.find({
        where: { isEnabled: true },
        relations: ['role'],
      });
      for (const conf of configs) {
        const driver = this.getOrCreateDriver(conf);
        if (driver && 'configure' in driver) {
          (driver as any).configure({
            boundModelId: conf.role?.boundModelId || conf.boundModelId,
            systemPrompt: conf.role?.systemPrompt || conf.systemPrompt,
            credentials: conf.credentials,
          });

          driver.start().catch((err) =>
            this.logger.error(`自启动实例[${conf.id}] 通道[${conf.channelType}]异常: ${err.message}`),
          );
        }
      }
    } catch (err: any) {
      this.logger.warn(`恢复已激活通道驱动失败: ${err.message}`);
    }
  }

  /**
   * 外部消息处理分发：校验并扣除通道所有者积分，基于角色设定生成回复
   */
  private async handleInboundMessage(
    instanceId: string,
    channelType: string,
    fromId: string,
    content: string,
    contextToken?: string,
  ): Promise<string | null> {
    const config = await this.channelRepo.findOne({
      where: { id: instanceId },
      relations: ['role'],
    });
    if (!config) return null;

    if (!this.traceContext) {
      return this.processInboundMessage(
        config,
        instanceId,
        channelType,
        fromId,
        content,
        contextToken,
      );
    }

    return this.traceContext.runWithTrace(
      {
        userId: config.userId,
        source: 'channel',
        channelInstanceId: instanceId,
        roleId: config.roleId || null,
        workflowId: config.workflowId || null,
        title: `[${channelType}] ${content.slice(0, 60)}`,
      },
      async () =>
        this.processInboundMessage(
          config,
          instanceId,
          channelType,
          fromId,
          content,
          contextToken,
        ),
    );
  }

  private async processInboundMessage(
    config: ChannelConfig,
    instanceId: string,
    channelType: string,
    fromId: string,
    content: string,
    _contextToken?: string,
  ): Promise<string | null> {

    const userId = config.userId;
    let targetModelId: string = config.role?.boundModelId || config.boundModelId || '';
    if (!targetModelId) {
      const allModels = await this.aiModelService.findAll(true);
      const defaultModel = allModels.find((m) => m.isDefault && m.isActive) || allModels.find((m) => m.isActive);
      targetModelId =
        defaultModel?.modelId || 'deepseek/deepseek-v4.1-flash-1214';
    }

    const effectivePrompt = config.role?.systemPrompt || config.systemPrompt || null;
    const roleTag = config.role ? `[角色:${config.role.name}]` : '[默认人设]';
    const startTime = Date.now();

    this.logger.log(
      `[通道入站] 用户[${userId}] 实例[${config.instanceName || config.name}] ${roleTag} 来源[${fromId}] 消息="${content}" 目标模型[${targetModelId}]`,
    );

    // 1. 积分余额校验：通道所有者可用积分不足时阻断并友好回复
    const model = await this.aiModelService.findByModelId(targetModelId);
    const costCredits = Math.max(1, model?.creditCost || 1);
    const snapshot = await this.creditsService.getSnapshotForUser(userId);

    if (!snapshot || snapshot.remaining < costCredits) {
      this.logger.warn(
        `用户[${userId}]智能助理[${config.instanceName || channelType}]可用积分不足 (剩余: ${snapshot?.remaining || 0}, 所需: ${costCredits})`,
      );
      return '可用积分已耗尽, 请联系管理员';
    }

    // 2. 检索挂载的专属知识库 (Agent RAG)
    let ragPrompt = '';
    let ragSources: ChannelRagSourceItem[] | null = null;
    const kbIds = config.role?.knowledgeBaseIds;
    if (kbIds && kbIds.length > 0) {
      try {
        const ragResults = await this.ragService.search({
          userId,
          query: content,
          knowledgeBaseIds: kbIds,
          limit: 5,
        });
        if (ragResults && ragResults.length > 0) {
          ragPrompt = this.buildRagContextPrompt(ragResults);
          ragSources = ragResults.map((r) => ({
            documentTitle: r.documentTitle,
            score: r.score,
            content: r.content,
            chunkIndex: r.chunkIndex,
          }));
          this.logger.log(`[通道RAG] 角色[${config.role?.name}] 命中知识库切片 ${ragResults.length} 条`);
        }
      } catch (err: any) {
        this.logger.warn(`[通道RAG] 检索知识库失败: ${err.message}`);
      }
    }

    // 3. 持久化记录外部用户入站消息
    await this.messageRepo
      .save(
        this.messageRepo.create({
          userId,
          instanceId,
          channelType,
          fromId,
          senderName: null,
          roleId: config.roleId || null,
          roleName: config.role?.name || null,
          modelId: targetModelId,
          senderType: 'user',
          content,
          costCredits: 0,
          ragSources: null,
        }),
      )
      .catch((err) => this.logger.warn(`归档外部用户消息异常: ${err.message}`));

    // 4. 加载双层会话记忆窗口并组装上下文
    const history = await this.loadSessionMemory(userId, instanceId, fromId);

    const messages: ChatMessage[] = [];
    let systemInstruction = effectivePrompt || '';
    if (ragPrompt) {
      systemInstruction = systemInstruction
        ? `${systemInstruction}\n\n${ragPrompt}`
        : ragPrompt;
    }
    if (systemInstruction) {
      messages.push({ role: 'system', content: systemInstruction });
    }

    messages.push(...history.slice(-6));
    messages.push({ role: 'user', content });

    try {
      const enabledTools = Array.isArray(config.role?.enabledTools)
        ? config.role.enabledTools
        : [];

      let answer = '';
      let trajectoryMeta: Record<string, any> | null = null;

      if (config.workflowId && this.workflowService) {
        const wfResult = await this.workflowService.executePublishedWorkflow({
          userId,
          workflowId: config.workflowId,
          input: content,
          sessionId: instanceId,
          defaultModelId: targetModelId,
        });
        if (wfResult.status !== 'completed') {
          throw new Error(wfResult.error || '工作流执行未完成');
        }
        answer = wfResult.content || '';
        if (wfResult.timeline.length > 0) {
          trajectoryMeta = { agentTimeline: wfResult.timeline };
        }
      } else if (
        config.role?.isTeam &&
        config.role.teamConfig?.subAgentRoleIds?.length &&
        this.swarmOrchestratorService
      ) {
        const subRoles = await this.roleRepo.find({
          where: {
            id: In(config.role.teamConfig.subAgentRoleIds),
            userId,
          },
        });
        if (subRoles.length > 0) {
          const swarmResult = await this.swarmOrchestratorService.execute({
            teamRole: config.role,
            subAgentRoles: subRoles,
            userMessage: content,
            messages,
            defaultModelId: targetModelId,
            context: {
              userId,
              sessionId: instanceId,
              userMessage: content,
            },
          });
          answer = swarmResult.content || '';
          if (swarmResult.timeline.length > 0) {
            trajectoryMeta = { agentTimeline: swarmResult.timeline };
          }
        }
      }

      if (!answer && !trajectoryMeta) {
        const agentResult = await this.agentExecutorService.execute({
          modelId: targetModelId,
          messages,
          enabledTools,
          maxLoops: 3,
          timeoutMs: 12000,
          context: {
            userId,
            sessionId: instanceId,
            userMessage: content,
          },
        });
        answer = agentResult.content || '';
        if (agentResult.trajectory.length > 0) {
          trajectoryMeta = { trajectory: agentResult.trajectory };
        }
      }

      await this.messageRepo
        .save(
          this.messageRepo.create({
            userId,
            instanceId,
            channelType,
            fromId,
            senderName: config.role?.name || config.instanceName || 'AI智能助理',
            roleId: config.roleId || null,
            roleName: config.role?.name || null,
            modelId: targetModelId,
            senderType: 'assistant',
            content: answer,
            costCredits,
            ragSources,
            metadata: trajectoryMeta,
          }),
        )
        .catch((err) => this.logger.warn(`归档助理回复消息异常: ${err.message}`));

      // 6. 维护更新 Redis 滑动记忆窗口 (包含最新问答)
      history.push({ role: 'user', content });
      history.push({ role: 'assistant', content: answer });
      await this.saveSessionMemory(userId, instanceId, fromId, history);

      // 7. 对话完成，扣除通道所有者积分
      await this.creditsService
        .deductDirectCredits({
          userId,
          amount: costCredits,
          businessType: CreditBusinessType.CHAT_MESSAGE,
          modelId: targetModelId,
          remark: `智能助理[${config.instanceName || channelType}]对话消耗`,
        })
        .catch((err) => {
          this.logger.error(`扣除用户[${userId}]智能助理积分异常: ${err.message}`);
        });

      const latencyMs = Date.now() - startTime;
      await this.channelMetricsService.recordSuccess(instanceId, latencyMs);
      return answer;
    } catch (err: any) {
      await this.channelMetricsService.recordError(instanceId);
      this.logger.error(`[通道分发] 处理用户[${userId}]实例[${instanceId}]消息失败: ${err.message}`);
      return '抱歉，当前助理处理消息遇到了临时问题，请稍后重试。';
    }
  }

  /**
   * 构造通道专属 RAG 上下文与防幻觉指令
   */
  private buildRagContextPrompt(results: RagSearchResult[]): string {
    const docChunks = results
      .map(
        (r, i) =>
          `[${i + 1}] 《${r.documentTitle}》（匹配度 ${(r.score * 100).toFixed(0)}%）:\n${r.content}`,
      )
      .join('\n\n');

    return `【关联知识库资料】：
以下是从您关联的知识库中检索出的真实参考切片：
${docChunks}

【回答指引】：
1. 优先依据上述知识库资料回答问题，并在引用的论断或信息末尾使用引用角标标注来源，如 [1] 或 [2]；
2. 若参考资料未包含回答所需的内容，请明确指出“在当前知识库中未检索到相关内容”，切勿编造虚假信息。`;
  }

  /**
   * 为用户惰性初始化默认的初始通道记录
   */
  private async initUserConfigs(userId: string) {
    const existing = await this.channelRepo.find({ where: { userId } });
    if (existing.length >= INITIAL_CHANNELS.length) {
      return;
    }

    const existingTypes = new Set(existing.map((c) => c.channelType));
    const toCreate: ChannelConfig[] = [];

    for (const item of INITIAL_CHANNELS) {
      if (!existingTypes.has(item.channelType)) {
        toCreate.push(
          this.channelRepo.create({
            userId,
            channelType: item.channelType,
            name: item.name,
            instanceName: item.name,
            isEnabled: false,
            status: 'disconnected',
            credentials: {},
            metadata: {},
          }),
        );
      }
    }

    if (toCreate.length > 0) {
      await this.channelRepo.save(toCreate);
    }
  }

  /**
   * 为用户惰性初始化一个默认角色
   */
  private async initUserDefaultRoleIfNeeded(userId: string): Promise<AgentRole> {
    const existingDefault = await this.roleRepo.findOne({ where: { userId, isDefault: true } });
    if (existingDefault) return existingDefault;

    const anyRole = await this.roleRepo.findOne({ where: { userId } });
    if (anyRole) return anyRole;

    const defaultRole = this.roleRepo.create({
      userId,
      name: '通用智能助理',
      description: '全能日常助手，回答专业详实',
      boundModelId: null,
      systemPrompt: '你是一名专业的全能AI智能助理，具备严谨的逻辑分析能力，能够条理清晰地解答用户的各类问题。',
      isDefault: true,
    });
    return this.roleRepo.save(defaultRole);
  }

  /**
   * 数据库结构平滑检查与自动迁移：创建 agent_roles 表、改写 channel_config 索引与字段
   */
  private async migrateSchemaIfNeeded() {
    try {
      // 1. 创建 agent_roles 表与索引
      await this.channelRepo.query(`
        CREATE TABLE IF NOT EXISTS agent_roles (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "userId" uuid NOT NULL,
          name varchar(100) NOT NULL,
          description varchar(255),
          avatar varchar(255),
          "boundModelId" varchar(100),
          "systemPrompt" text,
          "isDefault" boolean DEFAULT false,
          "knowledge_base_ids" jsonb DEFAULT '[]',
          "createdAt" timestamp DEFAULT now(),
          "updatedAt" timestamp DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS "idx_agent_roles_user_id" ON agent_roles ("userId");
      `);

      // 2. 扩展 channel_config 及 agent_roles 字段
      await this.channelRepo.query(`
        ALTER TABLE agent_roles ADD COLUMN IF NOT EXISTS "knowledge_base_ids" jsonb DEFAULT '[]';
        ALTER TABLE agent_roles ADD COLUMN IF NOT EXISTS "is_team" boolean DEFAULT false;
        ALTER TABLE agent_roles ADD COLUMN IF NOT EXISTS "team_config" jsonb DEFAULT '{}';
        ALTER TABLE channel_config ADD COLUMN IF NOT EXISTS "userId" uuid;
        ALTER TABLE channel_config ADD COLUMN IF NOT EXISTS "instanceName" varchar(100);
        ALTER TABLE channel_config ADD COLUMN IF NOT EXISTS "roleId" uuid;
        
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM users WHERE role = 'admin') THEN
            UPDATE channel_config SET "userId" = (SELECT id FROM users WHERE role = 'admin' LIMIT 1) WHERE "userId" IS NULL;
          END IF;
        END $$;

        -- 移除限制单一实例的唯一约束
        ALTER TABLE channel_config DROP CONSTRAINT IF EXISTS "UQ_48a7cf5559d70fd21c1d506b8e5";
        DROP INDEX IF EXISTS "idx_channel_config_user_type";
        CREATE INDEX IF NOT EXISTS "idx_channel_config_user_id" ON channel_config ("userId");

        -- 3. 创建 channel_messages 审计记录表与索引
        CREATE TABLE IF NOT EXISTS channel_messages (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "userId" uuid NOT NULL,
          "instanceId" uuid NOT NULL,
          "channelType" varchar(50) NOT NULL,
          "fromId" varchar(120) NOT NULL,
          "senderName" varchar(120),
          "roleId" uuid,
          "roleName" varchar(100),
          "modelId" varchar(100),
          "senderType" varchar(20) NOT NULL,
          content text NOT NULL,
          "costCredits" int DEFAULT 0,
          "ragSources" jsonb,
          metadata jsonb,
          "createdAt" timestamptz DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS "idx_channel_msg_user_instance" ON channel_messages ("userId", "instanceId");
        CREATE INDEX IF NOT EXISTS "idx_channel_msg_instance_from" ON channel_messages ("instanceId", "fromId");
        CREATE INDEX IF NOT EXISTS "idx_channel_msg_created_at" ON channel_messages ("createdAt");
      `);

      // 3. 数据平滑自动聚合：仅扫描真正未绑定角色的存量通道配置（必须使用 IsNull() 避免 TypeORM 0.3 全表误查）
      const unlinkedConfigs = await this.channelRepo.find({
        where: { roleId: IsNull() },
      });

      for (const conf of unlinkedConfigs) {
        if (conf.roleId) {
          continue;
        }
        if (!conf.instanceName) {
          conf.instanceName = conf.name;
        }

        if (conf.systemPrompt || conf.boundModelId) {
          const migratedName = `${conf.name}专属角色`;
          const migratedDesc = `从旧通道[${conf.name}]自动迁移的角色设定`;
          // 幂等复用：若已存在同配置迁移角色则直接关联，杜绝重复生成
          let targetRole = await this.roleRepo.findOne({
            where: {
              userId: conf.userId,
              name: migratedName,
              description: migratedDesc,
            },
          });
          if (!targetRole) {
            const role = this.roleRepo.create({
              userId: conf.userId,
              name: migratedName,
              description: migratedDesc,
              boundModelId: conf.boundModelId || null,
              systemPrompt: conf.systemPrompt || null,
              isDefault: false,
            });
            targetRole = await this.roleRepo.save(role);
          }
          conf.roleId = targetRole.id;
        } else {
          // 关联到该用户的默认角色
          const defaultRole = await this.initUserDefaultRoleIfNeeded(conf.userId);
          conf.roleId = defaultRole.id;
        }
        await this.channelRepo.save(conf);
      }

      this.logger.log('多实例与角色解耦数据库表结构及存量数据迁移成功就绪');
    } catch (err: any) {
      this.logger.warn(`ChannelConfig/AgentRole 自动迁移检测: ${err.message}`);
    }
  }
  /**
   * 获取指定通道实例最近 24 小时运行指标
   */
  async getInstanceMetrics(userId: string, instanceId: string): Promise<ChannelMetrics> {
    const config = await this.channelRepo.findOne({ where: { id: instanceId, userId } });
    if (!config) throw new NotFoundException('通道实例不存在或无权限');
    return this.channelMetricsService.getMetrics(instanceId);
  }

  /**
   * 脱敏第三方敏感凭据（避免 API 泄露明文密钥）
   */
  private maskCredentials(creds?: Record<string, any>): Record<string, string> {
    if (!creds || typeof creds !== 'object') return {};
    const masked: Record<string, string> = {};
    for (const [k, v] of Object.entries(creds)) {
      if (typeof v === 'string' && v.length > 0) {
        if (k.toLowerCase().includes('secret') || k.toLowerCase().includes('token')) {
          masked[k] = v.length > 8 ? `${v.slice(0, 3)}****${v.slice(-3)}` : '********';
        } else if (k.toLowerCase().includes('id') || k.toLowerCase().includes('app')) {
          masked[k] = v.length > 6 ? `${v.slice(0, 3)}***${v.slice(-2)}` : `${v.slice(0, 2)}***`;
        } else {
          masked[k] = v;
        }
      }
    }
    return masked;
  }
}
