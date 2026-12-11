import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import { AgentCoreProfile } from '../entities/agent-core-profile.entity';
import { AgentDailyMemory } from '../entities/agent-daily-memory.entity';
import {
  MEMORY_EXTRACT_QUEUE,
  MEMORY_FALLBACK_MAX_CHARS,
  MEMORY_FALLBACK_MAX_MESSAGES,
  MEMORY_IDLE_DELAY_MS,
  buildMemoryExtractJobId,
  isUuidIdentifier,
  type MemoryExtractJobData,
} from '../constants/memory-queue.constants';
import { MemoryExtractorService } from './memory-extractor.service';
import { MemoryDistillerService } from './memory-distiller.service';
import { MemoryVectorStoreService } from './memory-vector-store.service';
import { TraceContextService } from '../../observability/services/trace-context.service';

export interface RecalledMemoryItem {
  id: string;
  category: string;
  content: string;
  dateKey: string;
  score: number;
}

export interface MemoryInjectionResult {
  promptAddition: string;
  recalledMemories: RecalledMemoryItem[];
  hasCoreProfile: boolean;
}

/**
 * 分层记忆召回与上下文动态注入服务
 */
@Injectable()
export class MemoryContextService implements OnModuleDestroy {
  private readonly logger = new Logger(MemoryContextService.name);
  private readonly idleTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    @InjectRepository(AgentCoreProfile)
    private readonly coreProfileRepo: Repository<AgentCoreProfile>,
    @InjectRepository(AgentDailyMemory)
    private readonly dailyMemoryRepo: Repository<AgentDailyMemory>,
    private readonly extractorService: MemoryExtractorService,
    private readonly distillerService: MemoryDistillerService,
    private readonly memoryVectorStore: MemoryVectorStoreService,
    @Optional()
    private readonly traceContext?: TraceContextService,
    @Optional()
    @InjectQueue(MEMORY_EXTRACT_QUEUE)
    private readonly memoryQueue?: Queue<MemoryExtractJobData>,
  ) {}

  onModuleDestroy(): void {
    for (const timer of this.idleTimers.values()) {
      clearTimeout(timer);
    }
    this.idleTimers.clear();
  }

  /**
   * 构建分层记忆 Prompt 注入内容 (Layer 3 核心画像常驻 + Layer 2 pgvector+pg_trgm Top-3 召回)
   */
  async buildMemoryInjection(
    userId: string,
    currentQuery?: string,
  ): Promise<MemoryInjectionResult> {
    if (!this.traceContext) {
      return this.executeBuildMemoryInjection(userId, currentQuery);
    }
    return this.traceContext.withSpan(
      {
        spanType: 'memory',
        name: 'Memory · Context Recall',
        input: { currentQuery: currentQuery || '' },
      },
      async (recorder) => {
        const res = await this.executeBuildMemoryInjection(
          userId,
          currentQuery,
        );
        recorder?.setOutput({
          hasCoreProfile: res.hasCoreProfile,
          recalledCount: res.recalledMemories.length,
        });
        return res;
      },
    );
  }

  private async executeBuildMemoryInjection(
    userId: string,
    currentQuery?: string,
  ): Promise<MemoryInjectionResult> {
    const parts: string[] = [];
    const recalledMemories: RecalledMemoryItem[] = [];
    let hasCoreProfile = false;
    const trimmedQuery = currentQuery?.trim() ?? '';

    const [profileSection, memorySection] = await Promise.all([
      (async (): Promise<string | null> => {
        try {
          const profile = await this.coreProfileRepo.findOne({
            where: { userId },
          });
          if (profile && profile.rawSummary.trim()) {
            hasCoreProfile = true;
            return `<user_core_profile>\n# 用户核心长期画像与工作规则（永久生效）：\n${profile.rawSummary.trim()}\n</user_core_profile>`;
          }
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : String(err);
          this.logger.warn(`获取核心画像失败: ${errMsg}`);
        }
        return null;
      })(),
      (async (): Promise<string | null> => {
        if (trimmedQuery.length < 2) {
          return null;
        }
        try {
          const searchResult = await this.memoryVectorStore.searchDailyMemories(
            userId,
            trimmedQuery,
            {
              limit: 3,
              forAutoRecall: true,
            },
          );

          if (searchResult.items.length > 0) {
            for (const item of searchResult.items) {
              recalledMemories.push({
                id: item.id,
                category: item.category,
                content: item.content,
                dateKey: item.dateKey,
                score: item.score ?? 0,
              });
            }

            const memoryListStr = recalledMemories
              .map((m) => `- [${m.dateKey} · ${m.category}] ${m.content}`)
              .join('\n');
            return `<relevant_past_memory>\n# 检索到的相关历史工作与事实记忆（按需参考）：\n${memoryListStr}\n</relevant_past_memory>`;
          }
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : String(err);
          this.logger.warn(`日常情境记忆召回异常: ${errMsg}`);
        }
        return null;
      })(),
    ]);

    if (profileSection) {
      parts.push(profileSection);
    }
    if (memorySection) {
      parts.push(memorySection);
    }

    return {
      promptAddition: parts.join('\n\n'),
      recalledMemories,
      hasCoreProfile,
    };
  }

  /**
   * 记录会话活动并投递/防抖刷新 BullMQ 3 分钟延迟提取任务（无队列时平滑回退本地 unref 定时器）
   */
  recordSessionActivity(
    userId: string,
    sessionId: string,
    messages: Array<{ role: string; content: string }>,
  ): void {
    const compactFallback = this.buildFallbackMessagesIfNeeded(
      userId,
      sessionId,
      messages,
    );

    if (this.memoryQueue) {
      void this.enqueueDelayedExtraction(
        userId,
        sessionId,
        compactFallback,
      ).catch((err: unknown) => {
        const errMsg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `投递 BullMQ 记忆延迟任务失败，回退进程内防抖定时器: ${errMsg}`,
        );
        this.scheduleFallbackTimer(userId, sessionId, messages);
      });
      return;
    }

    this.scheduleFallbackTimer(userId, sessionId, messages);
  }

  private buildFallbackMessagesIfNeeded(
    userId: string,
    sessionId: string,
    messages: Array<{ role: string; content: string }>,
  ): Array<{ role: string; content: string }> | undefined {
    // 标准 UUID 会话由 Worker 在消费时按 sessionId 从 chat_messages 实时回查，零内存/Redis 消息驻留
    if (isUuidIdentifier(userId) && isUuidIdentifier(sessionId)) {
      return undefined;
    }
    return messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-MEMORY_FALLBACK_MAX_MESSAGES)
      .map((m) => ({
        role: m.role,
        content: m.content.slice(0, MEMORY_FALLBACK_MAX_CHARS),
      }));
  }

  private async enqueueDelayedExtraction(
    userId: string,
    sessionId: string,
    fallbackMessages?: Array<{ role: string; content: string }>,
  ): Promise<void> {
    if (!this.memoryQueue) return;

    const baseJobId = buildMemoryExtractJobId(userId, sessionId);
    const existingJob = await this.memoryQueue.getJob(baseJobId);
    let targetJobId = baseJobId;

    if (existingJob) {
      const state = await existingJob.getState();
      if (state === 'delayed' && !fallbackMessages) {
        await existingJob.changeDelay(MEMORY_IDLE_DELAY_MS);
        return;
      }
      if (state === 'active') {
        targetJobId = `${baseJobId}__followup`;
        const followup = await this.memoryQueue.getJob(targetJobId);
        if (followup && (await followup.getState()) !== 'active') {
          await followup.remove();
        }
      } else {
        await existingJob.remove();
      }
    }

    const payload: MemoryExtractJobData = fallbackMessages
      ? { userId, sessionId, fallbackMessages }
      : { userId, sessionId };

    await this.memoryQueue.add('extract-session', payload, {
      jobId: targetJobId,
      delay: MEMORY_IDLE_DELAY_MS,
      removeOnComplete: true,
      removeOnFail: 50,
    });
  }

  private scheduleFallbackTimer(
    userId: string,
    sessionId: string,
    messages: Array<{ role: string; content: string }>,
  ): void {
    const key = `${userId}:${sessionId}`;
    const existing = this.idleTimers.get(key);
    if (existing) {
      clearTimeout(existing);
    }

    const snapshot = messages.slice(-MEMORY_FALLBACK_MAX_MESSAGES).map((m) => ({
      role: m.role,
      content: m.content.slice(0, MEMORY_FALLBACK_MAX_CHARS),
    }));

    const timer = setTimeout(() => {
      this.idleTimers.delete(key);
      void this.runIdleExtraction(userId, sessionId, snapshot);
    }, MEMORY_IDLE_DELAY_MS);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    this.idleTimers.set(key, timer);
  }

  /**
   * 执行异步会话事实提取，并在未归档记忆达到阈值时触发核心画像蒸馏
   */
  async runIdleExtraction(
    userId: string,
    sessionId: string,
    messages: Array<{ role: string; content: string }>,
  ): Promise<number> {
    try {
      const extractedCount = await this.extractorService.extractFromSession(
        userId,
        sessionId,
        messages,
      );
      if (extractedCount > 0) {
        const unarchivedCount = await this.dailyMemoryRepo.count({
          where: { userId, isArchived: false },
        });
        if (unarchivedCount >= 8) {
          await this.distillerService.distillCoreProfile(userId);
        }
      }
      return extractedCount;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(`异步会话记忆提取失败: ${errMsg}`);
      return 0;
    }
  }

  /**
   * 手动立即可靠触发某会话的记忆提取
   */
  async triggerImmediateSessionExtract(
    userId: string,
    sessionId: string,
    messages: Array<{ role: string; content: string }>,
  ): Promise<number> {
    const count = await this.extractorService.extractFromSession(
      userId,
      sessionId,
      messages,
    );
    if (count > 0) {
      await this.distillerService.distillCoreProfile(userId);
    }
    return count;
  }
}
