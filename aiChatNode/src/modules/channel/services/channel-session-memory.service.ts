import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RedisService } from '../../../common/redis/redis.service';
import type { ChatMessage } from '../../chat/types/completion.types';
import { ChannelConfig } from '../entities/channel-config.entity';
import { ChannelMessage } from '../entities/channel-message.entity';

/** 通道外部联系人会话概览 */
export interface ChannelSessionSummary {
  fromId: string;
  senderName: string | null;
  totalMessages: number;
  totalCredits: number;
  lastMessageAt: Date;
  lastContent: string;
  lastSenderType: string;
}

interface RawSessionAggregateRow {
  fromId: string;
  senderName?: string | null;
  totalMessages?: string | number;
  totalCredits?: string | number;
  lastMessageAt: Date;
}

/**
 * 外部通道多轮会话记忆（Redis + PostgreSQL 双层）与对话审计查询服务
 */
@Injectable()
export class ChannelSessionMemoryService {
  private readonly logger = new Logger(ChannelSessionMemoryService.name);

  constructor(
    @InjectRepository(ChannelConfig)
    private readonly channelRepo: Repository<ChannelConfig>,
    @InjectRepository(ChannelMessage)
    private readonly messageRepo: Repository<ChannelMessage>,
    private readonly redisService: RedisService,
  ) {}

  private getSessionRedisKey(
    userId: string,
    instanceId: string,
    fromId: string,
  ): string {
    return `channel:memory:${userId}:${instanceId}:${fromId}`;
  }

  private getErrorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
  }

  /**
   * 从 Redis 或 PostgreSQL 中加载多轮会话记忆
   */
  async loadSessionMemory(
    userId: string,
    instanceId: string,
    fromId: string,
  ): Promise<ChatMessage[]> {
    const redisKey = this.getSessionRedisKey(userId, instanceId, fromId);
    try {
      const cached = await this.redisService.get(redisKey);
      if (cached) {
        return JSON.parse(cached) as ChatMessage[];
      }
    } catch (err: unknown) {
      this.logger.warn(`读取Redis会话记忆失败: ${this.getErrorMessage(err)}`);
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
        await this.redisService
          .set(redisKey, JSON.stringify(history), { EX: 604800 })
          .catch(() => undefined);
      }
      return history;
    } catch (err: unknown) {
      this.logger.warn(
        `从数据库回溯会话记忆失败: ${this.getErrorMessage(err)}`,
      );
      return [];
    }
  }

  /**
   * 写入最新多轮会话记忆至 Redis 缓存（7 天有效期）
   */
  async saveSessionMemory(
    userId: string,
    instanceId: string,
    fromId: string,
    history: ChatMessage[],
  ): Promise<void> {
    const redisKey = this.getSessionRedisKey(userId, instanceId, fromId);
    const windowed = history.slice(-10);
    try {
      await this.redisService.set(redisKey, JSON.stringify(windowed), {
        EX: 604800,
      });
    } catch (err: unknown) {
      this.logger.warn(`写入Redis会话记忆失败: ${this.getErrorMessage(err)}`);
    }
  }

  /**
   * 清除指定外部联系人的上下文记忆（仅清空 Redis 记忆窗口，保留持久化审计记录）
   */
  async clearSessionMemory(
    userId: string,
    instanceId: string,
    fromId: string,
  ): Promise<{ success: boolean; message: string }> {
    const config = await this.channelRepo.findOne({
      where: { id: instanceId, userId },
    });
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
  ): Promise<ChannelSessionSummary[]> {
    const config = await this.channelRepo.findOne({
      where: { id: instanceId, userId },
    });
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
      qb = qb.andWhere(
        '(m.fromId ILIKE :search OR m.senderName ILIKE :search)',
        {
          search: `%${search}%`,
        },
      );
    }

    const rawList = await qb.getRawMany<RawSessionAggregateRow>();
    const results: ChannelSessionSummary[] = [];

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
    const config = await this.channelRepo.findOne({
      where: { id: instanceId, userId },
    });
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
}
