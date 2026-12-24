import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AgentRole, AgentTeamConfig } from '../entities/agent-role.entity';
import { ChannelConfig } from '../entities/channel-config.entity';

/** 创建智能体角色入参 */
export interface CreateAgentRolePayload {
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
}

/** 更新智能体角色入参 */
export type UpdateAgentRolePayload = Partial<CreateAgentRolePayload>;

/**
 * 智能体角色（AgentRole）CRUD、默认助理初始化与历史迁移角色去重服务
 */
@Injectable()
export class ChannelRoleService {
  private readonly logger = new Logger(ChannelRoleService.name);

  constructor(
    @InjectRepository(AgentRole)
    private readonly roleRepo: Repository<AgentRole>,
    @InjectRepository(ChannelConfig)
    private readonly channelRepo: Repository<ChannelConfig>,
  ) {}

  /**
   * 为用户惰性初始化默认智能体角色
   */
  async initUserDefaultRoleIfNeeded(userId: string): Promise<AgentRole> {
    const existingDefault = await this.roleRepo.findOne({
      where: { userId, isDefault: true },
    });
    if (existingDefault) return existingDefault;

    const anyRole = await this.roleRepo.findOne({ where: { userId } });
    if (anyRole) return anyRole;

    const defaultRole = this.roleRepo.create({
      userId,
      name: '通用智能助理',
      description: '全能日常助手，回答专业详实',
      boundModelId: null,
      systemPrompt:
        '你是一名专业的全能AI智能助理，具备严谨的逻辑分析能力，能够条理清晰地解答用户的各类问题。',
      isDefault: true,
    });
    return this.roleRepo.save(defaultRole);
  }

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
    dto: CreateAgentRolePayload,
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
      knowledgeBaseIds: Array.isArray(dto.knowledgeBaseIds)
        ? dto.knowledgeBaseIds
        : [],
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
    dto: UpdateAgentRolePayload,
  ): Promise<AgentRole> {
    const role = await this.roleRepo.findOne({ where: { id: roleId, userId } });
    if (!role) throw new NotFoundException(`角色 ${roleId} 不存在`);

    if (dto.name !== undefined) role.name = dto.name.trim();
    if (dto.description !== undefined) role.description = dto.description;
    if (dto.avatar !== undefined) role.avatar = dto.avatar;
    if (dto.boundModelId !== undefined) role.boundModelId = dto.boundModelId;
    if (dto.systemPrompt !== undefined) role.systemPrompt = dto.systemPrompt;
    if (dto.knowledgeBaseIds !== undefined) {
      role.knowledgeBaseIds = Array.isArray(dto.knowledgeBaseIds)
        ? dto.knowledgeBaseIds
        : [];
    }
    if (dto.enabledTools !== undefined) {
      role.enabledTools = Array.isArray(dto.enabledTools)
        ? dto.enabledTools
        : [];
    }
    if (dto.isDefault !== undefined) role.isDefault = dto.isDefault;
    if (dto.isTeam !== undefined) role.isTeam = !!dto.isTeam;
    if (dto.teamConfig !== undefined) role.teamConfig = dto.teamConfig;

    return this.roleRepo.save(role);
  }

  /**
   * 删除智能体角色并解除关联通道实例的绑定
   */
  async deleteRole(userId: string, roleId: string): Promise<void> {
    const role = await this.roleRepo.findOne({ where: { id: roleId, userId } });
    if (!role) throw new NotFoundException(`角色 ${roleId} 不存在`);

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
   * 安全清理当前用户历史重复自动迁移产生的冗余角色，自动重绑关联通道至保留项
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
      const keeper = group.find((r) => boundRoleIds.has(r.id)) || group[0];
      const duplicateIds = group
        .filter((r) => r.id !== keeper.id)
        .map((r) => r.id);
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
}
