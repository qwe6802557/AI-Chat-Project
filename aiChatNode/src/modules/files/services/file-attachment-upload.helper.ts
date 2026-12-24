import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { ChatAttachment } from '../../chat/entities/chat-attachment.entity';
import type { FileDataDto } from '../../chat/dto';
import {
  FILE_LIMITS,
  normalizeOriginalFilename,
  resolveUploadFileKind,
  type UploadedImageResult,
} from '../types/files.types';
import type { FileUrlSignerService } from './file-url-signer.service';
import type { FileDocumentExtractorService } from './file-document-extractor.service';
import type { FileImageProcessorService } from './file-image-processor.service';

export interface FileUploadHelperDeps {
  attachmentRepository: Repository<ChatAttachment>;
  urlSigner: FileUrlSignerService;
  documentExtractor: FileDocumentExtractorService;
  imageProcessor: FileImageProcessorService;
}

async function persistAttachmentRecord(
  deps: FileUploadHelperDeps,
  params: {
    userId: string;
    originalName: string;
    originalMime: string;
    storageMime: string;
    extension: string;
    content: Buffer;
    width?: number | null;
    height?: number | null;
    extractedText?: string | null;
    charCount?: number | null;
  },
): Promise<ChatAttachment> {
  const { storagePath, absoluteDir, absolutePath } =
    deps.urlSigner.buildStoragePath(params.extension);
  await deps.urlSigner.writeFileExclusive(
    absoluteDir,
    absolutePath,
    params.content,
  );
  return deps.attachmentRepository.save(
    deps.attachmentRepository.create({
      userId: params.userId,
      originalName: params.originalName,
      originalMime: params.originalMime,
      storageMime: params.storageMime,
      storagePath,
      sizeBytes: params.content.length,
      width: params.width ?? null,
      height: params.height ?? null,
      extractedText: params.extractedText ?? null,
      charCount: params.charCount ?? null,
    }),
  );
}

/** 处理 multipart 附件上传（图片压缩转 WebP，文档抽文本落库） */
export async function saveUploadedAttachmentBatch(
  deps: FileUploadHelperDeps,
  userId: string | undefined,
  files: Express.Multer.File[],
): Promise<UploadedImageResult[]> {
  if (!userId) {
    throw new BadRequestException('未获取到用户信息，请重新登录');
  }
  if (!files || files.length === 0) {
    throw new BadRequestException('请至少上传 1 个文件');
  }
  if (files.length > FILE_LIMITS.MAX_FILES) {
    throw new BadRequestException(
      `最多只能上传 ${FILE_LIMITS.MAX_FILES} 个文件`,
    );
  }

  const results: UploadedImageResult[] = [];
  for (const file of files) {
    const normalizedName = normalizeOriginalFilename(file.originalname);
    const kind = resolveUploadFileKind(file.mimetype, normalizedName);
    if (!kind) {
      throw new BadRequestException(
        `不支持的文件类型: ${normalizedName} (${file.mimetype})`,
      );
    }
    if (file.size > FILE_LIMITS.MAX_FILE_SIZE_BYTES) {
      throw new BadRequestException(
        `文件大小不能超过 ${Math.round(FILE_LIMITS.MAX_FILE_SIZE_BYTES / 1024 / 1024)}MB`,
      );
    }

    if (kind === 'image') {
      const processed = await deps.imageProcessor.processImageBuffer(file);
      const saved = await persistAttachmentRecord(deps, {
        userId,
        originalName: normalizedName,
        originalMime: file.mimetype,
        storageMime: processed.mime,
        extension: 'webp',
        content: processed.buffer,
        width: processed.width,
        height: processed.height,
      });
      results.push(deps.urlSigner.toPublicResult(saved));
    } else {
      const extracted = await deps.documentExtractor.extractDocumentText(
        file.buffer,
        kind,
        normalizedName,
      );
      const saved = await persistAttachmentRecord(deps, {
        userId,
        originalName: normalizedName,
        originalMime: file.mimetype || extracted.storageMime,
        storageMime: extracted.storageMime,
        extension: extracted.extension,
        content: file.buffer,
        extractedText: extracted.text,
        charCount: extracted.charCount,
      });
      results.push(deps.urlSigner.toPublicResult(saved));
    }
  }
  return results;
}

/** 兼容旧版：从聊天接口传入的 base64 图片文件创建附件记录 */
export async function createAttachmentsFromBase64Files(
  deps: FileUploadHelperDeps,
  userId: string,
  files: FileDataDto[],
): Promise<{ attachmentIds: string[]; fileDataForAI: FileDataDto[] }> {
  if (!files || files.length === 0) {
    return { attachmentIds: [], fileDataForAI: [] };
  }
  if (files.length > FILE_LIMITS.MAX_FILES) {
    throw new BadRequestException(
      `最多只能上传 ${FILE_LIMITS.MAX_FILES} 个文件`,
    );
  }

  const attachmentIds: string[] = [];
  const fileDataForAI: FileDataDto[] = [];
  for (const file of files) {
    const { mime, buffer } = deps.imageProcessor.parseDataUrl(file.base64);
    if (file.type && file.type !== mime) {
      throw new BadRequestException(
        `文件类型不一致: type=${file.type}, dataUrl=${mime}`,
      );
    }
    const processed = await deps.imageProcessor.processImageRawBuffer(buffer);
    const saved = await persistAttachmentRecord(deps, {
      userId,
      originalName: file.name,
      originalMime: mime,
      storageMime: processed.mime,
      extension: 'webp',
      content: processed.buffer,
      width: processed.width,
      height: processed.height,
    });
    attachmentIds.push(saved.id);
    fileDataForAI.push({
      base64: deps.imageProcessor.bufferToDataUrl(
        processed.buffer,
        processed.mime,
      ),
      type: processed.mime,
      name: file.name,
    });
  }
  return { attachmentIds, fileDataForAI };
}
