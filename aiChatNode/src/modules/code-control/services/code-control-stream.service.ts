import { Injectable, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { RedisService } from '../../../common/redis/redis.service';
import { startSseHeartbeat } from '../../../common/utils/sse-heartbeat.util';
import type { CodeRemoteDevice } from '../entities/code-remote-device.entity';

export const DEVICE_ONLINE_WINDOW_MS = 65_000;

export type CodeControlUserEventType =
  | 'snapshot'
  | 'device_updated'
  | 'session_updated'
  | 'approval_updated'
  | 'command_acked';

export interface CodeControlUserEvent {
  type: CodeControlUserEventType;
  timestamp: string;
  data: unknown;
}

export interface CodeRemoteCommandView {
  id: string;
  seq: number;
  deviceId: string;
  remoteSessionId: string;
  commandType: string;
  payload: Record<string, unknown>;
  source: string;
  status: string;
  createdAt: string;
}

export function computeDeviceOnline(
  device: Pick<CodeRemoteDevice, 'isOnline' | 'lastHeartbeatAt'>,
  nowMs = Date.now(),
): boolean {
  if (!device.isOnline || !device.lastHeartbeatAt) {
    return false;
  }
  const heartbeatMs = new Date(device.lastHeartbeatAt).getTime();
  return (
    Number.isFinite(heartbeatMs) &&
    nowMs - heartbeatMs <= DEVICE_ONLINE_WINDOW_MS
  );
}

/**
 * 基于 Redis Pub/Sub 协调移动端实时观测 SSE 与桌面端下行指令 SSE
 */
@Injectable()
export class CodeControlStreamService {
  private readonly logger = new Logger(CodeControlStreamService.name);

  constructor(private readonly redisService: RedisService) {}

  userEventsChannel(userId: string): string {
    return `code-control:user:${userId}:events`;
  }

  deviceCommandsChannel(deviceId: string): string {
    return `code-control:device:${deviceId}:cmd`;
  }

  async publishUserEvent(
    userId: string,
    type: Exclude<CodeControlUserEventType, 'snapshot'>,
    data: unknown,
  ): Promise<void> {
    if (!this.redisService.isReady()) return;
    const payload: CodeControlUserEvent = {
      type,
      timestamp: new Date().toISOString(),
      data,
    };
    try {
      await this.redisService.publish(
        this.userEventsChannel(userId),
        JSON.stringify(payload),
      );
    } catch (error: unknown) {
      this.logger.warn(`广播移动端控制面事件失败: ${(error as Error).message}`);
    }
  }

  async publishDeviceCommand(
    deviceId: string,
    command: CodeRemoteCommandView,
  ): Promise<void> {
    if (!this.redisService.isReady()) return;
    try {
      await this.redisService.publish(
        this.deviceCommandsChannel(deviceId),
        JSON.stringify(command),
      );
    } catch (error: unknown) {
      this.logger.warn(`推送桌面端下行指令失败: ${(error as Error).message}`);
    }
  }

  /**
   * 挂载移动端 SSE 事件流：先建立 Redis 订阅缓冲，再拉取数据库快照并排空增量事件
   */
  async attachMobileEventStream(params: {
    userId: string;
    res: Response;
    loadInitialSnapshot: () => Promise<unknown>;
  }): Promise<void> {
    const { userId, res, loadInitialSnapshot } = params;
    await this.subscribeLoadAndPipeSse({
      res,
      channel: this.userEventsChannel(userId),
      loadInitial: loadInitialSnapshot,
      emitInitial: (initialSnapshot) => {
        this.writeSseData(res, {
          type: 'snapshot',
          timestamp: new Date().toISOString(),
          data: initialSnapshot,
        });
      },
      transformLive: (raw) => raw,
    });
  }

  /**
   * 挂载桌面端下行指令 SSE 流：先订阅 Redis 缓冲，再按 afterSeq 补发未确认队列并按 ID 去重排空
   */
  async attachDesktopCommandStream(params: {
    deviceId: string;
    res: Response;
    loadPendingCommands: () => Promise<CodeRemoteCommandView[]>;
  }): Promise<void> {
    const { deviceId, res, loadPendingCommands } = params;
    const emittedIds = new Set<string>();

    await this.subscribeLoadAndPipeSse({
      res,
      channel: this.deviceCommandsChannel(deviceId),
      loadInitial: loadPendingCommands,
      emitInitial: (pendingCommands) => {
        for (const cmd of pendingCommands) {
          emittedIds.add(cmd.id);
          this.writeSseData(res, {
            type: 'command',
            data: cmd,
          });
        }
      },
      transformLive: (raw) => {
        const parsed = JSON.parse(raw) as CodeRemoteCommandView;
        if (emittedIds.has(parsed.id)) {
          return null;
        }
        emittedIds.add(parsed.id);
        return JSON.stringify({ type: 'command', data: parsed });
      },
    });
  }

  private applySseHeaders(res: Response): void {
    if (res.headersSent) return;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (
      typeof (res as unknown as { flushHeaders?: () => void }).flushHeaders ===
      'function'
    ) {
      (res as unknown as { flushHeaders: () => void }).flushHeaders();
    }
  }

  private writeSseData(res: Response, payload: unknown): void {
    if (res.writableEnded) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }

  private async subscribeLoadAndPipeSse<TInitial>(params: {
    res: Response;
    channel: string;
    loadInitial: () => Promise<TInitial>;
    emitInitial: (initial: TInitial) => void;
    transformLive: (raw: string) => string | null;
  }): Promise<void> {
    const { res, channel, loadInitial, emitInitial, transformLive } = params;
    if (!this.redisService.isReady()) {
      const initial = await loadInitial();
      this.applySseHeaders(res);
      const stopHeartbeat = startSseHeartbeat(res);
      emitInitial(initial);
      await new Promise<void>((resolve) => {
        const close = () => {
          stopHeartbeat();
          if (!res.writableEnded) res.end();
          resolve();
        };
        res.once('close', close);
        res.once('error', close);
      });
      return;
    }

    const subscriber = await this.redisService.createSubscriberClient();
    let closed = false;
    let readyToFlush = false;
    let stopHeartbeat: (() => void) | null = null;
    const bufferedRaw: string[] = [];

    const writeTransformed = (raw: string) => {
      if (closed || res.writableEnded) return;
      try {
        const framed = transformLive(raw);
        if (framed) {
          res.write(`data: ${framed}\n\n`);
        }
      } catch (error: unknown) {
        this.logger.warn(
          `解析 SSE 频道消息失败 [${channel}]: ${(error as Error).message}`,
        );
      }
    };

    const releaseSubscriber = async () => {
      await subscriber.unsubscribe(channel).catch(() => undefined);
      await subscriber.quit().catch(() => undefined);
    };

    try {
      await subscriber.subscribe(channel, (raw) => {
        if (closed || res.writableEnded) return;
        if (!readyToFlush) {
          bufferedRaw.push(raw);
          return;
        }
        writeTransformed(raw);
      });
    } catch (error: unknown) {
      this.logger.error(
        `订阅控制面 Redis 频道失败 [${channel}]: ${(error as Error).message}`,
      );
      closed = true;
      await releaseSubscriber();
      throw error;
    }

    let initial: TInitial;
    try {
      initial = await loadInitial();
    } catch (error) {
      closed = true;
      await releaseSubscriber();
      throw error;
    }

    if (res.writableEnded || res.destroyed) {
      closed = true;
      await releaseSubscriber();
      return;
    }

    this.applySseHeaders(res);
    stopHeartbeat = startSseHeartbeat(res);
    emitInitial(initial);

    readyToFlush = true;
    while (bufferedRaw.length > 0) {
      const next = bufferedRaw.shift();
      if (next !== undefined) {
        writeTransformed(next);
      }
    }

    await new Promise<void>((resolve) => {
      const cleanup = () => {
        if (closed) return;
        closed = true;
        stopHeartbeat?.();
        res.off('close', cleanup);
        res.off('error', cleanup);
        void releaseSubscriber();
        if (!res.writableEnded) {
          res.end();
        }
        resolve();
      };

      res.once('close', cleanup);
      res.once('error', cleanup);
      if (res.writableEnded || res.destroyed) {
        cleanup();
      }
    });
  }
}
