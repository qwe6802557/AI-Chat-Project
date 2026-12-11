export type AppProcessRole = 'all' | 'api' | 'worker';

/**
 * 解析当前后端进程角色：
 * - all（默认）：单进程同时挂载 API 与 BullMQ Worker，保持本地开发零配置开箱即用
 * - api：仅承载 HTTP/SSE 接口与 IM 长连接，不挂载重度 PDF/Canvas/Sharp 队列消费器
 * - worker：无头后台 Worker 进程，专职消费知识库解析与视觉向量化任务
 */
export function resolveAppProcessRole(
  rawRole = process.env.APP_PROCESS_ROLE,
): AppProcessRole {
  const normalized = (rawRole || '').trim().toLowerCase();
  if (normalized === 'api' || normalized === 'worker') {
    return normalized;
  }
  return 'all';
}

/**
 * 判断当前进程是否应注册 BullMQ 重度文档解析 Processor
 */
export function shouldRegisterIngestWorker(
  rawRole = process.env.APP_PROCESS_ROLE,
): boolean {
  return resolveAppProcessRole(rawRole) !== 'api';
}
