import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, LessThan, Repository } from 'typeorm';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import sharp from 'sharp';
import pdfParse from 'pdf-parse';
import * as mammoth from 'mammoth';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { ChatAttachment } from '../chat/entities/chat-attachment.entity';
import type { FileDataDto } from '../chat/dto';
import type { PresentationSpec } from '../tools/types/presentation.types';
import { resolveAppProcessRole } from '../../common/utils/process-role.util';

export type AttachmentCategory = 'image' | 'pdf' | 'document';

export interface UploadedImageResult {
  id: string;
  url: string;
  name: string;
  mime: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  category: AttachmentCategory;
  charCount?: number | null;
  extractedText?: string | null;
  truncated?: boolean;
}

type AllowedImageMimeType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif'
  | 'image/bmp';

export type UploadFileKind = 'image' | 'pdf' | 'docx' | 'spreadsheet' | 'text';

export interface UserSpreadsheetAttachmentRecord {
  id: string;
  originalName: string;
  storageMime: string;
  absolutePath: string;
  sizeBytes: number;
  createdAt: Date;
}

export interface GeneratedPresentationMeta {
  presentationId: string;
  artifactId: string;
  userId: string;
  sessionId?: string | null;
  title: string;
  subtitle?: string;
  theme: string;
  customAccentHex?: string;
  slideCount: number;
  sizeBytes: number;
  fileName: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class FilesService implements OnModuleInit, OnModuleDestroy {
  static readonly MAX_FILES = 6;
  static readonly MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
  static readonly MAX_IMAGE_DIMENSION = 2048;
  static readonly MAX_EXTRACTED_TEXT_CHARS = 30000;
  static readonly TRUNCATE_HEAD_CHARS = 24000;
  static readonly TRUNCATE_TAIL_CHARS = 6000;
  static readonly ORPHAN_ATTACHMENT_TTL_MS = 24 * 60 * 60 * 1000;
  private static readonly ORPHAN_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
  private static readonly ORPHAN_CLEANUP_BATCH_SIZE = 100;

  static readonly ALLOWED_SPREADSHEET_EXTENSIONS = ['.xlsx', '.xls'] as const;

  static readonly ALLOWED_SPREADSHEET_MIME_TYPES = [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
  ] as const;

  static readonly ALLOWED_IMAGE_MIME_TYPES = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/bmp',
  ] as const;

  static readonly ALLOWED_TEXT_EXTENSIONS = [
    '.txt',
    '.md',
    '.markdown',
    '.csv',
    '.json',
    '.xml',
    '.yaml',
    '.yml',
    '.log',
    '.ts',
    '.tsx',
    '.js',
    '.jsx',
    '.vue',
    '.py',
    '.dart',
    '.java',
    '.go',
    '.rs',
    '.c',
    '.cpp',
    '.h',
    '.sql',
    '.sh',
    '.html',
    '.css',
    '.scss',
  ] as const;

  static readonly ALLOWED_DOCUMENT_EXTENSIONS = [
    '.pdf',
    '.docx',
    ...FilesService.ALLOWED_SPREADSHEET_EXTENSIONS,
    ...FilesService.ALLOWED_TEXT_EXTENSIONS,
  ] as const;

  private readonly logger = new Logger(FilesService.name);
  private orphanCleanupInitialTimer: NodeJS.Timeout | null = null;
  private orphanCleanupTimer: NodeJS.Timeout | null = null;

  constructor(
    @InjectRepository(ChatAttachment)
    private readonly attachmentRepository: Repository<ChatAttachment>,
    private readonly configService: ConfigService,
  ) {
    this.validateFileAccessConfig();
  }

  onModuleInit(): void {
    if (resolveAppProcessRole() === 'worker') {
      return;
    }
    this.orphanCleanupInitialTimer = setTimeout(() => {
      this.orphanCleanupInitialTimer = null;
      void this.cleanupOrphanAttachments();
    }, 45 * 1000);
    this.orphanCleanupInitialTimer.unref();

    this.orphanCleanupTimer = setInterval(() => {
      void this.cleanupOrphanAttachments();
    }, FilesService.ORPHAN_CLEANUP_INTERVAL_MS);
    this.orphanCleanupTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.orphanCleanupInitialTimer) {
      clearTimeout(this.orphanCleanupInitialTimer);
      this.orphanCleanupInitialTimer = null;
    }
    if (this.orphanCleanupTimer) {
      clearInterval(this.orphanCleanupTimer);
      this.orphanCleanupTimer = null;
    }
  }

  /**
   * 定时清理超过 24 小时仍未绑定到任何消息的孤儿附件（同时释放磁盘物理文件与数据库记录）
   */
  async cleanupOrphanAttachments(
    maxAgeMs = FilesService.ORPHAN_ATTACHMENT_TTL_MS,
  ): Promise<{ deletedRecords: number; unlinkedFiles: number }> {
    try {
      const cutoff = new Date(Date.now() - Math.max(60_000, maxAgeMs));
      const orphans = await this.attachmentRepository.find({
        where: {
          messageId: IsNull(),
          createdAt: LessThan(cutoff),
        },
        take: FilesService.ORPHAN_CLEANUP_BATCH_SIZE,
      });

      if (orphans.length === 0) {
        return { deletedRecords: 0, unlinkedFiles: 0 };
      }

      let unlinkedFiles = 0;
      for (const orphan of orphans) {
        if (!orphan.storagePath) continue;
        const absolutePath = this.resolveAbsolutePath(orphan.storagePath);
        try {
          await fs.unlink(absolutePath);
          unlinkedFiles += 1;
        } catch (err: unknown) {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (code !== 'ENOENT') {
            const msg = err instanceof Error ? err.message : String(err);
            this.logger.warn(
              `[孤儿附件清理] 删除磁盘文件失败(${orphan.storagePath}): ${msg}`,
            );
          }
        }
      }

      const deleteResult = await this.attachmentRepository.delete({
        id: In(orphans.map((o) => o.id)),
        messageId: IsNull(),
      });
      const deletedRecords = Number(deleteResult.affected ?? 0);

      if (deletedRecords > 0 || unlinkedFiles > 0) {
        this.logger.log(
          `[孤儿附件清理] 已回收 ${deletedRecords} 条超期未绑定记录，释放物理文件 ${unlinkedFiles} 个`,
        );
      }

      return { deletedRecords, unlinkedFiles };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`[孤儿附件清理] 执行异常: ${msg}`);
      return { deletedRecords: 0, unlinkedFiles: 0 };
    }
  }

  static resolveUploadFileKind(
    mimetype: string,
    originalName: string,
  ): UploadFileKind | null {
    const normalizedMime = (mimetype || '').toLowerCase().trim();
    const baseName = path.basename(originalName || '').toLowerCase();
    const ext = path.extname(originalName || '').toLowerCase();

    // 禁止上传环境变量密钥文件（避免凭证误传落盘）
    if (/^\.env(\..+)?$/i.test(baseName) || ext === '.env') {
      return null;
    }

    if (
      (FilesService.ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
        normalizedMime,
      )
    ) {
      return 'image';
    }

    if (ext === '.pdf' || normalizedMime === 'application/pdf') {
      return 'pdf';
    }

    if (
      ext === '.docx' ||
      normalizedMime ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      return 'docx';
    }

    if (
      (
        FilesService.ALLOWED_SPREADSHEET_EXTENSIONS as readonly string[]
      ).includes(ext) ||
      (
        FilesService.ALLOWED_SPREADSHEET_MIME_TYPES as readonly string[]
      ).includes(normalizedMime)
    ) {
      return 'spreadsheet';
    }

    if (
      (FilesService.ALLOWED_TEXT_EXTENSIONS as readonly string[]).includes(
        ext,
      ) ||
      normalizedMime.startsWith('text/') ||
      normalizedMime === 'application/json' ||
      normalizedMime === 'application/xml' ||
      normalizedMime === 'application/javascript' ||
      normalizedMime === 'application/typescript'
    ) {
      return 'text';
    }

    return null;
  }

  static isSupportedUploadFile(
    mimetype: string,
    originalName: string,
  ): boolean {
    return FilesService.resolveUploadFileKind(mimetype, originalName) !== null;
  }

  static resolveAttachmentCategory(
    storageMime: string,
    originalName?: string,
  ): AttachmentCategory {
    const mime = (storageMime || '').toLowerCase();
    const ext = path.extname(originalName || '').toLowerCase();
    if (mime.startsWith('image/')) {
      return 'image';
    }
    if (mime === 'application/pdf' || ext === '.pdf') {
      return 'pdf';
    }
    return 'document';
  }

  private getAttachmentRepository(
    manager?: EntityManager,
  ): Repository<ChatAttachment> {
    return manager
      ? manager.getRepository(ChatAttachment)
      : this.attachmentRepository;
  }

  private isAllowedImageMimeType(mime: string): mime is AllowedImageMimeType {
    return (
      FilesService.ALLOWED_IMAGE_MIME_TYPES as readonly string[]
    ).includes(mime);
  }

  private normalizeOriginalFilename(rawName: string): string {
    if (!rawName) return 'unnamed';
    const isLatin1Range = [...rawName].every(
      (ch) => (ch.codePointAt(0) ?? 0) <= 0xff,
    );
    if (!isLatin1Range) return rawName;

    const decoded = Buffer.from(rawName, 'latin1').toString('utf8');
    if (!decoded.includes('\ufffd') && decoded !== rawName) {
      return decoded;
    }
    return rawName;
  }

  private getUploadRoot(): string {
    const configured = process.env.UPLOAD_DIR?.trim();
    const root = configured ? configured : 'uploads';
    return path.resolve(process.cwd(), root);
  }

  private validateFileAccessConfig(): void {
    const isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';
    const signSecret = this.configService.get<string>('FILE_URL_SIGN_SECRET');
    const jwtSecret = this.configService.get<string>('JWT_SECRET');
    const ttlRaw = this.configService.get<string>('FILE_URL_TTL_SECONDS');

    if (!signSecret && isProduction) {
      throw new Error(
        '生产环境必须配置 FILE_URL_SIGN_SECRET，避免附件签名与 JWT 密钥复用',
      );
    }

    if (!signSecret && !jwtSecret) {
      throw new Error(
        'FILE_URL_SIGN_SECRET 或 JWT_SECRET 必须至少配置一个，附件签名 URL 才能工作',
      );
    }

    if (ttlRaw !== undefined) {
      const ttl = Number(ttlRaw);
      if (!Number.isInteger(ttl) || ttl <= 0) {
        throw new Error('FILE_URL_TTL_SECONDS 必须是大于 0 的整数秒数');
      }
    }

    if (!signSecret) {
      this.logger.warn(
        'FILE_URL_SIGN_SECRET 未配置，当前环境将回退使用 JWT_SECRET 作为附件签名密钥',
      );
    }
  }

  private buildStoragePath(extension: string): {
    storagePath: string;
    absoluteDir: string;
    absolutePath: string;
  } {
    const now = new Date();
    const year = String(now.getFullYear());
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const cleanExt = extension.replace(/^\./, '') || 'bin';
    const fileName = `${randomUUID()}.${cleanExt}`;

    const storagePath = `chat/${year}/${month}/${fileName}`;
    const absoluteDir = path.join(this.getUploadRoot(), 'chat', year, month);
    const absolutePath = path.join(absoluteDir, fileName);

    return { storagePath, absoluteDir, absolutePath };
  }

  private resolveAbsolutePath(storagePath: string): string {
    return path.join(this.getUploadRoot(), ...storagePath.split('/'));
  }

  private getFileUrlTtlSeconds(): number {
    const configuredTtl = Number(
      this.configService.get<string>('FILE_URL_TTL_SECONDS') || '86400',
    );

    if (!Number.isFinite(configuredTtl) || configuredTtl <= 0) {
      return 86400;
    }

    return Math.floor(configuredTtl);
  }

  private getFileUrlSignSecret(): string {
    const secret =
      this.configService.get<string>('FILE_URL_SIGN_SECRET') ||
      this.configService.get<string>('JWT_SECRET');

    if (!secret) {
      throw new Error('FILE_URL_SIGN_SECRET 或 JWT_SECRET 必须至少配置一个');
    }

    return secret;
  }

  private createFileSignature(id: string, expires: number): string {
    return createHmac('sha256', this.getFileUrlSignSecret())
      .update(`${id}:${expires}`)
      .digest('hex');
  }

  private verifyFileSignature(
    id: string,
    expiresRaw?: string,
    signature?: string,
  ): boolean {
    if (!expiresRaw || !signature) {
      return false;
    }

    const expires = Number(expiresRaw);
    if (!Number.isInteger(expires)) {
      return false;
    }

    const now = Math.floor(Date.now() / 1000);
    if (expires < now) {
      return false;
    }

    const expectedSignature = this.createFileSignature(id, expires);
    if (expectedSignature.length !== signature.length) {
      return false;
    }

    return timingSafeEqual(
      Buffer.from(expectedSignature, 'utf8'),
      Buffer.from(signature, 'utf8'),
    );
  }

  buildSignedFileUrl(id: string): string {
    const expires = Math.floor(Date.now() / 1000) + this.getFileUrlTtlSeconds();
    const signature = this.createFileSignature(id, expires);

    return `/files/${id}?expires=${expires}&signature=${signature}`;
  }

  private toPublicResult(entity: ChatAttachment): UploadedImageResult {
    return {
      id: entity.id,
      url: this.buildSignedFileUrl(entity.id),
      name: entity.originalName,
      mime: entity.storageMime,
      sizeBytes: entity.sizeBytes,
      width: entity.width,
      height: entity.height,
      category: FilesService.resolveAttachmentCategory(
        entity.storageMime,
        entity.originalName,
      ),
      charCount: entity.charCount ?? null,
      extractedText: entity.extractedText ?? null,
      truncated: Boolean(
        entity.charCount &&
          entity.charCount > FilesService.MAX_EXTRACTED_TEXT_CHARS,
      ),
    };
  }

  /**
   * 清洗并按 30,000 字符上限执行首尾智能截断
   */
  truncateExtractedText(rawText: string): {
    text: string;
    charCount: number;
    truncated: boolean;
  } {
    const cleaned = (rawText || '')
      .replace(/\u0000/g, '')
      .replace(/\r\n/g, '\n')
      .trim();

    if (!cleaned) {
      throw new BadRequestException(
        '无法从该文档中提取有效文本内容（如纯扫描件 PDF 请转为图片上传）',
      );
    }

    const charCount = cleaned.length;
    if (charCount <= FilesService.MAX_EXTRACTED_TEXT_CHARS) {
      return {
        text: cleaned,
        charCount,
        truncated: false,
      };
    }

    const head = cleaned.slice(0, FilesService.TRUNCATE_HEAD_CHARS);
    const tail = cleaned.slice(-FilesService.TRUNCATE_TAIL_CHARS);
    const omittedCount = charCount - FilesService.MAX_EXTRACTED_TEXT_CHARS;

    return {
      text: `${head}\n\n...[文档过长，中间已省略 ${omittedCount} 字符，仅保留首尾核心内容]...\n\n${tail}`,
      charCount,
      truncated: true,
    };
  }

  /**
   * 提取 PDF / DOCX / 纯文本与代码文件的内容
   */
  async extractDocumentText(
    buffer: Buffer,
    kind: Exclude<UploadFileKind, 'image'>,
    originalName: string,
  ): Promise<{
    text: string;
    charCount: number;
    truncated: boolean;
    storageMime: string;
    extension: string;
  }> {
    const ext = path.extname(originalName || '').toLowerCase();

    if (kind === 'pdf') {
      try {
        const parsed = await pdfParse(buffer);
        const truncated = this.truncateExtractedText(parsed.text || '');
        return {
          ...truncated,
          storageMime: 'application/pdf',
          extension: 'pdf',
        };
      } catch (error) {
        if (error instanceof BadRequestException) {
          throw error;
        }
        throw new BadRequestException(`PDF 文档解析失败: ${originalName}`);
      }
    }

    if (kind === 'docx') {
      try {
        const parsed = await mammoth.extractRawText({ buffer });
        const truncated = this.truncateExtractedText(parsed.value || '');
        return {
          ...truncated,
          storageMime:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          extension: 'docx',
        };
      } catch (error) {
        if (error instanceof BadRequestException) {
          throw error;
        }
        throw new BadRequestException(`Word 文档解析失败: ${originalName}`);
      }
    }

    if (kind === 'spreadsheet') {
      try {
        const summary = await this.extractSpreadsheetSummary(
          buffer,
          ext,
          originalName,
        );
        const truncated = this.truncateExtractedText(summary);
        const isXls = ext === '.xls';
        return {
          ...truncated,
          storageMime: isXls
            ? 'application/vnd.ms-excel'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          extension: isXls ? 'xls' : 'xlsx',
        };
      } catch (error) {
        if (error instanceof BadRequestException) {
          throw error;
        }
        throw new BadRequestException(`电子表格解析失败: ${originalName}`);
      }
    }

    const rawText = buffer.toString('utf8');
    const truncated = this.truncateExtractedText(rawText);
    const normalizedExt = ext ? ext.slice(1) : 'txt';
    const storageMime =
      ext === '.md' || ext === '.markdown'
        ? 'text/markdown; charset=utf-8'
        : ext === '.json'
          ? 'application/json; charset=utf-8'
          : ext === '.csv'
            ? 'text/csv; charset=utf-8'
            : 'text/plain; charset=utf-8';

    return {
      ...truncated,
      storageMime,
      extension: normalizedExt,
    };
  }

  private async processImageBuffer(file: Express.Multer.File): Promise<{
    buffer: Buffer;
    mime: string;
    width: number;
    height: number;
  }> {
    const { data, info } = await sharp(file.buffer, {
      failOnError: true,
      limitInputPixels: 50_000_000,
    })
      .rotate()
      .resize({
        width: FilesService.MAX_IMAGE_DIMENSION,
        height: FilesService.MAX_IMAGE_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });

    return {
      buffer: data,
      mime: 'image/webp',
      width: info.width,
      height: info.height,
    };
  }

  private async processImageRawBuffer(buffer: Buffer): Promise<{
    buffer: Buffer;
    mime: string;
    width: number;
    height: number;
  }> {
    const { data, info } = await sharp(buffer, {
      failOnError: true,
      limitInputPixels: 50_000_000,
    })
      .rotate()
      .resize({
        width: FilesService.MAX_IMAGE_DIMENSION,
        height: FilesService.MAX_IMAGE_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });

    return {
      buffer: data,
      mime: 'image/webp',
      width: info.width,
      height: info.height,
    };
  }

  private parseDataUrl(dataUrl: string): { mime: string; buffer: Buffer } {
    const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '');
    if (!match) {
      throw new BadRequestException(
        '非法的 base64 数据（必须是 data:*;base64, 前缀）',
      );
    }

    const mime = match[1] || '';
    const base64 = match[2] || '';

    if (!this.isAllowedImageMimeType(mime)) {
      throw new BadRequestException(`不支持的文件类型: ${mime}`);
    }

    let buffer: Buffer;
    try {
      buffer = Buffer.from(base64, 'base64');
    } catch {
      throw new BadRequestException('base64 解码失败');
    }

    if (!buffer || buffer.length === 0) {
      throw new BadRequestException('文件内容为空');
    }

    if (buffer.length > FilesService.MAX_FILE_SIZE_BYTES) {
      throw new BadRequestException(
        `文件大小不能超过 ${Math.round(FilesService.MAX_FILE_SIZE_BYTES / 1024 / 1024)}MB`,
      );
    }

    return { mime, buffer };
  }

  private bufferToDataUrl(buffer: Buffer, mime: string): string {
    return `data:${mime};base64,${buffer.toString('base64')}`;
  }

  /**
   * 保存上传的聊天附件（支持图片与多格式文档）并写入数据库
   */
  async saveUploadedImages(
    userId: string | undefined,
    files: Express.Multer.File[],
  ): Promise<UploadedImageResult[]> {
    if (!userId) {
      throw new BadRequestException('未获取到用户信息，请重新登录');
    }

    if (!files || files.length === 0) {
      throw new BadRequestException('请至少上传 1 个文件');
    }

    if (files.length > FilesService.MAX_FILES) {
      throw new BadRequestException(
        `最多只能上传 ${FilesService.MAX_FILES} 个文件`,
      );
    }

    const results: UploadedImageResult[] = [];

    for (const file of files) {
      const normalizedName = this.normalizeOriginalFilename(file.originalname);
      const kind = FilesService.resolveUploadFileKind(
        file.mimetype,
        normalizedName,
      );

      if (!kind) {
        throw new BadRequestException(
          `不支持的文件类型: ${normalizedName} (${file.mimetype})`,
        );
      }

      if (file.size > FilesService.MAX_FILE_SIZE_BYTES) {
        throw new BadRequestException(
          `文件大小不能超过 ${Math.round(FilesService.MAX_FILE_SIZE_BYTES / 1024 / 1024)}MB`,
        );
      }

      if (kind === 'image') {
        const processed = await this.processImageBuffer(file);
        const { storagePath, absoluteDir, absolutePath } =
          this.buildStoragePath('webp');

        await fs.mkdir(absoluteDir, { recursive: true });
        await fs.writeFile(absolutePath, processed.buffer, { flag: 'wx' });

        const entity = this.attachmentRepository.create({
          userId,
          originalName: normalizedName,
          originalMime: file.mimetype,
          storageMime: processed.mime,
          storagePath,
          sizeBytes: processed.buffer.length,
          width: processed.width,
          height: processed.height,
          extractedText: null,
          charCount: null,
        });

        const saved = await this.attachmentRepository.save(entity);
        results.push(this.toPublicResult(saved));
      } else {
        const extracted = await this.extractDocumentText(
          file.buffer,
          kind,
          normalizedName,
        );
        const { storagePath, absoluteDir, absolutePath } =
          this.buildStoragePath(extracted.extension);

        await fs.mkdir(absoluteDir, { recursive: true });
        await fs.writeFile(absolutePath, file.buffer, { flag: 'wx' });

        const entity = this.attachmentRepository.create({
          userId,
          originalName: normalizedName,
          originalMime: file.mimetype || extracted.storageMime,
          storageMime: extracted.storageMime,
          storagePath,
          sizeBytes: file.buffer.length,
          width: null,
          height: null,
          extractedText: extracted.text,
          charCount: extracted.charCount,
        });

        const saved = await this.attachmentRepository.save(entity);
        results.push(this.toPublicResult(saved));
      }
    }

    return results;
  }

  /**
   * 兼容旧版：从聊天接口传入的 base64 文件创建附件
   */
  async createImageAttachmentsFromChatFiles(
    userId: string,
    files: FileDataDto[],
  ): Promise<{ attachmentIds: string[]; fileDataForAI: FileDataDto[] }> {
    if (!files || files.length === 0) {
      return { attachmentIds: [], fileDataForAI: [] };
    }

    if (files.length > FilesService.MAX_FILES) {
      throw new BadRequestException(
        `最多只能上传 ${FilesService.MAX_FILES} 个文件`,
      );
    }

    const attachmentIds: string[] = [];
    const fileDataForAI: FileDataDto[] = [];

    for (const file of files) {
      const { mime, buffer } = this.parseDataUrl(file.base64);

      if (file.type && file.type !== mime) {
        throw new BadRequestException(
          `文件类型不一致: type=${file.type}, dataUrl=${mime}`,
        );
      }

      const processed = await this.processImageRawBuffer(buffer);
      const { storagePath, absoluteDir, absolutePath } =
        this.buildStoragePath('webp');

      await fs.mkdir(absoluteDir, { recursive: true });
      await fs.writeFile(absolutePath, processed.buffer, { flag: 'wx' });

      const entity = this.attachmentRepository.create({
        userId,
        originalName: file.name,
        originalMime: mime,
        storageMime: processed.mime,
        storagePath,
        sizeBytes: processed.buffer.length,
        width: processed.width,
        height: processed.height,
      });

      const saved = await this.attachmentRepository.save(entity);
      attachmentIds.push(saved.id);

      fileDataForAI.push({
        base64: this.bufferToDataUrl(processed.buffer, processed.mime),
        type: processed.mime,
        name: file.name,
      });
    }

    return { attachmentIds, fileDataForAI };
  }

  /**
   * 从已上传的 fileIds 读取附件（图片转为 dataURL，文档直接读取缓存的提取文本）
   */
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

    const used = attachments.find((a) => a.messageId);
    if (used) {
      throw new BadRequestException('附件已被使用，请重新上传');
    }

    const byId = new Map(attachments.map((a) => [a.id, a]));
    const ordered = fileIds.map((id) => byId.get(id)!);

    const fileDataForAI: FileDataDto[] = [];
    for (const att of ordered) {
      if (this.isAllowedImageMimeType(att.storageMime)) {
        const absolutePath = this.resolveAbsolutePath(att.storagePath);
        const buf = await fs.readFile(absolutePath);
        fileDataForAI.push({
          base64: this.bufferToDataUrl(buf, att.storageMime),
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

  /**
   * 统一入口：准备聊天附件供大模型消费
   */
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

  /**
   * 将附件绑定到消息（用于历史回看/跨设备同步）
   */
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

    const attachmentRepository = this.getAttachmentRepository(manager);
    const result = await attachmentRepository.update(
      {
        id: In(attachmentIds),
        userId: params.userId,
        messageId: IsNull(),
      },
      {
        sessionId: params.sessionId,
        messageId: params.messageId,
      },
    );

    if (result.affected !== attachmentIds.length) {
      throw new BadRequestException(
        `附件绑定失败: expected=${attachmentIds.length}, affected=${result.affected ?? 0}`,
      );
    }
  }

  /**
   * 根据附件 id 输出文件（仅允许签名 URL 访问）
   * 这里使用真实 HTTP 状态码，不走全局统一 JSON 包装。
   */
  async streamFileById(
    id: string,
    res: Response,
    access?: { expires?: string; signature?: string },
  ): Promise<void> {
    if (!this.verifyFileSignature(id, access?.expires, access?.signature)) {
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

    const absolutePath = this.resolveAbsolutePath(attachment.storagePath);

    try {
      await fs.access(absolutePath);
    } catch {
      res.status(404).end();
      return;
    }

    const lowerMime = (attachment.storageMime || '').toLowerCase();
    const lowerExt = path
      .extname(attachment.originalName || attachment.storagePath || '')
      .toLowerCase();
    const isActiveMarkup =
      lowerMime.includes('text/html') ||
      lowerMime.includes('image/svg') ||
      lowerExt === '.html' ||
      lowerExt === '.htm' ||
      lowerExt === '.svg';

    res.setHeader('Content-Type', attachment.storageMime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Length', String(attachment.sizeBytes));
    res.setHeader(
      'Content-Disposition',
      isActiveMarkup ? 'attachment' : 'inline',
    );

    const stream = createReadStream(absolutePath);
    stream.on('error', (err) => {
      this.logger.warn(`读取文件失败: ${id} - ${err?.message || err}`);
      if (!res.headersSent) {
        res.status(404).end();
      } else {
        res.end();
      }
    });
    stream.pipe(res);
  }

  private normalizeSpreadsheetCell(raw: unknown): string {
    if (raw === null || raw === undefined) return '';
    if (raw instanceof Date) {
      return raw.toISOString().slice(0, 10);
    }
    if (typeof raw === 'object') {
      const record = raw as Record<string, unknown>;
      if ('result' in record && record.result !== undefined) {
        return this.normalizeSpreadsheetCell(record.result);
      }
      if ('text' in record && typeof record.text === 'string') {
        return record.text.trim();
      }
      if (Array.isArray(record.richText)) {
        return record.richText
          .map((item) =>
            typeof item === 'object' && item && 'text' in item
              ? String((item as { text: unknown }).text ?? '')
              : '',
          )
          .join('')
          .trim();
      }
    }
    return String(raw).replace(/\s+/g, ' ').trim();
  }

  /**
   * 提取电子表格轻量 Schema 与前 5 行样例，防止大表全量塞入对话上下文
   */
  private async extractSpreadsheetSummary(
    buffer: Buffer,
    ext: string,
    originalName: string,
  ): Promise<string> {
    const sheets: Array<{ name: string; totalRows: number; rows: string[][] }> =
      [];

    if (ext === '.xls') {
      const workbook = XLSX.read(buffer, { type: 'buffer', sheetRows: 200 });
      for (const sheetName of workbook.SheetNames.slice(0, 8)) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: '',
        });
        const cleanRows = rawRows
          .slice(0, 6)
          .map((row) =>
            (Array.isArray(row) ? row : [])
              .slice(0, 20)
              .map((cell) => this.normalizeSpreadsheetCell(cell)),
          );
        sheets.push({
          name: sheetName,
          totalRows: Math.max(0, rawRows.length - 1),
          rows: cleanRows,
        });
      }
    } else {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(
        buffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
      );
      for (const worksheet of workbook.worksheets.slice(0, 8)) {
        const cleanRows: string[][] = [];
        const maxPreview = Math.min(worksheet.rowCount, 6);
        for (let r = 1; r <= maxPreview; r += 1) {
          const row = worksheet.getRow(r);
          const colLimit = Math.min(Math.max(row.cellCount, 1), 20);
          const cells: string[] = [];
          for (let c = 1; c <= colLimit; c += 1) {
            cells.push(this.normalizeSpreadsheetCell(row.getCell(c).value));
          }
          cleanRows.push(cells);
        }
        sheets.push({
          name: worksheet.name,
          totalRows: Math.max(0, worksheet.rowCount - 1),
          rows: cleanRows,
        });
      }
    }

    if (sheets.length === 0) {
      throw new BadRequestException(
        `电子表格不包含有效工作表: ${originalName}`,
      );
    }

    const blocks = sheets.map((sheet) => {
      const headers = sheet.rows[0] || [];
      const colNames = headers.map((h, i) => h || `Column_${i + 1}`);
      const previewLines = sheet.rows
        .slice(1, 6)
        .map(
          (row) =>
            `| ${colNames.map((_, idx) => row[idx] || '').join(' | ')} |`,
        );
      const headerLine = `| ${colNames.join(' | ')} |`;
      const sepLine = `| ${colNames.map(() => '---').join(' | ')} |`;
      return [
        `### 工作表: ${sheet.name} (估算数据行数: ${sheet.totalRows}, 列数: ${colNames.length})`,
        `字段列表: ${colNames.join(', ') || '(无表头)'}`,
        ...(previewLines.length > 0
          ? [headerLine, sepLine, ...previewLines]
          : ['(暂无数据行)']),
      ].join('\n');
    });

    return [
      `[电子表格概览] 文件: ${originalName} (共 ${sheets.length} 个工作表)`,
      ...blocks,
      '提示: 如需跨表关联与精确统计，请调用 inspect_spreadsheets / query_spreadsheets 工具处理原始数据。',
    ].join('\n\n');
  }

  /**
   * 列出当前会话与本轮附件中属于该用户的电子表格（含 .xlsx/.xls/.csv）
   */
  async findUserSpreadsheetAttachments(params: {
    userId: string;
    sessionId?: string;
    attachmentIds?: string[];
  }): Promise<UserSpreadsheetAttachmentRecord[]> {
    const { userId, sessionId, attachmentIds } = params;
    const candidates: ChatAttachment[] = [];

    if (sessionId) {
      const sessionRows = await this.attachmentRepository.find({
        where: { userId, sessionId },
        order: { createdAt: 'ASC' },
      });
      candidates.push(...sessionRows);
    }

    if (attachmentIds && attachmentIds.length > 0) {
      const currentRows = await this.attachmentRepository.find({
        where: { userId, id: In(attachmentIds) },
        order: { createdAt: 'ASC' },
      });
      candidates.push(...currentRows);
    }

    const seen = new Set<string>();
    const result: UserSpreadsheetAttachmentRecord[] = [];
    for (const att of candidates) {
      if (seen.has(att.id)) continue;
      seen.add(att.id);
      const ext = path.extname(att.originalName || '').toLowerCase();
      if (ext !== '.xlsx' && ext !== '.xls' && ext !== '.csv') {
        continue;
      }
      result.push({
        id: att.id,
        originalName: att.originalName,
        storageMime: att.storageMime,
        absolutePath: this.resolveAbsolutePath(att.storagePath),
        sizeBytes: att.sizeBytes,
        createdAt: att.createdAt,
      });
    }

    return result;
  }

  private getPresentationDir(presentationId: string): string {
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(presentationId)) {
      throw new BadRequestException('非法的演示文稿标识符');
    }
    return path.join(
      this.getUploadRoot(),
      'generated',
      'presentations',
      presentationId,
    );
  }

  /**
   * 持久化保存生成的原生 .pptx、16:9 放映 HTML 与结构化 Spec，返回签名访问链接
   */
  async saveGeneratedPresentation(params: {
    presentationId: string;
    artifactId: string;
    userId: string;
    sessionId?: string;
    spec: PresentationSpec;
    pptxBuffer: Buffer;
    previewHtml: string;
    version: number;
  }): Promise<{
    meta: GeneratedPresentationMeta;
    downloadUrl: string;
    previewUrl: string;
  }> {
    const dir = this.getPresentationDir(params.presentationId);
    await fs.mkdir(dir, { recursive: true });

    const safeTitle = (params.spec.title || 'AI演示文稿')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim()
      .slice(0, 80);
    const fileName = `${safeTitle || 'presentation'}.pptx`;
    const nowIso = new Date().toISOString();

    const meta: GeneratedPresentationMeta = {
      presentationId: params.presentationId,
      artifactId: params.artifactId,
      userId: params.userId,
      sessionId: params.sessionId ?? null,
      title: params.spec.title,
      subtitle: params.spec.subtitle,
      theme: params.spec.theme,
      ...(params.spec.customAccentHex
        ? { customAccentHex: params.spec.customAccentHex }
        : {}),
      slideCount: params.spec.slides.length,
      sizeBytes: params.pptxBuffer.length,
      fileName,
      version: params.version,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await Promise.all([
      fs.writeFile(path.join(dir, 'deck.pptx'), params.pptxBuffer),
      fs.writeFile(path.join(dir, 'preview.html'), params.previewHtml, 'utf8'),
      fs.writeFile(
        path.join(dir, 'spec.json'),
        JSON.stringify(params.spec, null, 2),
        'utf8',
      ),
      fs.writeFile(
        path.join(dir, 'meta.json'),
        JSON.stringify(meta, null, 2),
        'utf8',
      ),
    ]);

    const expires = Math.floor(Date.now() / 1000) + this.getFileUrlTtlSeconds();
    const signKey = `ppt:${params.presentationId}`;
    const signature = this.createFileSignature(signKey, expires);

    return {
      meta,
      downloadUrl: `/files/generated/${params.presentationId}/download?expires=${expires}&signature=${signature}`,
      previewUrl: `/files/generated/${params.presentationId}/preview?expires=${expires}&signature=${signature}`,
    };
  }

  /**
   * 按用户归属安全读取已落盘的 PPT Spec 与元数据，支撑多轮局部增量改页
   */
  async loadGeneratedPresentationSpec(
    presentationId: string,
    userId: string,
  ): Promise<{ meta: GeneratedPresentationMeta; spec: PresentationSpec }> {
    const dir = this.getPresentationDir(presentationId);
    try {
      const [metaRaw, specRaw] = await Promise.all([
        fs.readFile(path.join(dir, 'meta.json'), 'utf8'),
        fs.readFile(path.join(dir, 'spec.json'), 'utf8'),
      ]);
      const meta = JSON.parse(metaRaw) as GeneratedPresentationMeta;
      if (meta.userId !== userId) {
        throw new BadRequestException('无权访问或修改该演示文稿');
      }
      const spec = JSON.parse(specRaw) as PresentationSpec;
      return { meta, spec };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException(
        `未找到演示文稿或文件已过期: ${presentationId}`,
      );
    }
  }

  private signPresentationUrls(presentationId: string): {
    downloadUrl: string;
    previewUrl: string;
  } {
    const expires = Math.floor(Date.now() / 1000) + this.getFileUrlTtlSeconds();
    const signature = this.createFileSignature(`ppt:${presentationId}`, expires);
    return {
      downloadUrl: `/files/generated/${presentationId}/download?expires=${expires}&signature=${signature}`,
      previewUrl: `/files/generated/${presentationId}/preview?expires=${expires}&signature=${signature}`,
    };
  }

  /**
   * 按用户归属列出已落盘的演示文稿摘要，按更新时间倒序返回并附带有效 HMAC 签名链接
   */
  async listGeneratedPresentations(
    userId: string,
    limit = 50,
  ): Promise<
    Array<
      GeneratedPresentationMeta & {
        downloadUrl: string;
        previewUrl: string;
      }
    >
  > {
    const rootDir = path.join(this.getUploadRoot(), 'generated', 'presentations');
    let entries: string[];
    try {
      entries = await fs.readdir(rootDir);
    } catch {
      return [];
    }

    const items: Array<
      GeneratedPresentationMeta & {
        downloadUrl: string;
        previewUrl: string;
      }
    > = [];

    for (const entry of entries) {
      if (!/^[a-zA-Z0-9_-]{8,80}$/.test(entry)) {
        continue;
      }
      const metaPath = path.join(rootDir, entry, 'meta.json');
      try {
        const meta = JSON.parse(
          await fs.readFile(metaPath, 'utf8'),
        ) as GeneratedPresentationMeta;
        if (meta.userId !== userId) {
          continue;
        }
        const urls = this.signPresentationUrls(meta.presentationId || entry);
        items.push({
          ...meta,
          ...urls,
        });
      } catch {
        continue;
      }
    }

    items.sort((a, b) => {
      const timeA = Date.parse(a.updatedAt || a.createdAt || '') || 0;
      const timeB = Date.parse(b.updatedAt || b.createdAt || '') || 0;
      return timeB - timeA;
    });

    const cappedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    return items.slice(0, cappedLimit);
  }

  /**
   * 按用户归属删除已落盘的演示文稿目录
   */
  async deleteGeneratedPresentation(
    presentationId: string,
    userId: string,
  ): Promise<{ deleted: boolean; presentationId: string }> {
    const dir = this.getPresentationDir(presentationId);
    let meta: GeneratedPresentationMeta;
    try {
      meta = JSON.parse(
        await fs.readFile(path.join(dir, 'meta.json'), 'utf8'),
      ) as GeneratedPresentationMeta;
    } catch {
      throw new BadRequestException(`未找到演示文稿: ${presentationId}`);
    }
    if (meta.userId !== userId) {
      throw new BadRequestException('无权删除该演示文稿');
    }
    await fs.rm(dir, { recursive: true, force: true });
    return { deleted: true, presentationId };
  }

  async streamGeneratedPresentationPptx(
    id: string,
    res: Response,
    access?: { expires?: string; signature?: string },
  ): Promise<void> {
    if (
      !this.verifyFileSignature(`ppt:${id}`, access?.expires, access?.signature)
    ) {
      res.status(403).end();
      return;
    }

    let dir: string;
    try {
      dir = this.getPresentationDir(id);
    } catch {
      res.status(400).end();
      return;
    }

    const pptxPath = path.join(dir, 'deck.pptx');
    const metaPath = path.join(dir, 'meta.json');
    try {
      await fs.access(pptxPath);
    } catch {
      res.status(404).end();
      return;
    }

    let downloadName = `${id}.pptx`;
    try {
      const meta = JSON.parse(
        await fs.readFile(metaPath, 'utf8'),
      ) as GeneratedPresentationMeta;
      if (meta.fileName) downloadName = meta.fileName;
    } catch {
      // 忽略元信息缺失，回退 ID 文件名
    }

    const stat = await fs.stat(pptxPath);
    const encodedName = encodeURIComponent(downloadName);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="presentation.pptx"; filename*=UTF-8''${encodedName}`,
    );
    res.setHeader('Cache-Control', 'private, max-age=3600');

    const stream = createReadStream(pptxPath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(404).end();
      else res.end();
    });
    stream.pipe(res);
  }

  async serveGeneratedPresentationPreview(
    id: string,
    res: Response,
    access?: { expires?: string; signature?: string },
  ): Promise<void> {
    if (
      !this.verifyFileSignature(`ppt:${id}`, access?.expires, access?.signature)
    ) {
      res.status(403).end();
      return;
    }

    let dir: string;
    try {
      dir = this.getPresentationDir(id);
    } catch {
      res.status(400).end();
      return;
    }

    const htmlPath = path.join(dir, 'preview.html');
    try {
      const html = await fs.readFile(htmlPath, 'utf8');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(html);
    } catch {
      res.status(404).end();
    }
  }
}
