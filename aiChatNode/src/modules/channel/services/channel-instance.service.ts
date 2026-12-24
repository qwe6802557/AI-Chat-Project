import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChannelStatusInfo } from '../drivers/channel-driver.interface';
import { WeixinDriver } from '../drivers/weixin.driver';
import { ChannelConfig, ChannelType } from '../entities/channel-config.entity';
import {
  ChannelDriverPoolService,
  type DriverPoolCallbacks,
} from './channel-driver-pool.service';

export const INITIAL_CHANNELS: { channelType: ChannelType; name: string }[] = [
  { channelType: 'weixin', name: '微信 (iLink Bot)' },
  { channelType: 'feishu', name: '飞书机器人' },
  { channelType: 'dingtalk', name: '钉钉机器人' },
  { channelType: 'wecom_bot', name: '企微智能机器人' },
  { channelType: 'qq', name: 'QQ 机器人' },
];

export interface CreateChannelInstancePayload {
  channelType: ChannelType;
  instanceName?: string;
  roleId?: string | null;
  workflowId?: string | null;
  credentials?: Record<string, unknown>;
}

export interface UpdateChannelInstancePayload {
  instanceName?: string;
  roleId?: string | null;
  workflowId?: string | null;
  boundModelId?: string | null;
  systemPrompt?: string | null;
  credentials?: Record<string, unknown>;
}

/**
 * 外部通道多实例 CRUD、启停切换、配置同步与默认通道惰性初始化服务
 */
@Injectable()
export class ChannelInstanceService {
  constructor(
    @InjectRepository(ChannelConfig)
    private readonly channelRepo: Repository<ChannelConfig>,
    private readonly driverPoolService: ChannelDriverPoolService,
  ) {}

  async getAllInstances(
    userId: string,
    callbacks: DriverPoolCallbacks,
  ): Promise<ChannelStatusInfo[]> {
    await this.initUserConfigs(userId);
    const configs = await this.channelRepo.find({
      where: { userId },
      relations: ['role'],
      order: { createdAt: 'ASC' },
    });

    const results: ChannelStatusInfo[] = [];
    for (const conf of configs) {
      results.push(
        await this.driverPoolService.buildInstanceStatus(
          conf,
          callbacks,
          conf.isEnabled ? 'connecting' : 'disconnected',
          true,
        ),
      );
    }
    return results;
  }

  async createInstance(
    userId: string,
    dto: CreateChannelInstancePayload,
    callbacks: DriverPoolCallbacks,
  ): Promise<ChannelStatusInfo> {
    const meta = INITIAL_CHANNELS.find(
      (c) => c.channelType === dto.channelType,
    );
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
    return this.getInstanceStatus(userId, saved.id, callbacks);
  }

  async deleteInstance(userId: string, instanceId: string): Promise<void> {
    const config = await this.channelRepo.findOne({
      where: { id: instanceId, userId },
    });
    if (!config) throw new NotFoundException(`实例 ${instanceId} 不存在`);

    await this.driverPoolService.stopAndRemoveDriver(instanceId);
    await this.channelRepo.delete(instanceId);
  }

  async toggleInstance(
    userId: string,
    instanceId: string,
    enabled: boolean,
    callbacks: DriverPoolCallbacks,
  ): Promise<ChannelStatusInfo> {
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

    const driver = this.driverPoolService.getOrCreateDriver(config, callbacks);
    if (driver) {
      if (enabled) {
        this.driverPoolService.configureDriver(driver, {
          boundModelId: config.role?.boundModelId || config.boundModelId,
          systemPrompt: config.role?.systemPrompt || config.systemPrompt,
          credentials: config.credentials,
        });
        await driver.start();
      } else {
        await driver.stop();
      }
    }

    return this.getInstanceStatus(userId, instanceId, callbacks);
  }

  async updateInstanceSettings(
    userId: string,
    instanceId: string,
    payload: UpdateChannelInstancePayload,
    callbacks: DriverPoolCallbacks,
  ): Promise<ChannelStatusInfo> {
    const config = await this.channelRepo.findOne({
      where: { id: instanceId, userId },
      relations: ['role'],
    });
    if (!config) throw new NotFoundException(`通道实例 ${instanceId} 不存在`);

    if (payload.instanceName !== undefined) {
      config.instanceName = payload.instanceName.trim();
    }
    if (payload.roleId !== undefined) config.roleId = payload.roleId;
    if (payload.workflowId !== undefined) {
      config.workflowId = payload.workflowId;
    }
    if (payload.boundModelId !== undefined) {
      config.boundModelId = payload.boundModelId;
    }
    if (payload.systemPrompt !== undefined) {
      config.systemPrompt = payload.systemPrompt;
    }
    if (payload.credentials !== undefined) {
      config.credentials = {
        ...(config.credentials || {}),
        ...payload.credentials,
      };
    }

    await this.channelRepo.save(config);

    const fresh = await this.channelRepo.findOne({
      where: { id: instanceId },
      relations: ['role'],
    });

    const driver = this.driverPoolService.getOrCreateDriver(
      fresh || config,
      callbacks,
    );
    this.driverPoolService.configureDriver(driver, {
      boundModelId: fresh?.role?.boundModelId || fresh?.boundModelId,
      systemPrompt: fresh?.role?.systemPrompt || fresh?.systemPrompt,
      credentials: fresh?.credentials,
    });

    return this.getInstanceStatus(userId, instanceId, callbacks);
  }

  async getInstanceStatus(
    userId: string,
    instanceId: string,
    callbacks: DriverPoolCallbacks,
  ): Promise<ChannelStatusInfo> {
    const conf = await this.channelRepo.findOne({
      where: { id: instanceId, userId },
      relations: ['role'],
    });
    if (!conf) throw new NotFoundException(`通道实例 ${instanceId} 不存在`);
    return this.driverPoolService.buildInstanceStatus(
      conf,
      callbacks,
      conf.status,
      false,
    );
  }

  async getWeixinQrCode(
    userId: string,
    callbacks: DriverPoolCallbacks,
    instanceId?: string,
  ): Promise<{ qrCodeUrl: string; status: string }> {
    const conf = instanceId
      ? await this.channelRepo.findOne({ where: { id: instanceId, userId } })
      : await this.channelRepo.findOne({
          where: { userId, channelType: 'weixin' },
        });
    if (!conf) throw new NotFoundException('未找到可用的微信通道实例');

    const driver = this.driverPoolService.getOrCreateDriver(conf, callbacks);
    if (!driver || !(driver instanceof WeixinDriver)) {
      throw new NotFoundException('微信通道驱动未就绪');
    }
    return driver.getQrCode();
  }

  private async initUserConfigs(userId: string): Promise<void> {
    const existing = await this.channelRepo.find({ where: { userId } });
    if (existing.length >= INITIAL_CHANNELS.length) return;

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
}
