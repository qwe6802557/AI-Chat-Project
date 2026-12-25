import type { Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { MemorySource } from '../entities/agent-daily-memory.entity';
import {
  MEMORY_FALLBACK_MAX_CHARS,
  MEMORY_FALLBACK_MAX_MESSAGES,
  MEMORY_IDLE_DELAY_MS,
  buildMemoryExtractJobId,
  isUuidIdentifier,
  type MemoryExtractJobData,
} from '../constants/memory-queue.constants';

export interface MemoryActivityMessage {
  role: string;
  content: string;
}

export interface MemoryScopeOptions {
  source?: MemorySource;
  workspaceKey?: string | null;
}

/** 构造非 UUID 会话的轻量回退消息切片（标准 UUID 会话由 Worker 实时回查数据库） */
export function buildFallbackMessagesIfNeeded(
  userId: string,
  sessionId: string,
  messages: MemoryActivityMessage[],
): MemoryActivityMessage[] | undefined {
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

/** 清洗编码工作台上传的会话摘要消息 */
export function sanitizeCodeActivityMessages(
  messages: MemoryActivityMessage[],
): MemoryActivityMessage[] {
  return messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-MEMORY_FALLBACK_MAX_MESSAGES)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, MEMORY_FALLBACK_MAX_CHARS),
    }))
    .filter((m) => m.content.length > 0);
}

/** 投递或防抖刷新 BullMQ 空闲延迟提取任务 */
export async function enqueueDelayedMemoryExtraction(params: {
  memoryQueue?: Queue<MemoryExtractJobData>;
  userId: string;
  sessionId: string;
  fallbackMessages?: MemoryActivityMessage[];
  options?: MemoryScopeOptions;
}): Promise<void> {
  const { memoryQueue, userId, sessionId, fallbackMessages, options } = params;
  if (!memoryQueue) return;

  const source: MemorySource = options?.source === 'code' ? 'code' : 'chat';
  const baseJobId = buildMemoryExtractJobId(userId, sessionId, source);
  const existingJob = await memoryQueue.getJob(baseJobId);
  let targetJobId = baseJobId;

  if (existingJob) {
    const state = await existingJob.getState();
    if (state === 'delayed' && !fallbackMessages) {
      await existingJob.changeDelay(MEMORY_IDLE_DELAY_MS);
      return;
    }
    if (state === 'active') {
      targetJobId = `${baseJobId}__followup`;
      const followup = await memoryQueue.getJob(targetJobId);
      if (followup && (await followup.getState()) !== 'active') {
        await followup.remove();
      }
    } else {
      await existingJob.remove();
    }
  }

  const payload: MemoryExtractJobData = {
    userId,
    sessionId,
    ...(source === 'code'
      ? {
          source,
          workspaceKey: options?.workspaceKey?.trim() || null,
        }
      : {}),
    ...(fallbackMessages ? { fallbackMessages } : {}),
  };

  await memoryQueue.add('extract-session', payload, {
    jobId: targetJobId,
    delay: MEMORY_IDLE_DELAY_MS,
    removeOnComplete: true,
    removeOnFail: 50,
  });
}

/** 在无队列或队列入队异常时挂载本地 unref 防抖定时器触发空闲提取 */
export function scheduleFallbackExtractionTimer(params: {
  idleTimers: Map<string, NodeJS.Timeout>;
  userId: string;
  sessionId: string;
  messages: MemoryActivityMessage[];
  options?: MemoryScopeOptions;
  onTrigger: (
    userId: string,
    sessionId: string,
    snapshot: MemoryActivityMessage[],
    options?: MemoryScopeOptions,
  ) => Promise<unknown>;
}): void {
  const { idleTimers, userId, sessionId, messages, options, onTrigger } =
    params;
  const source: MemorySource = options?.source === 'code' ? 'code' : 'chat';
  const key = `${source}:${userId}:${sessionId}`;
  const existing = idleTimers.get(key);
  if (existing) {
    clearTimeout(existing);
  }

  const snapshot = messages.slice(-MEMORY_FALLBACK_MAX_MESSAGES).map((m) => ({
    role: m.role,
    content: m.content.slice(0, MEMORY_FALLBACK_MAX_CHARS),
  }));

  const timer = setTimeout(() => {
    idleTimers.delete(key);
    void onTrigger(userId, sessionId, snapshot, options);
  }, MEMORY_IDLE_DELAY_MS);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  idleTimers.set(key, timer);
}

/** 统一调度延迟队列投递并在失败时平滑切换至进程内定时器 */
export function dispatchSessionExtraction(params: {
  logger: Logger;
  memoryQueue?: Queue<MemoryExtractJobData>;
  idleTimers: Map<string, NodeJS.Timeout>;
  userId: string;
  sessionId: string;
  queueMessages?: MemoryActivityMessage[];
  fallbackMessages: MemoryActivityMessage[];
  options?: MemoryScopeOptions;
  warnPrefix: string;
  onTrigger: (
    userId: string,
    sessionId: string,
    snapshot: MemoryActivityMessage[],
    options?: MemoryScopeOptions,
  ) => Promise<unknown>;
}): 'delayed' | 'fallback_timer' {
  const {
    logger,
    memoryQueue,
    idleTimers,
    userId,
    sessionId,
    queueMessages,
    fallbackMessages,
    options,
    warnPrefix,
    onTrigger,
  } = params;

  if (memoryQueue) {
    void enqueueDelayedMemoryExtraction({
      memoryQueue,
      userId,
      sessionId,
      fallbackMessages: queueMessages,
      options,
    }).catch((err: unknown) => {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.warn(`${warnPrefix}: ${errMsg}`);
      scheduleFallbackExtractionTimer({
        idleTimers,
        userId,
        sessionId,
        messages: fallbackMessages,
        options,
        onTrigger,
      });
    });
    return 'delayed';
  }

  scheduleFallbackExtractionTimer({
    idleTimers,
    userId,
    sessionId,
    messages: fallbackMessages,
    options,
    onTrigger,
  });
  return 'fallback_timer';
}
