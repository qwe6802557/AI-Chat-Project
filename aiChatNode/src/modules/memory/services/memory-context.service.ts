import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { IsNull, Repository, type FindOptionsWhere } from 'typeorm';
import { AgentCoreProfile } from '../entities/agent-core-profile.entity';
import {
  AgentDailyMemory,
  type MemorySource,
} from '../entities/agent-daily-memory.entity';
import {
  MEMORY_EXTRACT_QUEUE,
  type MemoryExtractJobData,
} from '../constants/memory-queue.constants';
import { MemoryExtractorService } from './memory-extractor.service';
import { MemoryDistillerService } from './memory-distiller.service';
import { MemoryVectorStoreService } from './memory-vector-store.service';
import { TraceContextService } from '../../observability/services/trace-context.service';
import {
  buildFallbackMessagesIfNeeded,
  dispatchSessionExtraction,
  sanitizeCodeActivityMessages,
} from '../helpers/memory-extraction-scheduler.helper';

export interface RecalledMemoryItem {
  id: string;
  category: string;
  content: string;
  dateKey: string;
  score: number;
  source?: MemorySource;
  workspaceKey?: string | null;
}

export interface MemoryInjectionResult {
  promptAddition: string;
  recalledMemories: RecalledMemoryItem[];
  hasCoreProfile: boolean;
}

export interface CodeMemoryRecallParams {
  userId: string;
  query?: string;
  workspaceKey?: string | null;
  includeCoreProfile?: boolean;
  includeGlobalChatMemory?: boolean;
  limit?: number;
}

/** 分层记忆召回与上下文动态注入服务 */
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

  /** 构建分层记忆 Prompt 注入内容（核心画像 + 向量全文混合召回 Top-3） */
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

  /** 编码工作台专用的项目作用域记忆召回（支持首轮无 Query 温启动与语义按需检索） */
  async buildCodeMemoryRecall(
    params: CodeMemoryRecallParams,
  ): Promise<MemoryInjectionResult> {
    const limit = Math.max(1, Math.min(20, params.limit ?? 6));
    const trimmedQuery = params.query?.trim() ?? '';
    const workspaceKey = params.workspaceKey?.trim() || null;
    const includeCoreProfile = params.includeCoreProfile !== false;
    const includeGlobalChatMemory = Boolean(params.includeGlobalChatMemory);

    let hasCoreProfile = false;
    let profileSection: string | null = null;
    const recalledMemories: RecalledMemoryItem[] = [];

    const loadProfile = async (): Promise<void> => {
      if (!includeCoreProfile) return;
      try {
        const profile = await this.coreProfileRepo.findOne({
          where: { userId: params.userId },
        });
        if (profile && profile.rawSummary.trim()) {
          hasCoreProfile = true;
          profileSection = `<user_core_profile>\n# 用户核心长期画像与工作规则（跨会话生效）：\n${profile.rawSummary.trim()}\n</user_core_profile>`;
        }
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`读取编码核心画像失败: ${errMsg}`);
      }
    };

    const loadScopedMemories = async (): Promise<void> => {
      try {
        if (trimmedQuery.length >= 2) {
          const codeRes = await this.memoryVectorStore.searchDailyMemories(
            params.userId,
            trimmedQuery,
            {
              source: 'code',
              workspaceKey,
              limit,
              forAutoRecall: true,
            },
          );
          for (const item of codeRes.items) {
            recalledMemories.push({
              id: item.id,
              category: item.category,
              content: item.content,
              dateKey: item.dateKey,
              score: item.score ?? 0,
              source: item.source ?? 'code',
              workspaceKey: item.workspaceKey ?? null,
            });
          }

          if (includeGlobalChatMemory && recalledMemories.length < limit) {
            const chatRes = await this.memoryVectorStore.searchDailyMemories(
              params.userId,
              trimmedQuery,
              {
                source: 'chat',
                limit: Math.max(1, limit - recalledMemories.length),
                forAutoRecall: true,
              },
            );
            for (const item of chatRes.items) {
              if (!recalledMemories.some((m) => m.id === item.id)) {
                recalledMemories.push({
                  id: item.id,
                  category: item.category,
                  content: item.content,
                  dateKey: item.dateKey,
                  score: item.score ?? 0,
                  source: 'chat',
                  workspaceKey: null,
                });
              }
            }
          }
          return;
        }

        const whereClauses: Array<FindOptionsWhere<AgentDailyMemory>> =
          workspaceKey
            ? [
                {
                  userId: params.userId,
                  source: 'code',
                  workspaceKey,
                  isArchived: false,
                },
                {
                  userId: params.userId,
                  source: 'code',
                  workspaceKey: IsNull(),
                  isArchived: false,
                },
              ]
            : [
                {
                  userId: params.userId,
                  source: 'code',
                  workspaceKey: IsNull(),
                  isArchived: false,
                },
              ];

        if (includeGlobalChatMemory) {
          whereClauses.push({
            userId: params.userId,
            source: 'chat',
            isArchived: false,
          });
        }

        const rows = await this.dailyMemoryRepo.find({
          where: whereClauses,
          order: { updatedAt: 'DESC' },
          take: limit,
        });

        for (const row of rows) {
          recalledMemories.push({
            id: row.id,
            category: row.category,
            content: row.content,
            dateKey: row.dateKey,
            score: workspaceKey && row.workspaceKey === workspaceKey ? 1 : 0.85,
            source: row.source ?? 'code',
            workspaceKey: row.workspaceKey ?? null,
          });
        }
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`读取编码作用域记忆失败: ${errMsg}`);
      }
    };

    await Promise.all([loadProfile(), loadScopedMemories()]);

    const parts: string[] = [];
    if (profileSection) {
      parts.push(profileSection);
    }
    if (recalledMemories.length > 0) {
      const lines = recalledMemories
        .slice(0, limit)
        .map((m) => {
          const scopeTag =
            m.source === 'chat'
              ? '主站记忆'
              : m.workspaceKey
                ? '当前项目'
                : '通用工程';
          return `- [${m.dateKey} · ${scopeTag} · ${m.category}] ${m.content}`;
        })
        .join('\n');
      parts.push(
        `<coding_workspace_memory>\n# 关联项目工程决策与历史经验（按需参考）：\n${lines}\n</coding_workspace_memory>`,
      );
    }

    return {
      promptAddition: parts.join('\n\n'),
      recalledMemories: recalledMemories.slice(0, limit),
      hasCoreProfile,
    };
  }

  /** 投递编码工作台已脱敏会话摘要进 BullMQ 延迟提取队列 */
  recordCodeSessionActivity(params: {
    userId: string;
    sessionId: string;
    workspaceKey?: string | null;
    messages: Array<{ role: string; content: string }>;
  }): { queued: boolean; mode: 'delayed' | 'fallback_timer' } {
    const cleanMessages = sanitizeCodeActivityMessages(params.messages);
    if (cleanMessages.length < 2) {
      return { queued: false, mode: 'delayed' };
    }

    const mode = dispatchSessionExtraction({
      logger: this.logger,
      memoryQueue: this.memoryQueue,
      idleTimers: this.idleTimers,
      userId: params.userId,
      sessionId: params.sessionId,
      queueMessages: cleanMessages,
      fallbackMessages: cleanMessages,
      options: {
        source: 'code',
        workspaceKey: params.workspaceKey?.trim() || null,
      },
      warnPrefix: '投递 BullMQ 编码记忆任务失败，回退进程内防抖定时器',
      onTrigger: (uid, sid, snapshot, opts) =>
        this.runIdleExtraction(uid, sid, snapshot, opts),
    });
    return { queued: true, mode };
  }

  /** 记录会话活动并投递/防抖刷新 BullMQ 3 分钟延迟提取任务 */
  recordSessionActivity(
    userId: string,
    sessionId: string,
    messages: Array<{ role: string; content: string }>,
  ): void {
    const compactFallback = buildFallbackMessagesIfNeeded(
      userId,
      sessionId,
      messages,
    );

    dispatchSessionExtraction({
      logger: this.logger,
      memoryQueue: this.memoryQueue,
      idleTimers: this.idleTimers,
      userId,
      sessionId,
      queueMessages: compactFallback,
      fallbackMessages: messages,
      warnPrefix: '投递 BullMQ 记忆延迟任务失败，回退进程内防抖定时器',
      onTrigger: (uid, sid, snapshot, opts) =>
        this.runIdleExtraction(uid, sid, snapshot, opts),
    });
  }

  /** 执行异步会话事实提取，并在未归档记忆达到阈值时触发核心画像蒸馏 */
  async runIdleExtraction(
    userId: string,
    sessionId: string,
    messages: Array<{ role: string; content: string }>,
    options?: { source?: MemorySource; workspaceKey?: string | null },
  ): Promise<number> {
    try {
      const extractedCount =
        options?.source === 'code'
          ? await this.extractorService.extractFromSession(
              userId,
              sessionId,
              messages,
              options,
            )
          : await this.extractorService.extractFromSession(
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

  /** 手动立即触发某会话的记忆提取并蒸馏核心画像 */
  async triggerImmediateSessionExtract(
    userId: string,
    sessionId: string,
    messages: Array<{ role: string; content: string }>,
    options?: { source?: MemorySource; workspaceKey?: string | null },
  ): Promise<number> {
    const count =
      options?.source === 'code'
        ? await this.extractorService.extractFromSession(
            userId,
            sessionId,
            messages,
            options,
          )
        : await this.extractorService.extractFromSession(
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
