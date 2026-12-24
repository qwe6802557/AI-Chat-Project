import {
  BadRequestException,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, Repository } from 'typeorm';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import { ChatAttachment } from '../chat/entities/chat-attachment.entity';
import type { FileDataDto } from '../chat/dto';
import type { PresentationSpec } from '../tools/types/presentation.types';
import {
  ALLOWED_DOCUMENT_EXTENSIONS,
  ALLOWED_IMAGE_MIME_TYPES,
  ALLOWED_SPREADSHEET_EXTENSIONS,
  ALLOWED_SPREADSHEET_MIME_TYPES,
  ALLOWED_TEXT_EXTENSIONS,
  FILE_LIMITS,
  isAllowedImageMimeType,
  isSupportedUploadFile,
  resolveAttachmentCategory,
  resolveUploadFileKind,
  type AttachmentCategory,
  type GeneratedPresentationMeta,
  type UploadedImageResult,
  type UploadFileKind,
  type UserSpreadsheetAttachmentRecord,
} from './types/files.types';
import {
  createAttachmentsFromBase64Files,
  saveUploadedAttachmentBatch,
} from './services/file-attachment-upload.helper';
import { FileUrlSignerService } from './services/file-url-signer.service';
import { FileDocumentExtractorService } from './services/file-document-extractor.service';
import { FileImageProcessorService } from './services/file-image-processor.service';
import { FileOrphanCleanupService } from './services/file-orphan-cleanup.service';
import { FilePresentationStorageService } from './services/file-presentation-storage.service';

export type {
  AttachmentCategory,
  GeneratedPresentationMeta,
  UploadedImageResult,
  UploadFileKind,
  UserSpreadsheetAttachmentRecord,
};

/**
 * 附件存储与多模态预处理统一门面服务
 * 保留全部静态常量/判定方法与对外契约，子能力委托至 5 个单一职责子服务
 */
@Injectable()
export class FilesService implements OnModuleInit, OnModuleDestroy {
  static readonly MAX_FILES = FILE_LIMITS.MAX_FILES;
  static readonly MAX_FILE_SIZE_BYTES = FILE_LIMITS.MAX_FILE_SIZE_BYTES;
  static readonly MAX_IMAGE_DIMENSION = FILE_LIMITS.MAX_IMAGE_DIMENSION;
  static readonly MAX_EXTRACTED_TEXT_CHARS =
    FILE_LIMITS.MAX_EXTRACTED_TEXT_CHARS;
  static readonly TRUNCATE_HEAD_CHARS = FILE_LIMITS.TRUNCATE_HEAD_CHARS;
  static readonly TRUNCATE_TAIL_CHARS = FILE_LIMITS.TRUNCATE_TAIL_CHARS;
  static readonly ORPHAN_ATTACHMENT_TTL_MS =
    FILE_LIMITS.ORPHAN_ATTACHMENT_TTL_MS;
  static readonly ALLOWED_SPREADSHEET_EXTENSIONS =
    ALLOWED_SPREADSHEET_EXTENSIONS;
  static readonly ALLOWED_SPREADSHEET_MIME_TYPES =
    ALLOWED_SPREADSHEET_MIME_TYPES;
  static readonly ALLOWED_IMAGE_MIME_TYPES = ALLOWED_IMAGE_MIME_TYPES;
  static readonly ALLOWED_TEXT_EXTENSIONS = ALLOWED_TEXT_EXTENSIONS;
  static readonly ALLOWED_DOCUMENT_EXTENSIONS = ALLOWED_DOCUMENT_EXTENSIONS;

  static resolveUploadFileKind = resolveUploadFileKind;
  static isSupportedUploadFile = isSupportedUploadFile;
  static resolveAttachmentCategory = resolveAttachmentCategory;

  private readonly urlSigner: FileUrlSignerService;
  private readonly documentExtractor: FileDocumentExtractorService;
  private readonly imageProcessor: FileImageProcessorService;
  private readonly orphanCleanup: FileOrphanCleanupService;
  private readonly presentationStorage: FilePresentationStorageService;

  constructor(
    @InjectRepository(ChatAttachment)
    private readonly attachmentRepository: Repository<ChatAttachment>,
    private readonly configService: ConfigService,
    @Optional() urlSigner?: FileUrlSignerService,
    @Optional() documentExtractor?: FileDocumentExtractorService,
    @Optional() imageProcessor?: FileImageProcessorService,
    @Optional() orphanCleanup?: FileOrphanCleanupService,
    @Optional() presentationStorage?: FilePresentationStorageService,
  ) {
    this.urlSigner = urlSigner ?? new FileUrlSignerService(this.configService);
    this.documentExtractor =
      documentExtractor ?? new FileDocumentExtractorService();
    this.imageProcessor = imageProcessor ?? new FileImageProcessorService();
    this.orphanCleanup =
      orphanCleanup ??
      new FileOrphanCleanupService(this.attachmentRepository, this.urlSigner);
    this.presentationStorage =
      presentationStorage ?? new FilePresentationStorageService(this.urlSigner);
  }

  onModuleInit(): void {
    this.orphanCleanup.startSchedule();
  }

  onModuleDestroy(): void {
    this.orphanCleanup.stopSchedule();
  }

  cleanupOrphanAttachments(maxAgeMs = FilesService.ORPHAN_ATTACHMENT_TTL_MS) {
    return this.orphanCleanup.cleanupOrphanAttachments(maxAgeMs);
  }

  buildSignedFileUrl(id: string): string {
    return this.urlSigner.buildSignedFileUrl(id);
  }

  truncateExtractedText(rawText: string) {
    return this.documentExtractor.truncateExtractedText(rawText);
  }

  extractDocumentText(
    buffer: Buffer,
    kind: Exclude<UploadFileKind, 'image'>,
    originalName: string,
  ) {
    return this.documentExtractor.extractDocumentText(
      buffer,
      kind,
      originalName,
    );
  }

  /** 保存上传的聊天附件（支持图片与多格式文档）并写入数据库 */
  saveUploadedImages(
    userId: string | undefined,
    files: Express.Multer.File[],
  ): Promise<UploadedImageResult[]> {
    return saveUploadedAttachmentBatch(
      {
        attachmentRepository: this.attachmentRepository,
        urlSigner: this.urlSigner,
        documentExtractor: this.documentExtractor,
        imageProcessor: this.imageProcessor,
      },
      userId,
      files,
    );
  }

  /** 兼容旧版：从聊天接口传入的 base64 文件创建附件 */
  createImageAttachmentsFromChatFiles(
    userId: string,
    files: FileDataDto[],
  ): Promise<{ attachmentIds: string[]; fileDataForAI: FileDataDto[] }> {
    return createAttachmentsFromBase64Files(
      {
        attachmentRepository: this.attachmentRepository,
        urlSigner: this.urlSigner,
        documentExtractor: this.documentExtractor,
        imageProcessor: this.imageProcessor,
      },
      userId,
      files,
    );
  }

  /** 从已上传的 fileIds 读取附件供大模型消费 */
  async getImageDataForAIByIds(
    userId: string,
    fileIds: string[],
  ): Promise<{ attachmentIds: string[]; fileDataForAI: FileDataDto[] }> {
    if (!fileIds || fileIds.length === 0) {
      return { attachmentIds: [], fileDataForAI: [] };
    }
    if (fileIds.length > FilesService.MAX_FILES) {
      throw new BadRequestException(
        `最多只能上传 ${FilesService.MAX_FILES} 个文件`,
      );
    }

    const attachments = await this.attachmentRepository.find({
      where: { id: In(fileIds), userId },
    });
    if (attachments.length !== fileIds.length) {
      throw new BadRequestException('部分附件不存在或无权限访问');
    }
    if (attachments.find((a) => a.messageId)) {
      throw new BadRequestException('附件已被使用，请重新上传');
    }

    const byId = new Map(attachments.map((a) => [a.id, a]));
    const ordered = fileIds.map((id) => byId.get(id)!);
    const fileDataForAI: FileDataDto[] = [];
    for (const att of ordered) {
      if (isAllowedImageMimeType(att.storageMime)) {
        const buf = await fs.readFile(
          this.urlSigner.resolveAbsolutePath(att.storagePath),
        );
        fileDataForAI.push({
          base64: this.imageProcessor.bufferToDataUrl(buf, att.storageMime),
          type: att.storageMime,
          name: att.originalName,
        });
      } else {
        fileDataForAI.push({
          base64: '',
          type: att.storageMime,
          name: att.originalName,
          extractedText: att.extractedText || '',
          charCount: att.charCount ?? null,
        });
      }
    }
    return { attachmentIds: ordered.map((a) => a.id), fileDataForAI };
  }

  /** 统一入口：合并 fileIds 与内联文件准备聊天附件 */
  async prepareChatAttachments(params: {
    userId: string;
    fileIds?: string[];
    files?: FileDataDto[];
  }): Promise<{ attachmentIds: string[]; fileDataForAI: FileDataDto[] }> {
    const fileIds = params.fileIds || [];
    const inlineFiles = params.files || [];
    if (fileIds.length + inlineFiles.length > FilesService.MAX_FILES) {
      throw new BadRequestException(
        `最多只能上传 ${FilesService.MAX_FILES} 个文件`,
      );
    }
    const fromIds = await this.getImageDataForAIByIds(params.userId, fileIds);
    const fromInline = await this.createImageAttachmentsFromChatFiles(
      params.userId,
      inlineFiles,
    );
    return {
      attachmentIds: [...fromIds.attachmentIds, ...fromInline.attachmentIds],
      fileDataForAI: [...fromIds.fileDataForAI, ...fromInline.fileDataForAI],
    };
  }

  /** 将附件绑定到消息（用于历史回看/跨设备同步） */
  async bindAttachmentsToMessage(
    params: {
      userId: string;
      sessionId: string;
      messageId: string;
      attachmentIds: string[];
    },
    manager?: EntityManager,
  ): Promise<void> {
    const { attachmentIds } = params;
    if (!attachmentIds || attachmentIds.length === 0) return;

    const repo = manager
      ? manager.getRepository(ChatAttachment)
      : this.attachmentRepository;
    const result = await repo.update(
      { id: In(attachmentIds), userId: params.userId, messageId: IsNull() },
      { sessionId: params.sessionId, messageId: params.messageId },
    );
    if (result.affected !== attachmentIds.length) {
      throw new BadRequestException(
        `附件绑定失败: expected=${attachmentIds.length}, affected=${result.affected ?? 0}`,
      );
    }
  }

  /** 根据附件 ID 校验 HMAC 签名并流式响应文件 */
  async streamFileById(
    id: string,
    res: Response,
    access?: { expires?: string; signature?: string },
  ): Promise<void> {
    if (
      !this.urlSigner.verifyFileSignature(
        id,
        access?.expires,
        access?.signature,
      )
    ) {
      res.status(403).end();
      return;
    }

    const attachment = await this.attachmentRepository.findOne({
      where: { id },
    });
    if (!attachment) {
      res.status(404).end();
      return;
    }

    await this.urlSigner.streamLocalFileToResponse(attachment, res);
  }

  /** 列出当前会话与本轮附件中属于该用户的电子表格 */
  async findUserSpreadsheetAttachments(params: {
    userId: string;
    sessionId?: string;
    attachmentIds?: string[];
  }): Promise<UserSpreadsheetAttachmentRecord[]> {
    const candidates: ChatAttachment[] = [];
    if (params.sessionId) {
      candidates.push(
        ...(await this.attachmentRepository.find({
          where: { userId: params.userId, sessionId: params.sessionId },
          order: { createdAt: 'ASC' },
        })),
      );
    }
    if (params.attachmentIds && params.attachmentIds.length > 0) {
      candidates.push(
        ...(await this.attachmentRepository.find({
          where: { userId: params.userId, id: In(params.attachmentIds) },
          order: { createdAt: 'ASC' },
        })),
      );
    }

    const seen = new Set<string>();
    const result: UserSpreadsheetAttachmentRecord[] = [];
    for (const att of candidates) {
      if (seen.has(att.id)) continue;
      seen.add(att.id);
      const ext = path.extname(att.originalName || '').toLowerCase();
      if (ext !== '.xlsx' && ext !== '.xls' && ext !== '.csv') continue;
      result.push({
        id: att.id,
        originalName: att.originalName,
        storageMime: att.storageMime,
        absolutePath: this.urlSigner.resolveAbsolutePath(att.storagePath),
        sizeBytes: att.sizeBytes,
        createdAt: att.createdAt,
      });
    }
    return result;
  }

  saveGeneratedPresentation(params: {
    presentationId: string;
    artifactId: string;
    userId: string;
    sessionId?: string;
    spec: PresentationSpec;
    pptxBuffer: Buffer;
    previewHtml: string;
    version: number;
  }) {
    return this.presentationStorage.saveGeneratedPresentation(params);
  }

  loadGeneratedPresentationSpec(presentationId: string, userId: string) {
    return this.presentationStorage.loadGeneratedPresentationSpec(
      presentationId,
      userId,
    );
  }

  listGeneratedPresentations(userId: string, limit = 50) {
    return this.presentationStorage.listGeneratedPresentations(userId, limit);
  }

  deleteGeneratedPresentation(presentationId: string, userId: string) {
    return this.presentationStorage.deleteGeneratedPresentation(
      presentationId,
      userId,
    );
  }

  streamGeneratedPresentationPptx(
    id: string,
    res: Response,
    access?: { expires?: string; signature?: string },
  ) {
    return this.presentationStorage.streamGeneratedPresentationPptx(
      id,
      res,
      access,
    );
  }

  serveGeneratedPresentationPreview(
    id: string,
    res: Response,
    access?: { expires?: string; signature?: string },
  ) {
    return this.presentationStorage.serveGeneratedPresentationPreview(
      id,
      res,
      access,
    );
  }
}
