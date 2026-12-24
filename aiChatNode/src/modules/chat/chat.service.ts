import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { TraceContextService } from '../observability/services/trace-context.service';
import type { ToolExecutionRecord } from '../tools/types/tools.types';
import type { SearchSource } from '../web-search/types/web-search.types';
import { CreateChatDto, FileDataDto } from './dto';
import { ChatMessage as ChatRecord } from './entities/chat.entity';
import { AgentStreamExecutorService } from './services/agent-stream-executor.service';
import { ApprovalManagerService } from './services/approval-manager.service';
import { ChatBillingCoordinatorService } from './services/chat-billing-coordinator.service';
import { ChatContextAssemblerService } from './services/chat-context-assembler.service';
import { ChatHistoryQueryService } from './services/chat-history-query.service';
import { ChatTurnOrchestratorService } from './services/chat-turn-orchestrator.service';
import { ChatTurnPreparerService } from './services/chat-turn-preparer.service';
import type { SwarmTimelineEvent } from './services/swarm-orchestrator.service';
import type {
  ResolvedChatModelConfig,
  SessionMessageAttachmentDto,
  SessionMessageDto,
} from './types/chat-service.types';
import type {
  ChatMessage,
  CompletionChunk,
  CompletionOptions,
  CompletionUsageStats,
} from './types/completion.types';
import type { ExtractedAssistantReasoning } from './utils/assistant-content.util';

export type { SessionMessageAttachmentDto, SessionMessageDto };

/**
 * 聊天核心编排门面服务（Thin Facade）
 * 统一调度回合准备、执行编排、计费协调、上下文组装、审批裁决与历史查询
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly approvalManagerService: ApprovalManagerService,
    private readonly agentStreamExecutorService: AgentStreamExecutorService,
    private readonly billingCoordinator: ChatBillingCoordinatorService,
    private readonly contextAssembler: ChatContextAssemblerService,
    private readonly historyQuery: ChatHistoryQueryService,
    private readonly turnPreparer: ChatTurnPreparerService,
    private readonly turnOrchestrator: ChatTurnOrchestratorService,
    @Optional()
    private readonly traceContext?: TraceContextService,
  ) {}

  private resolveChatModelConfig(requestedModel?: string) {
    return this.billingCoordinator.resolveChatModelConfig(requestedModel);
  }

  private estimateReserveCredits(params: {
    messages: ChatMessage[];
    model: ResolvedChatModelConfig;
    maxTokens?: number;
  }) {
    return this.billingCoordinator.estimateReserveCredits(params);
  }

  private estimateActualChargeCredits(
    usage: CompletionUsageStats | null | undefined,
    model: Pick<
      ResolvedChatModelConfig,
      | 'inputPrice'
      | 'outputPrice'
      | 'billingMode'
      | 'reserveCredits'
      | 'pricingRule'
    >,
  ) {
    return this.billingCoordinator.estimateActualChargeCredits(usage, model);
  }

  private buildMultimodalContent(textContent: string, files?: FileDataDto[]) {
    return this.contextAssembler.buildMultimodalContent(textContent, files);
  }

  private formatHistoryUserMessage(msg: ChatRecord) {
    return this.contextAssembler.formatHistoryUserMessage(msg);
  }

  /** 执行具备 ReAct 闭环调度的流式补全（向后兼容委托至 AgentStreamExecutorService） */
  private executeReActStream(params: {
    modelId: string;
    initialMessages: ChatMessage[];
    tools?: Array<{
      type: 'function';
      function: { name: string; description: string; parameters: any };
    }>;
    options?: CompletionOptions;
    context: { userId: string; sessionId: string; userMessage: string };
    toolExecutionRecords: ToolExecutionRecord[];
  }): AsyncIterable<CompletionChunk> {
    return this.agentStreamExecutorService.executeStream(params);
  }

  async releaseReservedChatCharge(params: {
    userId: string;
    clientRequestId: string;
    sessionId?: string;
    failureReason?: string;
  }) {
    return this.billingCoordinator.releaseReservedChatCharge(params);
  }

  async releaseReservedChatChargeSafely(params: {
    userId: string;
    clientRequestId: string;
    sessionId?: string;
    failureReason?: string;
  }): Promise<void> {
    return this.billingCoordinator.releaseReservedChatChargeSafely(params);
  }

  /** 创建同步聊天对话 */
  async create(createChatDto: CreateChatDto) {
    this.logger.log(`收到聊天请求: ${createChatDto.message}`);

    const userId = createChatDto.userId;
    if (!userId) {
      throw new BadRequestException('用户ID不能为空');
    }

    const createInternal = async (activeTraceId: string | null) => {
      const turn = await this.turnPreparer.prepareConversationTurn(
        createChatDto,
        { createSessionIfMissing: false },
      );
      const toolExecutionRecords: ToolExecutionRecord[] = [];
      let reservedSessionId = turn.sessionId;
      let hasReservedCharge = false;

      try {
        await this.billingCoordinator.reserveChatCharge({
          userId: turn.userId,
          clientRequestId: turn.clientRequestId,
          sessionId: turn.sessionId,
          model: turn.chargeModel,
          reserveCredits: turn.reserveCredits,
        });
        hasReservedCharge = true;

        const requestStartTime = Date.now();
        const { lastCompletion, accumulatedUsage, collectedTimeline } =
          await this.turnOrchestrator.executeSyncTurn(
            turn,
            createChatDto,
            toolExecutionRecords,
          );

        const durationMs = Date.now() - requestStartTime;
        const finalizedAssistant =
          this.contextAssembler.finalizeAssistantPayload(lastCompletion);
        const assistantMessage = finalizedAssistant.content;
        const actualCredits =
          this.billingCoordinator.resolveTraceOrModelCredits({
            usage: accumulatedUsage,
            chargeModel: turn.chargeModel,
            isOrchestrated: Boolean(
              turn.effectiveWorkflowId || turn.selectedRole?.isTeam,
            ),
          });

        this.logger.log(`AI 回复: ${assistantMessage.substring(0, 50)}...`);

        const {
          savedMessage,
          sessionId: persistedSessionId,
          charge,
          creditsSnapshot,
        } = await this.historyQuery.persistChatMessage({
          userId: turn.userId,
          sessionId: turn.sessionId,
          clientRequestId: turn.clientRequestId,
          userMessage: createChatDto.message,
          aiMessage: assistantMessage,
          reasoning: finalizedAssistant.reasoning,
          model: lastCompletion.model,
          usage: accumulatedUsage,
          actualCredits,
          attachmentIds: turn.attachmentIds,
          durationMs,
          sources: turn.searchResult?.sources || null,
          toolCalls:
            toolExecutionRecords.length > 0 ? toolExecutionRecords : null,
          traceId: activeTraceId,
          agentTimeline: collectedTimeline,
          knowledgeBaseIds: turn.effectiveKnowledgeBaseIds,
        });

        reservedSessionId = persistedSessionId;
        this.logger.log(`聊天记录已保存: ${savedMessage.id}`);

        return {
          id: savedMessage.id,
          sessionId: persistedSessionId,
          traceId: activeTraceId,
          message: assistantMessage,
          reasoning: finalizedAssistant.reasoning,
          model: lastCompletion.model,
          usage: accumulatedUsage,
          durationMs,
          charge,
          creditsSnapshot,
          toolCalls:
            toolExecutionRecords.length > 0 ? toolExecutionRecords : null,
          agentTimeline: collectedTimeline,
          createdAt: savedMessage.createdAt,
        };
      } catch (error) {
        if (hasReservedCharge) {
          await this.releaseReservedChatChargeSafely({
            userId: turn.userId,
            clientRequestId: turn.clientRequestId,
            sessionId: reservedSessionId,
            failureReason:
              error instanceof Error
                ? error.message
                : '聊天请求失败，释放预占积分',
          });
        }
        throw error;
      }
    };

    if (this.traceContext) {
      return this.traceContext.runWithTrace(
        {
          userId,
          source: createChatDto.workflowId ? 'workflow_chat' : 'web_chat',
          workflowId: createChatDto.workflowId || null,
          roleId: createChatDto.roleId || null,
          sessionId: createChatDto.sessionId || null,
          title: createChatDto.message?.slice(0, 80) || 'Web 对话',
        },
        async (traceId) => createInternal(traceId),
      );
    }

    return createInternal(null);
  }

  /** 创建流式聊天对话 */
  async createStream(
    createChatDto: CreateChatDto,
    options?: { abortSignal?: AbortSignal },
  ) {
    this.logger.log(`收到流式聊天请求: ${createChatDto.message}`);

    const turn = await this.turnPreparer.prepareConversationTurn(
      createChatDto,
      { createSessionIfMissing: true },
    );
    const sessionId = turn.sessionId!;
    const toolExecutionRecords: ToolExecutionRecord[] = [];
    let hasReservedCharge = false;

    try {
      await this.billingCoordinator.reserveChatCharge({
        userId: turn.userId,
        clientRequestId: turn.clientRequestId,
        sessionId,
        model: turn.chargeModel,
        reserveCredits: turn.reserveCredits,
      });
      hasReservedCharge = true;

      const stream = await this.turnOrchestrator.resolveTurnStream(
        turn,
        createChatDto,
        sessionId,
        toolExecutionRecords,
        options?.abortSignal,
      );

      return {
        stream,
        sessionId,
        userId: turn.userId,
        userMessage: createChatDto.message,
        modelId: turn.chargeModel.modelId,
        clientRequestId: turn.clientRequestId,
        attachmentIds: turn.attachmentIds,
        searchResult: turn.searchResult,
        toolExecutions: toolExecutionRecords,
      };
    } catch (error) {
      if (hasReservedCharge) {
        await this.releaseReservedChatChargeSafely({
          userId: turn.userId,
          clientRequestId: turn.clientRequestId,
          sessionId,
          failureReason:
            error instanceof Error
              ? error.message
              : '流式聊天初始化失败，释放预占积分',
        });
      }
      throw error;
    }
  }

  /** 获取用户的聊天历史-旧 */
  async getUserChatHistory(userId: string, limit: number = 50) {
    return this.historyQuery.getUserChatHistory(userId, limit);
  }

  /** 获取指定会话的聊天历史（包含关联附件以支持文档多轮追问） */
  async getSessionHistory(
    userId: string,
    sessionId: string,
    limit: number = 50,
  ): Promise<ChatRecord[]> {
    return this.historyQuery.getSessionHistory(userId, sessionId, limit);
  }

  /** 分页获取会话消息 */
  async getSessionMessages(
    userId: string,
    sessionId: string,
    page: number = 1,
    pageSize: number = 20,
    order: 'asc' | 'desc' = 'desc',
  ) {
    return this.historyQuery.getSessionMessages(
      userId,
      sessionId,
      page,
      pageSize,
      order,
    );
  }

  /** 提交高危工具审批裁决 */
  async decideApproval(
    approvalId: string,
    decision: 'approved' | 'rejected',
    userId: string,
    reason?: string,
  ) {
    const approval =
      await this.approvalManagerService.getPendingApproval(approvalId);
    if (!approval) {
      throw new NotFoundException('未找到对应待审批任务或已过期');
    }

    if (approval.userId && approval.userId !== userId) {
      throw new ForbiddenException('无权对此审批任务进行裁决');
    }

    const resolved = await this.approvalManagerService.resolveApproval(
      approvalId,
      decision,
      userId,
      reason,
    );

    return {
      approvalId: resolved.approvalId,
      status: resolved.status,
      decisionReason: resolved.decisionReason,
      decidedAt: resolved.decidedAt,
    };
  }

  /** 保存流式对话的完整消息（流式传输结束后调用） */
  async saveStreamMessage(
    userId: string,
    sessionId: string,
    clientRequestId: string,
    userMessage: string,
    aiMessage: string,
    reasoning: ExtractedAssistantReasoning | null,
    model: string,
    usage?: CompletionUsageStats,
    attachmentIds?: string[],
    durationMs?: number | null,
    sources?: SearchSource[] | null,
    toolCalls?: ToolExecutionRecord[] | null,
    traceId?: string | null,
    agentTimeline?: SwarmTimelineEvent[] | null,
  ) {
    const chargeModel = await this.resolveChatModelConfig(model);
    const actualCredits = this.billingCoordinator.resolveTraceOrModelCredits({
      usage,
      chargeModel,
      isOrchestrated: Boolean(agentTimeline && agentTimeline.length > 0),
    });
    const { savedMessage, charge, creditsSnapshot } =
      await this.historyQuery.persistChatMessage({
        userId,
        sessionId,
        clientRequestId,
        userMessage,
        aiMessage,
        reasoning,
        model,
        usage: usage || null,
        actualCredits,
        attachmentIds: attachmentIds || [],
        durationMs: durationMs || null,
        sources: sources || null,
        toolCalls: toolCalls || null,
        traceId: traceId ?? null,
        agentTimeline: agentTimeline ?? null,
      });

    this.logger.log(`流式聊天记录已保存: ${savedMessage.id}`);

    return {
      savedMessage,
      charge,
      creditsSnapshot,
    };
  }
}
