import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { FileUrlSignerService } from './services/file-url-signer.service';
import { FileDocumentExtractorService } from './services/file-document-extractor.service';
import { FileImageProcessorService } from './services/file-image-processor.service';
import { FileOrphanCleanupService } from './services/file-orphan-cleanup.service';
import { FilePresentationStorageService } from './services/file-presentation-storage.service';
import { ChatAttachment } from '../chat/entities/chat-attachment.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ChatAttachment])],
  controllers: [FilesController],
  providers: [
    FilesService,
    FileUrlSignerService,
    FileDocumentExtractorService,
    FileImageProcessorService,
    FileOrphanCleanupService,
    FilePresentationStorageService,
  ],
  exports: [FilesService],
})
export class FilesModule {}
