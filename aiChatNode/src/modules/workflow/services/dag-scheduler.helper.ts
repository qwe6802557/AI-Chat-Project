import type { SwarmTimelineEvent } from '../../chat/services/swarm-orchestrator.service';
import type { CompletionUsageStats } from '../../chat/types/completion.types';
import type { TraceContextService } from '../../observability/services/trace-context.service';
import type { validateDagGraph } from '../utils/dag-validator.util';
import type {
  DagExecutionOptions,
  DagExecutionResult,
  DagExecutionStreamEvent,
  DagNodeRuntimeStatus,
  DagNodeScopeEntry,
} from './dag-workflow-executor.types';

export type ValidatedDagTopology = ReturnType<typeof validateDagGraph>;

/**
 * 传播条件剪枝跳过的下游节点，并在 Trace 中记录 skipped 节点
 */
export async function propagateSkippedNodes(params: {
  topology: ValidatedDagTopology;
  stateMap: Map<string, 'pending' | DagNodeRuntimeStatus>;
  nodeStatuses: Record<string, DagNodeRuntimeStatus>;
  skippedEdgeIds: Set<string>;
  scope: Record<string, DagNodeScopeEntry>;
  onEvent: (event: DagExecutionStreamEvent) => void;
  traceContext?: TraceContextService;
}): Promise<void> {
  const {
    topology,
    stateMap,
    nodeStatuses,
    skippedEdgeIds,
    scope,
    onEvent,
    traceContext,
  } = params;

  let propagated = true;
  while (propagated) {
    propagated = false;
    for (const nodeId of topology.topologicalOrder) {
      if (stateMap.get(nodeId) !== 'pending') continue;
      const incoming = topology.incomingEdges.get(nodeId) || [];
      if (incoming.length === 0) continue;

      const allIncomingSkipped = incoming.every(
        (edge) =>
          skippedEdgeIds.has(edge.id) ||
          stateMap.get(edge.source) === 'skipped',
      );
      if (!allIncomingSkipped) continue;

      stateMap.set(nodeId, 'skipped');
      nodeStatuses[nodeId] = 'skipped';
      const node = topology.nodeMap.get(nodeId)!;
      for (const out of topology.outgoingEdges.get(nodeId) || []) {
        skippedEdgeIds.add(out.id);
      }
      scope[nodeId] = { output: '', skipped: true };
      onEvent({
        type: 'node_status',
        event: {
          nodeId,
          nodeType: node.type,
          label: node.data?.label || node.type,
          status: 'skipped',
        },
      });
      await traceContext?.recordInstantSpan({
        spanType: 'dag_node',
        nodeId,
        name: `Node · ${node.data?.label || node.type}`,
        status: 'skipped',
        input: null,
        output: '条件分支未命中，已跳过',
      });
      propagated = true;
    }
  }
}

/**
 * 收集入边已全部就绪（无上游失败）的待执行节点 ID 列表
 */
export function collectReadyNodeIds(params: {
  topology: ValidatedDagTopology;
  stateMap: Map<string, 'pending' | DagNodeRuntimeStatus>;
  nodeStatuses: Record<string, DagNodeRuntimeStatus>;
  skippedEdgeIds: Set<string>;
}): string[] {
  const { topology, stateMap, nodeStatuses, skippedEdgeIds } = params;
  const readyNodeIds: string[] = [];

  for (const nodeId of topology.topologicalOrder) {
    if (stateMap.get(nodeId) !== 'pending') continue;
    const incoming = topology.incomingEdges.get(nodeId) || [];
    if (incoming.length === 0) {
      readyNodeIds.push(nodeId);
      continue;
    }

    const activeIncoming = incoming.filter(
      (edge) => !skippedEdgeIds.has(edge.id),
    );
    if (activeIncoming.length === 0) continue;

    const hasFailedUpstream = activeIncoming.some(
      (edge) => stateMap.get(edge.source) === 'failed',
    );
    if (hasFailedUpstream) {
      stateMap.set(nodeId, 'failed');
      nodeStatuses[nodeId] = 'failed';
      continue;
    }

    const allActiveCompleted = activeIncoming.every(
      (edge) => stateMap.get(edge.source) === 'completed',
    );
    if (allActiveCompleted) {
      readyNodeIds.push(nodeId);
    }
  }
  return readyNodeIds;
}

/**
 * 定位激活完成的 End 节点并汇总最终 DAG 执行结果
 */
export function buildDagFinalResult(params: {
  options: DagExecutionOptions;
  topology: ValidatedDagTopology;
  stateMap: Map<string, 'pending' | DagNodeRuntimeStatus>;
  nodeStatuses: Record<string, DagNodeRuntimeStatus>;
  scope: Record<string, DagNodeScopeEntry>;
  timeline: SwarmTimelineEvent[];
  accumulatedUsage: CompletionUsageStats;
  startMs: number;
  emitTimeline: (evt: SwarmTimelineEvent) => void;
}): DagExecutionResult {
  const {
    options,
    topology,
    stateMap,
    nodeStatuses,
    scope,
    timeline,
    accumulatedUsage,
    startMs,
    emitTimeline,
  } = params;

  const completedEndNode = topology.endNodes.find(
    (n) => stateMap.get(n.id) === 'completed',
  );
  const anyFailedNode = options.graph.nodes.find(
    (n) => stateMap.get(n.id) === 'failed',
  );

  if (!completedEndNode && anyFailedNode) {
    const errMsg =
      scope[anyFailedNode.id]?.error ||
      `节点 [${anyFailedNode.data?.label || anyFailedNode.id}] 执行失败`;
    return {
      content: '',
      status: 'failed',
      timeline,
      nodeStatuses,
      usage: accumulatedUsage,
      durationMs: Date.now() - startMs,
      error: errMsg,
    };
  }

  let finalContent = '';
  if (completedEndNode) {
    finalContent = String(scope[completedEndNode.id]?.output || '').trim();
  }
  if (!finalContent) {
    for (const id of [...topology.topologicalOrder].reverse()) {
      if (stateMap.get(id) === 'completed' && scope[id]?.output) {
        finalContent = String(scope[id].output);
        break;
      }
    }
  }

  emitTimeline({
    id: `dag_conclude_${Date.now()}`,
    type: 'conclude',
    timestamp: Date.now(),
    fromAgent: 'DAG 引擎',
    toAgent: '用户',
    status: 'completed',
    durationMs: Date.now() - startMs,
  });

  return {
    content: finalContent || '工作流执行完成，暂无文本输出。',
    status: 'completed',
    timeline,
    nodeStatuses,
    usage: accumulatedUsage,
    durationMs: Date.now() - startMs,
  };
}
