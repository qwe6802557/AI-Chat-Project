import { BullModule } from '@nestjs/bullmq';
import { Module, type Provider, forwardRef } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { shouldRegisterIngestWorker } from '../../common/utils/process-role.util';
import { ChatMessage } from '../chat/entities/chat.entity';
import { AgentCoreProfile } from '../memory/entities/agent-core-profile.entity';
import { AgentDailyMemory } from '../memory/entities/agent-daily-memory.entity';
import { MemoryModule } from '../memory/memory.module';
import { CloudNotesIntegrationController } from './cloud-notes-integration.controller';
import { CloudNotesIntegrationService } from './cloud-notes-integration.service';
import { CLOUD_NOTES_DISTILL_QUEUE } from './constants/cloud-notes-distill.constants';
import { UserCloudNotesBinding } from './entities/user-cloud-notes-binding.entity';
import { CloudNotesDistillProcessor } from './processors/cloud-notes-distill.processor';
import { CloudNotesMemoryDistillerService } from './services/cloud-notes-memory-distiller.service';

export function buildCloudNotesProviders(
  rawRole = process.env.APP_PROCESS_ROLE,
): Provider[] {
  const providers: Provider[] = [
    CloudNotesIntegrationService,
    CloudNotesMemoryDistillerService,
  ];
  if (shouldRegisterIngestWorker(rawRole)) {
    providers.push(CloudNotesDistillProcessor);
  }
  return providers;
}

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([
      UserCloudNotesBinding,
      AgentDailyMemory,
      AgentCoreProfile,
      ChatMessage,
    ]),
    BullModule.registerQueue({
      name: CLOUD_NOTES_DISTILL_QUEUE,
    }),
    forwardRef(() => MemoryModule),
  ],
  controllers: [CloudNotesIntegrationController],
  providers: buildCloudNotesProviders(),
  exports: [CloudNotesIntegrationService, CloudNotesMemoryDistillerService],
})
export class CloudNotesIntegrationModule {}
