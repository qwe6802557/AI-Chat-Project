export const MEMORY_EXTRACT_QUEUE = 'memory-extract';

/**
 * 会话空闲 3 分钟后触发静默记忆提取与增量画像蒸馏
 */
export const MEMORY_IDLE_DELAY_MS = 180_000;

/**
 * 非 UUID 外部会话（如飞书/Telegram 渠道或临时测试会话）兜底消息裁剪上限
 */
export const MEMORY_FALLBACK_MAX_MESSAGES = 10;
export const MEMORY_FALLBACK_MAX_CHARS = 1500;

export interface MemoryExtractJobData {
  userId: string;
  sessionId: string;
  fallbackMessages?: Array<{ role: string; content: string }>;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuidIdentifier(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

/**
 * 构造不含冒号的 BullMQ 自定义防抖任务 ID（BullMQ v5+ 禁止 jobId 含 ':'）
 */
export function buildMemoryExtractJobId(
  userId: string,
  sessionId: string,
): string {
  const safeUser = userId.trim().replace(/:/g, '_');
  const safeSession = sessionId.trim().replace(/:/g, '_');
  return `mem-extract__${safeUser}__${safeSession}`;
}
