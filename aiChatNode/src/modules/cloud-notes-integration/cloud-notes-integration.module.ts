import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CloudNotesIntegrationController } from './cloud-notes-integration.controller';
import { CloudNotesIntegrationService } from './cloud-notes-integration.service';
import { UserCloudNotesBinding } from './entities/user-cloud-notes-binding.entity';

@Module({
  imports: [ConfigModule, TypeOrmModule.forFeature([UserCloudNotesBinding])],
  controllers: [CloudNotesIntegrationController],
  providers: [CloudNotesIntegrationService],
  exports: [CloudNotesIntegrationService],
})
export class CloudNotesIntegrationModule {}
