import {
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { RedisService } from '../../../common/redis/redis.service';
import type {
  ChatStreamRunSnapshot,
  ChatStreamRunSummary,
  SequencedStreamEvent,
} from '../types/stream-run.types';
import { formatUnknownError } from './provider-circuit-health.service';
import {
  isTerminalRunStatus,
  REDIS_RUNNING_TTL_SEC,
  REDIS_TERMINAL_TTL_SEC,
  SNAPSHOT_FLUSH_INTERVAL_MS,
  toRunSummary,
  type LocalStreamRun,
  type StreamRunSubscription,
} from './stream-run.helper';

/**
 * 后台流式运行的 Redis 索引、节流快照持久化与跨实例 Pub/Sub 协调服务
 */
@Injectable()
export class StreamRunRedisStoreService {
  private readonly logger = new Logger(StreamRunRedisStoreService.name);

  constructor(
    @Optional()
    private readonly redisService?: RedisService,
  ) {}

  private runStateKey(runId: string): string {
    return `chat:run:state:${runId}`;
  }

  private sessionRunKey(sessionId: string): string {
    return `chat:run:session:${sessionId}`;
  }

  private userRunsKey(userId: string): string {
    return `chat:runs:user:${userId}`;
  }

  private runEventsChannel(runId: string): string {
    return `chat:run:events:${runId}`;
  }

  private runCancelChannel(runId: string): string {
    return `chat:run:cancel:${runId}`;
  }

  /** 检查 Redis 中是否存在指定会话的未完成远端运行 */
  async hasRemoteActiveRunForSession(sessionId: string): Promise<boolean> {
    if (!this.redisService?.isReady()) return false;
    try {
      const remoteRunId = await this.redisService.get(
        this.sessionRunKey(sessionId),
      );
      if (!remoteRunId) return false;
      const rawState = await this.redisService.get(
        this.runStateKey(remoteRunId),
      );
      if (!rawState) return false;
      const parsed = JSON.parse(rawState) as ChatStreamRunSnapshot;
      return !isTerminalRunStatus(parsed.status);
    } catch {
      return false;
    }
  }

  /** 从 Redis 拉取并顺带清理用户的远端活跃运行摘要 */
  async collectRemoteActiveRunsForUser(
    userId: string,
    summaryMap: Map<string, ChatStreamRunSummary>,
  ): Promise<void> {
    if (!this.redisService?.isReady()) return;
    try {
      const runIds = await this.redisService.sMembers(this.userRunsKey(userId));
      for (const runId of runIds) {
        if (summaryMap.has(runId)) continue;
        const raw = await this.redisService.get(this.runStateKey(runId));
        if (!raw) {
          await this.redisService.sRem(this.userRunsKey(userId), runId);
          continue;
        }
        try {
          const snap = JSON.parse(raw) as ChatStreamRunSnapshot;
          if (snap.userId === userId && !isTerminalRunStatus(snap.status)) {
            summaryMap.set(snap.runId, toRunSummary(snap));
          } else if (isTerminalRunStatus(snap.status)) {
            await this.redisService.sRem(this.userRunsKey(userId), runId);
          }
        } catch {
          await this.redisService.sRem(this.userRunsKey(userId), runId);
        }
      }
    } catch (error) {
      this.logger.warn(
        `读取用户活跃后台运行列表失败，已降级使用内存态: ${formatUnknownError(error)}`,
      );
    }
  }

  /** 广播增量事件到 Redis 通道，并按立即/节流策略刷新运行快照 */
  publishEventAndScheduleFlush(
    run: LocalStreamRun,
    sequenced: SequencedStreamEvent,
    flushSnapshotImmediately: boolean,
  ): void {
    if (!this.redisService?.isReady()) return;
    void this.redisService
      .publish(this.runEventsChannel(run.runId), JSON.stringify(sequenced))
      .catch(() => {});

    if (flushSnapshotImmediately) {
      if (run.flushTimer) {
        clearTimeout(run.flushTimer);
        run.flushTimer = null;
      }
      void this.persistRunSnapshotOnly(run);
    } else if (!run.flushTimer) {
      run.flushTimer = setTimeout(() => {
        run.flushTimer = null;
        void this.persistRunSnapshotOnly(run);
      }, SNAPSHOT_FLUSH_INTERVAL_MS);
    }
  }

  /** 写入/移除 Redis 会话与用户活跃索引及完整快照 */
  async persistRunIndexAndSnapshot(
    run: LocalStreamRun,
    isActive: boolean,
  ): Promise<void> {
    if (!this.redisService?.isReady()) return;
    const ttl = isActive ? REDIS_RUNNING_TTL_SEC : REDIS_TERMINAL_TTL_SEC;
    try {
      await Promise.all([
        this.redisService.set(
          this.runStateKey(run.runId),
          JSON.stringify(run.snapshot),
          { EX: ttl },
        ),
        this.redisService.set(this.sessionRunKey(run.sessionId), run.runId, {
          EX: ttl,
        }),
        isActive
          ? this.redisService.sAdd(this.userRunsKey(run.userId), run.runId)
          : this.redisService.sRem(this.userRunsKey(run.userId), run.runId),
      ]);
      if (isActive) {
        await this.redisService.expire(
          this.userRunsKey(run.userId),
          REDIS_RUNNING_TTL_SEC,
        );
      }
    } catch (err) {
      this.logger.warn(`写入后台流 Redis 索引失败: ${formatUnknownError(err)}`);
    }
  }

  /** 仅刷新运行快照内容（供 300ms 节流周期调用） */
  async persistRunSnapshotOnly(run: LocalStreamRun): Promise<void> {
    if (!this.redisService?.isReady()) return;
    const ttl = isTerminalRunStatus(run.snapshot.status)
      ? REDIS_TERMINAL_TTL_SEC
      : REDIS_RUNNING_TTL_SEC;
    try {
      await this.redisService.set(
        this.runStateKey(run.runId),
        JSON.stringify(run.snapshot),
        { EX: ttl },
      );
    } catch {
      // 忽略瞬时快照写入抖动，下一节流周期自动覆盖
    }
  }

  /** 为本地运行挂接跨进程取消指令订阅 */
  async attachRedisCancelListener(run: LocalStreamRun): Promise<void> {
    if (!this.redisService?.isReady()) return;
    try {
      const subscriber = await this.redisService.createSubscriberClient();
      const channel = this.runCancelChannel(run.runId);
      await subscriber.subscribe(channel, (raw) => {
        if (!isTerminalRunStatus(run.snapshot.status)) {
          run.cancelRequested = true;
          run.cancelReason = raw || '用户主动停止生成，释放预占积分';
          run.abortController.abort();
        }
      });
      run.redisCancelSub = {
        unsubscribe: async () => {
          try {
            await subscriber.unsubscribe(channel);
            await subscriber.quit();
          } catch {
            // 忽略关闭异常
          }
        },
      };
    } catch {
      // 单实例模式下无跨进程取消订阅不影响本地取消
    }
  }

  /** 跨实例订阅指定会话的远端快照与增量 Pub/Sub 事件 */
  async subscribeRemoteSession(
    sessionId: string,
    userId: string,
    options: {
      onEvent: (event: SequencedStreamEvent) => void;
      onEnd: () => void;
    },
  ): Promise<StreamRunSubscription | null> {
    if (!this.redisService?.isReady()) return null;

    const remoteRunId = await this.redisService.get(
      this.sessionRunKey(sessionId),
    );
    if (!remoteRunId) return null;
    const rawState = await this.redisService.get(this.runStateKey(remoteRunId));
    if (!rawState) return null;

    let snapshot: ChatStreamRunSnapshot;
    try {
      snapshot = JSON.parse(rawState) as ChatStreamRunSnapshot;
    } catch {
      return null;
    }

    if (snapshot.userId !== userId) {
      throw new ForbiddenException('无权订阅他人的会话流');
    }

    if (isTerminalRunStatus(snapshot.status)) {
      options.onEvent({
        seq: snapshot.lastSeq,
        runId: snapshot.runId,
        sessionId: snapshot.sessionId,
        payload: {
          type: 'run_snapshot',
          runId: snapshot.runId,
          sessionId: snapshot.sessionId,
          seq: snapshot.lastSeq,
          snapshot,
        },
      });
      options.onEnd();
      return {
        runId: snapshot.runId,
        sessionId: snapshot.sessionId,
        unsubscribe: () => {},
      };
    }

    const subscriber = await this.redisService.createSubscriberClient();
    const channel = this.runEventsChannel(snapshot.runId);
    let closed = false;
    let lastDeliveredSeq = snapshot.lastSeq;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      void subscriber
        .unsubscribe(channel)
        .then(() => subscriber.quit())
        .catch(() => {});
    };

    await subscriber.subscribe(channel, (rawMsg) => {
      if (closed) return;
      try {
        const evt = JSON.parse(rawMsg) as SequencedStreamEvent;
        if (evt.seq <= lastDeliveredSeq) return;
        lastDeliveredSeq = evt.seq;
        options.onEvent(evt);
        const type = evt.payload?.type;
        if (type === 'done' || type === 'cancelled' || type === 'error') {
          cleanup();
          options.onEnd();
        }
      } catch {
        // 忽略非法帧
      }
    });

    // 订阅就绪后再发快照，确保之后不漏发事件
    options.onEvent({
      seq: snapshot.lastSeq,
      runId: snapshot.runId,
      sessionId: snapshot.sessionId,
      payload: {
        type: 'run_snapshot',
        runId: snapshot.runId,
        sessionId: snapshot.sessionId,
        seq: snapshot.lastSeq,
        snapshot,
      },
    });

    return {
      runId: snapshot.runId,
      sessionId: snapshot.sessionId,
      unsubscribe: cleanup,
    };
  }

  /** 通过 Redis Pub/Sub 跨实例请求取消远端活跃流 */
  async cancelRemoteSession(
    sessionId: string,
    userId: string,
    reason: string,
  ): Promise<{ cancelled: boolean; runId?: string }> {
    if (!this.redisService?.isReady()) {
      return { cancelled: false };
    }
    const remoteRunId = await this.redisService.get(
      this.sessionRunKey(sessionId),
    );
    if (!remoteRunId) return { cancelled: false };

    const raw = await this.redisService.get(this.runStateKey(remoteRunId));
    if (!raw) return { cancelled: false };

    const snap = JSON.parse(raw) as ChatStreamRunSnapshot;
    if (snap.userId !== userId) {
      throw new ForbiddenException('无权停止他人的会话流');
    }
    if (!isTerminalRunStatus(snap.status)) {
      await this.redisService.publish(
        this.runCancelChannel(remoteRunId),
        reason,
      );
      return { cancelled: true, runId: remoteRunId };
    }
    return { cancelled: false };
  }
}
