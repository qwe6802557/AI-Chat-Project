import type {
  CompletionChunk,
  CompletionUsageStats,
} from '../types/completion.types';
import type { SwarmTimelineEvent } from './swarm-orchestrator.service';
import {
  upsertStreamingToolCall,
  type LocalStreamRun,
} from './stream-run.helper';

export interface StreamChunkConsumeState {
  modelId: string;
  finalFinishReason: string | null;
  finalUsage?: CompletionUsageStats;
  reasoningBuffer: string;
}

export type StreamEventEmitter = (
  run: LocalStreamRun,
  payload: Record<string, unknown>,
  flushSnapshotImmediately: boolean,
) => void;

/**
 * 将单条 LLM / 工具调用流式分片归并至运行快照并触发广播
 */
export function applyRunStreamChunk(
  run: LocalStreamRun,
  sessionId: string,
  chunk: CompletionChunk,
  state: StreamChunkConsumeState,
  emitEvent: StreamEventEmitter,
): void {
  if (chunk.finish_reason) {
    state.finalFinishReason = chunk.finish_reason;
  }
  if (chunk.usage) {
    state.finalUsage = chunk.usage;
    run.snapshot.usage = chunk.usage;
  }

  switch (chunk.type) {
    case 'failover_notice': {
      run.snapshot.failover =
        (chunk.failover as unknown as Record<string, unknown>) || null;
      if (chunk.failover?.activeModelId) {
        state.modelId = chunk.failover.activeModelId;
        run.snapshot.model = state.modelId;
      }
      emitEvent(
        run,
        { type: 'failover_notice', sessionId, failover: chunk.failover },
        true,
      );
      return;
    }
    case 'tool_call_start':
    case 'tool_call_result':
    case 'tool_approval_required': {
      const toolCall = chunk.toolCall;
      if (!toolCall) return;
      upsertStreamingToolCall(run.snapshot.toolCalls, toolCall);
      if (chunk.type === 'tool_approval_required') {
        run.snapshot.status = 'awaiting_approval';
      } else if (
        run.snapshot.status === 'awaiting_approval' &&
        !run.snapshot.toolCalls.some((t) => t.status === 'pending_approval')
      ) {
        run.snapshot.status = 'running';
      }
      emitEvent(run, { type: chunk.type, sessionId, toolCall }, true);
      return;
    }
    case 'agent_timeline_event': {
      const timelineEvt = chunk.timelineEvent as SwarmTimelineEvent | undefined;
      if (!timelineEvt?.id) return;
      const idx = run.snapshot.agentTimeline.findIndex(
        (t) => t.id === timelineEvt.id,
      );
      if (idx >= 0) run.snapshot.agentTimeline[idx] = timelineEvt;
      else run.snapshot.agentTimeline.push(timelineEvt);
      emitEvent(
        run,
        { type: 'agent_timeline_event', sessionId, timelineEvent: timelineEvt },
        true,
      );
      return;
    }
    case 'steer_applied': {
      if (!chunk.steer) return;
      run.snapshot.steers.push(chunk.steer);
      emitEvent(
        run,
        { type: 'steer_applied', sessionId, steer: chunk.steer },
        true,
      );
      return;
    }
    case 'memory_recalled': {
      if (!chunk.memoryRecall) return;
      run.snapshot.memoryRecall = chunk.memoryRecall;
      emitEvent(
        run,
        {
          type: 'memory_recalled',
          sessionId,
          memoryRecall: chunk.memoryRecall,
        },
        true,
      );
      return;
    }
    case 'reasoning_start': {
      run.snapshot.reasoning = {
        mode: chunk.reasoning?.mode || 'raw',
        source: chunk.reasoning?.source || 'extracted_tag',
        title: chunk.reasoning?.title,
        content: '',
        status: 'streaming',
      };
      emitEvent(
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
      return;
    }
    case 'reasoning_delta': {
      const delta = chunk.delta?.content || chunk.reasoning?.content || '';
      if (!delta) return;
      state.reasoningBuffer += delta;
      if (!run.snapshot.reasoning) {
        run.snapshot.reasoning = {
          mode: chunk.reasoning?.mode || 'raw',
          source: chunk.reasoning?.source || 'provider_block',
          title: chunk.reasoning?.title,
          content: state.reasoningBuffer,
          status: 'streaming',
        };
      } else {
        run.snapshot.reasoning.content = state.reasoningBuffer;
      }
      emitEvent(run, { type: 'reasoning_delta', sessionId, delta }, false);
      return;
    }
    case 'reasoning_done': {
      if (run.snapshot.reasoning) {
        run.snapshot.reasoning.content = state.reasoningBuffer;
        run.snapshot.reasoning.status = 'done';
      }
      emitEvent(run, { type: 'reasoning_done', sessionId }, true);
      return;
    }
    case 'answer_delta':
    default: {
      const delta = chunk.delta?.content || '';
      if (!delta) return;
      run.snapshot.content += delta;
      emitEvent(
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
  }
}
