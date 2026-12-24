import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AiModelService } from '../../ai-provider/ai-model.service';
import { AgentRole } from '../../channel/entities/agent-role.entity';
import { AgentExecutorService } from '../../chat/services/agent-executor.service';
import {
  SwarmOrchestratorService,
  type SwarmTimelineEvent,
} from '../../chat/services/swarm-orchestrator.service';
import type { CompletionUsageStats } from '../../chat/types/completion.types';
import { HybridRagService } from '../../knowledge-base/services/hybrid-rag.service';
import { TraceContextService } from '../../observability/services/trace-context.service';
import { ToolRegistryService } from '../../tools/tools.registry.service';
import {
  DEFAULT_DAG_TIMEOUT_MS,
  MAX_LAYER_CONCURRENCY,
  validateDagGraph,
} from '../utils/dag-validator.util';
import { DagNodeRunnerService } from './dag-node-runner.service';
import {
  buildDagFinalResult,
  collectReadyNodeIds,
  propagateSkippedNodes,
} from './dag-scheduler.helper';
import {
  AsyncEventChannel,
  type DagExecutionOptions,
  type DagExecutionResult,
  type DagExecutionStreamEvent,
  type DagNodeRuntimeStatus,
  type DagNodeScopeEntry,
} from './dag-workflow-executor.types';

export type {
  DagExecutionOptions,
  DagExecutionResult,
  DagExecutionStreamEvent,
  DagNodeRuntimeStatus,
  DagNodeScopeEntry,
  DagNodeStatusEvent,
} from './dag-workflow-executor.types';

/**
 * 可视化 DAG 工作流拓扑调度与并发执行引擎
 * 支持 6 类节点原语、条件分支动态剪枝、同层 <=4 并发扇出与 90s 全局超时熔断
 */
@Injectable()
export class DagWorkflowExecutorService {
  private readonly nodeRunner: DagNodeRunnerService;

  constructor(
    private readonly agentExecutorService: AgentExecutorService,
    private readonly swarmOrchestratorService: SwarmOrchestratorService,
    private readonly toolRegistryService: ToolRegistryService,
    private readonly hybridRagService: HybridRagService,
    private readonly aiModelService: AiModelService,
    @InjectRepository(AgentRole)
    private readonly roleRepo: Repository<AgentRole>,
    @Optional()
    private readonly traceContext?: TraceContextService,
    @Optional() nodeRunner?: DagNodeRunnerService,
  ) {
    this.nodeRunner =
      nodeRunner ??
      new DagNodeRunnerService(
        this.agentExecutorService,
        this.swarmOrchestratorService,
        this.toolRegistryService,
        this.hybridRagService,
        this.roleRepo,
        this.traceContext,
      );
  }

  /**
   * 同步等待完整 DAG 执行收敛（供外部通道或非流式接口调用）
   */
  async execute(options: DagExecutionOptions): Promise<DagExecutionResult> {
    const events: DagExecutionStreamEvent[] = [];
    const { result } = await this.runInternal(options, (evt) => {
      events.push(evt);
    });
    return result;
  }

  /**
   * 流式执行 DAG，实时吐出每个并行节点的运行态、协同时间线及最终结果
   */
  async *executeStream(
    options: DagExecutionOptions,
  ): AsyncGenerator<DagExecutionStreamEvent, DagExecutionResult> {
    const channel = new AsyncEventChannel<DagExecutionStreamEvent>();
    let finalResult: DagExecutionResult | null = null;
    let executionError: unknown = null;

    const runPromise = this.runInternal(options, (evt) => channel.push(evt))
      .then(({ result }) => {
        finalResult = result;
      })
      .catch((err: unknown) => {
        executionError = err;
      })
      .finally(() => {
        channel.close();
      });

    for await (const evt of channel) {
      yield evt;
    }

    await runPromise;
    if (executionError) {
      throw executionError instanceof Error
        ? executionError
        : new Error(
            typeof executionError === 'string'
              ? executionError
              : JSON.stringify(executionError),
          );
    }

    return (
      finalResult || {
        content: '',
        status: 'failed',
        timeline: [],
        nodeStatuses: {},
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        durationMs: 0,
      }
    );
  }

  private async runInternal(
    options: DagExecutionOptions,
    onEvent: (event: DagExecutionStreamEvent) => void,
  ): Promise<{ result: DagExecutionResult }> {
    const startMs = Date.now();
    const topology = validateDagGraph(options.graph);
    const timeoutMs = Math.min(
      DEFAULT_DAG_TIMEOUT_MS,
      Math.max(5000, options.timeoutMs ?? DEFAULT_DAG_TIMEOUT_MS),
    );

    const abortController = new AbortController();
    const timeoutHandle = setTimeout(() => {
      abortController.abort(
        new Error(
          `工作流执行超时（超过 ${Math.round(timeoutMs / 1000)}s 安全熔断阈值）`,
        ),
      );
    }, timeoutMs);
    if (typeof timeoutHandle.unref === 'function') {
      timeoutHandle.unref();
    }

    const onExternalAbort = () => {
      abortController.abort(new Error('客户端中断工作流执行'));
    };
    if (options.abortSignal) {
      if (options.abortSignal.aborted) {
        onExternalAbort();
      } else {
        options.abortSignal.addEventListener('abort', onExternalAbort, {
          once: true,
        });
      }
    }

    const fallbackModelId = await this.resolveDefaultModelId(
      options.defaultModelId,
    );
    const timeline: SwarmTimelineEvent[] = [];
    const nodeStatuses: Record<string, DagNodeRuntimeStatus> = {};
    const stateMap = new Map<string, 'pending' | DagNodeRuntimeStatus>();
    const skippedEdgeIds = new Set<string>();
    const scope: Record<string, DagNodeScopeEntry> = {};
    const accumulatedUsage: CompletionUsageStats = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };

    for (const node of options.graph.nodes) {
      stateMap.set(node.id, 'pending');
    }

    const emitTimeline = (evt: SwarmTimelineEvent) => {
      timeline.push(evt);
      onEvent({ type: 'timeline', timelineEvent: evt });
    };

    try {
      while (true) {
        if (abortController.signal.aborted) {
          const reason =
            abortController.signal.reason instanceof Error
              ? abortController.signal.reason.message
              : '工作流已中止';
          throw new Error(reason);
        }

        // 先传播条件剪枝跳过的下游节点与失败传播
        await propagateSkippedNodes({
          topology,
          stateMap,
          nodeStatuses,
          skippedEdgeIds,
          scope,
          onEvent,
          traceContext: this.traceContext,
        });

        const readyNodeIds = collectReadyNodeIds({
          topology,
          stateMap,
          nodeStatuses,
          skippedEdgeIds,
        });
        if (readyNodeIds.length === 0) break;

        // 限制同层并发上限 <= 4
        for (
          let idx = 0;
          idx < readyNodeIds.length;
          idx += MAX_LAYER_CONCURRENCY
        ) {
          if (abortController.signal.aborted) {
            throw new Error('工作流执行已终止');
          }

          const batch = readyNodeIds.slice(idx, idx + MAX_LAYER_CONCURRENCY);
          await Promise.allSettled(
            batch.map(async (nodeId) => {
              const node = topology.nodeMap.get(nodeId)!;
              stateMap.set(nodeId, 'running');
              nodeStatuses[nodeId] = 'running';

              const nodeStartMs = Date.now();
              const label = node.data?.label || node.type;
              onEvent({
                type: 'node_status',
                event: {
                  nodeId,
                  nodeType: node.type,
                  label,
                  status: 'running',
                  modelId: node.data?.modelId || null,
                },
              });

              const timelineEvtId = `dag_${nodeId}_${nodeStartMs}`;
              if (node.type !== 'start' && node.type !== 'end') {
                emitTimeline({
                  id: timelineEvtId,
                  type: 'dag_node',
                  nodeId,
                  timestamp: nodeStartMs,
                  fromAgent: 'DAG 引擎',
                  toAgent: label,
                  modelId: node.data?.modelId || undefined,
                  task: node.data?.description || node.type.toUpperCase(),
                  status: 'running',
                });
              }

              try {
                const outcome = await this.nodeRunner.executeSingleNode(
                  node,
                  {
                    userId: options.userId,
                    input: options.input,
                    sessionId: options.sessionId,
                    fallbackModelId,
                    initialVariables: options.initialVariables,
                    allowHighRiskTools: options.allowHighRiskTools,
                  },
                  scope,
                  emitTimeline,
                );

                const durationMs = Date.now() - nodeStartMs;
                stateMap.set(nodeId, 'completed');
                nodeStatuses[nodeId] = 'completed';
                scope[nodeId] = { output: outcome.output, ...outcome.data };

                if (outcome.usage) {
                  accumulatedUsage.promptTokens +=
                    outcome.usage.promptTokens || 0;
                  accumulatedUsage.completionTokens +=
                    outcome.usage.completionTokens || 0;
                  accumulatedUsage.totalTokens =
                    accumulatedUsage.promptTokens +
                    accumulatedUsage.completionTokens;
                }

                // 若为条件节点，按命中 Handle 剪枝未选中分支
                if (node.type === 'condition') {
                  const matchedHandle = outcome.matchedHandle || 'else';
                  const outs = topology.outgoingEdges.get(nodeId) || [];
                  for (const edge of outs) {
                    const edgeHandle = edge.sourceHandle || 'else';
                    if (edgeHandle !== matchedHandle) {
                      skippedEdgeIds.add(edge.id);
                    }
                  }
                }

                const snippet = (outcome.output || '').slice(0, 160);
                onEvent({
                  type: 'node_status',
                  event: {
                    nodeId,
                    nodeType: node.type,
                    label,
                    status: 'completed',
                    modelId: outcome.modelId ?? node.data?.modelId ?? null,
                    durationMs,
                    outputSnippet: snippet,
                  },
                });

                if (node.type !== 'start' && node.type !== 'end') {
                  const existingTimeline = timeline.find(
                    (t) => t.id === timelineEvtId,
                  );
                  if (existingTimeline) {
                    existingTimeline.status = 'completed';
                    existingTimeline.durationMs = durationMs;
                    existingTimeline.outputSnippet = snippet;
                    existingTimeline.modelId =
                      outcome.modelId || existingTimeline.modelId;
                    onEvent({
                      type: 'timeline',
                      timelineEvent: { ...existingTimeline },
                    });
                  }
                }
              } catch (err: unknown) {
                const errMsg = err instanceof Error ? err.message : String(err);
                const durationMs = Date.now() - nodeStartMs;
                stateMap.set(nodeId, 'failed');
                nodeStatuses[nodeId] = 'failed';
                scope[nodeId] = { output: '', error: errMsg };

                onEvent({
                  type: 'node_status',
                  event: {
                    nodeId,
                    nodeType: node.type,
                    label,
                    status: 'failed',
                    durationMs,
                    error: errMsg,
                  },
                });

                const existingTimeline = timeline.find(
                  (t) => t.id === timelineEvtId,
                );
                if (existingTimeline) {
                  existingTimeline.status = 'failed';
                  existingTimeline.durationMs = durationMs;
                  existingTimeline.outputSnippet = errMsg;
                  onEvent({
                    type: 'timeline',
                    timelineEvent: { ...existingTimeline },
                  });
                }
              }
            }),
          );
        }
      }

      return {
        result: buildDagFinalResult({
          options,
          topology,
          stateMap,
          nodeStatuses,
          scope,
          timeline,
          accumulatedUsage,
          startMs,
          emitTimeline,
        }),
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const isAborted =
        abortController.signal.aborted || /中止|abort|超时/i.test(message);
      return {
        result: {
          content: '',
          status: isAborted ? 'aborted' : 'failed',
          timeline,
          nodeStatuses,
          usage: accumulatedUsage,
          durationMs: Date.now() - startMs,
          error: message,
        },
      };
    } finally {
      clearTimeout(timeoutHandle);
      if (options.abortSignal) {
        options.abortSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  private async resolveDefaultModelId(preferred?: string): Promise<string> {
    if (preferred?.trim()) {
      return preferred.trim();
    }
    try {
      const models = await this.aiModelService.findActiveModels(true, 'chat');
      const chatModels = models.filter(
        (m) => m.category === 'chat' && m.isActive,
      );
      const picked =
        chatModels.find((m) => m.isDefault) ||
        chatModels[0] ||
        models.find((m) => m.isDefault && m.isActive);
      return picked?.modelId || 'GLM-5';
    } catch {
      return 'GLM-5';
    }
  }
}
