import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { CreditsService } from '../../credits/credits.service';
import { ChatCreditCharge } from '../../credits/entities/chat-credit-charge.entity';
import type { ChatCreditChargeSummary } from '../../credits/types/credits.types';
import { FilesService } from '../../files/files.service';
import type { ToolExecutionRecord } from '../../tools/types/tools.types';
import type { SearchSource } from '../../web-search/types/web-search.types';
import { ChatSessionService } from '../chat-session.service';
import { ChatSession } from '../entities/chat-session.entity';
import { ChatMessage as ChatRecord } from '../entities/chat.entity';
import type {
  PersistedChatMessageResult,
  SessionMessageDto,
} from '../types/chat-service.types';
import type { CompletionUsageStats } from '../types/completion.types';
import {
  extractAssistantContent,
  type ExtractedAssistantReasoning,
} from '../utils/assistant-content.util';
import { ChatRagHydratorService } from './chat-rag-hydrator.service';
import type { SwarmTimelineEvent } from './swarm-orchestrator.service';

/**
 * 聊天消息持久化与历史查询服务
 * 负责消息/附件/积分实扣事务落库，以及历史记录分页水合查询
 */
@Injectable()
export class ChatHistoryQueryService {
  constructor(
    @InjectRepository(ChatRecord)
    private readonly chatMessageRepository: Repository<ChatRecord>,
    private readonly dataSource: DataSource,
    private readonly chatSessionService: ChatSessionService,
    private readonly filesService: FilesService,
    private readonly creditsService: CreditsService,
    private readonly ragHydrator: ChatRagHydratorService,
  ) {}

  private buildMessagePreview(message: string): string {
    return message.length > 50 ? `${message.substring(0, 50)}...` : message;
  }

  /** 在单事务内保存消息、绑定附件、更新会话摘要并实扣预占积分 */
  async persistChatMessage(params: {
    userId: string;
    sessionId?: string;
    clientRequestId: string;
    userMessage: string;
    aiMessage: string;
    reasoning?: ExtractedAssistantReasoning | null;
    model: string;
    usage?: CompletionUsageStats | null;
    actualCredits?: number;
    attachmentIds: string[];
    durationMs?: number | null;
    sources?: SearchSource[] | null;
    toolCalls?: ToolExecutionRecord[] | null;
    traceId?: string | null;
    agentTimeline?: SwarmTimelineEvent[] | null;
    knowledgeBaseIds?: string[];
  }): Promise<PersistedChatMessageResult> {
    return this.dataSource.transaction(async (manager) => {
      let targetSessionId = params.sessionId;
      if (!targetSessionId) {
        const chatSessionRepository = manager.getRepository(ChatSession);
        const session = chatSessionRepository.create({
          userId: params.userId,
          title: '新对话',
          lastActiveAt: new Date(),
          knowledgeBaseIds: params.knowledgeBaseIds || [],
        });
        const savedSession = await chatSessionRepository.save(session);
        targetSessionId = savedSession.id;
      }

      const chatMessageRepository = manager.getRepository(ChatRecord);
      const chatMessage = chatMessageRepository.create({
        userId: params.userId,
        sessionId: targetSessionId,
        userMessage: params.userMessage,
        aiMessage: params.aiMessage,
        reasoning: params.reasoning || null,
        model: params.model,
        usage: params.usage || null,
        durationMs: params.durationMs || null,
        sources: this.ragHydrator.sanitizeSourcesForStorage(params.sources),
        toolCalls: params.toolCalls || null,
        traceId: params.traceId ?? null,
        agentTimeline: params.agentTimeline ?? null,
      });

      const savedMessage = await chatMessageRepository.save(chatMessage);

      if (params.attachmentIds.length > 0) {
        await this.filesService.bindAttachmentsToMessage(
          {
            userId: params.userId,
            sessionId: targetSessionId,
            messageId: savedMessage.id,
            attachmentIds: params.attachmentIds,
          },
          manager,
        );
      }

      await manager.getRepository(ChatSession).update(targetSessionId, {
        lastActiveAt: new Date(),
        lastMessagePreview: this.buildMessagePreview(params.userMessage),
      });

      const captureResult = await this.creditsService.captureChatCharge(
        {
          userId: params.userId,
          clientRequestId: params.clientRequestId,
          sessionId: targetSessionId,
          messageId: savedMessage.id,
          totalCredits: params.actualCredits,
        },
        manager,
      );

      return {
        savedMessage,
        sessionId: targetSessionId,
        charge: captureResult.charge,
        creditsSnapshot: captureResult.creditsSnapshot,
      };
    });
  }

  /** 获取用户最近聊天历史（旧版兼容接口） */
  async getUserChatHistory(userId: string, limit: number = 50) {
    return this.chatMessageRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  /** 获取指定会话的聊天历史（包含关联附件以支持文档多轮追问） */
  async getSessionHistory(
    userId: string,
    sessionId: string,
    limit: number = 50,
  ): Promise<ChatRecord[]> {
    await this.chatSessionService.findByIdForUser(sessionId, userId);

    const messages = await this.chatMessageRepository.find({
      where: { sessionId, userId },
      order: { createdAt: 'DESC' },
      take: limit,
      relations: ['attachments'],
    });

    return messages.reverse();
  }

  /** 分页获取会话消息并水合扣费快照、RAG 签名图与附件签名链接 */
  async getSessionMessages(
    userId: string,
    sessionId: string,
    page: number = 1,
    pageSize: number = 20,
    order: 'asc' | 'desc' = 'desc',
  ): Promise<{
    messages: SessionMessageDto[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    await this.chatSessionService.findByIdForUser(sessionId, userId);

    const skip = (page - 1) * pageSize;

    const [messages, total] = await this.chatMessageRepository.findAndCount({
      where: { sessionId, userId },
      order: { createdAt: order === 'desc' ? 'DESC' : 'ASC' },
      skip,
      take: pageSize,
      relations: ['attachments'],
    });

    const orderedMessages = order === 'desc' ? messages.reverse() : messages;

    const messageIds = orderedMessages.map((message) => message.id);
    const chargeMap = new Map<string, ChatCreditChargeSummary>();

    if (messageIds.length > 0) {
      const charges = await this.dataSource
        .getRepository(ChatCreditCharge)
        .createQueryBuilder('charge')
        .where('charge.userId = :userId', { userId })
        .andWhere('charge.messageId IN (:...messageIds)', { messageIds })
        .andWhere('charge.status = :status', { status: 'captured' })
        .getMany();

      charges.forEach((charge) => {
        if (!charge.messageId) {
          return;
        }

        chargeMap.set(charge.messageId, {
          id: charge.id,
          clientRequestId: charge.clientRequestId,
          modelId: charge.modelId,
          billingMode: charge.billingMode,
          credits: charge.totalCredits,
          status: charge.status,
        });
      });
    }

    const messagesWithAttachments = orderedMessages.map((msg) => ({
      ...(() => {
        if (msg.reasoning) {
          return msg;
        }

        const extracted = extractAssistantContent(msg.aiMessage || '');
        if (!extracted.reasoning) {
          return msg;
        }

        return {
          ...msg,
          aiMessage: extracted.answer,
          reasoning: extracted.reasoning,
        };
      })(),
      charge: chargeMap.get(msg.id) || null,
      sources: this.ragHydrator.hydrateSourcesWithSignedUrls(msg.sources),
      toolCalls: msg.toolCalls || null,
      attachments: (msg.attachments || []).map((att) => ({
        id: att.id,
        url: this.filesService.buildSignedFileUrl(att.id),
        name: att.originalName,
        type: att.storageMime,
        sizeBytes: att.sizeBytes,
        width: att.width,
        height: att.height,
        category: FilesService.resolveAttachmentCategory(
          att.storageMime,
          att.originalName,
        ),
        charCount: att.charCount ?? null,
        extractedText: att.extractedText ?? null,
      })),
    }));

    return {
      messages: messagesWithAttachments,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }
}
