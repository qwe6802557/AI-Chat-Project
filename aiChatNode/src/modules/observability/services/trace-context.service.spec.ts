import type { Repository } from 'typeorm';
import type { AgentTrace } from '../entities/agent-trace.entity';
import type { AgentSpan } from '../entities/agent-span.entity';
import { TraceContextService } from './trace-context.service';
import {
  TraceStorageService,
  type AppendSpanInput,
} from './trace-storage.service';
import { summarizeTracePayload } from '../utils/trace-sanitizer.util';

describe('TraceContextService & Sanitizer', () => {
  it('masks sensitive keys, bearer tokens, and base64 images while truncating payloads', () => {
    const raw = {
      authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.secret',
      apiKey: 'sk-1234567890abcdef',
      image:
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ',
      padding: 'x'.repeat(2048),
    };

    const summary = summarizeTracePayload(raw, 512);
    expect(summary).toBeTruthy();
    expect(summary).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(summary).not.toContain('sk-1234567890abcdef');
    expect(summary).toContain('[base64-image-omitted]');
    expect(Buffer.byteLength(summary!, 'utf8')).toBeLessThanOrEqual(512);
  });

  it('propagates traceId and parentSpanId across nested async spans and streams', async () => {
    const appendedSpans: Parameters<TraceStorageService['appendSpan']>[0][] =
      [];
    const createdTraces: Parameters<TraceStorageService['createTrace']>[0][] =
      [];
    const finalizedTraces: Parameters<
      TraceStorageService['finalizeTrace']
    >[0][] = [];

    const mockStorage: Partial<TraceStorageService> = {
      createTrace: jest.fn((input) => {
        createdTraces.push(input);
        return Promise.resolve();
      }),
      finalizeTrace: jest.fn((input) => {
        finalizedTraces.push(input);
        return Promise.resolve();
      }),
      appendSpan: jest.fn((input) => {
        appendedSpans.push(input);
        return Promise.resolve();
      }),
    };

    const service = new TraceContextService(mockStorage as TraceStorageService);

    const output = await service.runWithTrace(
      { userId: 'u-1', source: 'web_chat', title: '嵌套测试' },
      async (traceId) => {
        return service.withSpan(
          { spanType: 'workflow', name: 'DAG Root' },
          async (parentRecorder) => {
            const parentSpanId = service.getCurrentSpanId();
            expect(service.getCurrentTraceId()).toBe(traceId);

            // 非 LLM 父节点不应重复累加 token，仅由 LLM 叶子节点聚合
            parentRecorder?.setUsage({
              promptTokens: 999,
              completionTokens: 999,
            });

            const stream = service.wrapAsyncIterableSpan(
              { spanType: 'llm', name: 'LLM Stream', modelId: 'GLM-5' },
              (async function* () {
                await Promise.resolve();
                yield { delta: { content: '你好' } };
                yield {
                  delta: { content: '世界' },
                  usage: {
                    promptTokens: 20,
                    completionTokens: 10,
                    estimatedTotalCost: 0.4,
                  },
                };
              })(),
            );

            let text = '';
            for await (const chunk of stream) {
              text += chunk.delta?.content || '';
            }

            expect(service.getCurrentSpanId()).toBe(parentSpanId);
            return text;
          },
        );
      },
    );

    expect(output).toBe('你好世界');
    expect(createdTraces).toHaveLength(1);
    expect(finalizedTraces).toHaveLength(1);
    expect(finalizedTraces[0]).toMatchObject({
      status: 'completed',
      totalPromptTokens: 20,
      totalCompletionTokens: 10,
      totalCredits: 0.4,
    });
    expect(appendedSpans).toHaveLength(2);
    const llmSpan = appendedSpans.find((s) => s.spanType === 'llm');
    const rootSpan = appendedSpans.find((s) => s.spanType === 'workflow');
    expect(llmSpan?.parentSpanId).toBe(rootSpan?.spanId);
  });

  it('honors outcome and minimum credit overrides when DAG terminates gracefully as failed', async () => {
    const finalizedTraces: Parameters<
      TraceStorageService['finalizeTrace']
    >[0][] = [];
    const mockStorage: Partial<TraceStorageService> = {
      createTrace: jest.fn(() => Promise.resolve()),
      finalizeTrace: jest.fn((input) => {
        finalizedTraces.push(input);
        return Promise.resolve();
      }),
      appendSpan: jest.fn(() => Promise.resolve()),
    };

    const service = new TraceContextService(mockStorage as TraceStorageService);
    await service.runWithTrace(
      { userId: 'u-1', source: 'workflow_debug', title: '失败收敛测试' },
      async () => {
        await Promise.resolve();
        service.markCurrentTraceOutcome('failed', '模型通道异常');
        service.ensureMinimumTraceCredits(1);
        return { status: 'failed' };
      },
    );

    expect(finalizedTraces).toHaveLength(1);
    expect(finalizedTraces[0]).toMatchObject({
      status: 'failed',
      errorSummary: '模型通道异常',
      totalCredits: 1,
    });
  });

  it('records finishReason, reasoningChars, and toolCallsCount in stream span metadata', async () => {
    const appendedSpans: Parameters<TraceStorageService['appendSpan']>[0][] =
      [];
    const mockStorage: Partial<TraceStorageService> = {
      createTrace: jest.fn(() => Promise.resolve()),
      finalizeTrace: jest.fn(() => Promise.resolve()),
      appendSpan: jest.fn((input) => {
        appendedSpans.push(input);
        return Promise.resolve();
      }),
    };

    const service = new TraceContextService(mockStorage as TraceStorageService);
    await service.runWithTrace(
      { userId: 'u-1', source: 'web_chat', title: '元数据观测测试' },
      async () => {
        const stream = service.wrapAsyncIterableSpan(
          { spanType: 'llm', name: 'LLM Stream', modelId: 'qwen/qwen4-max' },
          (async function* () {
            await Promise.resolve();
            yield { type: 'reasoning_delta', delta: { content: '思考内容' } };
            yield {
              type: 'answer_delta',
              delta: { tool_calls: [{ index: 0 }] },
              finish_reason: 'tool_calls',
            };
          })(),
        );
        for await (const chunk of stream) {
          expect(chunk).toBeDefined();
        }
      },
    );

    expect(appendedSpans).toHaveLength(1);
    expect(appendedSpans[0]?.metadata).toEqual({
      finishReason: 'tool_calls',
      reasoningChars: 4,
      toolCallsCount: 1,
    });
  });

  it('buffers nested spans in memory and flushes once via appendSpansBatch before finalizeTrace (P1-4)', async () => {
    const callOrder: string[] = [];
    const batchCalls: AppendSpanInput[][] = [];

    const mockStorage: Partial<TraceStorageService> = {
      createTrace: jest.fn(() => {
        callOrder.push('createTrace');
        return Promise.resolve();
      }),
      appendSpan: jest.fn(() => {
        callOrder.push('appendSpan');
        return Promise.resolve();
      }),
      appendSpansBatch: jest.fn((inputs) => {
        callOrder.push(`appendSpansBatch:${inputs.length}`);
        batchCalls.push(inputs);
        return Promise.resolve();
      }),
      finalizeTrace: jest.fn(() => {
        callOrder.push('finalizeTrace');
        return Promise.resolve();
      }),
    };

    const service = new TraceContextService(mockStorage as TraceStorageService);
    await service.runWithTrace(
      { userId: 'u-batch', source: 'workflow_debug', title: '批量写入验证' },
      async () => {
        await service.recordInstantSpan({
          spanType: 'node',
          name: 'Start Node',
          status: 'completed',
        });
        await service.withSpan(
          { spanType: 'tool', name: 'Web Search' },
          async () => {
            await Promise.resolve();
            return { hits: 3 };
          },
        );
      },
    );

    expect(mockStorage.appendSpan).not.toHaveBeenCalled();
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0]).toHaveLength(2);
    expect(callOrder).toEqual([
      'createTrace',
      'appendSpansBatch:2',
      'finalizeTrace',
    ]);
  });

  it('uses bulk spanRepo.insert, prefix traceId search, and 15s KPI stats cache with instant invalidation (P1-4)', async () => {
    const andWhereCalls: Array<{ clause: string; params: unknown }> = [];
    const getRawOneMock = jest.fn().mockResolvedValue({
      totalTraces: 10,
      completedCount: 9,
      failedCount: 1,
      p95DurationMs: 1200,
      totalTokens: 5000,
      totalCredits: 2.5,
    });

    interface MockTraceQueryBuilder {
      select: jest.Mock;
      addSelect: jest.Mock;
      where: jest.Mock;
      andWhere: jest.Mock;
      orderBy: jest.Mock;
      skip: jest.Mock;
      take: jest.Mock;
      getManyAndCount: jest.Mock;
      getRawOne: jest.Mock;
    }

    const qbMock: MockTraceQueryBuilder = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn(
        (clause: string, params: unknown): MockTraceQueryBuilder => {
          andWhereCalls.push({ clause, params });
          return qbMock;
        },
      ),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      getRawOne: getRawOneMock,
    };

    const traceRepoMock = {
      create: jest.fn((x: Partial<AgentTrace>) => x as AgentTrace),
      save: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn((): MockTraceQueryBuilder => qbMock),
    } as unknown as Repository<AgentTrace>;

    const insertMock = jest.fn().mockResolvedValue({});
    const spanRepoMock = {
      create: jest.fn((x: Partial<AgentSpan>) => x as AgentSpan),
      save: jest.fn().mockResolvedValue({}),
      insert: insertMock,
    } as unknown as Repository<AgentSpan>;

    const storage = new TraceStorageService(traceRepoMock, spanRepoMock);

    // 1. 批量 Span 单次 INSERT
    await storage.appendSpansBatch([
      {
        traceId: 'tr_001',
        spanId: 'sp_1',
        spanType: 'node',
        name: 'Node 1',
        status: 'completed',
        startedAt: 100,
        durationMs: 5,
      },
      {
        traceId: 'tr_001',
        spanId: 'sp_2',
        spanType: 'llm',
        name: 'LLM 1',
        status: 'completed',
        startedAt: 105,
        durationMs: 250,
      },
    ]);
    expect(insertMock).toHaveBeenCalledTimes(1);

    // 2. tr_ 前缀检索使用右模糊前缀模式，普通片段保持包含匹配
    await storage.listTraces('u-1', { traceId: 'tr_abc123' });
    await storage.listTraces('u-1', { traceId: 'abc123' });
    expect(andWhereCalls).toContainEqual({
      clause: 'trace.traceId ILIKE :traceIdPattern',
      params: { traceIdPattern: 'tr_abc123%' },
    });
    expect(andWhereCalls).toContainEqual({
      clause: 'trace.traceId ILIKE :traceIdPattern',
      params: { traceIdPattern: '%abc123%' },
    });

    // 3. KPI 聚合统计 15s 短缓存命中与 finalizeTrace 即时失效
    const s1 = await storage.getTraceStats('u-1', { days: 7 });
    const s2 = await storage.getTraceStats('u-1', { days: 7 });
    expect(s1.totalTraces).toBe(10);
    expect(s2.successRate).toBe(90);
    expect(getRawOneMock).toHaveBeenCalledTimes(1);

    await storage.finalizeTrace({
      traceId: 'tr_001',
      userId: 'u-1',
      status: 'completed',
      durationMs: 300,
      totalPromptTokens: 10,
      totalCompletionTokens: 20,
      totalCredits: 0.1,
    });

    await storage.getTraceStats('u-1', { days: 7 });
    expect(getRawOneMock).toHaveBeenCalledTimes(2);
  });
});
