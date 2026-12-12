import type { SwarmTimelineEvent } from '../services/swarm-orchestrator.service';
import type { SearchSource } from '../../web-search/types/web-search.types';
import type {
  CompletionUsageStats,
  StreamingToolCallEvent,
} from './completion.types';
import type {
  AssistantReasoningMode,
  AssistantReasoningSource,
} from '../utils/assistant-content.util';

/**
 * 后台流式运行状态机
 */
export type ChatStreamRunStatus =
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'cancelled'
  | 'error';

/**
 * 后台流式快照中的思考状态（兼容中断态）
 */
export interface ChatStreamRunReasoning {
  mode: AssistantReasoningMode;
  source: AssistantReasoningSource;
  title?: string;
  content: string;
  status: 'streaming' | 'done' | 'stopped';
}

/**
 * 后台流式运行完整状态快照（用于 Redis 持久化、F5 断线重连与多标签页恢复）
 */
export interface ChatStreamRunSnapshot {
  runId: string;
  sessionId: string;
  userId: string;
  userMessage: string;
  model: string;
  status: ChatStreamRunStatus;
  startedAt: number;
  updatedAt: number;
  lastSeq: number;
  traceId: string | null;
  content: string;
  reasoning: ChatStreamRunReasoning | null;
  toolCalls: StreamingToolCallEvent[];
  agentTimeline: SwarmTimelineEvent[];
  sources: SearchSource[];
  searchQuery?: string;
  searchStatus?: 'searching' | 'done';
  memoryRecall?: {
    recalledCount: number;
    hasCoreProfile: boolean;
    items: Array<{
      id: string;
      category: string;
      content: string;
      dateKey: string;
    }>;
  } | null;
  steers: Array<{
    id: string;
    message: string;
    loopIndex: number;
    timestamp: number;
  }>;
  failover?: Record<string, unknown> | null;
  usage?: CompletionUsageStats;
  charge?: {
    id: string;
    clientRequestId: string;
    modelId: string;
    billingMode: string;
    credits: number;
    status: string;
  };
  creditsSnapshot?: {
    total: number;
    consumed: number;
    remaining: number;
    reserved: number;
  };
  durationMs?: number;
  error?: string | null;
}

/**
 * 轻量活跃运行摘要（供 GET /chat/runs/active 返回并驱动侧边栏脉冲提示）
 */
export interface ChatStreamRunSummary {
  runId: string;
  sessionId: string;
  status: ChatStreamRunStatus;
  model: string;
  startedAt: number;
  updatedAt: number;
  lastSeq: number;
  hasPendingApproval: boolean;
}

/**
 * 带单调递增序号的 SSE 广播事件
 */
export interface SequencedStreamEvent {
  seq: number;
  runId: string;
  sessionId: string;
  payload: Record<string, unknown>;
}
