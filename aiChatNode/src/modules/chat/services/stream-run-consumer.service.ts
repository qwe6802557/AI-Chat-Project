import { Injectable, Optional } from '@nestjs/common';
import { TraceContextService } from '../../observability/services/trace-context.service';
import { ChatService } from '../chat.service';
import {
  applyRunStreamChunk,
  type StreamChunkConsumeState,
  type StreamEventEmitter,
} from './stream-run-chunk.helper';
import {
  formatStreamErrorMessage,
  resolveEmptyStreamReason,
  type LocalStreamRun,
} from './stream-run.helper';

export interface StreamRunConsumerCallbacks {
  emitEvent: StreamEventEmitter;
  finalizeRunLifecycle: (run: LocalStreamRun) => Promise<void>;
}

/**
 * 后台流式消费器服务
 * 负责将 LLM / 工具调用流分片收敛为运行快照、持久化落库与积分结算/退费
 */
@Injectable()
export class StreamRunConsumerService {
  constructor(
    private readonly chatService: ChatService,
    @Optional()
    private readonly traceContext?: TraceContextService,
  ) {}

  /** 消费后台流式上下文直至完成、取消或错误终态 */
  async consumeRunStream(
    run: LocalStreamRun,
    streamContext: Awaited<ReturnType<ChatService['createStream']>>,
    activeTraceId: string | null,
    attachmentIds: string[],
    callbacks: StreamRunConsumerCallbacks,
  ): Promise<void> {
    const { sessionId, userId, userMessage } = streamContext;
    const state: StreamChunkConsumeState = {
      modelId: streamContext.modelId,
      finalFinishReason: null,
      reasoningBuffer: '',
    };
    let chargeFinalized = false;

    try {
      if (activeTraceId) {
        callbacks.emitEvent(
          run,
          { type: 'trace_started', sessionId, traceId: activeTraceId },
          true,
        );
      }

      if (streamContext.searchResult) {
        run.snapshot.searchStatus = 'searching';
        run.snapshot.searchQuery = streamContext.searchResult.query;
        callbacks.emitEvent(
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
          callbacks.emitEvent(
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
        applyRunStreamChunk(run, sessionId, chunk, state, callbacks.emitEvent);
      }

      if (run.cancelRequested || run.abortController.signal.aborted) {
        const reason = run.cancelReason || '用户主动停止生成，释放预占积分';
        await this.chatService.releaseReservedChatChargeSafely({
          userId,
          clientRequestId: run.runId,
          sessionId,
          failureReason: reason,
        });
        chargeFinalized = true;
        this.markCancelledAndEmit(run, sessionId, reason, callbacks);
        await callbacks.finalizeRunLifecycle(run);
        return;
      }

      const durationMs = Date.now() - run.snapshot.startedAt;
      run.snapshot.durationMs = durationMs;

      if (!run.snapshot.content.trim()) {
        const emptyReason = resolveEmptyStreamReason({
          finishReason: state.finalFinishReason,
          hasReasoning: state.reasoningBuffer.trim().length > 0,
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
        callbacks.emitEvent(
          run,
          {
            type: 'error',
            sessionId,
            traceId: activeTraceId || null,
            error: emptyReason,
          },
          true,
        );
        await callbacks.finalizeRunLifecycle(run);
        return;
      }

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
              state.modelId,
              state.finalUsage,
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
              state.modelId,
              state.finalUsage,
              attachmentIds,
              durationMs,
              streamContext.searchResult?.sources || null,
              streamContext.toolExecutions || null,
            );
      chargeFinalized = true;

      run.snapshot.status = 'completed';
      run.snapshot.charge = finalizeResult.charge;
      run.snapshot.creditsSnapshot = finalizeResult.creditsSnapshot;

      callbacks.emitEvent(
        run,
        {
          type: 'done',
          delta: '',
          finish_reason: state.finalFinishReason || 'stop',
          sessionId,
          traceId: activeTraceId || null,
          message: run.snapshot.content,
          reasoning: persistedReasoning,
          model: state.modelId,
          failover: run.snapshot.failover || null,
          usage: state.finalUsage,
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

      await callbacks.finalizeRunLifecycle(run);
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
        this.markCancelledAndEmit(
          run,
          sessionId,
          run.cancelReason || '已停止生成',
          callbacks,
        );
        await callbacks.finalizeRunLifecycle(run);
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

      const formattedError = formatStreamErrorMessage(error);
      run.snapshot.status = 'error';
      run.snapshot.error = formattedError;
      callbacks.emitEvent(
        run,
        {
          type: 'error',
          sessionId,
          traceId: activeTraceId || null,
          error: formattedError,
        },
        true,
      );
      await callbacks.finalizeRunLifecycle(run);
    }
  }

  private markCancelledAndEmit(
    run: LocalStreamRun,
    sessionId: string,
    reason: string,
    callbacks: StreamRunConsumerCallbacks,
  ): void {
    run.snapshot.status = 'cancelled';
    if (run.snapshot.reasoning?.status === 'streaming') {
      run.snapshot.reasoning.status = 'stopped';
    }
    if (run.snapshot.durationMs === undefined) {
      run.snapshot.durationMs = Date.now() - run.snapshot.startedAt;
    }
    callbacks.emitEvent(
      run,
      { type: 'cancelled', sessionId, runId: run.runId, reason },
      true,
    );
  }
}
