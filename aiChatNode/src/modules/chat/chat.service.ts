import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AgentRole } from '../channel/entities/agent-role.entity';
import type { ChatCreditChargeSummary } from '../credits/types/credits.types';
import { FilesService } from '../files/files.service';
import { TraceContextService } from '../observability/services/trace-context.service';
import { ToolRegistryService } from '../tools/tools.registry.service';
import type { ToolExecutionRecord } from '../tools/types/tools.types';
import { UserService } from '../user/user.service';
import type {
  SearchSource,
  WebSearchResult,
} from '../web-search/types/web-search.types';
import { WebSearchService } from '../web-search/web-search.service';
import { WorkflowService } from '../workflow/services/workflow.service';
import { ChatSessionService } from './chat-session.service';
import { CreateChatDto, FileDataDto } from './dto';
import { ChatSession } from './entities/chat-session.entity';
import { ChatMessage as ChatRecord } from './entities/chat.entity';
import { AgentStreamExecutorService } from './services/agent-stream-executor.service';
import { AIClientService } from './services/ai-client.service';
import { ApprovalManagerService } from './services/approval-manager.service';
import { ChatBillingCoordinatorService } from './services/chat-billing-coordinator.service';
import { ChatContextAssemblerService } from './services/chat-context-assembler.service';
import { ChatHistoryQueryService } from './services/chat-history-query.service';
import { ChatRagHydratorService } from './services/chat-rag-hydrator.service';
import {
  SwarmOrchestratorService,
  type SwarmTimelineEvent,
} from './services/swarm-orchestrator.service';
import type {
  ResolvedChatModelConfig,
  SessionMessageAttachmentDto,
  SessionMessageDto,
} from './types/chat-service.types';
import type {
  ChatMessage,
  CompletionChunk,
  CompletionOptions,
  CompletionResponse,
  CompletionUsageStats,
} from './types/completion.types';
import {
  extractAssistantContent,
  type ExtractedAssistantReasoning,
} from './utils/assistant-content.util';

export type { SessionMessageAttachmentDto, SessionMessageDto };

interface PreparedConversationTurn {
  userId: string;
  sessionId?: string;
  effectiveWorkflowId: string | null;
  selectedRole: AgentRole | null;
  effectiveKnowledgeBaseIds: string[];
  clientRequestId: string;
  attachmentIds: string[];
  messages: ChatMessage[];
  openAiTools: Array<{
    type: 'function';
    function: { name: string; description: string; parameters: any };
  }>;
  isDataPptActive: boolean;
  searchResult: WebSearchResult | null;
  chargeModel: ResolvedChatModelConfig;
  reserveCredits: number;
}

/**
 * 聊天核心编排门面服务（Thin Facade）
 * 统一调度计费协调、上下文组装、RAG 召回水合与历史查询四大专职子服务
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly aiClientService: AIClientService,
    private readonly userService: UserService,
    private readonly chatSessionService: ChatSessionService,
    private readonly filesService: FilesService,
    private readonly webSearchService: WebSearchService,
    private readonly toolRegistryService: ToolRegistryService,
    private readonly approvalManagerService: ApprovalManagerService,
    private readonly agentStreamExecutorService: AgentStreamExecutorService,
    private readonly billingCoordinator: ChatBillingCoordinatorService,
    private readonly contextAssembler: ChatContextAssemblerService,
    private readonly ragHydrator: ChatRagHydratorService,
    private readonly historyQuery: ChatHistoryQueryService,
    @Optional()
    private readonly swarmOrchestratorService?: SwarmOrchestratorService,
    @Optional()
    @InjectRepository(AgentRole)
    private readonly agentRoleRepo?: Repository<AgentRole>,
    @Optional()
    @Inject(forwardRef(() => WorkflowService))
    private readonly workflowService?: WorkflowService,
    @Optional()
    private readonly traceContext?: TraceContextService,
  ) {}

  private createClientRequestId(clientRequestId?: string): string {
    return clientRequestId?.trim() || randomUUID();
  }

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

  /**
   * 统一准备同步与流式对话回合的会话绑定、角色/工作流、历史、工具、检索与计费预算
   */
  private async prepareConversationTurn(
    createChatDto: CreateChatDto,
    options: { createSessionIfMissing: boolean },
  ): Promise<PreparedConversationTurn> {
    const userId = createChatDto.userId;
    if (!userId) {
      throw new BadRequestException('用户ID不能为空');
    }

    this.contextAssembler.ensureNoInlineFiles(createChatDto.files);

    const user = await this.userService.findById(userId);
    if (!user) {
      throw new NotFoundException('用户不存在');
    }

    let sessionId = createChatDto.sessionId;
    let boundSession: ChatSession | null = null;
    if (!sessionId && options.createSessionIfMissing) {
      this.logger.log('未提供会话ID，创建新会话');
      const newSession = await this.chatSessionService.create({
        userId,
        title: '新对话',
        knowledgeBaseIds: createChatDto.knowledgeBaseIds || [],
        activeRoleId: createChatDto.roleId || null,
        activeWorkflowId: createChatDto.workflowId || null,
      } as any);
      sessionId = newSession.id;
      boundSession = newSession;
    } else if (sessionId) {
      boundSession = await this.chatSessionService.findByIdForUser(
        sessionId,
        userId,
      );
      const sessionPatch: Partial<ChatSession> = {};
      if (createChatDto.knowledgeBaseIds !== undefined) {
        sessionPatch.knowledgeBaseIds = createChatDto.knowledgeBaseIds;
      }
      if (createChatDto.workflowId !== undefined) {
        sessionPatch.activeWorkflowId = createChatDto.workflowId || null;
        if (createChatDto.workflowId) sessionPatch.activeRoleId = null;
      }
      if (createChatDto.roleId !== undefined) {
        sessionPatch.activeRoleId = createChatDto.roleId || null;
        if (createChatDto.roleId) sessionPatch.activeWorkflowId = null;
      }
      if (Object.keys(sessionPatch).length > 0) {
        await this.chatSessionService.update(sessionId, sessionPatch as any);
      }
    }

    const effectiveWorkflowId =
      createChatDto.workflowId !== undefined
        ? createChatDto.workflowId || null
        : boundSession?.activeWorkflowId || null;
    const effectiveRoleId =
      !effectiveWorkflowId &&
      (createChatDto.roleId !== undefined
        ? createChatDto.roleId || null
        : boundSession?.activeRoleId || null);
    const selectedRole =
      effectiveRoleId && this.agentRoleRepo
        ? await this.agentRoleRepo.findOne({
            where: { id: effectiveRoleId, userId },
          })
        : null;

    const effectiveKnowledgeBaseIds = Array.from(
      new Set([
        ...(createChatDto.knowledgeBaseIds?.length
          ? createChatDto.knowledgeBaseIds
          : boundSession?.knowledgeBaseIds || []),
        ...(selectedRole?.knowledgeBaseIds || []),
      ]),
    );

    const clientRequestId = this.createClientRequestId(
      createChatDto.clientRequestId,
    );

    const { attachmentIds, fileDataForAI } =
      await this.filesService.prepareChatAttachments({
        userId,
        fileIds: createChatDto.fileIds,
      });

    const messages: ChatMessage[] = [];
    if (selectedRole?.systemPrompt && !selectedRole.isTeam) {
      messages.push({ role: 'system', content: selectedRole.systemPrompt });
    }

    if (
      sessionId &&
      (!createChatDto.history || createChatDto.history.length === 0)
    ) {
      const historyMessages = await this.getSessionHistory(
        userId,
        sessionId,
        10,
      );
      historyMessages.forEach((msg) => {
        const assistantAnswer = msg.reasoning
          ? msg.aiMessage
          : extractAssistantContent(msg.aiMessage || '').answer;
        messages.push(
          { role: 'user', content: this.formatHistoryUserMessage(msg) },
          { role: 'assistant', content: assistantAnswer },
        );
      });
    } else if (createChatDto.history?.length) {
      messages.push(...createChatDto.history);
    }

    const { openAiTools, mergedTools, isDataPptActive } =
      await this.contextAssembler.resolveAgentToolsAndPrompt({
        userId,
        sessionId,
        userMessage: createChatDto.message,
        attachmentIds,
        fileDataForAI,
        enabledTools: createChatDto.enabledTools,
        roleTools: selectedRole?.enabledTools,
        pptStyle: createChatDto.pptStyle,
        messages,
      });

    let searchResult: WebSearchResult | null = null;
    if (createChatDto.webSearch && !mergedTools.includes('web_search_v2')) {
      searchResult = await this.webSearchService.search(createChatDto.message);
    }

    const chargeModel = await this.resolveChatModelConfig(
      createChatDto.model || selectedRole?.boundModelId || undefined,
    );
    const existingImageCount =
      this.contextAssembler.countSupportedImages(fileDataForAI);

    const ragContext = await this.ragHydrator.resolveKnowledgeBaseContext({
      userId,
      message: createChatDto.message,
      knowledgeBaseIds: effectiveKnowledgeBaseIds,
      supportsVision: chargeModel.supportsVision,
      existingImageCount,
    });

    if (ragContext.sources.length > 0) {
      if (!searchResult) {
        searchResult = {
          query: createChatDto.message,
          sources: ragContext.sources,
          contextPrompt: '',
        };
      } else {
        searchResult.sources.unshift(...ragContext.sources);
      }
    }

    const userContent = this.buildMultimodalContent(
      createChatDto.message,
      fileDataForAI.length > 0 ? fileDataForAI : undefined,
    );
    const finalUserContent = this.contextAssembler.assembleFinalUserContent({
      userContent,
      ragContext,
      webSearchContextPrompt: searchResult?.contextPrompt,
    });

    messages.push({ role: 'user', content: finalUserContent });

    if (fileDataForAI.length > 0) {
      this.logger.log(
        `包含 ${fileDataForAI.length} 个附件: ${fileDataForAI.map((f) => f.name).join(', ')}`,
      );
    }

    const reserveCredits = this.estimateReserveCredits({
      messages,
      model: chargeModel,
      maxTokens: createChatDto.maxTokens,
    });

    return {
      userId,
      sessionId,
      effectiveWorkflowId,
      selectedRole,
      effectiveKnowledgeBaseIds,
      clientRequestId,
      attachmentIds,
      messages,
      openAiTools,
      isDataPptActive,
      searchResult,
      chargeModel,
      reserveCredits,
    };
  }

  /** 创建同步聊天对话 */
  async create(createChatDto: CreateChatDto) {
    this.logger.log(`收到聊天请求: ${createChatDto.message}`);

    const userId = createChatDto.userId;
    if (!userId) {
      throw new BadRequestException('用户ID不能为空');
    }

    const createInternal = async (activeTraceId: string | null) => {
      const turn = await this.prepareConversationTurn(createChatDto, {
        createSessionIfMissing: false,
      });
      const toolExecutionRecords: ToolExecutionRecord[] = [];
      let reservedSessionId = turn.sessionId;
      let reservedCharge: ChatCreditChargeSummary | null = null;

      try {
        const reserveResult = await this.billingCoordinator.reserveChatCharge({
          userId: turn.userId,
          clientRequestId: turn.clientRequestId,
          sessionId: turn.sessionId,
          model: turn.chargeModel,
          reserveCredits: turn.reserveCredits,
        });
        reservedCharge = reserveResult.charge;

        const requestStartTime = Date.now();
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
          const MAX_REACT_LOOPS = turn.isDataPptActive ? 10 : 3;

          while (loopCount <= MAX_REACT_LOOPS) {
            const roundTools =
              loopCount < MAX_REACT_LOOPS && turn.openAiTools.length > 0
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
            accumulatedUsage.promptTokens +=
              completion.usage?.promptTokens || 0;
            accumulatedUsage.completionTokens +=
              completion.usage?.completionTokens || 0;
            accumulatedUsage.totalTokens =
              accumulatedUsage.promptTokens + accumulatedUsage.completionTokens;

            if (!completion.toolCalls || completion.toolCalls.length === 0) {
              break;
            }

            turn.messages.push({
              role: 'assistant',
              content: completion.content || '',
              tool_calls: completion.toolCalls,
            });

            for (const tc of completion.toolCalls) {
              const fnName = tc.function?.name || '';
              let parsedArgs: Record<string, any> = {};
              try {
                parsedArgs = tc.function?.arguments
                  ? JSON.parse(tc.function.arguments)
                  : {};
              } catch {
                parsedArgs = { raw: tc.function?.arguments };
              }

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

        const durationMs = Date.now() - requestStartTime;
        const finalizedAssistant =
          this.contextAssembler.finalizeAssistantPayload(lastCompletion!);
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
          model: lastCompletion!.model,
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
          model: lastCompletion!.model,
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
        if (reservedCharge) {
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

  /** 创建流式聊天对话 */
  async createStream(
    createChatDto: CreateChatDto,
    options?: { abortSignal?: AbortSignal },
  ) {
    this.logger.log(`收到流式聊天请求: ${createChatDto.message}`);

    const turn = await this.prepareConversationTurn(createChatDto, {
      createSessionIfMissing: true,
    });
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

      let stream: AsyncIterable<CompletionChunk>;

      if (turn.effectiveWorkflowId && this.workflowService) {
        const wfService = this.workflowService;
        stream = this.createOrchestratedStream(async (emitTimeline) => {
          const res = await wfService.executePublishedWorkflow({
            userId: turn.userId,
            workflowId: turn.effectiveWorkflowId!,
            input: createChatDto.message,
            sessionId,
            defaultModelId: turn.chargeModel.modelId,
            abortSignal: options?.abortSignal,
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
          const swarmSvc = this.swarmOrchestratorService;
          const teamRole = turn.selectedRole;
          stream = this.createOrchestratedStream(async (emitTimeline) => {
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
        } else {
          stream = this.executeAgentStream(
            turn,
            createChatDto,
            sessionId,
            toolExecutionRecords,
            options?.abortSignal,
          );
        }
      } else {
        stream = this.executeAgentStream(
          turn,
          createChatDto,
          sessionId,
          toolExecutionRecords,
          options?.abortSignal,
        );
      }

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

  private executeAgentStream(
    turn: PreparedConversationTurn,
    createChatDto: CreateChatDto,
    sessionId: string,
    toolExecutionRecords: ToolExecutionRecord[],
    abortSignal?: AbortSignal,
  ): AsyncIterable<CompletionChunk> {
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
          .catch((err) => {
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
          throw runError;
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
