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
  CompletionUsageStats,
  StreamingToolCallEvent,
} from '../types/completion.types';
import type {
  ChatStreamRunSnapshot,
  ChatStreamRunStatus,
  ChatStreamRunSummary,
  SequencedStreamEvent,
} from '../types/stream-run.types';
import { ActiveStreamRegistry } from './active-stream.registry';
import type { SwarmTimelineEvent } from './swarm-orchestrator.service';

interface LocalSubscriber {
  onEvent: (event: SequencedStreamEvent) => void;
  onEnd: () => void;
}

interface LocalStreamRun {
  runId: string;
  sessionId: string;
  userId: string;
  abortController: AbortController;
  cancelRequested: boolean;
  cancelReason?: string;
  snapshot: ChatStreamRunSnapshot;
  ringBuffer: SequencedStreamEvent[];
  subscribers: Set<LocalSubscriber>;
  timeoutHandle: ReturnType<typeof setTimeout> | null;
  flushTimer: ReturnType<typeof setTimeout> | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  redisCancelSub?: { unsubscribe: () => Promise<void> };
  donePromise: Promise<void>;
  resolveDone: () => void;
}

export interface StreamRunSubscription {
  runId: string;
  sessionId: string;
  unsubscribe: () => void;
}

const DEFAULT_MAX_CONCURRENT_RUNS_PER_USER = 3;
const DEFAULT_RUN_MAX_DURATION_MS = 15 * 60 * 1000;
const RING_BUFFER_MAX = 500;
const REDIS_RUNNING_TTL_SEC = 16 * 60;
const REDIS_TERMINAL_TTL_SEC = 180;
const LOCAL_TERMINAL_GRACE_MS = 60 * 1000;
const SNAPSHOT_FLUSH_INTERVAL_MS = 300;

const TERMINAL_STATUSES = new Set<ChatStreamRunStatus>([
  'completed',
  'cancelled',
  'error',
]);

/**
 * 后台流式对话运行编排器
 * - 将 LLM / Agent / 工具调用的生命周期与单次 HTTP SSE 连接彻底解耦
 * - 维护内存热快照 + 500 条环形增量缓冲 + Redis 节流快照与 Pub/Sub 通道
 * - 支持切换会话、F5 刷新断线重连回放与显式取消退费
 */
@Injectable()
export class ChatStreamRunManagerService implements OnModuleDestroy {
  private readonly logger = new Logger(ChatStreamRunManagerService.name);
  private readonly localRunsById = new Map<string, LocalStreamRun>();
  private readonly localRunIdBySession = new Map<string, string>();
  private readonly maxConcurrentRunsPerUser: number;
  private readonly runMaxDurationMs: number;

  constructor(
    private readonly chatService: ChatService,
    private readonly activeStreamRegistry: ActiveStreamRegistry,
    @Optional()
    private readonly redisService?: RedisService,
    @Optional()
    private readonly configService?: ConfigService,
    @Optional()
    private readonly traceContext?: TraceContextService,
  ) {
    this.maxConcurrentRunsPerUser = this.parsePositiveInt(
      this.configService?.get<string>('CHAT_MAX_CONCURRENT_RUNS_PER_USER'),
      DEFAULT_MAX_CONCURRENT_RUNS_PER_USER,
    );
    this.runMaxDurationMs = this.parsePositiveInt(
      this.configService?.get<string>('CHAT_BACKGROUND_RUN_TIMEOUT_MS'),
      DEFAULT_RUN_MAX_DURATION_MS,
    );
  }

  private parsePositiveInt(raw: string | undefined, fallback: number): number {
    if (!raw) return fallback;
    const parsed = Number.parseInt(raw, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  }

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

  private isTerminal(status: ChatStreamRunStatus): boolean {
    return TERMINAL_STATUSES.has(status);
  }

  private cloneSnapshot(
    snapshot: ChatStreamRunSnapshot,
  ): ChatStreamRunSnapshot {
    return {
      ...snapshot,
      reasoning: snapshot.reasoning ? { ...snapshot.reasoning } : null,
      toolCalls: snapshot.toolCalls.map((t) => ({ ...t })),
      agentTimeline: snapshot.agentTimeline.map((e) => ({ ...e })),
      sources: snapshot.sources.map((s) => ({ ...s })),
      steers: snapshot.steers.map((s) => ({ ...s })),
      memoryRecall: snapshot.memoryRecall
        ? {
            ...snapshot.memoryRecall,
            items: snapshot.memoryRecall.items.map((item) => ({ ...item })),
          }
        : null,
      failover: snapshot.failover ? { ...snapshot.failover } : null,
      usage: snapshot.usage ? { ...snapshot.usage } : undefined,
      charge: snapshot.charge ? { ...snapshot.charge } : undefined,
      creditsSnapshot: snapshot.creditsSnapshot
        ? { ...snapshot.creditsSnapshot }
        : undefined,
    };
  }

  /**
   * 判断是否存在针对同一会话的未完成后台运行
   */
  private async hasActiveRunForSession(sessionId: string): Promise<boolean> {
    const localId = this.localRunIdBySession.get(sessionId);
    if (localId) {
      const local = this.localRunsById.get(localId);
      if (local && !this.isTerminal(local.snapshot.status)) {
        return true;
      }
    }

    if (this.redisService?.isReady()) {
      try {
        const remoteRunId = await this.redisService.get(
          this.sessionRunKey(sessionId),
        );
        if (remoteRunId) {
          const rawState = await this.redisService.get(
            this.runStateKey(remoteRunId),
          );
          if (rawState) {
            const parsed = JSON.parse(rawState) as ChatStreamRunSnapshot;
            if (!this.isTerminal(parsed.status)) {
              return true;
            }
          }
        }
      } catch {
        // Redis 异常时回退内存态判断
      }
    }

    return false;
  }

  /**
   * 统计并清理指定用户的活跃后台运行列表
   */
  async listActiveRunsForUser(userId: string): Promise<ChatStreamRunSummary[]> {
    const summaryMap = new Map<string, ChatStreamRunSummary>();

    for (const run of this.localRunsById.values()) {
      if (run.userId === userId && !this.isTerminal(run.snapshot.status)) {
        summaryMap.set(run.runId, this.toSummary(run.snapshot));
      }
    }

    if (this.redisService?.isReady()) {
      try {
        const runIds = await this.redisService.sMembers(
          this.userRunsKey(userId),
        );
        for (const runId of runIds) {
          if (summaryMap.has(runId)) continue;
          const raw = await this.redisService.get(this.runStateKey(runId));
          if (!raw) {
            await this.redisService.sRem(this.userRunsKey(userId), runId);
            continue;
          }
          try {
            const snap = JSON.parse(raw) as ChatStreamRunSnapshot;
            if (snap.userId === userId && !this.isTerminal(snap.status)) {
              summaryMap.set(snap.runId, this.toSummary(snap));
            } else if (this.isTerminal(snap.status)) {
              await this.redisService.sRem(this.userRunsKey(userId), runId);
            }
          } catch {
            await this.redisService.sRem(this.userRunsKey(userId), runId);
          }
        }
      } catch (error) {
        this.logger.warn(
          `读取用户活跃后台运行列表失败，已降级使用内存态: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    return Array.from(summaryMap.values()).sort(
      (a, b) => b.startedAt - a.startedAt,
    );
  }

  private toSummary(snapshot: ChatStreamRunSnapshot): ChatStreamRunSummary {
    return {
      runId: snapshot.runId,
      sessionId: snapshot.sessionId,
      status: snapshot.status,
      model: snapshot.model,
      startedAt: snapshot.startedAt,
      updatedAt: snapshot.updatedAt,
      lastSeq: snapshot.lastSeq,
      hasPendingApproval:
        snapshot.status === 'awaiting_approval' ||
        snapshot.toolCalls.some((t) => t.status === 'pending_approval'),
    };
  }

  /**
   * 启动独立于 HTTP 连接的后台流式运行任务，并等待预检与流上下文就绪
   */
  async startRun(
    createChatDto: CreateChatDto,
    currentUserId: string,
  ): Promise<{ runId: string; sessionId: string }> {
    const requestedSessionId = createChatDto.sessionId?.trim();
    if (requestedSessionId) {
      const busy = await this.hasActiveRunForSession(requestedSessionId);
      if (busy) {
        throw new ConflictException(
          '该会话正在生成中，请等待完成、发送即时干预或先停止当前任务',
        );
      }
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
      let run: LocalStreamRun | null = null;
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
        clientRequestId,
        attachmentIds,
      } = streamContext;
      const runId = clientRequestId;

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

      const now = Date.now();
      let resolveDone!: () => void;
      const donePromise = new Promise<void>((resolve) => {
        resolveDone = resolve;
      });

      const snapshot: ChatStreamRunSnapshot = {
        runId,
        sessionId,
        userId,
        userMessage,
        model: modelId,
        status: 'running',
        startedAt: now,
        updatedAt: now,
        lastSeq: 0,
        traceId: activeTraceId || null,
        content: '',
        reasoning: null,
        toolCalls: [],
        agentTimeline: [],
        sources: [],
        memoryRecall: null,
        steers: [],
        failover: null,
      };

      run = {
        runId,
        sessionId,
        userId,
        abortController: runAbortController,
        cancelRequested: false,
        snapshot,
        ringBuffer: [],
        subscribers: new Set(),
        timeoutHandle: null,
        flushTimer: null,
        cleanupTimer: null,
        donePromise,
        resolveDone,
      };

      this.localRunsById.set(runId, run);
      this.localRunIdBySession.set(sessionId, runId);

      // 在运行管理器层面统一注册活跃流句柄，确保普通对话与 Agent 对话均可即时取消/干预
      this.activeStreamRegistry.register({
        sessionId,
        userId,
        abortController: runAbortController,
        steerQueue: [],
      });

      run.timeoutHandle = setTimeout(() => {
        if (run && !this.isTerminal(run.snapshot.status)) {
          this.logger.warn(
            `后台流任务超时 (${this.runMaxDurationMs}ms)，自动安全中止: runId=${run.runId}, sessionId=${run.sessionId}`,
          );
          run.cancelRequested = true;
          run.cancelReason = '后台任务执行超时，已自动中断并返还预占积分';
          run.abortController.abort();
        }
      }, this.runMaxDurationMs);

      await this.persistRunIndexAndSnapshot(run, true);
      void this.attachRedisCancelListener(run);

      // 通知调用方初始化成功，可立即开始挂接 SSE 订阅
      resolveReady({ runId, sessionId });

      // 开始后台消费流直到终态
      await this.consumeRunStream(
        run,
        streamContext,
        activeTraceId,
        attachmentIds,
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

    backgroundPromise.catch((err) => {
      this.logger.error(
        `后台流任务顶层未捕获异常: ${err instanceof Error ? err.message : String(err)}`,
      );
    });

    return readyPromise;
  }

  /**
   * 后台流式消费主循环（与任意 HTTP 响应生命周期完全解耦）
   */
  private async consumeRunStream(
    run: LocalStreamRun,
    streamContext: Awaited<ReturnType<ChatService['createStream']>>,
    activeTraceId: string | null,
    attachmentIds: string[],
  ): Promise<void> {
    const { sessionId, userId, userMessage } = streamContext;
    let modelId = streamContext.modelId;
    let chargeFinalized = false;
    let finalFinishReason: string | null = null;
    let finalUsage: CompletionUsageStats | undefined;
    let reasoningBuffer = '';

    try {
      if (activeTraceId) {
        this.emitEvent(
          run,
          {
            type: 'trace_started',
            sessionId,
            traceId: activeTraceId,
          },
          true,
        );
      }

      if (streamContext.searchResult) {
        run.snapshot.searchStatus = 'searching';
        run.snapshot.searchQuery = streamContext.searchResult.query;
        this.emitEvent(
          run,
          {
            type: 'search_start',
            sessionId,
            query: streamContext.searchResult.query,
          },
          true,
        );

        if (streamContext.searchResult.sources.length > 0) {
          run.snapshot.searchStatus = 'done';
          run.snapshot.sources = [...streamContext.searchResult.sources];
          this.emitEvent(
            run,
            {
              type: 'search_sources',
              sessionId,
              sources: streamContext.searchResult.sources,
            },
            true,
          );
        }
      }

      for await (const chunk of streamContext.stream) {
        if (run.cancelRequested || run.abortController.signal.aborted) {
          break;
        }

        if (chunk.finish_reason) {
          finalFinishReason = chunk.finish_reason;
        }
        if (chunk.usage) {
          finalUsage = chunk.usage;
          run.snapshot.usage = chunk.usage;
        }

        switch (chunk.type) {
          case 'failover_notice': {
            run.snapshot.failover =
              (chunk.failover as unknown as Record<string, unknown>) || null;
            if (chunk.failover?.activeModelId) {
              modelId = chunk.failover.activeModelId;
              run.snapshot.model = modelId;
            }
            this.emitEvent(
              run,
              {
                type: 'failover_notice',
                sessionId,
                failover: chunk.failover,
              },
              true,
            );
            break;
          }
          case 'tool_call_start':
          case 'tool_call_result':
          case 'tool_approval_required': {
            const toolCall = chunk.toolCall;
            if (toolCall) {
              this.upsertToolCall(run.snapshot.toolCalls, toolCall);
              if (chunk.type === 'tool_approval_required') {
                run.snapshot.status = 'awaiting_approval';
              } else if (
                run.snapshot.status === 'awaiting_approval' &&
                !run.snapshot.toolCalls.some(
                  (t) => t.status === 'pending_approval',
                )
              ) {
                run.snapshot.status = 'running';
              }
              this.emitEvent(
                run,
                {
                  type: chunk.type,
                  sessionId,
                  toolCall,
                },
                true,
              );
            }
            break;
          }
          case 'agent_timeline_event': {
            const timelineEvt = chunk.timelineEvent as
              | SwarmTimelineEvent
              | undefined;
            if (timelineEvt?.id) {
              const idx = run.snapshot.agentTimeline.findIndex(
                (t) => t.id === timelineEvt.id,
              );
              if (idx >= 0) {
                run.snapshot.agentTimeline[idx] = timelineEvt;
              } else {
                run.snapshot.agentTimeline.push(timelineEvt);
              }
              this.emitEvent(
                run,
                {
                  type: 'agent_timeline_event',
                  sessionId,
                  timelineEvent: timelineEvt,
                },
                true,
              );
            }
            break;
          }
          case 'steer_applied': {
            if (chunk.steer) {
              run.snapshot.steers.push(chunk.steer);
              this.emitEvent(
                run,
                {
                  type: 'steer_applied',
                  sessionId,
                  steer: chunk.steer,
                },
                true,
              );
            }
            break;
          }
          case 'memory_recalled': {
            if (chunk.memoryRecall) {
              run.snapshot.memoryRecall = chunk.memoryRecall;
              this.emitEvent(
                run,
                {
                  type: 'memory_recalled',
                  sessionId,
                  memoryRecall: chunk.memoryRecall,
                },
                true,
              );
            }
            break;
          }
          case 'reasoning_start': {
            run.snapshot.reasoning = {
              mode: chunk.reasoning?.mode || 'raw',
              source: chunk.reasoning?.source || 'extracted_tag',
              title: chunk.reasoning?.title,
              content: '',
              status: 'streaming',
            };
            this.emitEvent(
              run,
              {
                type: 'reasoning_start',
                sessionId,
                reasoning: {
                  mode: run.snapshot.reasoning.mode,
                  source: run.snapshot.reasoning.source,
                  title: run.snapshot.reasoning.title,
                },
              },
              true,
            );
            break;
          }
          case 'reasoning_delta': {
            const delta =
              chunk.delta?.content || chunk.reasoning?.content || '';
            if (delta) {
              reasoningBuffer += delta;
              if (!run.snapshot.reasoning) {
                run.snapshot.reasoning = {
                  mode: chunk.reasoning?.mode || 'raw',
                  source: chunk.reasoning?.source || 'provider_block',
                  title: chunk.reasoning?.title,
                  content: reasoningBuffer,
                  status: 'streaming',
                };
              } else {
                run.snapshot.reasoning.content = reasoningBuffer;
              }
              this.emitEvent(
                run,
                {
                  type: 'reasoning_delta',
                  sessionId,
                  delta,
                },
                false,
              );
            }
            break;
          }
          case 'reasoning_done': {
            if (run.snapshot.reasoning) {
              run.snapshot.reasoning.content = reasoningBuffer;
              run.snapshot.reasoning.status = 'done';
            }
            this.emitEvent(
              run,
              {
                type: 'reasoning_done',
                sessionId,
              },
              true,
            );
            break;
          }
          case 'answer_delta':
          default: {
            const delta = chunk.delta?.content || '';
            if (delta) {
              run.snapshot.content += delta;
              this.emitEvent(
                run,
                {
                  type: 'answer_delta',
                  delta,
                  finish_reason: chunk.finish_reason,
                  sessionId,
                  usage: chunk.usage,
                },
                false,
              );
            }
            break;
          }
        }
      }

      // 1. 显式取消（或超时 / 进程退出）路径
      if (run.cancelRequested || run.abortController.signal.aborted) {
        const reason = run.cancelReason || '用户主动停止生成，释放预占积分';
        await this.chatService.releaseReservedChatChargeSafely({
          userId,
          clientRequestId: run.runId,
          sessionId,
          failureReason: reason,
        });
        chargeFinalized = true;

        run.snapshot.status = 'cancelled';
        if (run.snapshot.reasoning?.status === 'streaming') {
          run.snapshot.reasoning.status = 'stopped';
        }
        run.snapshot.durationMs = Date.now() - run.snapshot.startedAt;
        this.emitEvent(
          run,
          {
            type: 'cancelled',
            sessionId,
            runId: run.runId,
            reason,
          },
          true,
        );
        await this.finalizeRunLifecycle(run);
        return;
      }

      const durationMs = Date.now() - run.snapshot.startedAt;
      run.snapshot.durationMs = durationMs;

      // 2. 空正文保护（防止思考耗尽 max_tokens 或工具收口异常静默落库扣费）
      if (!run.snapshot.content.trim()) {
        const emptyReason = this.resolveEmptyStreamReason({
          finishReason: finalFinishReason,
          hasReasoning: reasoningBuffer.trim().length > 0,
          hasToolExecutions: Boolean(streamContext.toolExecutions?.length),
        });

        await this.chatService.releaseReservedChatChargeSafely({
          userId,
          clientRequestId: run.runId,
          sessionId,
          failureReason: emptyReason,
        });
        chargeFinalized = true;
        this.traceContext?.markCurrentTraceOutcome('failed', emptyReason);

        run.snapshot.status = 'error';
        run.snapshot.error = emptyReason;
        this.emitEvent(
          run,
          {
            type: 'error',
            sessionId,
            traceId: activeTraceId || null,
            error: emptyReason,
          },
          true,
        );
        await this.finalizeRunLifecycle(run);
        return;
      }

      // 3. 正常完成：持久化 PostgreSQL 并实扣积分
      const persistedReasoning = run.snapshot.reasoning
        ? {
            mode: run.snapshot.reasoning.mode,
            source: run.snapshot.reasoning.source,
            title: run.snapshot.reasoning.title,
            content: run.snapshot.reasoning.content,
          }
        : null;
      if (run.snapshot.reasoning) {
        run.snapshot.reasoning.status = 'done';
      }

      const collectedTimeline = run.snapshot.agentTimeline;
      const finalizeResult =
        activeTraceId || collectedTimeline.length > 0
          ? await this.chatService.saveStreamMessage(
              userId,
              sessionId,
              run.runId,
              userMessage,
              run.snapshot.content,
              persistedReasoning,
              modelId,
              finalUsage,
              attachmentIds,
              durationMs,
              streamContext.searchResult?.sources || null,
              streamContext.toolExecutions || null,
              activeTraceId,
              collectedTimeline.length > 0 ? collectedTimeline : null,
            )
          : await this.chatService.saveStreamMessage(
              userId,
              sessionId,
              run.runId,
              userMessage,
              run.snapshot.content,
              persistedReasoning,
              modelId,
              finalUsage,
              attachmentIds,
              durationMs,
              streamContext.searchResult?.sources || null,
              streamContext.toolExecutions || null,
            );
      chargeFinalized = true;

      run.snapshot.status = 'completed';
      run.snapshot.charge = finalizeResult.charge;
      run.snapshot.creditsSnapshot = finalizeResult.creditsSnapshot;

      this.emitEvent(
        run,
        {
          type: 'done',
          delta: '',
          finish_reason: finalFinishReason || 'stop',
          sessionId,
          traceId: activeTraceId || null,
          message: run.snapshot.content,
          reasoning: persistedReasoning,
          model: modelId,
          failover: run.snapshot.failover || null,
          usage: finalUsage,
          durationMs,
          charge: finalizeResult.charge,
          creditsSnapshot: finalizeResult.creditsSnapshot,
          sources: streamContext.searchResult?.sources || null,
          toolCalls: streamContext.toolExecutions || null,
          agentTimeline:
            collectedTimeline.length > 0 ? collectedTimeline : null,
        },
        true,
      );

      await this.finalizeRunLifecycle(run);
    } catch (error: unknown) {
      if (run.cancelRequested || run.abortController.signal.aborted) {
        if (!chargeFinalized) {
          await this.chatService.releaseReservedChatChargeSafely({
            userId,
            clientRequestId: run.runId,
            sessionId,
            failureReason: run.cancelReason || '用户主动停止生成，释放预占积分',
          });
          chargeFinalized = true;
        }
        run.snapshot.status = 'cancelled';
        if (run.snapshot.reasoning?.status === 'streaming') {
          run.snapshot.reasoning.status = 'stopped';
        }
        this.emitEvent(
          run,
          {
            type: 'cancelled',
            sessionId,
            runId: run.runId,
            reason: run.cancelReason || '已停止生成',
          },
          true,
        );
        await this.finalizeRunLifecycle(run);
        return;
      }

      if (!chargeFinalized) {
        await this.chatService.releaseReservedChatChargeSafely({
          userId,
          clientRequestId: run.runId,
          sessionId,
          failureReason:
            error instanceof Error
              ? error.message
              : '流式请求失败，释放预占积分',
        });
      }

      const formattedError = this.formatStreamErrorMessage(error);
      run.snapshot.status = 'error';
      run.snapshot.error = formattedError;
      this.emitEvent(
        run,
        {
          type: 'error',
          sessionId,
          traceId: activeTraceId || null,
          error: formattedError,
        },
        true,
      );
      await this.finalizeRunLifecycle(run);
    }
  }

  private upsertToolCall(
    list: StreamingToolCallEvent[],
    toolCall: StreamingToolCallEvent,
  ): void {
    const idx = list.findIndex(
      (t) =>
        t.id === toolCall.id ||
        (t.name === toolCall.name && t.status === 'calling'),
    );
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...toolCall };
    } else {
      list.push({ ...toolCall });
    }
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
      payload: {
        ...payload,
        seq,
        runId: run.runId,
      },
    };

    run.ringBuffer.push(sequenced);
    if (run.ringBuffer.length > RING_BUFFER_MAX) {
      run.ringBuffer.shift();
    }

    for (const sub of Array.from(run.subscribers)) {
      try {
        sub.onEvent(sequenced);
      } catch (err) {
        this.logger.warn(
          `SSE 订阅者写入回调异常: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (this.redisService?.isReady()) {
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
  }

  private async persistRunIndexAndSnapshot(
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
      this.logger.warn(
        `写入后台流 Redis 索引失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async persistRunSnapshotOnly(run: LocalStreamRun): Promise<void> {
    if (!this.redisService?.isReady()) return;
    const ttl = this.isTerminal(run.snapshot.status)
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

  private async attachRedisCancelListener(run: LocalStreamRun): Promise<void> {
    if (!this.redisService?.isReady()) return;
    try {
      const subscriber = await this.redisService.createSubscriberClient();
      const channel = this.runCancelChannel(run.runId);
      await subscriber.subscribe(channel, (raw) => {
        if (!this.isTerminal(run.snapshot.status)) {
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

  private async finalizeRunLifecycle(run: LocalStreamRun): Promise<void> {
    if (run.timeoutHandle) {
      clearTimeout(run.timeoutHandle);
      run.timeoutHandle = null;
    }
    if (run.flushTimer) {
      clearTimeout(run.flushTimer);
      run.flushTimer = null;
    }

    // 仅当活跃注册表指向本 run 的 abortController 时注销，防止误删新会话句柄
    const registered = this.activeStreamRegistry.get(run.sessionId);
    if (registered?.abortController === run.abortController) {
      this.activeStreamRegistry.unregister(run.sessionId);
    }

    await this.persistRunIndexAndSnapshot(run, false);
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

    // 保留 60 秒本地终态快照以便刚刷新页面的客户端收尾，到期回收内存
    run.cleanupTimer = setTimeout(() => {
      this.localRunsById.delete(run.runId);
      if (this.localRunIdBySession.get(run.sessionId) === run.runId) {
        this.localRunIdBySession.delete(run.sessionId);
      }
    }, LOCAL_TERMINAL_GRACE_MS);
  }

  /**
   * 订阅指定 runId（首次 POST /chat/stream 直连，或重连 GET /chat/sessions/:sessionId/stream）
   */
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
    if (!run) {
      return null;
    }

    const subscriber: LocalSubscriber = {
      onEvent: options.onEvent,
      onEnd: options.onEnd,
    };

    const isDone = this.isTerminal(run.snapshot.status);

    if (options.replayFromSnapshot) {
      const snapClone = this.cloneSnapshot(run.snapshot);
      if (!isDone) {
        run.subscribers.add(subscriber);
      }
      options.onEvent({
        seq: snapClone.lastSeq,
        runId: run.runId,
        sessionId: run.sessionId,
        payload: {
          type: 'run_snapshot',
          runId: run.runId,
          sessionId: run.sessionId,
          seq: snapClone.lastSeq,
          snapshot: snapClone,
        },
      });
      if (isDone) {
        options.onEnd();
      }
    } else {
      const afterSeq = options.afterSeq ?? 0;
      if (!isDone) {
        run.subscribers.add(subscriber);
      }
      for (const buffered of run.ringBuffer) {
        if (buffered.seq > afterSeq) {
          options.onEvent(buffered);
        }
      }
      if (isDone) {
        options.onEnd();
      }
    }

    return {
      runId: run.runId,
      sessionId: run.sessionId,
      unsubscribe: () => {
        run.subscribers.delete(subscriber);
      },
    };
  }

  /**
   * 按 sessionId 订阅活跃（或宽限期内刚结束）的后台流，支持本进程热态与跨进程 Redis 订阅
   */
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

    // 跨实例 / 进程重启宽限期回退：从 Redis 读取快照并挂接 Pub/Sub
    if (!this.redisService?.isReady()) {
      return null;
    }

    const remoteRunId = await this.redisService.get(
      this.sessionRunKey(sessionId),
    );
    if (!remoteRunId) {
      return null;
    }
    const rawState = await this.redisService.get(this.runStateKey(remoteRunId));
    if (!rawState) {
      return null;
    }

    let snapshot: ChatStreamRunSnapshot;
    try {
      snapshot = JSON.parse(rawState) as ChatStreamRunSnapshot;
    } catch {
      return null;
    }

    if (snapshot.userId !== userId) {
      throw new ForbiddenException('无权订阅他人的会话流');
    }

    if (this.isTerminal(snapshot.status)) {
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

  /**
   * 显式取消指定会话正在运行的后台流（校验归属权，支持跨实例取消）
   */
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
        if (this.isTerminal(localRun.snapshot.status)) {
          return { cancelled: false, runId: localRun.runId };
        }
        localRun.cancelRequested = true;
        localRun.cancelReason = reason;
        localRun.abortController.abort();
        return { cancelled: true, runId: localRun.runId };
      }
    }

    if (this.redisService?.isReady()) {
      const remoteRunId = await this.redisService.get(
        this.sessionRunKey(sessionId),
      );
      if (remoteRunId) {
        const raw = await this.redisService.get(this.runStateKey(remoteRunId));
        if (raw) {
          const snap = JSON.parse(raw) as ChatStreamRunSnapshot;
          if (snap.userId !== userId) {
            throw new ForbiddenException('无权停止他人的会话流');
          }
          if (!this.isTerminal(snap.status)) {
            await this.redisService.publish(
              this.runCancelChannel(remoteRunId),
              reason,
            );
            return { cancelled: true, runId: remoteRunId };
          }
        }
      }
    }

    return { cancelled: false };
  }

  /**
   * 进程优雅退出时中止本进程所有活跃后台流、退还预占积分并清理 Redis 活跃态
   */
  async onModuleDestroy(): Promise<void> {
    const activeRuns = Array.from(this.localRunsById.values()).filter(
      (run) => !this.isTerminal(run.snapshot.status),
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
      if (run.cleanupTimer) clearTimeout(run.cleanupTimer);
      if (run.timeoutHandle) clearTimeout(run.timeoutHandle);
      if (run.flushTimer) clearTimeout(run.flushTimer);
    }
  }

  /**
   * 依据流结束原因与上下文构造空正文诊断提示
   */
  private resolveEmptyStreamReason(params: {
    finishReason: string | null;
    hasReasoning: boolean;
    hasToolExecutions: boolean;
  }): string {
    if (params.finishReason === 'length' && params.hasReasoning) {
      return '模型思考过程已耗尽输出长度上限，未能生成正文，请重试或切换模型';
    }
    if (params.finishReason === 'length') {
      return '模型输出已达长度上限且未返回正文，请精简问题后重试';
    }
    if (params.hasToolExecutions) {
      return '工具已执行完成，但模型未返回最终回答正文，请点击重新生成';
    }
    return '模型本次未返回有效正文内容，请稍后重试或切换模型';
  }

  /**
   * 将上游流式异常收敛为面向用户的中文错误提示
   */
  formatStreamErrorMessage(error: unknown): string {
    const rawMessage =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : '';
    const status =
      (
        error as {
          status?: number;
          statusCode?: number;
          response?: { status?: number };
        }
      )?.status ??
      (error as { statusCode?: number })?.statusCode ??
      (error as { response?: { status?: number } })?.response?.status;

    if (/[\u4e00-\u9fa5]/.test(rawMessage)) {
      return rawMessage;
    }

    if (
      status === 403 ||
      /no valid authorization|lacks an active order|insufficient quota|order is invalid/i.test(
        rawMessage,
      )
    ) {
      return '模型服务授权失败（403）：当前 API Key 缺少有效模型订单、额度不足或未授权该模型，请检查供应商控制台配置';
    }

    if (status === 401) {
      return '模型服务鉴权失败（401）：请检查供应商 API Key 配置';
    }

    if (status === 429) {
      return '模型服务请求频率超限（429），请稍后重试';
    }

    if (status === 502 || status === 503 || status === 504) {
      return '上游模型服务暂时不可用，请稍后重试';
    }

    return rawMessage || '流式请求失败';
  }
}
