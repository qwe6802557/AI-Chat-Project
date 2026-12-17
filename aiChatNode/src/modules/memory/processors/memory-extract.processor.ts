import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { ChatMessage } from '../../chat/entities/chat.entity';
import {
  MEMORY_EXTRACT_QUEUE,
  isUuidIdentifier,
  type MemoryExtractJobData,
} from '../constants/memory-queue.constants';
import type { MemorySource } from '../entities/agent-daily-memory.entity';
import { MemoryContextService } from '../services/memory-context.service';

/**
 * 跨会话记忆提取与核心画像增量蒸馏后台消费器（仅在 all / worker 进程挂载）
 */
@Processor(MEMORY_EXTRACT_QUEUE, {
  concurrency: 1,
})
export class MemoryExtractProcessor extends WorkerHost {
  private readonly logger = new Logger(MemoryExtractProcessor.name);
  private static readonly RECENT_TURNS_LIMIT = 8;

  constructor(
    @InjectRepository(ChatMessage)
    private readonly chatMessageRepo: Repository<ChatMessage>,
    private readonly memoryContextService: MemoryContextService,
  ) {
    super();
  }

  async process(
    job: Job<MemoryExtractJobData>,
  ): Promise<{ extractedCount: number }> {
    const { userId, sessionId, source, workspaceKey, fallbackMessages } =
      job.data;
    const messages = await this.resolveSessionMessages(
      userId,
      sessionId,
      source,
      fallbackMessages,
    );

    if (messages.length < 2) {
      return { extractedCount: 0 };
    }

    const extractedCount = await this.memoryContextService.runIdleExtraction(
      userId,
      sessionId,
      messages,
      source === 'code' ? { source, workspaceKey } : undefined,
    );
    this.logger.debug(
      `[MemoryQueue] 会话记忆提取完成: session=${sessionId}, extracted=${extractedCount}`,
    );
    return { extractedCount };
  }

  private async resolveSessionMessages(
    userId: string,
    sessionId: string,
    source?: MemorySource,
    fallbackMessages?: Array<{ role: string; content: string }>,
  ): Promise<Array<{ role: string; content: string }>> {
    if (
      source !== 'code' &&
      isUuidIdentifier(userId) &&
      isUuidIdentifier(sessionId)
    ) {
      const rows = await this.chatMessageRepo.find({
        where: { userId, sessionId },
        select: ['id', 'userMessage', 'aiMessage', 'createdAt'],
        order: { createdAt: 'DESC' },
        take: MemoryExtractProcessor.RECENT_TURNS_LIMIT,
      });

      if (rows.length > 0) {
        const chronological = [...rows].reverse();
        const messages: Array<{ role: string; content: string }> = [];
        for (const row of chronological) {
          if (row.userMessage?.trim()) {
            messages.push({ role: 'user', content: row.userMessage.trim() });
          }
          if (row.aiMessage?.trim()) {
            messages.push({ role: 'assistant', content: row.aiMessage.trim() });
          }
        }
        if (messages.length >= 2) {
          return messages;
        }
      }
    }

    return Array.isArray(fallbackMessages) ? fallbackMessages : [];
  }
}
