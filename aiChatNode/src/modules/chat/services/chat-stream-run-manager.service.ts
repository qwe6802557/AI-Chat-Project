import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../../../common/redis/redis.service';
import { TraceContextService } from '../../observability/services/trace-context.service';
import { ChatService } from '../chat.service';
import type { CreateChatDto } from '../dto';
import type {
  ChatStreamRunSummary,
  SequencedStreamEvent,
} from '../types/stream-run.types';
import { ActiveStreamRegistry } from './active-stream.registry';
import { formatUnknownError } from './provider-circuit-health.service';
import { StreamRunConsumerService } from './stream-run-consumer.service';
import { StreamRunRedisStoreService } from './stream-run-redis-store.service';
import {
  attachLocalRunSubscriber,
  clearLocalRunTimers,
  createLocalStreamRun,
  DEFAULT_MAX_CONCURRENT_RUNS_PER_USER,
  DEFAULT_RUN_MAX_DURATION_MS,
  formatStreamErrorMessage as formatStreamErrorHelper,
  isTerminalRunStatus,
  LOCAL_TERMINAL_GRACE_MS,
  parsePositiveInt,
  RING_BUFFER_MAX,
  toRunSummary,
  type LocalStreamRun,
  type StreamRunSubscription,
} from './stream-run.helper';

export type { StreamRunSubscription };

/**
 * 后台流式对话运行编排门面服务
 * - 将 LLM / Agent / 工具调用的生命周期与单次 HTTP SSE 连接彻底解耦
 * - 委托 StreamRunRedisStoreService 管理跨实例快照/订阅，委托 StreamRunConsumerService 消费流式分片
 */
@Injectable()
export class ChatStreamRunManagerService implements OnModuleDestroy {
  private readonly logger = new Logger(ChatStreamRunManagerService.name);
  private readonly localRunsById = new Map<string, LocalStreamRun>();
  private readonly localRunIdBySession = new Map<string, string>();
  private readonly maxConcurrentRunsPerUser: number;
  private readonly runMaxDurationMs: number;
  private readonly redisStore: StreamRunRedisStoreService;
  private readonly streamConsumer: StreamRunConsumerService;

  constructor(
    private readonly chatService: ChatService,
    private readonly activeStreamRegistry: ActiveStreamRegistry,
    @Optional()
    private readonly redisService?: RedisService,
    @Optional()
    private readonly configService?: ConfigService,
    @Optional()
    private readonly traceContext?: TraceContextService,
    @Optional()
    redisStore?: StreamRunRedisStoreService,
    @Optional()
    streamConsumer?: StreamRunConsumerService,
  ) {
    this.maxConcurrentRunsPerUser = parsePositiveInt(
      this.configService?.get<string>('CHAT_MAX_CONCURRENT_RUNS_PER_USER'),
      DEFAULT_MAX_CONCURRENT_RUNS_PER_USER,
    );
    this.runMaxDurationMs = parsePositiveInt(
      this.configService?.get<string>('CHAT_BACKGROUND_RUN_TIMEOUT_MS'),
      DEFAULT_RUN_MAX_DURATION_MS,
    );
    this.redisStore =
      redisStore ?? new StreamRunRedisStoreService(this.redisService);
    this.streamConsumer =
      streamConsumer ??
      new StreamRunConsumerService(this.chatService, this.traceContext);
  }

  private async hasActiveRunForSession(sessionId: string): Promise<boolean> {
    const localId = this.localRunIdBySession.get(sessionId);
    if (localId) {
      const local = this.localRunsById.get(localId);
      if (local && !isTerminalRunStatus(local.snapshot.status)) {
        return true;
      }
    }
    return this.redisStore.hasRemoteActiveRunForSession(sessionId);
  }

  /** 统计并清理指定用户的活跃后台运行列表 */
  async listActiveRunsForUser(userId: string): Promise<ChatStreamRunSummary[]> {
    const summaryMap = new Map<string, ChatStreamRunSummary>();
    for (const run of this.localRunsById.values()) {
      if (run.userId === userId && !isTerminalRunStatus(run.snapshot.status)) {
        summaryMap.set(run.runId, toRunSummary(run.snapshot));
      }
    }
    await this.redisStore.collectRemoteActiveRunsForUser(userId, summaryMap);
    return Array.from(summaryMap.values()).sort(
      (a, b) => b.startedAt - a.startedAt,
    );
  }

  /** 启动独立于 HTTP 连接的后台流式运行任务，并等待预检与流上下文就绪 */
  async startRun(
    createChatDto: CreateChatDto,
    currentUserId: string,
  ): Promise<{ runId: string; sessionId: string }> {
    const requestedSessionId = createChatDto.sessionId?.trim();
    if (
      requestedSessionId &&
      (await this.hasActiveRunForSession(requestedSessionId))
    ) {
      throw new ConflictException(
        '该会话正在生成中，请等待完成、发送即时干预或先停止当前任务',
      );
    }

    const activeUserRuns = await this.listActiveRunsForUser(currentUserId);
    if (activeUserRuns.length >= this.maxConcurrentRunsPerUser) {
      throw new HttpException(
        {
          code: 1,
          message: `当前同时运行的后台对话任务已达上限（${this.maxConcurrentRunsPerUser} 个），请等待部分任务完成或手动停止`,
          data: null,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const runAbortController = new AbortController();
    let resolveReady!: (val: { runId: string; sessionId: string }) => void;
    let rejectReady!: (err: unknown) => void;
    const readyPromise = new Promise<{ runId: string; sessionId: string }>(
      (resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
      },
    );

    const runPipeline = async (activeTraceId: string | null) => {
      let streamContext: Awaited<ReturnType<ChatService['createStream']>>;
      try {
        streamContext = await this.chatService.createStream(createChatDto, {
          abortSignal: runAbortController.signal,
        });
      } catch (initError) {
        rejectReady(initError);
        return;
      }

      const {
        sessionId,
        userId,
        userMessage,
        modelId,
        clientRequestId: runId,
        attachmentIds,
      } = streamContext;

      if (await this.hasActiveRunForSession(sessionId)) {
        await this.chatService.releaseReservedChatChargeSafely({
          userId,
          clientRequestId: runId,
          sessionId,
          failureReason: '检测到同会话并发流冲突，释放预占积分',
        });
        rejectReady(
          new ConflictException('该会话正在生成中，请等待完成或先停止当前任务'),
        );
        return;
      }

      const run = createLocalStreamRun({
        runId,
        sessionId,
        userId,
        userMessage,
        modelId,
        traceId: activeTraceId || null,
        abortController: runAbortController,
      });

      this.localRunsById.set(runId, run);
      this.localRunIdBySession.set(sessionId, runId);
      this.activeStreamRegistry.register({
        sessionId,
        userId,
        abortController: runAbortController,
        steerQueue: [],
      });

      run.timeoutHandle = setTimeout(() => {
        if (!isTerminalRunStatus(run.snapshot.status)) {
          this.logger.warn(
            `后台流任务超时 (${this.runMaxDurationMs}ms)，自动安全中止: runId=${run.runId}, sessionId=${run.sessionId}`,
          );
          run.cancelRequested = true;
          run.cancelReason = '后台任务执行超时，已自动中断并返还预占积分';
          run.abortController.abort();
        }
      }, this.runMaxDurationMs);

      await this.redisStore.persistRunIndexAndSnapshot(run, true);
      void this.redisStore.attachRedisCancelListener(run);
      resolveReady({ runId, sessionId });

      await this.streamConsumer.consumeRunStream(
        run,
        streamContext,
        activeTraceId,
        attachmentIds,
        {
          emitEvent: (target, payload, flush) =>
            this.emitEvent(target, payload, flush),
          finalizeRunLifecycle: (target) => this.finalizeRunLifecycle(target),
        },
      );
    };

    const backgroundPromise = this.traceContext
      ? this.traceContext.runWithTrace(
          {
            userId: currentUserId,
            source: createChatDto.workflowId ? 'workflow_chat' : 'web_chat',
            workflowId: createChatDto.workflowId || null,
            roleId: createChatDto.roleId || null,
            sessionId: createChatDto.sessionId || null,
            title: createChatDto.message?.slice(0, 80) || 'Web 对话',
          },
          async (traceId) => runPipeline(traceId),
        )
      : runPipeline(null);

    backgroundPromise.catch((err: unknown) => {
      this.logger.error(`后台流任务顶层未捕获异常: ${formatUnknownError(err)}`);
    });

    return readyPromise;
  }

  private emitEvent(
    run: LocalStreamRun,
    payload: Record<string, unknown>,
    flushSnapshotImmediately: boolean,
  ): void {
    const seq = ++run.snapshot.lastSeq;
    run.snapshot.updatedAt = Date.now();
    const sequenced: SequencedStreamEvent = {
      seq,
      runId: run.runId,
      sessionId: run.sessionId,
      payload: { ...payload, seq, runId: run.runId },
    };

    run.ringBuffer.push(sequenced);
    if (run.ringBuffer.length > RING_BUFFER_MAX) {
      run.ringBuffer.shift();
    }

    for (const sub of Array.from(run.subscribers)) {
      try {
        sub.onEvent(sequenced);
      } catch (err) {
        this.logger.warn(`SSE 订阅者写入回调异常: ${formatUnknownError(err)}`);
      }
    }

    this.redisStore.publishEventAndScheduleFlush(
      run,
      sequenced,
      flushSnapshotImmediately,
    );
  }

  private async finalizeRunLifecycle(run: LocalStreamRun): Promise<void> {
    if (run.timeoutHandle) {
      clearTimeout(run.timeoutHandle);
      run.timeoutHandle = null;
    }
    if (run.flushTimer) {
      clearTimeout(run.flushTimer);
      run.flushTimer = null;
    }

    const registered = this.activeStreamRegistry.get(run.sessionId);
    if (registered?.abortController === run.abortController) {
      this.activeStreamRegistry.unregister(run.sessionId);
    }

    await this.redisStore.persistRunIndexAndSnapshot(run, false);
    if (run.redisCancelSub) {
      await run.redisCancelSub.unsubscribe();
      run.redisCancelSub = undefined;
    }

    for (const sub of Array.from(run.subscribers)) {
      try {
        sub.onEnd();
      } catch {
        // 忽略订阅者关闭异常
      }
    }
    run.subscribers.clear();
    run.resolveDone();

    run.cleanupTimer = setTimeout(() => {
      this.localRunsById.delete(run.runId);
      if (this.localRunIdBySession.get(run.sessionId) === run.runId) {
        this.localRunIdBySession.delete(run.sessionId);
      }
    }, LOCAL_TERMINAL_GRACE_MS);
  }

  /** 订阅指定 runId（首次直连或增量回放） */
  subscribeToLocalRun(
    runId: string,
    options: {
      replayFromSnapshot: boolean;
      afterSeq?: number;
      onEvent: (event: SequencedStreamEvent) => void;
      onEnd: () => void;
    },
  ): StreamRunSubscription | null {
    const run = this.localRunsById.get(runId);
    return run ? attachLocalRunSubscriber(run, options) : null;
  }

  /** 按 sessionId 订阅活跃（或宽限期内刚结束）的后台流 */
  async subscribeBySession(
    sessionId: string,
    userId: string,
    options: {
      afterSeq?: number;
      onEvent: (event: SequencedStreamEvent) => void;
      onEnd: () => void;
    },
  ): Promise<StreamRunSubscription | null> {
    const localRunId = this.localRunIdBySession.get(sessionId);
    if (localRunId) {
      const localRun = this.localRunsById.get(localRunId);
      if (localRun) {
        if (localRun.userId !== userId) {
          throw new ForbiddenException('无权订阅他人的会话流');
        }
        return this.subscribeToLocalRun(localRunId, {
          replayFromSnapshot: true,
          afterSeq: options.afterSeq,
          onEvent: options.onEvent,
          onEnd: options.onEnd,
        });
      }
    }
    return this.redisStore.subscribeRemoteSession(sessionId, userId, options);
  }

  /** 显式取消指定会话正在运行的后台流（支持跨实例取消） */
  async cancelBySession(
    sessionId: string,
    userId: string,
    reason = '用户主动停止生成，释放预占积分',
  ): Promise<{ cancelled: boolean; runId?: string }> {
    const localRunId = this.localRunIdBySession.get(sessionId);
    if (localRunId) {
      const localRun = this.localRunsById.get(localRunId);
      if (localRun) {
        if (localRun.userId !== userId) {
          throw new ForbiddenException('无权停止他人的会话流');
        }
        if (isTerminalRunStatus(localRun.snapshot.status)) {
          return { cancelled: false, runId: localRun.runId };
        }
        localRun.cancelRequested = true;
        localRun.cancelReason = reason;
        localRun.abortController.abort();
        return { cancelled: true, runId: localRun.runId };
      }
    }
    return this.redisStore.cancelRemoteSession(sessionId, userId, reason);
  }

  /** 进程优雅退出时中止本进程所有活跃后台流并清理定时器 */
  async onModuleDestroy(): Promise<void> {
    const activeRuns = Array.from(this.localRunsById.values()).filter(
      (run) => !isTerminalRunStatus(run.snapshot.status),
    );
    if (activeRuns.length === 0) {
      for (const run of this.localRunsById.values()) {
        if (run.cleanupTimer) clearTimeout(run.cleanupTimer);
      }
      return;
    }

    this.logger.warn(
      `服务正在优雅退出，安全中止 ${activeRuns.length} 个活跃后台对话任务...`,
    );
    for (const run of activeRuns) {
      run.cancelRequested = true;
      run.cancelReason = '服务正在升级重启，任务已安全中断并返还预占积分';
      run.abortController.abort();
    }

    await Promise.race([
      Promise.allSettled(activeRuns.map((r) => r.donePromise)),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);

    for (const run of this.localRunsById.values()) {
      clearLocalRunTimers(run);
    }
  }

  formatStreamErrorMessage(error: unknown): string {
    return formatStreamErrorHelper(error);
  }
}
