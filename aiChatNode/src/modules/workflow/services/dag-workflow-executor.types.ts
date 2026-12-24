import type { SwarmTimelineEvent } from '../../chat/services/swarm-orchestrator.service';
import type { CompletionUsageStats } from '../../chat/types/completion.types';
import type {
  DagWorkflowGraph,
  DagWorkflowNode,
} from '../entities/agent-workflow.entity';

/** DAG 节点运行态枚举 */
export type DagNodeRuntimeStatus =
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped';

/** DAG 节点状态变更事件载荷 */
export interface DagNodeStatusEvent {
  nodeId: string;
  nodeType: DagWorkflowNode['type'];
  label: string;
  status: DagNodeRuntimeStatus;
  modelId?: string | null;
  durationMs?: number;
  outputSnippet?: string;
  error?: string;
}

/** DAG 流式执行推送事件联合类型 */
export type DagExecutionStreamEvent =
  | { type: 'node_status'; event: DagNodeStatusEvent }
  | { type: 'timeline'; timelineEvent: SwarmTimelineEvent };

/** DAG 工作流执行入参 */
export interface DagExecutionOptions {
  graph: DagWorkflowGraph;
  userId: string;
  input: string;
  sessionId?: string;
  defaultModelId?: string;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  initialVariables?: Record<string, string>;
  /**
   * 是否允许在无交互审批的自动化 DAG 中放行 requiresApproval=true 的高风险工具（默认 false 自动拦截）
   */
  allowHighRiskTools?: boolean;
}

/** 单节点写入上下文作用域的变量快照 */
export interface DagNodeScopeEntry {
  output?: string;
  input?: string;
  data?: Record<string, unknown>;
  error?: string;
  [key: string]: unknown;
}

/** DAG 执行最终收敛结果 */
export interface DagExecutionResult {
  content: string;
  status: 'completed' | 'failed' | 'aborted';
  timeline: SwarmTimelineEvent[];
  nodeStatuses: Record<string, DagNodeRuntimeStatus>;
  usage: CompletionUsageStats;
  durationMs: number;
  error?: string;
}

/** 单节点执行器输出结构 */
export interface DagNodeOutcome {
  output: string;
  data: Record<string, unknown>;
  modelId?: string | null;
  usage?: CompletionUsageStats;
  matchedHandle?: string;
}

/** 单节点执行共享上下文 */
export interface DagNodeExecutionContext {
  userId: string;
  input: string;
  sessionId?: string;
  fallbackModelId: string;
  initialVariables?: Record<string, string>;
  allowHighRiskTools?: boolean;
}

/**
 * 轻量异步事件队列，使 Promise.allSettled 并行分支能实时推送 SSE 状态事件
 */
export class AsyncEventChannel<T> {
  private readonly buffer: T[] = [];
  private waiter: (() => void) | null = null;
  private ended = false;

  push(item: T): void {
    if (this.ended) return;
    this.buffer.push(item);
    if (this.waiter) {
      const wake = this.waiter;
      this.waiter = null;
      wake();
    }
  }

  close(): void {
    this.ended = true;
    if (this.waiter) {
      const wake = this.waiter;
      this.waiter = null;
      wake();
    }
  }

  async *[Symbol.asyncIterator](): AsyncIterableIterator<T> {
    while (true) {
      if (this.buffer.length > 0) {
        yield this.buffer.shift()!;
        continue;
      }
      if (this.ended) {
        return;
      }
      await new Promise<void>((resolve) => {
        this.waiter = resolve;
      });
    }
  }
}
