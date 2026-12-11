export const DEFAULT_SSE_HEARTBEAT_MS = 15_000;

export interface SseWritableTarget {
  writableEnded?: boolean;
  destroyed?: boolean;
  write: (chunk: string) => boolean | void;
  flush?: () => void;
  on?: (event: string, listener: () => void) => unknown;
  off?: (event: string, listener: () => void) => unknown;
}

/**
 * 为长耗时 SSE 连接（深度思维链、Swarm 编排、最长 10 分钟 HITL 工具审批）挂载周期性注释帧心跳
 * 标准 SSE 注释行 `: ping\n\n` 会被 Web / Flutter 客户端解析器静默忽略，防止 NAT 与代理超时掐断空闲连接
 */
export function startSseHeartbeat(
  res: SseWritableTarget,
  intervalMs = DEFAULT_SSE_HEARTBEAT_MS,
): () => void {
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    if (typeof res.off === 'function') {
      res.off('close', stop);
      res.off('finish', stop);
      res.off('error', stop);
    }
  };

  const timer = setInterval(
    () => {
      if (stopped || res.writableEnded || res.destroyed) {
        stop();
        return;
      }
      try {
        res.write(': ping\n\n');
        if (typeof res.flush === 'function') {
          res.flush();
        }
      } catch {
        stop();
      }
    },
    Math.max(1000, intervalMs),
  );

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  if (typeof res.on === 'function') {
    res.on('close', stop);
    res.on('finish', stop);
    res.on('error', stop);
  }

  return stop;
}
