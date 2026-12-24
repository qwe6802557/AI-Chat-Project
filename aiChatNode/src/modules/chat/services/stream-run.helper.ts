import type { StreamingToolCallEvent } from '../types/completion.types';
import type {
  ChatStreamRunSnapshot,
  ChatStreamRunStatus,
  ChatStreamRunSummary,
  SequencedStreamEvent,
} from '../types/stream-run.types';
import { extractErrorStatus } from './provider-circuit-health.service';

export interface LocalSubscriber {
  onEvent: (event: SequencedStreamEvent) => void;
  onEnd: () => void;
}

export interface LocalStreamRun {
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

export const DEFAULT_MAX_CONCURRENT_RUNS_PER_USER = 3;
export const DEFAULT_RUN_MAX_DURATION_MS = 15 * 60 * 1000;
export const RING_BUFFER_MAX = 500;
export const REDIS_RUNNING_TTL_SEC = 16 * 60;
export const REDIS_TERMINAL_TTL_SEC = 180;
export const LOCAL_TERMINAL_GRACE_MS = 60 * 1000;
export const SNAPSHOT_FLUSH_INTERVAL_MS = 300;

const TERMINAL_STATUSES = new Set<ChatStreamRunStatus>([
  'completed',
  'cancelled',
  'error',
]);

/** 安全解析正整数环境变量，非法时回退默认值 */
export function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** 判断流式运行状态是否已进入终态 */
export function isTerminalRunStatus(status: ChatStreamRunStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

/** 深拷贝运行快照，防止订阅端意外修改热态对象 */
export function cloneRunSnapshot(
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

/** 将完整运行快照收敛为侧边栏轻量摘要 */
export function toRunSummary(
  snapshot: ChatStreamRunSnapshot,
): ChatStreamRunSummary {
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

/** 按调用 ID 或活跃调用名原地更新工具执行事件列表 */
export function upsertStreamingToolCall(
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

/** 初始化本地运行对象与初始快照 */
export function createLocalStreamRun(params: {
  runId: string;
  sessionId: string;
  userId: string;
  userMessage: string;
  modelId: string;
  traceId: string | null;
  abortController: AbortController;
}): LocalStreamRun {
  const now = Date.now();
  let resolveDone!: () => void;
  const donePromise = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const snapshot: ChatStreamRunSnapshot = {
    runId: params.runId,
    sessionId: params.sessionId,
    userId: params.userId,
    userMessage: params.userMessage,
    model: params.modelId,
    status: 'running',
    startedAt: now,
    updatedAt: now,
    lastSeq: 0,
    traceId: params.traceId,
    content: '',
    reasoning: null,
    toolCalls: [],
    agentTimeline: [],
    sources: [],
    memoryRecall: null,
    steers: [],
    failover: null,
  };

  return {
    runId: params.runId,
    sessionId: params.sessionId,
    userId: params.userId,
    abortController: params.abortController,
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
}

/** 清理运行句柄上挂载的定时器 */
export function clearLocalRunTimers(run: LocalStreamRun): void {
  if (run.timeoutHandle) {
    clearTimeout(run.timeoutHandle);
    run.timeoutHandle = null;
  }
  if (run.flushTimer) {
    clearTimeout(run.flushTimer);
    run.flushTimer = null;
  }
  if (run.cleanupTimer) {
    clearTimeout(run.cleanupTimer);
    run.cleanupTimer = null;
  }
}

/** 挂接本地流式运行订阅并按快照或增量序号回放缓冲事件 */
export function attachLocalRunSubscriber(
  run: LocalStreamRun,
  options: {
    replayFromSnapshot: boolean;
    afterSeq?: number;
    onEvent: (event: SequencedStreamEvent) => void;
    onEnd: () => void;
  },
): StreamRunSubscription {
  const subscriber: LocalSubscriber = {
    onEvent: options.onEvent,
    onEnd: options.onEnd,
  };
  const isDone = isTerminalRunStatus(run.snapshot.status);

  if (options.replayFromSnapshot) {
    const snapClone = cloneRunSnapshot(run.snapshot);
    if (!isDone) run.subscribers.add(subscriber);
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
    if (isDone) options.onEnd();
  } else {
    const afterSeq = options.afterSeq ?? 0;
    if (!isDone) run.subscribers.add(subscriber);
    for (const buffered of run.ringBuffer) {
      if (buffered.seq > afterSeq) options.onEvent(buffered);
    }
    if (isDone) options.onEnd();
  }

  return {
    runId: run.runId,
    sessionId: run.sessionId,
    unsubscribe: () => {
      run.subscribers.delete(subscriber);
    },
  };
}

/** 依据流结束原因与上下文构造空正文诊断提示 */
export function resolveEmptyStreamReason(params: {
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

/** 将上游流式异常收敛为面向用户的中文错误提示 */
export function formatStreamErrorMessage(error: unknown): string {
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  const status = extractErrorStatus(error);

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
