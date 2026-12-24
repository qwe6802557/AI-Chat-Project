import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ChannelStatusInfo,
  IChannelDriver,
} from '../drivers/channel-driver.interface';
import { DingtalkDriver } from '../drivers/dingtalk.driver';
import { FeishuDriver } from '../drivers/feishu.driver';
import { QqDriver } from '../drivers/qq.driver';
import { WecomDriver } from '../drivers/wecom.driver';
import { WeixinDriver } from '../drivers/weixin.driver';
import { AgentRole } from '../entities/agent-role.entity';
import { ChannelConfig } from '../entities/channel-config.entity';

interface ConfigurableDriver extends IChannelDriver {
  configure: (opts: {
    boundModelId?: string | null;
    systemPrompt?: string | null;
    credentials?: Record<string, unknown>;
  }) => void;
}

const isConfigurableDriver = (
  driver: IChannelDriver,
): driver is ConfigurableDriver =>
  'configure' in driver && typeof driver.configure === 'function';

export interface DriverPoolCallbacks {
  onInbound: (
    instanceId: string,
    channelType: string,
    fromId: string,
    content: string,
    contextToken?: string,
  ) => Promise<string | null>;
  onPersistCredentials: (
    userId: string,
    instanceId: string,
    creds: Record<string, unknown>,
  ) => Promise<void>;
}

/**
 * 外部通道长连接驱动实例池管理、凭据脱敏与启动恢复服务
 */
@Injectable()
export class ChannelDriverPoolService {
  private readonly logger = new Logger(ChannelDriverPoolService.name);
  private readonly drivers = new Map<string, IChannelDriver>();

  constructor(
    @InjectRepository(ChannelConfig)
    private readonly channelRepo: Repository<ChannelConfig>,
  ) {}

  getDriver(instanceId: string): IChannelDriver | undefined {
    return this.drivers.get(instanceId);
  }

  /**
   * 获取或按需创建通道实例专属驱动并注入配置
   */
  getOrCreateDriver(
    config: ChannelConfig,
    callbacks: DriverPoolCallbacks,
  ): IChannelDriver | undefined {
    const key = config.id;
    if (this.drivers.has(key)) {
      return this.drivers.get(key);
    }

    const persistCreds = async (creds: Record<string, unknown>) => {
      await callbacks.onPersistCredentials(config.userId, config.id, creds);
    };

    let driver: IChannelDriver | undefined;
    if (config.channelType === 'weixin') {
      driver = new WeixinDriver(
        (_ch, fromId, content) =>
          callbacks.onInbound(config.id, 'weixin', fromId, content),
        async (creds) => {
          await persistCreds(creds);
          const updated = await this.channelRepo.findOne({
            where: { id: config.id },
          });
          if (updated) {
            updated.isEnabled = true;
            updated.status = 'connected';
            await this.channelRepo.save(updated);
          }
        },
      );
    } else if (config.channelType === 'qq') {
      driver = new QqDriver(
        (_ch, fromId, content) =>
          callbacks.onInbound(config.id, 'qq', fromId, content),
        persistCreds,
      );
    } else if (config.channelType === 'feishu') {
      driver = new FeishuDriver(
        (_ch, fromId, content) =>
          callbacks.onInbound(config.id, 'feishu', fromId, content),
        persistCreds,
      );
    } else if (config.channelType === 'dingtalk') {
      driver = new DingtalkDriver(
        (_ch, fromId, content, contextToken) =>
          callbacks.onInbound(
            config.id,
            'dingtalk',
            fromId,
            content,
            contextToken,
          ),
        persistCreds,
      );
    } else if (config.channelType === 'wecom_bot') {
      driver = new WecomDriver(
        (_ch, fromId, content, contextToken) =>
          callbacks.onInbound(
            config.id,
            'wecom_bot',
            fromId,
            content,
            contextToken,
          ),
        persistCreds,
      );
    }

    if (driver) {
      this.configureDriver(driver, {
        boundModelId: config.role?.boundModelId || config.boundModelId,
        systemPrompt: config.role?.systemPrompt || config.systemPrompt,
        credentials: config.credentials,
      });
      this.drivers.set(key, driver);
    }
    return driver;
  }

  configureDriver(
    driver: IChannelDriver | undefined,
    opts: {
      boundModelId?: string | null;
      systemPrompt?: string | null;
      credentials?: Record<string, unknown>;
    },
  ): void {
    if (driver && isConfigurableDriver(driver)) {
      driver.configure(opts);
    }
  }

  async stopAndRemoveDriver(instanceId: string): Promise<void> {
    const driver = this.drivers.get(instanceId);
    if (!driver) return;
    try {
      await driver.stop();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`停止待销毁实例[${instanceId}]驱动失败: ${msg}`);
    }
    this.drivers.delete(instanceId);
  }

  async syncRoleToDrivers(role: AgentRole): Promise<void> {
    const boundConfigs = await this.channelRepo.find({
      where: { roleId: role.id, isEnabled: true },
    });
    for (const conf of boundConfigs) {
      this.configureDriver(this.drivers.get(conf.id), {
        boundModelId: role.boundModelId || conf.boundModelId,
        systemPrompt: role.systemPrompt || conf.systemPrompt,
        credentials: conf.credentials,
      });
    }
  }

  async restoreActiveDrivers(callbacks: DriverPoolCallbacks): Promise<void> {
    try {
      const configs = await this.channelRepo.find({
        where: { isEnabled: true },
        relations: ['role'],
      });
      for (const conf of configs) {
        const driver = this.getOrCreateDriver(conf, callbacks);
        if (driver && isConfigurableDriver(driver)) {
          driver.configure({
            boundModelId: conf.role?.boundModelId || conf.boundModelId,
            systemPrompt: conf.role?.systemPrompt || conf.systemPrompt,
            credentials: conf.credentials,
          });
          driver.start().catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            this.logger.error(
              `自启动实例[${conf.id}] 通道[${conf.channelType}]异常: ${msg}`,
            );
          });
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`恢复已激活通道驱动失败: ${msg}`);
    }
  }

  async buildInstanceStatus(
    conf: ChannelConfig,
    callbacks: DriverPoolCallbacks,
    fallbackStatus: ChannelStatusInfo['status'],
    includeIdleLogin = false,
  ): Promise<ChannelStatusInfo> {
    const driver = this.getOrCreateDriver(conf, callbacks);
    const effectiveModelId =
      conf.role?.boundModelId || conf.boundModelId || null;
    const effectiveSystemPrompt =
      conf.role?.systemPrompt || conf.systemPrompt || null;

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
        status: isConnected
          ? 'connected'
          : conf.isEnabled
            ? liveStatus.status
            : 'disconnected',
        boundModelId: effectiveModelId,
        systemPrompt: effectiveSystemPrompt,
        credentialsMasked: hasLiveMasked
          ? liveMasked
          : this.maskCredentials(conf.credentials),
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
      status: fallbackStatus,
      ...(includeIdleLogin ? { loginStatus: 'idle' as const } : {}),
      boundModelId: effectiveModelId,
      systemPrompt: effectiveSystemPrompt,
      credentialsMasked: this.maskCredentials(conf.credentials),
    };
  }

  /**
   * 脱敏第三方敏感凭据（避免 API 泄露明文密钥）
   */
  maskCredentials(creds?: Record<string, unknown>): Record<string, string> {
    if (!creds || typeof creds !== 'object') return {};
    const masked: Record<string, string> = {};
    for (const [k, v] of Object.entries(creds)) {
      if (typeof v === 'string' && v.length > 0) {
        if (
          k.toLowerCase().includes('secret') ||
          k.toLowerCase().includes('token')
        ) {
          masked[k] =
            v.length > 8 ? `${v.slice(0, 3)}****${v.slice(-3)}` : '********';
        } else if (
          k.toLowerCase().includes('id') ||
          k.toLowerCase().includes('app')
        ) {
          masked[k] =
            v.length > 6
              ? `${v.slice(0, 3)}***${v.slice(-2)}`
              : `${v.slice(0, 2)}***`;
        } else {
          masked[k] = v;
        }
      }
    }
    return masked;
  }
}
