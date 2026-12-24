import { BadRequestException, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { FILE_LIMITS, isAllowedImageMimeType } from '../types/files.types';

/**
 * 图像缩放压缩（WebP）、DataURL 解码校验与编码转换服务
 */
@Injectable()
export class FileImageProcessorService {
  /** 缩放并转码上传图片为 WebP 格式 */
  async processImageBuffer(file: Express.Multer.File): Promise<{
    buffer: Buffer;
    mime: string;
    width: number;
    height: number;
  }> {
    return this.processImageRawBuffer(file.buffer);
  }

  /** 缩放并转码原始图片 Buffer 为 WebP 格式 */
  async processImageRawBuffer(buffer: Buffer): Promise<{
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
        width: FILE_LIMITS.MAX_IMAGE_DIMENSION,
        height: FILE_LIMITS.MAX_IMAGE_DIMENSION,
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

  /** 解析并校验 base64 DataURL 载荷 */
  parseDataUrl(dataUrl: string): { mime: string; buffer: Buffer } {
    const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '');
    if (!match) {
      throw new BadRequestException(
        '非法的 base64 数据（必须是 data:*;base64, 前缀）',
      );
    }

    const mime = match[1] || '';
    const base64 = match[2] || '';

    if (!isAllowedImageMimeType(mime)) {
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

    if (buffer.length > FILE_LIMITS.MAX_FILE_SIZE_BYTES) {
      throw new BadRequestException(
        `文件大小不能超过 ${Math.round(FILE_LIMITS.MAX_FILE_SIZE_BYTES / 1024 / 1024)}MB`,
      );
    }

    return { mime, buffer };
  }

  /** 将 Buffer 编码为标准 DataURL */
  bufferToDataUrl(buffer: Buffer, mime: string): string {
    return `data:${mime};base64,${buffer.toString('base64')}`;
  }
}
