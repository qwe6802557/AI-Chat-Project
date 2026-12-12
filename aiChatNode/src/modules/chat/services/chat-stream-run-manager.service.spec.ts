import {
  ConflictException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import { ChatStreamRunManagerService } from './chat-stream-run-manager.service';
import { ActiveStreamRegistry } from './active-stream.registry';
import type { ChatService } from '../chat.service';
import type {
  ChatStreamRunSnapshot,
  SequencedStreamEvent,
} from '../types/stream-run.types';

function createDeferred<T = void>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ChatStreamRunManagerService (后台解耦流与断线重连回放)', () => {
  let chatService: {
    createStream: jest.Mock;
    saveStreamMessage: jest.Mock;
    releaseReservedChatChargeSafely: jest.Mock;
  };
  let registry: ActiveStreamRegistry;
  let manager: ChatStreamRunManagerService;

  beforeEach(() => {
    chatService = {
      createStream: jest.fn(),
      saveStreamMessage: jest.fn().mockResolvedValue({
        savedMessage: { id: 'saved-1' },
        charge: {
          id: 'ch-1',
          clientRequestId: 'run-1',
          modelId: 'glm-5.4',
          billingMode: 'flat_per_request',
          credits: 15,
          status: 'captured',
        },
        creditsSnapshot: {
          total: 2000,
          consumed: 15,
          remaining: 1985,
          reserved: 0,
        },
      }),
      releaseReservedChatChargeSafely: jest.fn().mockResolvedValue(undefined),
    };
    registry = new ActiveStreamRegistry();
    manager = new ChatStreamRunManagerService(
      chatService as unknown as ChatService,
      registry,
    );
  });

  afterEach(async () => {
    await manager.onModuleDestroy();
  });

  it('客户端提前退订（切换会话/刷新）后后台仍继续跑完并持久化落库', async () => {
    const gate = createDeferred<void>();

    async function* controlledStream() {
      yield {
        type: 'reasoning_start',
        reasoning: { mode: 'raw', source: 'provider_block' },
      };
      yield { type: 'reasoning_delta', delta: { content: '步骤一' } };
      await gate.promise;
      yield { type: 'reasoning_done' };
      yield {
        type: 'answer_delta',
        delta: { content: '最终PPT已生成' },
        finish_reason: 'stop',
      };
      yield {
        delta: { content: '' },
        usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      };
    }

    chatService.createStream.mockResolvedValue({
      sessionId: 'sess-bg-1',
      userId: 'user-1',
      userMessage: '帮我生成 PPT',
      modelId: 'glm-5.4',
      clientRequestId: 'run-bg-1',
      attachmentIds: [],
      stream: controlledStream(),
    });

    const { runId } = await manager.startRun(
      { message: '帮我生成 PPT', sessionId: 'sess-bg-1' },
      'user-1',
    );

    const firstClientEvents: SequencedStreamEvent[] = [];
    const sub1 = manager.subscribeToLocalRun(runId, {
      replayFromSnapshot: false,
      onEvent: (e) => firstClientEvents.push(e),
      onEnd: jest.fn(),
    });
    expect(sub1).not.toBeNull();

    // 等待思考分片发出后，模拟前端 F5 断开第一个订阅
    await new Promise((r) => setTimeout(r, 20));
    sub1!.unsubscribe();

    // 验证仍在活跃列表中
    const activeRuns = await manager.listActiveRunsForUser('user-1');
    expect(activeRuns).toHaveLength(1);
    expect(activeRuns[0]?.sessionId).toBe('sess-bg-1');

    // 模拟页面刷新后重连订阅：先收 run_snapshot，再收后续增量直至 done
    const reconnectEvents: SequencedStreamEvent[] = [];
    const reconnectEnded = createDeferred<void>();
    const sub2 = await manager.subscribeBySession('sess-bg-1', 'user-1', {
      onEvent: (e) => reconnectEvents.push(e),
      onEnd: () => reconnectEnded.resolve(),
    });
    expect(sub2).not.toBeNull();

    // 放行后续生成
    gate.resolve();
    await reconnectEnded.promise;

    expect(reconnectEvents[0]?.payload.type).toBe('run_snapshot');
    const snap = reconnectEvents[0]?.payload.snapshot as ChatStreamRunSnapshot;
    expect(snap.userMessage).toBe('帮我生成 PPT');
    expect(snap.reasoning?.content).toBe('步骤一');

    const typesAfterSnap = reconnectEvents.slice(1).map((e) => e.payload.type);
    expect(typesAfterSnap).toEqual(['reasoning_done', 'answer_delta', 'done']);
    expect(chatService.saveStreamMessage).toHaveBeenCalledTimes(1);
    expect(chatService.releaseReservedChatChargeSafely).not.toHaveBeenCalled();
  });

  it('显式 cancelBySession 中止上游信号、将思考标为 stopped 并安全退还预占积分', async () => {
    const gate = createDeferred<void>();
    let observedAbort = false;

    chatService.createStream.mockImplementation(
      (_dto: unknown, opts?: { abortSignal?: AbortSignal }) => {
        opts?.abortSignal?.addEventListener('abort', () => {
          observedAbort = true;
          gate.resolve();
        });
        async function* abortableStream() {
          yield {
            type: 'reasoning_start',
            reasoning: { mode: 'raw', source: 'provider_block' },
          };
          yield {
            type: 'reasoning_delta',
            delta: { content: '思考进行到一半' },
          };
          await gate.promise;
          yield { type: 'answer_delta', delta: { content: '不应被写出' } };
        }
        return Promise.resolve({
          sessionId: 'sess-cancel-1',
          userId: 'user-1',
          userMessage: '测试取消',
          modelId: 'glm-5.4',
          clientRequestId: 'run-cancel-1',
          attachmentIds: [],
          stream: abortableStream(),
        });
      },
    );

    const { runId } = await manager.startRun(
      { message: '测试取消', sessionId: 'sess-cancel-1' },
      'user-1',
    );
    const events: SequencedStreamEvent[] = [];
    const ended = createDeferred<void>();
    manager.subscribeToLocalRun(runId, {
      replayFromSnapshot: false,
      onEvent: (e) => events.push(e),
      onEnd: () => ended.resolve(),
    });

    await new Promise((r) => setTimeout(r, 20));

    // 他人无权取消
    await expect(
      manager.cancelBySession('sess-cancel-1', 'other-user'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const cancelRes = await manager.cancelBySession('sess-cancel-1', 'user-1');
    expect(cancelRes.cancelled).toBe(true);
    await ended.promise;

    expect(observedAbort).toBe(true);
    expect(events.some((e) => e.payload.type === 'cancelled')).toBe(true);
    expect(chatService.saveStreamMessage).not.toHaveBeenCalled();
    expect(chatService.releaseReservedChatChargeSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        clientRequestId: 'run-cancel-1',
        sessionId: 'sess-cancel-1',
      }),
    );
  });

  it('拦截同会话并发提交（409）与单用户超并发上限（429）', async () => {
    const gates = [
      createDeferred<void>(),
      createDeferred<void>(),
      createDeferred<void>(),
    ];
    let idx = 0;

    chatService.createStream.mockImplementation(
      (dto: { sessionId?: string }) => {
        const myGate = gates[idx] || createDeferred<void>();
        const myIdx = idx++;
        async function* holdStream() {
          yield {
            type: 'answer_delta',
            delta: { content: 'ok' },
            finish_reason: 'stop',
          };
          await myGate.promise;
        }
        return Promise.resolve({
          sessionId: dto.sessionId || `sess-${myIdx}`,
          userId: 'user-cap',
          userMessage: 'hi',
          modelId: 'glm-5.4',
          clientRequestId: `run-${myIdx}`,
          attachmentIds: [],
          stream: holdStream(),
        });
      },
    );

    await manager.startRun({ message: 'hi', sessionId: 'sess-0' }, 'user-cap');
    // 同会话重复发起应抛 409 Conflict
    await expect(
      manager.startRun({ message: 'dup', sessionId: 'sess-0' }, 'user-cap'),
    ).rejects.toBeInstanceOf(ConflictException);

    // 再开 2 个不同会话达到上限 3
    await manager.startRun({ message: 'hi', sessionId: 'sess-1' }, 'user-cap');
    await manager.startRun({ message: 'hi', sessionId: 'sess-2' }, 'user-cap');

    // 第 4 个并发会话应抛 429
    await expect(
      manager.startRun({ message: 'hi', sessionId: 'sess-3' }, 'user-cap'),
    ).rejects.toBeInstanceOf(HttpException);

    gates.forEach((g) => g.resolve());
  });
});
