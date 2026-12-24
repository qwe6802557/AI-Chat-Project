import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream, promises as fs } from 'node:fs';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import type { Response } from 'express';
import type { ChatAttachment } from '../../chat/entities/chat-attachment.entity';
import {
  FILE_LIMITS,
  resolveAttachmentCategory,
  type UploadedImageResult,
} from '../types/files.types';

/**
 * 附件存储路径解析与 HMAC URL 签名/校验服务
 */
@Injectable()
export class FileUrlSignerService {
  private readonly logger = new Logger(FileUrlSignerService.name);

  constructor(private readonly configService: ConfigService) {
    this.validateFileAccessConfig();
  }

  /** 启动期校验附件签名密钥与过期时间配置 */
  validateFileAccessConfig(): void {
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

  /** 解析本地附件存储根目录 */
  getUploadRoot(): string {
    const configured = process.env.UPLOAD_DIR?.trim();
    const root = configured ? configured : 'uploads';
    return path.resolve(process.cwd(), root);
  }

  /** 按年月分桶生成唯一存储路径 */
  buildStoragePath(extension: string): {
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

  /** 将相对 storagePath 还原为绝对磁盘路径 */
  resolveAbsolutePath(storagePath: string): string {
    return path.join(this.getUploadRoot(), ...storagePath.split('/'));
  }

  /** 读取签名 URL 有效期（秒） */
  getFileUrlTtlSeconds(): number {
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

  /** 计算指定资源标识与到期时间的 HMAC-SHA256 签名 */
  createFileSignature(id: string, expires: number): string {
    return createHmac('sha256', this.getFileUrlSignSecret())
      .update(`${id}:${expires}`)
      .digest('hex');
  }

  /** 恒定时间校验附件访问签名与过期时间 */
  verifyFileSignature(
    id: string,
    expiresRaw?: string,
    signature?: string,
  ): boolean {
    if (!expiresRaw || !signature) return false;

    const expires = Number(expiresRaw);
    if (!Number.isInteger(expires)) return false;

    const now = Math.floor(Date.now() / 1000);
    if (expires < now) return false;

    const expectedSignature = this.createFileSignature(id, expires);
    if (expectedSignature.length !== signature.length) return false;

    return timingSafeEqual(
      Buffer.from(expectedSignature, 'utf8'),
      Buffer.from(signature, 'utf8'),
    );
  }

  /** 生成带过期时间与 HMAC 签名的附件下载链接 */
  buildSignedFileUrl(id: string): string {
    const expires = Math.floor(Date.now() / 1000) + this.getFileUrlTtlSeconds();
    const signature = this.createFileSignature(id, expires);
    return `/files/${id}?expires=${expires}&signature=${signature}`;
  }

  /** 生成演示文稿 .pptx 下载与 HTML 预览双签名链接 */
  signPresentationUrls(presentationId: string): {
    downloadUrl: string;
    previewUrl: string;
  } {
    const expires = Math.floor(Date.now() / 1000) + this.getFileUrlTtlSeconds();
    const signature = this.createFileSignature(
      `ppt:${presentationId}`,
      expires,
    );
    return {
      downloadUrl: `/files/generated/${presentationId}/download?expires=${expires}&signature=${signature}`,
      previewUrl: `/files/generated/${presentationId}/preview?expires=${expires}&signature=${signature}`,
    };
  }

  /** 写入附件二进制文件至指定路径（独占创建防覆盖） */
  async writeFileExclusive(
    absoluteDir: string,
    absolutePath: string,
    content: Buffer,
  ): Promise<void> {
    await fs.mkdir(absoluteDir, { recursive: true });
    await fs.writeFile(absolutePath, content, { flag: 'wx' });
  }

  /** 以安全响应头流式输出已落盘附件（主动内容强制 download 防 XSS） */
  async streamLocalFileToResponse(
    params: {
      id: string;
      storagePath: string;
      originalName?: string;
      storageMime: string;
      sizeBytes: number;
    },
    res: Response,
  ): Promise<void> {
    const absolutePath = this.resolveAbsolutePath(params.storagePath);
    try {
      await fs.access(absolutePath);
    } catch {
      res.status(404).end();
      return;
    }

    const lowerMime = (params.storageMime || '').toLowerCase();
    const lowerExt = path
      .extname(params.originalName || params.storagePath || '')
      .toLowerCase();
    const isActiveMarkup =
      lowerMime.includes('text/html') ||
      lowerMime.includes('image/svg') ||
      lowerExt === '.html' ||
      lowerExt === '.htm' ||
      lowerExt === '.svg';

    res.setHeader('Content-Type', params.storageMime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Length', String(params.sizeBytes));
    res.setHeader(
      'Content-Disposition',
      isActiveMarkup ? 'attachment' : 'inline',
    );

    const stream = createReadStream(absolutePath);
    stream.on('error', (err) => {
      this.logger.warn(`读取文件失败: ${params.id} - ${err?.message || err}`);
      if (!res.headersSent) res.status(404).end();
      else res.end();
    });
    stream.pipe(res);
  }

  /** 将附件实体映射为公开上传响应对象 */
  toPublicResult(entity: ChatAttachment): UploadedImageResult {
    return {
      id: entity.id,
      url: this.buildSignedFileUrl(entity.id),
      name: entity.originalName,
      mime: entity.storageMime,
      sizeBytes: entity.sizeBytes,
      width: entity.width,
      height: entity.height,
      category: resolveAttachmentCategory(
        entity.storageMime,
        entity.originalName,
      ),
      charCount: entity.charCount ?? null,
      extractedText: entity.extractedText ?? null,
      truncated: Boolean(
        entity.charCount &&
          entity.charCount > FILE_LIMITS.MAX_EXTRACTED_TEXT_CHARS,
      ),
    };
  }
}
