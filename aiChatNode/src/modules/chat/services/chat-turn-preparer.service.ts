import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentRole } from '../../channel/entities/agent-role.entity';
import { FilesService } from '../../files/files.service';
import { UserService } from '../../user/user.service';
import type { WebSearchResult } from '../../web-search/types/web-search.types';
import { WebSearchService } from '../../web-search/web-search.service';
import { ChatSessionService } from '../chat-session.service';
import type { CreateChatDto } from '../dto';
import type { ChatSession } from '../entities/chat-session.entity';
import type { PreparedConversationTurn } from '../types/chat-service.types';
import type { ChatMessage } from '../types/completion.types';
import { extractAssistantContent } from '../utils/assistant-content.util';
import { ChatBillingCoordinatorService } from './chat-billing-coordinator.service';
import { ChatContextAssemblerService } from './chat-context-assembler.service';
import { ChatHistoryQueryService } from './chat-history-query.service';
import { ChatRagHydratorService } from './chat-rag-hydrator.service';

/**
 * 对话回合准备服务
 * 统一封装同步与流式请求共用的会话绑定/更新、角色与知识库合并、历史加载、工具挂载、RAG 召回及预占积分估算
 */
@Injectable()
export class ChatTurnPreparerService {
  private readonly logger = new Logger(ChatTurnPreparerService.name);

  constructor(
    private readonly userService: UserService,
    private readonly chatSessionService: ChatSessionService,
    private readonly filesService: FilesService,
    private readonly webSearchService: WebSearchService,
    private readonly billingCoordinator: ChatBillingCoordinatorService,
    private readonly contextAssembler: ChatContextAssemblerService,
    private readonly ragHydrator: ChatRagHydratorService,
    private readonly historyQuery: ChatHistoryQueryService,
    @Optional()
    @InjectRepository(AgentRole)
    private readonly agentRoleRepo?: Repository<AgentRole>,
  ) {}

  private createClientRequestId(clientRequestId?: string): string {
    return clientRequestId?.trim() || randomUUID();
  }

  /** 准备单轮对话执行所需的全部上下文与计费预算 */
  async prepareConversationTurn(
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
      const createPayload = {
        userId,
        title: '新对话',
        knowledgeBaseIds: createChatDto.knowledgeBaseIds || [],
        useCloudNotes: Boolean(createChatDto.useCloudNotes),
        activeRoleId: createChatDto.roleId || null,
        activeWorkflowId: createChatDto.workflowId || null,
      } as unknown as Parameters<ChatSessionService['create']>[0];
      const newSession = await this.chatSessionService.create(createPayload);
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
      if (createChatDto.useCloudNotes !== undefined) {
        sessionPatch.useCloudNotes = Boolean(createChatDto.useCloudNotes);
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
        const updatePayload = sessionPatch as unknown as Parameters<
          ChatSessionService['update']
        >[1];
        await this.chatSessionService.update(sessionId, updatePayload);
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
    const effectiveUseCloudNotes =
      createChatDto.useCloudNotes !== undefined
        ? Boolean(createChatDto.useCloudNotes)
        : Boolean(boundSession?.useCloudNotes);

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
      const historyMessages = await this.historyQuery.getSessionHistory(
        userId,
        sessionId,
        10,
      );
      historyMessages.forEach((msg) => {
        const assistantAnswer = msg.reasoning
          ? msg.aiMessage
          : extractAssistantContent(msg.aiMessage || '').answer;
        messages.push(
          {
            role: 'user',
            content: this.contextAssembler.formatHistoryUserMessage(msg),
          },
          { role: 'assistant', content: assistantAnswer },
        );
      });
    } else if (createChatDto.history?.length) {
      messages.push(...createChatDto.history);
    }

    const enabledToolsWithCloudNotes = effectiveUseCloudNotes
      ? Array.from(
          new Set([
            ...(createChatDto.enabledTools || []),
            'cloud_notes_read_graph',
          ]),
        )
      : createChatDto.enabledTools;

    const { openAiTools, mergedTools, isDataPptActive } =
      await this.contextAssembler.resolveAgentToolsAndPrompt({
        userId,
        sessionId,
        userMessage: createChatDto.message,
        attachmentIds,
        fileDataForAI,
        enabledTools: enabledToolsWithCloudNotes,
        roleTools: selectedRole?.enabledTools,
        pptStyle: createChatDto.pptStyle,
        messages,
      });

    let searchResult: WebSearchResult | null = null;
    if (createChatDto.webSearch && !mergedTools.includes('web_search_v2')) {
      searchResult = await this.webSearchService.search(createChatDto.message);
    }

    const chargeModel = await this.billingCoordinator.resolveChatModelConfig(
      createChatDto.model || selectedRole?.boundModelId || undefined,
    );
    const existingImageCount =
      this.contextAssembler.countSupportedImages(fileDataForAI);

    const [kbContext, cloudNotesContext] = await Promise.all([
      this.ragHydrator.resolveKnowledgeBaseContext({
        userId,
        message: createChatDto.message,
        knowledgeBaseIds: effectiveKnowledgeBaseIds,
        supportsVision: chargeModel.supportsVision,
        existingImageCount,
      }),
      this.ragHydrator.resolveCloudNotesContext({
        userId,
        message: createChatDto.message,
        enabled: effectiveUseCloudNotes,
      }),
    ]);

    // 若同时挂载知识库与云笔记，用原始 citations 重新按偏移编号渲染提示词，避免误伤笔记正文内的 [0]
    const kbSourceCount = kbContext.sources.length;
    const alignedCloudSources =
      kbSourceCount > 0
        ? cloudNotesContext.sources.map((src, idx) => ({
            ...src,
            id: kbSourceCount + idx + 1,
          }))
        : cloudNotesContext.sources;
    const alignedCloudPrompt =
      kbSourceCount > 0 && cloudNotesContext.rawCitations.length > 0
        ? this.ragHydrator.buildCloudNotesContextPrompt(
            cloudNotesContext.rawCitations,
            cloudNotesContext.graphMap,
            kbSourceCount,
          )
        : cloudNotesContext.promptText;

    const ragContext = {
      promptText: [kbContext.promptText, alignedCloudPrompt]
        .filter(Boolean)
        .join('\n\n'),
      sources: [...kbContext.sources, ...alignedCloudSources],
      visualParts: kbContext.visualParts,
    };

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

    const userContent = this.contextAssembler.buildMultimodalContent(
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

    const reserveCredits = this.billingCoordinator.estimateReserveCredits({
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
}
