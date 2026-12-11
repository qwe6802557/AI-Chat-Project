import { Module, type Provider, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { AgentCoreProfile } from './entities/agent-core-profile.entity';
import { AgentDailyMemory } from './entities/agent-daily-memory.entity';
import { ChatMessage } from '../chat/entities/chat.entity';
import { MemoryExtractorService } from './services/memory-extractor.service';
import { MemoryDistillerService } from './services/memory-distiller.service';
import { MemoryContextService } from './services/memory-context.service';
import { MemoryLlmService } from './services/memory-llm.service';
import { MemoryVectorStoreService } from './services/memory-vector-store.service';
import { MemoryExtractProcessor } from './processors/memory-extract.processor';
import { MEMORY_EXTRACT_QUEUE } from './constants/memory-queue.constants';
import { MemoryController } from './memory.controller';
import { KnowledgeBaseModule } from '../knowledge-base/knowledge-base.module';
import { ChatModule } from '../chat/chat.module';
import { shouldRegisterIngestWorker } from '../../common/utils/process-role.util';

export function buildMemoryProviders(
  rawRole = process.env.APP_PROCESS_ROLE,
): Provider[] {
  const providers: Provider[] = [
    MemoryLlmService,
    MemoryVectorStoreService,
    MemoryExtractorService,
    MemoryDistillerService,
    MemoryContextService,
  ];
  if (shouldRegisterIngestWorker(rawRole)) {
    providers.push(MemoryExtractProcessor);
  }
  return providers;
}

@Module({
  imports: [
    TypeOrmModule.forFeature([AgentCoreProfile, AgentDailyMemory, ChatMessage]),
    BullModule.registerQueue({
      name: MEMORY_EXTRACT_QUEUE,
    }),
    forwardRef(() => KnowledgeBaseModule),
    forwardRef(() => ChatModule),
  ],
  controllers: [MemoryController],
  providers: buildMemoryProviders(),
  exports: [
    MemoryLlmService,
    MemoryVectorStoreService,
    MemoryContextService,
    MemoryExtractorService,
    MemoryDistillerService,
  ],
})
export class MemoryModule {}
