import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AgentRole } from '../entities/agent-role.entity';
import { ChannelConfig } from '../entities/channel-config.entity';
import { ChannelRoleService } from './channel-role.service';

/**
 * 通道模块启动期数据库表结构幂等检查与旧通道角色数据自动迁移服务
 */
@Injectable()
export class ChannelSchemaMigratorService {
  private readonly logger = new Logger(ChannelSchemaMigratorService.name);

  constructor(
    @InjectRepository(ChannelConfig)
    private readonly channelRepo: Repository<ChannelConfig>,
    @InjectRepository(AgentRole)
    private readonly roleRepo: Repository<AgentRole>,
    private readonly channelRoleService: ChannelRoleService,
  ) {}

  /**
   * 数据库结构平滑检查与自动迁移：创建 agent_roles/channel_messages 表并回填存量角色绑定
   */
  async migrateSchemaIfNeeded(): Promise<void> {
    try {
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

        -- 创建 channel_messages 审计记录表与索引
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

      // 仅扫描真正未绑定角色的存量通道配置（必须使用 IsNull() 避免 TypeORM 0.3 全表误查）
      const unlinkedConfigs = await this.channelRepo.find({
        where: { roleId: IsNull() },
      });

      for (const conf of unlinkedConfigs) {
        if (conf.roleId) continue;
        if (!conf.instanceName) {
          conf.instanceName = conf.name;
        }

        if (conf.systemPrompt || conf.boundModelId) {
          const migratedName = `${conf.name}专属角色`;
          const migratedDesc = `从旧通道[${conf.name}]自动迁移的角色设定`;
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
          const defaultRole =
            await this.channelRoleService.initUserDefaultRoleIfNeeded(
              conf.userId,
            );
          conf.roleId = defaultRole.id;
        }
        await this.channelRepo.save(conf);
      }

      this.logger.log('多实例与角色解耦数据库表结构及存量数据迁移成功就绪');
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`ChannelConfig/AgentRole 自动迁移检测: ${errMsg}`);
    }
  }
}
