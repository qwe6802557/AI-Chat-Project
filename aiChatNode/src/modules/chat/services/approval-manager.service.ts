import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  OnModuleDestroy,
} from '@nestjs/common';
import { RedisService } from '../../../common/redis/redis.service';
import { randomUUID } from 'crypto';
import type { ToolRiskEvaluation } from '../../tools/types/tools.types';

export interface PendingApprovalData {
  approvalId: string;
  sessionId: string;
  userId: string;
  toolCallId: string;
  toolName: string;
  args: Record<string, any>;
  riskEvaluation: ToolRiskEvaluation;
  status: 'pending' | 'approved' | 'rejected' | 'timeout';
  createdAt: number;
  expiresAt: number;
  decidedAt?: number;
  decisionReason?: string;
  decisionUserId?: string;
}

export type ApprovalDecision = 'approved' | 'rejected' | 'timeout';

@Injectable()
export class ApprovalManagerService implements OnModuleDestroy {
  private readonly logger = new Logger(ApprovalManagerService.name);
  private readonly keyPrefix = 'chat:approval:';
  private readonly ttlSeconds = 600;
  private static readonly POST_DECISION_RETENTION_MS = 60 * 1000;

  private readonly pendingResolvers = new Map<
    string,
    (res: { decision: ApprovalDecision; reason?: string }) => void
  >();

  private readonly memoryStore = new Map<string, PendingApprovalData>();
  private readonly cleanupTimers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly redisService: RedisService) {}

  onModuleDestroy(): void {
    for (const timer of this.cleanupTimers.values()) {
      clearTimeout(timer);
    }
    this.cleanupTimers.clear();
  }

  /**
   * 清理内存中已过期的审批快照，防止长周期运行下字典无限累积
   */
  pruneExpiredMemoryRecords(now = Date.now()): number {
    let removed = 0;
    for (const [id, item] of this.memoryStore.entries()) {
      if (item.expiresAt <= now && !this.pendingResolvers.has(id)) {
        this.memoryStore.delete(id);
        const timer = this.cleanupTimers.get(id);
        if (timer) {
          clearTimeout(timer);
          this.cleanupTimers.delete(id);
        }
        removed += 1;
      }
    }
    return removed;
  }

  private scheduleMemoryCleanup(approvalId: string, delayMs: number): void {
    const prev = this.cleanupTimers.get(approvalId);
    if (prev) {
      clearTimeout(prev);
    }
    const timer = setTimeout(
      () => {
        this.cleanupTimers.delete(approvalId);
        if (!this.pendingResolvers.has(approvalId)) {
          this.memoryStore.delete(approvalId);
        }
      },
      Math.max(100, delayMs),
    );

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    this.cleanupTimers.set(approvalId, timer);
  }

  /**
   * 构造待审批的高危工具调用任务
   */
  async createPendingApproval(params: {
    sessionId: string;
    userId: string;
    toolCallId: string;
    toolName: string;
    args: Record<string, any>;
    riskEvaluation: ToolRiskEvaluation;
  }): Promise<PendingApprovalData> {
    const approvalId = randomUUID();
    const now = Date.now();
    this.pruneExpiredMemoryRecords(now);
    const data: PendingApprovalData = {
      approvalId,
      sessionId: params.sessionId,
      userId: params.userId,
      toolCallId: params.toolCallId,
      toolName: params.toolName,
      args: params.args,
      riskEvaluation: params.riskEvaluation,
      status: 'pending',
      createdAt: now,
      expiresAt: now + this.ttlSeconds * 1000,
    };

    this.memoryStore.set(approvalId, data);

    try {
      if (this.redisService.isReady()) {
        await this.redisService.set(
          `${this.keyPrefix}${approvalId}`,
          JSON.stringify(data),
          { EX: this.ttlSeconds },
        );
      }
    } catch (err: any) {
      this.logger.warn(`写入 Redis 审批暂态失败: ${err.message}`);
    }

    this.logger.log(
      `创建高危工具待审批任务: approvalId=${approvalId}, tool=${params.toolName}`,
    );
    return data;
  }

  /**
   * 挂起并等待操作者裁决（或超时自动收敛）
   */
  async waitForDecision(
    approvalId: string,
    timeoutMs: number = 600000,
  ): Promise<{ decision: ApprovalDecision; reason?: string }> {
    return new Promise((resolve) => {
      let timer: NodeJS.Timeout | null = null;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        this.pendingResolvers.delete(approvalId);
      };

      const resolveCallback = (result: {
        decision: ApprovalDecision;
        reason?: string;
      }) => {
        cleanup();
        resolve(result);
      };

      this.pendingResolvers.set(approvalId, resolveCallback);

      timer = setTimeout(
        async () => {
          this.logger.warn(`审批等待超时: approvalId=${approvalId}`);
          await this.markTimeout(approvalId);
          resolveCallback({
            decision: 'timeout',
            reason: '审批超时未确认（超过 10 分钟），系统自动终止执行',
          });
        },
        Math.min(timeoutMs, this.ttlSeconds * 1000),
      );
    });
  }

  /**
   * 操作者裁决
   */
  async resolveApproval(
    approvalId: string,
    decision: 'approved' | 'rejected',
    userId?: string,
    reason?: string,
  ): Promise<PendingApprovalData> {
    const existing = await this.getPendingApproval(approvalId);
    if (!existing) {
      throw new NotFoundException(`审批任务不存在或已过期: ${approvalId}`);
    }

    if (existing.status !== 'pending') {
      throw new BadRequestException(
        `该审批任务已处理完毕，当前状态: ${existing.status}`,
      );
    }

    const now = Date.now();
    existing.status = decision;
    existing.decidedAt = now;
    existing.decisionReason = reason;
    existing.decisionUserId = userId;
    existing.expiresAt =
      now + ApprovalManagerService.POST_DECISION_RETENTION_MS;

    this.memoryStore.set(approvalId, existing);
    this.scheduleMemoryCleanup(
      approvalId,
      ApprovalManagerService.POST_DECISION_RETENTION_MS,
    );

    try {
      if (this.redisService.isReady()) {
        const remainingTtl = Math.max(
          1,
          Math.floor((existing.expiresAt - now) / 1000),
        );
        await this.redisService.set(
          `${this.keyPrefix}${approvalId}`,
          JSON.stringify(existing),
          { EX: remainingTtl },
        );
      }
    } catch (err: any) {
      this.logger.warn(`更新 Redis 审批状态失败: ${err.message}`);
    }

    const resolver = this.pendingResolvers.get(approvalId);
    if (resolver) {
      resolver({ decision, reason });
    }

    this.logger.log(
      `高危审批决策完成: approvalId=${approvalId}, 裁决=${decision}`,
    );
    return existing;
  }

  /**
   * 获取审批任务详情
   */
  async getPendingApproval(
    approvalId: string,
  ): Promise<PendingApprovalData | null> {
    try {
      if (this.redisService.isReady()) {
        const raw = await this.redisService.get(
          `${this.keyPrefix}${approvalId}`,
        );
        if (raw) {
          return JSON.parse(raw) as PendingApprovalData;
        }
      }
    } catch (err: any) {
      this.logger.warn(`读取 Redis 审批状态失败: ${err.message}`);
    }

    const existing = this.memoryStore.get(approvalId);
    if (!existing) return null;
    if (
      existing.expiresAt <= Date.now() &&
      !this.pendingResolvers.has(approvalId)
    ) {
      this.memoryStore.delete(approvalId);
      return null;
    }
    return existing;
  }

  /**
   * 标记为超时
   */
  private async markTimeout(approvalId: string): Promise<void> {
    const existing = await this.getPendingApproval(approvalId);
    if (existing && existing.status === 'pending') {
      const now = Date.now();
      existing.status = 'timeout';
      existing.expiresAt =
        now + ApprovalManagerService.POST_DECISION_RETENTION_MS;
      this.memoryStore.set(approvalId, existing);
      this.scheduleMemoryCleanup(
        approvalId,
        ApprovalManagerService.POST_DECISION_RETENTION_MS,
      );
      try {
        if (this.redisService.isReady()) {
          await this.redisService.set(
            `${this.keyPrefix}${approvalId}`,
            JSON.stringify(existing),
            { EX: 60 },
          );
        }
      } catch {
        // 静默容错
      }
    }
  }
}
