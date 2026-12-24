import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AgentRole } from '../../channel/entities/agent-role.entity';
import { ToolRegistryService } from '../../tools/tools.registry.service';
import type { ToolExecutionRecord } from '../../tools/types/tools.types';
import { WorkflowService } from '../../workflow/services/workflow.service';
import type { CreateChatDto } from '../dto';
import type { PreparedConversationTurn } from '../types/chat-service.types';
import type {
  CompletionChunk,
  CompletionResponse,
  CompletionUsageStats,
} from '../types/completion.types';
import { AgentStreamExecutorService } from './agent-stream-executor.service';
import { AIClientService } from './ai-client.service';
import {
  SwarmOrchestratorService,
  type SwarmTimelineEvent,
} from './swarm-orchestrator.service';

interface ToolCallEntry {
  id?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

/**
 * 对话回合执行编排服务
 * 统一调度工作流、Swarm 团队协同与 ReAct 工具调用（同步与流式双模式）
 */
@Injectable()
export class ChatTurnOrchestratorService {
  constructor(
    private readonly aiClientService: AIClientService,
    private readonly toolRegistryService: ToolRegistryService,
    private readonly agentStreamExecutorService: AgentStreamExecutorService,
    @Optional()
    private readonly swarmOrchestratorService?: SwarmOrchestratorService,
    @Optional()
    @InjectRepository(AgentRole)
    private readonly agentRoleRepo?: Repository<AgentRole>,
    @Optional()
    @Inject(forwardRef(() => WorkflowService))
    private readonly workflowService?: WorkflowService,
  ) {}

  /** 解析模型返回的工具调用 JSON 参数 */
  private parseToolCallArgs(rawArgs?: string): Record<string, unknown> {
    if (!rawArgs) return {};
    try {
      const parsed: unknown = JSON.parse(rawArgs);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return { value: parsed };
    } catch {
      return { raw: rawArgs };
    }
  }

  /** 执行同步聊天回合（优先工作流，其次 Swarm 团队，最后 ReAct 工具循环） */
  async executeSyncTurn(
    turn: PreparedConversationTurn,
    createChatDto: CreateChatDto,
    toolExecutionRecords: ToolExecutionRecord[],
  ): Promise<{
    lastCompletion: CompletionResponse;
    accumulatedUsage: CompletionUsageStats;
    collectedTimeline: SwarmTimelineEvent[] | null;
  }> {
    let lastCompletion: CompletionResponse | null = null;
    let accumulatedUsage: CompletionUsageStats = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };
    let collectedTimeline: SwarmTimelineEvent[] | null = null;

    if (turn.effectiveWorkflowId && this.workflowService) {
      const wfRes = await this.workflowService.executePublishedWorkflow({
        userId: turn.userId,
        workflowId: turn.effectiveWorkflowId,
        input: createChatDto.message,
        sessionId: turn.sessionId,
        defaultModelId: turn.chargeModel.modelId,
      });
      if (wfRes.status !== 'completed') {
        throw new BadRequestException(wfRes.error || '工作流执行失败');
      }
      lastCompletion = {
        content: wfRes.content,
        model: turn.chargeModel.modelId,
        usage: wfRes.usage,
      };
      accumulatedUsage = wfRes.usage;
      collectedTimeline = wfRes.timeline.length > 0 ? wfRes.timeline : null;
    } else if (
      turn.selectedRole?.isTeam &&
      turn.selectedRole.teamConfig?.subAgentRoleIds?.length &&
      this.swarmOrchestratorService &&
      this.agentRoleRepo
    ) {
      const subRoles = await this.agentRoleRepo.find({
        where: {
          id: In(turn.selectedRole.teamConfig.subAgentRoleIds),
          userId: turn.userId,
        },
      });
      if (subRoles.length > 0) {
        const swarmRes = await this.swarmOrchestratorService.execute({
          teamRole: turn.selectedRole,
          subAgentRoles: subRoles,
          userMessage: createChatDto.message,
          messages: turn.messages,
          defaultModelId: turn.chargeModel.modelId,
          context: {
            userId: turn.userId,
            sessionId: turn.sessionId,
            userMessage: createChatDto.message,
          },
        });
        lastCompletion = {
          content: swarmRes.content,
          model: turn.chargeModel.modelId,
          usage: swarmRes.usage,
        };
        accumulatedUsage = swarmRes.usage;
        collectedTimeline =
          swarmRes.timeline.length > 0 ? swarmRes.timeline : null;
      }
    }

    if (!lastCompletion) {
      let loopCount = 0;
      const maxReactLoops = turn.isDataPptActive ? 10 : 3;

      while (loopCount <= maxReactLoops) {
        const roundTools =
          loopCount < maxReactLoops && turn.openAiTools.length > 0
            ? turn.openAiTools
            : undefined;
        const completion = await this.aiClientService.createChatCompletion(
          turn.chargeModel.modelId,
          turn.messages,
          {
            temperature: createChatDto.temperature,
            maxTokens: createChatDto.maxTokens,
            tools: roundTools,
          },
        );

        lastCompletion = completion;
        accumulatedUsage.promptTokens += completion.usage?.promptTokens || 0;
        accumulatedUsage.completionTokens +=
          completion.usage?.completionTokens || 0;
        accumulatedUsage.totalTokens =
          accumulatedUsage.promptTokens + accumulatedUsage.completionTokens;

        const toolCalls = (completion.toolCalls || []) as ToolCallEntry[];
        if (toolCalls.length === 0) {
          break;
        }

        turn.messages.push({
          role: 'assistant',
          content: completion.content || '',
          tool_calls: completion.toolCalls,
        });

        for (const tc of toolCalls) {
          const fnName = tc.function?.name || '';
          const parsedArgs = this.parseToolCallArgs(tc.function?.arguments);

          const execRecord = await this.toolRegistryService.executeTool(
            fnName,
            parsedArgs,
            {
              userId: turn.userId,
              sessionId: turn.sessionId,
              userMessage: createChatDto.message,
              attachmentIds: turn.attachmentIds,
              toolCallId: tc.id,
              pptStyle: createChatDto.pptStyle,
            },
          );
          execRecord.id = tc.id || execRecord.id;
          execRecord.callType = 'model_function_call';
          toolExecutionRecords.push(execRecord);

          turn.messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            name: fnName,
            content:
              execRecord.result.status === 'success'
                ? typeof execRecord.result.output === 'string'
                  ? execRecord.result.output
                  : JSON.stringify(execRecord.result.output)
                : `工具执行失败: ${execRecord.result.error}`,
          });
        }

        loopCount++;
      }
    }

    return {
      lastCompletion: lastCompletion!,
      accumulatedUsage,
      collectedTimeline,
    };
  }

  /** 解析并构建流式聊天回合的异步迭代器（工作流 / Swarm / Agent ReAct） */
  async resolveTurnStream(
    turn: PreparedConversationTurn,
    createChatDto: CreateChatDto,
    sessionId: string,
    toolExecutionRecords: ToolExecutionRecord[],
    abortSignal?: AbortSignal,
  ): Promise<AsyncIterable<CompletionChunk>> {
    if (turn.effectiveWorkflowId && this.workflowService) {
      const wfService = this.workflowService;
      const workflowId = turn.effectiveWorkflowId;
      return this.createOrchestratedStream(async (emitTimeline) => {
        const res = await wfService.executePublishedWorkflow({
          userId: turn.userId,
          workflowId,
          input: createChatDto.message,
          sessionId,
          defaultModelId: turn.chargeModel.modelId,
          abortSignal,
          onEvent: (evt) => {
            if (evt.type === 'timeline') {
              emitTimeline(evt.timelineEvent);
            }
          },
        });
        if (res.status !== 'completed') {
          throw new BadRequestException(res.error || '工作流执行失败');
        }
        return { content: res.content, usage: res.usage };
      });
    }

    if (
      turn.selectedRole?.isTeam &&
      turn.selectedRole.teamConfig?.subAgentRoleIds?.length &&
      this.swarmOrchestratorService &&
      this.agentRoleRepo
    ) {
      const subRoles = await this.agentRoleRepo.find({
        where: {
          id: In(turn.selectedRole.teamConfig.subAgentRoleIds),
          userId: turn.userId,
        },
      });
      if (subRoles.length > 0) {
        const swarmSvc = this.swarmOrchestratorService;
        const teamRole = turn.selectedRole;
        return this.createOrchestratedStream(async (emitTimeline) => {
          const res = await swarmSvc.execute({
            teamRole,
            subAgentRoles: subRoles,
            userMessage: createChatDto.message,
            messages: turn.messages,
            defaultModelId: turn.chargeModel.modelId,
            context: {
              userId: turn.userId,
              sessionId,
              userMessage: createChatDto.message,
            },
            onTimelineEvent: emitTimeline,
          });
          return { content: res.content, usage: res.usage };
        });
      }
    }

    return this.agentStreamExecutorService.executeStream({
      modelId: turn.chargeModel.modelId,
      initialMessages: turn.messages,
      tools: turn.openAiTools.length > 0 ? turn.openAiTools : undefined,
      options: {
        temperature: createChatDto.temperature,
        maxTokens: createChatDto.maxTokens,
        abortSignal,
      },
      context: {
        userId: turn.userId,
        sessionId,
        userMessage: createChatDto.message,
        attachmentIds: turn.attachmentIds,
        pptStyle: createChatDto.pptStyle,
      },
      toolExecutionRecords,
      maxLoops: turn.isDataPptActive ? 10 : undefined,
      timeoutMs: turn.isDataPptActive ? 180000 : undefined,
    });
  }

  /** 将回调式多智能体/工作流执行器桥接为统一 SSE CompletionChunk 流 */
  private createOrchestratedStream(
    runner: (
      emitTimeline: (evt: SwarmTimelineEvent) => void,
    ) => Promise<{ content: string; usage?: CompletionUsageStats }>,
  ): AsyncIterable<CompletionChunk> {
    return {
      async *[Symbol.asyncIterator]() {
        const queue: CompletionChunk[] = [];
        let wake: (() => void) | null = null;
        let finished = false;
        let runError: unknown = null;

        const enqueue = (chunk: CompletionChunk) => {
          queue.push(chunk);
          if (wake) {
            const fn = wake;
            wake = null;
            fn();
          }
        };

        const outcomeHolder: {
          value: { content: string; usage?: CompletionUsageStats } | null;
        } = { value: null };

        void runner((timelineEvent) => {
          enqueue({ type: 'agent_timeline_event', timelineEvent });
        })
          .then((outcome) => {
            outcomeHolder.value = outcome;
          })
          .catch((err: unknown) => {
            runError = err;
          })
          .finally(() => {
            finished = true;
            if (wake) {
              const fn = wake;
              wake = null;
              fn();
            }
          });

        while (!finished || queue.length > 0) {
          if (queue.length > 0) {
            yield queue.shift()!;
            continue;
          }
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }

        if (runError) {
          throw runError instanceof Error
            ? runError
            : new Error(
                typeof runError === 'string'
                  ? runError
                  : JSON.stringify(runError),
              );
        }

        const resolvedOutcome = outcomeHolder.value;
        if (resolvedOutcome?.content) {
          yield {
            type: 'answer_delta',
            delta: { content: resolvedOutcome.content },
          };
        }

        yield {
          delta: { content: '' },
          finish_reason: 'stop',
          usage: resolvedOutcome?.usage || null,
        };
      },
    };
  }
}
