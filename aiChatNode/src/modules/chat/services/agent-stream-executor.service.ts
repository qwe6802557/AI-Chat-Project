import { Injectable, Logger, Optional } from '@nestjs/common';
import { AIClientService } from './ai-client.service';
import { ToolRegistryService } from '../../tools/tools.registry.service';
import { ApprovalManagerService } from './approval-manager.service';
import { ActiveStreamRegistry } from './active-stream.registry';
import { MemoryContextService } from '../../memory/services/memory-context.service';
import type {
  ChatMessage,
  CompletionChunk,
  CompletionOptions,
} from '../types/completion.types';
import type { ToolExecutionRecord } from '../../tools/types/tools.types';
import type { PptStylePreference } from '../../tools/types/presentation.types';

export interface AgentStreamOptions {
  modelId: string;
  initialMessages: ChatMessage[];
  tools?: Array<{ type: 'function'; function: { name: string; description: string; parameters: any } }>;
  options?: CompletionOptions;
  context: {
    userId: string;
    sessionId: string;
    userMessage: string;
    attachmentIds?: string[];
    pptStyle?: PptStylePreference;
  };
  toolExecutionRecords: ToolExecutionRecord[];
  maxLoops?: number;
  timeoutMs?: number;
}

/**
 * 单角色深度 ReAct 循环流式执行器
 * 原生支持 Thought -> Action -> Observation 递归工具调用、即时干预 (Steering) 检查点注入与优雅中断
 */
@Injectable()
export class AgentStreamExecutorService {
  private readonly logger = new Logger(AgentStreamExecutorService.name);

  constructor(
    private readonly aiClientService: AIClientService,
    private readonly toolRegistryService: ToolRegistryService,
    private readonly approvalManagerService: ApprovalManagerService,
    private readonly activeStreamRegistry: ActiveStreamRegistry,
    @Optional()
    private readonly memoryContextService?: MemoryContextService,
  ) {}

  /**
   * 执行具备 ReAct 闭环调度与即时干预能力的流式生成
   */
  async *executeStream(params: AgentStreamOptions): AsyncIterable<CompletionChunk> {
    const { sessionId, userId } = params.context;
    const maxLoops = params.maxLoops ?? 5;
    const startTime = Date.now();
    const timeoutMs = params.timeoutMs ?? 120000;
    let approvalWaitMs = 0;

    // 优先复用后台运行管理器已注册的活跃流句柄，避免过早注销或覆盖 abortController
    const existingHandle = this.activeStreamRegistry.get(sessionId);
    const ownsRegistryHandle = !existingHandle || existingHandle.userId !== userId;
    const abortController = ownsRegistryHandle
      ? new AbortController()
      : existingHandle.abortController;
    if (
      params.options?.abortSignal &&
      params.options.abortSignal !== abortController.signal
    ) {
      if (params.options.abortSignal.aborted) {
        abortController.abort();
      } else {
        params.options.abortSignal.addEventListener(
          'abort',
          () => abortController.abort(),
          { once: true },
        );
      }
    }

    if (ownsRegistryHandle) {
      this.activeStreamRegistry.register({
        sessionId,
        userId,
        abortController,
        steerQueue: [],
      });
    }

    let loopCount = 0;
    let hasInjectedPptDeadlineHint = false;
    const currentMessages: ChatMessage[] = [...params.initialMessages];
    let accumulatedPromptTokens = 0;
    let accumulatedCompletionTokens = 0;
    let lastFinishReason: string | null = null;

    // 分层记忆检索与注入（Layer 3 核心画像常驻 + Layer 2 语义 Top-3 动态召回）
    if (this.memoryContextService) {
      try {
        const memResult = await this.memoryContextService.buildMemoryInjection(
          userId,
          params.context.userMessage,
        );
        if (memResult.promptAddition) {
          const sysIdx = currentMessages.findIndex((m) => m.role === 'system');
          if (sysIdx >= 0) {
            currentMessages[sysIdx] = {
              ...currentMessages[sysIdx],
              content: `${currentMessages[sysIdx].content}\n\n${memResult.promptAddition}`,
            };
          } else {
            currentMessages.unshift({
              role: 'system',
              content: memResult.promptAddition,
            });
          }
        }

        if (memResult.recalledMemories.length > 0 || memResult.hasCoreProfile) {
          yield {
            type: 'memory_recalled',
            memoryRecall: {
              recalledCount: memResult.recalledMemories.length,
              hasCoreProfile: memResult.hasCoreProfile,
              items: memResult.recalledMemories.map((m) => ({
                id: m.id,
                category: m.category,
                content: m.content,
                dateKey: m.dateKey,
              })),
            },
          };
        }
      } catch (memErr: any) {
        this.logger.warn(`记忆分层召回与注入降级: ${memErr.message}`);
      }
    }

    try {
      while (loopCount <= maxLoops) {
        if (abortController.signal.aborted) {
          this.logger.log(`会话 ${sessionId} 收到中止信号，提前退出 ReAct 循环`);
          break;
        }

        const elapsedExecutionMs = Date.now() - startTime - approvalWaitMs;
        const isTimeExhausted = elapsedExecutionMs >= timeoutMs;
        const isMaxLoop = loopCount >= maxLoops || isTimeExhausted;
        const hasToolHistory = currentMessages.some(
          (m) => m.role === 'tool' || Boolean(m.tool_calls?.length),
        );
        const hasPresentationTool = Boolean(
          params.tools?.some((t) => t.function.name === 'generate_presentation'),
        );
        const hasGeneratedPresentation = params.toolExecutionRecords.some(
          (rec) =>
            rec.name === 'generate_presentation' &&
            rec.result.status === 'success',
        );
        if (
          !isMaxLoop &&
          !hasInjectedPptDeadlineHint &&
          maxLoops >= 2 &&
          loopCount === maxLoops - 1 &&
          hasPresentationTool &&
          !hasGeneratedPresentation
        ) {
          hasInjectedPptDeadlineHint = true;
          currentMessages.push({
            role: 'system',
            content:
              '已进入最后一轮工具调用预算，请停止继续拆分零散计算，立即基于已核实的表格数据调用 generate_presentation 输出最终演示文稿。',
          });
        }
        // 历史消息已包含工具调用记录时保留 tools 定义并以 toolChoice='none' 收口，避免 OpenAI/Qwen 上游协议不兼容
        const roundTools =
          !isMaxLoop || hasToolHistory ? params.tools : undefined;
        const roundToolChoice =
          isMaxLoop && hasToolHistory && params.tools?.length
            ? 'none'
            : params.options?.toolChoice;

        // Checkpoint 1: 检查并在补全前注入未决的即时干预指令
        const pendingSteersBefore = this.activeStreamRegistry.consumeSteerQueue(sessionId);
        for (const steer of pendingSteersBefore) {
          currentMessages.push({
            role: 'user',
            content: `【用户即时干预指导】: ${steer.message}`,
          });
          yield {
            type: 'steer_applied',
            steer: {
              id: steer.id,
              message: steer.message,
              loopIndex: loopCount + 1,
              timestamp: steer.timestamp,
            },
          };
          this.logger.log(`会话 ${sessionId} 已在轮次 ${loopCount + 1} 补全前应用即时干预: "${steer.message}"`);
        }

        const stream = await this.aiClientService.createStreamChatCompletion(
          params.modelId,
          currentMessages,
          {
            ...params.options,
            abortSignal: abortController.signal,
            tools: roundTools,
            toolChoice: roundToolChoice,
          },
        );

        let roundContent = '';
        const toolCallMap = new Map<number, { id: string; name: string; arguments: string }>();

        for await (const chunk of stream) {
          if (abortController.signal.aborted) break;

          if (chunk.finish_reason) {
            lastFinishReason = chunk.finish_reason;
          }

          if (chunk.usage) {
            accumulatedPromptTokens += Number(chunk.usage.promptTokens || 0);
            accumulatedCompletionTokens += Number(chunk.usage.completionTokens || 0);
          }

          if (chunk.type === 'answer_delta' || (!chunk.type && chunk.delta?.content)) {
            roundContent += chunk.delta?.content || '';
          }

          if (chunk.delta?.tool_calls && Array.isArray(chunk.delta.tool_calls)) {
            for (const tc of chunk.delta.tool_calls) {
              const index = tc.index ?? 0;
              if (!toolCallMap.has(index)) {
                const callId = tc.id || `call_${Date.now()}_${index}`;
                toolCallMap.set(index, {
                  id: callId,
                  name: tc.function?.name || '',
                  arguments: tc.function?.arguments || '',
                });
                const plugin = this.toolRegistryService.getPlugin(tc.function?.name || '');
                yield {
                  type: 'tool_call_start',
                  toolCall: {
                    id: callId,
                    name: tc.function?.name || '',
                    title: plugin?.metadata.title || tc.function?.name || '未知工具',
                    icon: plugin?.metadata.icon || 'tool',
                    status: 'calling',
                    args: {},
                  },
                };
              } else {
                const existing = toolCallMap.get(index)!;
                if (tc.id && !existing.id) existing.id = tc.id;
                if (tc.function?.name) existing.name = tc.function.name;
                if (tc.function?.arguments) existing.arguments += tc.function.arguments;
              }
            }
            continue;
          }

          yield chunk;
        }

        const toolCalls = Array.from(toolCallMap.values()).filter((c) => c.name);
        if (toolCalls.length === 0) {
          break;
        }
        if (isMaxLoop) {
          this.logger.warn(
            `会话 ${sessionId} 达到最大工具轮次 (${maxLoops})，模型在收口轮仍发起 ${toolCalls.length} 个工具调用，终止循环`,
          );
          if (!roundContent.trim()) {
            yield {
              type: 'answer_delta',
              delta: {
                content:
                  '\n\n> 已达到本轮工具调用上限，模型未能继续完成最终步骤，请点击「重新生成」或缩小需求范围后重试。',
              },
            };
          }
          break;
        }

        currentMessages.push({
          role: 'assistant',
          content: roundContent || '',
          tool_calls: toolCalls.map((c) => ({
            id: c.id,
            type: 'function',
            function: {
              name: c.name,
              arguments: c.arguments,
            },
          })),
        });

        // 串行执行各工具调用并处理审批与干预
        for (const call of toolCalls) {
          if (abortController.signal.aborted) break;

          let parsedArgs: Record<string, any> = {};
          try {
            parsedArgs = call.arguments ? JSON.parse(call.arguments) : {};
          } catch {
            parsedArgs = { raw: call.arguments };
          }

          const plugin = this.toolRegistryService.getPlugin(call.name);

          // 评估工具执行风险并进行动态风控审批
          const riskEvaluation = this.toolRegistryService.evaluateToolRisk(
            call.name,
            parsedArgs,
            params.context,
          );

          if (riskEvaluation.requiresApproval) {
            const pendingApproval = await this.approvalManagerService.createPendingApproval({
              sessionId: params.context.sessionId,
              userId: params.context.userId,
              toolCallId: call.id,
              toolName: call.name,
              args: parsedArgs,
              riskEvaluation,
            });

            yield {
              type: 'tool_approval_required',
              toolCall: {
                id: call.id,
                name: call.name,
                title: plugin?.metadata.title || call.name,
                icon: plugin?.metadata.icon || 'tool',
                status: 'pending_approval',
                args: parsedArgs,
                approvalId: pendingApproval.approvalId,
                riskLevel: riskEvaluation.level,
                riskReason: riskEvaluation.reason,
              },
            };

            const approvalStartAt = Date.now();
            const decisionResult = await this.approvalManagerService.waitForDecision(
              pendingApproval.approvalId,
            );
            approvalWaitMs += Date.now() - approvalStartAt;

            if (decisionResult.decision !== 'approved') {
              const rejectionReason =
                decisionResult.decision === 'timeout'
                  ? '审批超时（超过 10 分钟未确认），系统自动终止该高危工具执行'
                  : decisionResult.reason || '操作者已拒绝执行此高危工具';

              yield {
                type: 'tool_call_result',
                toolCall: {
                  id: call.id,
                  name: call.name,
                  title: plugin?.metadata.title || call.name,
                  icon: plugin?.metadata.icon || 'tool',
                  status: 'rejected',
                  args: parsedArgs,
                  error: rejectionReason,
                },
              };

              currentMessages.push({
                role: 'tool',
                tool_call_id: call.id,
                name: call.name,
                content: `工具调用已被操作者拒绝: ${rejectionReason}`,
              });
              continue;
            }
          }

          const execRecord = await this.toolRegistryService.executeTool(
            call.name,
            parsedArgs,
            {
              ...params.context,
              toolCallId: call.id,
            },
          );
          execRecord.id = call.id || execRecord.id;
          execRecord.callType = 'model_function_call';
          params.toolExecutionRecords.push(execRecord);

          yield {
            type: 'tool_call_result',
            toolCall: {
              id: call.id,
              name: call.name,
              title: plugin?.metadata.title || call.name,
              icon: plugin?.metadata.icon || 'tool',
              status: execRecord.result.status === 'success' ? 'success' : 'error',
              durationMs: execRecord.result.durationMs,
              args: parsedArgs,
              output: execRecord.result.output,
              error: execRecord.result.error,
            },
          };

          currentMessages.push({
            role: 'tool',
            tool_call_id: call.id,
            name: call.name,
            content:
              execRecord.result.status === 'success'
                ? typeof execRecord.result.output === 'string'
                  ? execRecord.result.output
                  : JSON.stringify(execRecord.result.output)
                : `工具执行失败: ${execRecord.result.error}`,
          });
        }

        // Checkpoint 2: 工具执行完毕后，再次检查是否有用户在工具等待期间提交的即时干预
        const pendingSteersAfter = this.activeStreamRegistry.consumeSteerQueue(sessionId);
        for (const steer of pendingSteersAfter) {
          currentMessages.push({
            role: 'user',
            content: `【用户即时干预指导】: ${steer.message}`,
          });
          yield {
            type: 'steer_applied',
            steer: {
              id: steer.id,
              message: steer.message,
              loopIndex: loopCount + 1,
              timestamp: steer.timestamp,
            },
          };
          this.logger.log(`会话 ${sessionId} 已在工具执行后应用即时干预: "${steer.message}"`);
        }

        loopCount++;
      }

      if (accumulatedPromptTokens > 0 || accumulatedCompletionTokens > 0) {
        yield {
          finish_reason: lastFinishReason || 'stop',
          usage: {
            promptTokens: accumulatedPromptTokens,
            completionTokens: accumulatedCompletionTokens,
            totalTokens: accumulatedPromptTokens + accumulatedCompletionTokens,
          },
        };
      }
    } finally {
      // 记录会话活动用于 3 分钟空闲后静默提取与蒸馏
      if (this.memoryContextService) {
        this.memoryContextService.recordSessionActivity(
          userId,
          sessionId,
          currentMessages.map((m) => ({
            role: m.role,
            content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
          })),
        );
      }
      // 仅当句柄由本执行器独立创建时才注销，避免提前移除后台运行管理器的活跃句柄
      if (ownsRegistryHandle) {
        this.activeStreamRegistry.unregister(sessionId);
      }
    }
  }
}
