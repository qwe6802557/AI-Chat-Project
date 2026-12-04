import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import sharp from 'sharp';
import type {
  BrandLogoTone,
  PresentationBrandKit,
} from '../../types/presentation.types';

const BRAND_LOGO_RELATIVE_PATTERN =
  /^presentations\/brands\/[a-zA-Z0-9_-]{4,64}\/logo_[a-f0-9]{8,16}\.png$/;

const ALLOWED_LOGO_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
]);

const MAX_LOGO_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_LOGO_WIDTH = 320;
const MAX_LOGO_HEIGHT = 120;

export interface BrandLogoMetadata {
  logoId: string;
  assetPath: string;
  tone: BrandLogoTone;
  width: number;
  height: number;
  updatedAt: string;
}

export interface BrandLogoPayload extends BrandLogoMetadata {
  previewDataUri: string;
}

/**
 * 将 userId 规范化为安全隔离目录名，规避路径分隔符与异常字符
 */
export function sanitizeBrandUserSegment(userId: string): string {
  const cleaned = (userId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleaned.length >= 4 && cleaned.length <= 64) {
    return cleaned;
  }
  return `u_${createHash('sha256').update(String(userId || 'anon')).digest('hex').slice(0, 16)}`;
}

/**
 * 获取 PPT 企业品牌资产隔离根目录（uploads/presentations/brands）
 */
export function getPresentationBrandsRootDir(): string {
  const configured = process.env.UPLOAD_DIR?.trim();
  const root = configured ? configured : 'uploads';
  return path.resolve(process.cwd(), root, 'presentations', 'brands');
}

/**
 * 校验并将品牌 Logo 相对路径解析为绝对磁盘路径（严格防路径穿越）
 */
export function resolveBrandLogoAbsolutePath(assetPath?: string): string | null {
  if (!assetPath || !BRAND_LOGO_RELATIVE_PATTERN.test(assetPath)) {
    return null;
  }
  const uploadRoot = path.resolve(
    process.cwd(),
    process.env.UPLOAD_DIR?.trim() || 'uploads',
  );
  const brandsRoot = path.resolve(uploadRoot, 'presentations', 'brands');
  const resolved = path.resolve(uploadRoot, ...assetPath.split('/'));
  const rel = path.relative(brandsRoot, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return resolved;
}

/**
 * 同步读取已落盘的品牌 Logo PNG 并编码为离线 Data URI（供 PPTX 与离线 HTML 双轨内联）
 */
export function loadBrandLogoDataUriSync(
  brandKit?: PresentationBrandKit,
): string | null {
  const absPath = resolveBrandLogoAbsolutePath(brandKit?.logoAssetPath);
  if (!absPath) return null;
  try {
    if (!fsSync.existsSync(absPath)) return null;
    const buf = fsSync.readFileSync(absPath);
    if (buf.length < 64) return null;
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

/**
 * 基于非透明像素加权感知亮度自动判定 Logo 明暗档位
 * - dark (<110): 深色 Logo，在深色封面/章节页上需加象牙雾白胶囊托底
 * - light (>175): 浅色 Logo，在白底内页页脚上需加深岩灰胶囊托底
 * - balanced (110~175): 中性彩色 Logo，全场景保持纯净透明贴合
 */
export function computeLogoLuminanceTone(rgbaBuffer: Buffer): BrandLogoTone {
  let lumSum = 0;
  let visiblePixels = 0;

  for (let i = 0; i + 3 < rgbaBuffer.length; i += 4) {
    const alpha = rgbaBuffer[i + 3];
    if (alpha < 32) continue;
    const r = rgbaBuffer[i];
    const g = rgbaBuffer[i + 1];
    const b = rgbaBuffer[i + 2];
    lumSum += 0.299 * r + 0.587 * g + 0.114 * b;
    visiblePixels += 1;
  }

  if (visiblePixels === 0) {
    return 'balanced';
  }
  const meanLum = lumSum / visiblePixels;
  if (meanLum < 110) return 'dark';
  if (meanLum > 175) return 'light';
  return 'balanced';
}

/**
 * PPT 企业品牌资产管理服务
 * - 按用户目录隔离落盘，sharp 统一清洗为透明 PNG（≤320×120）并预计算对比度亮度等级
 */
@Injectable()
export class PresentationBrandService {
  /**
   * 上传并清洗当前用户的企业品牌 Logo
   */
  async uploadUserBrandLogo(
    userId: string,
    file: { buffer: Buffer; mimetype?: string; originalname?: string },
  ): Promise<BrandLogoPayload> {
    if (!file?.buffer || file.buffer.length === 0) {
      throw new BadRequestException('请上传有效的企业 Logo 图片文件');
    }
    if (file.buffer.length > MAX_LOGO_UPLOAD_BYTES) {
      throw new BadRequestException('Logo 图片体积不能超过 2 MB');
    }

    const mime = (file.mimetype || '').toLowerCase();
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeAllowed =
      ALLOWED_LOGO_MIME_TYPES.has(mime) ||
      ['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(ext);
    if (!mimeAllowed) {
      throw new BadRequestException('Logo 仅支持 PNG、JPG、WebP 或 SVG 格式');
    }

    let pngBuffer: Buffer;
    let width: number;
    let height: number;
    let tone: BrandLogoTone;

    try {
      const normalized = await sharp(file.buffer, { density: 240 })
        .resize(MAX_LOGO_WIDTH, MAX_LOGO_HEIGHT, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .ensureAlpha()
        .png({ compressionLevel: 9 })
        .toBuffer({ resolveWithObject: true });

      pngBuffer = normalized.data;
      width = normalized.info.width;
      height = normalized.info.height;

      const rawRgba = await sharp(pngBuffer).ensureAlpha().raw().toBuffer();
      tone = computeLogoLuminanceTone(rawRgba);
    } catch {
      throw new BadRequestException('无法解析该图片文件，请上传清晰有效的 Logo 图片');
    }

    const userSeg = sanitizeBrandUserSegment(userId);
    const userDir = path.join(getPresentationBrandsRootDir(), userSeg);
    await fs.mkdir(userDir, { recursive: true });

    const hash = createHash('sha256').update(pngBuffer).digest('hex').slice(0, 12);
    const logoId = `logo_${hash}`;
    const fileName = `${logoId}.png`;
    const assetPath = `presentations/brands/${userSeg}/${fileName}`;
    const absPath = path.join(userDir, fileName);

    // 清理同用户旧版 Logo 文件，避免磁盘堆积
    const existingFiles = await fs.readdir(userDir).catch(() => []);
    await Promise.all(
      existingFiles
        .filter((f) => f.startsWith('logo_') && f.endsWith('.png') && f !== fileName)
        .map((f) => fs.rm(path.join(userDir, f), { force: true })),
    );

    const meta: BrandLogoMetadata = {
      logoId,
      assetPath,
      tone,
      width,
      height,
      updatedAt: new Date().toISOString(),
    };

    await Promise.all([
      fs.writeFile(absPath, pngBuffer),
      fs.writeFile(
        path.join(userDir, 'current.json'),
        JSON.stringify(meta, null, 2),
        'utf8',
      ),
    ]);

    return {
      ...meta,
      previewDataUri: `data:image/png;base64,${pngBuffer.toString('base64')}`,
    };
  }

  /**
   * 读取当前用户已保存的企业品牌 Logo（若无则返回 null）
   */
  async getUserBrandLogo(userId: string): Promise<BrandLogoPayload | null> {
    const userSeg = sanitizeBrandUserSegment(userId);
    const userDir = path.join(getPresentationBrandsRootDir(), userSeg);
    const metaPath = path.join(userDir, 'current.json');

    try {
      const raw = await fs.readFile(metaPath, 'utf8');
      const meta = JSON.parse(raw) as BrandLogoMetadata;
      const absPath = resolveBrandLogoAbsolutePath(meta.assetPath);
      if (!absPath) return null;
      const buf = await fs.readFile(absPath);
      if (buf.length < 64) return null;
      return {
        ...meta,
        previewDataUri: `data:image/png;base64,${buf.toString('base64')}`,
      };
    } catch {
      return null;
    }
  }

  /**
   * 删除当前用户已保存的企业品牌 Logo
   */
  async deleteUserBrandLogo(userId: string): Promise<{ deleted: boolean }> {
    const userSeg = sanitizeBrandUserSegment(userId);
    const userDir = path.join(getPresentationBrandsRootDir(), userSeg);
    try {
      const files = await fs.readdir(userDir);
      await Promise.all(
        files.map((f) => fs.rm(path.join(userDir, f), { force: true })),
      );
      return { deleted: files.length > 0 };
    } catch {
      return { deleted: false };
    }
  }

  /**
   * 按用户归属解析有效的 PresentationBrandKit（供新生成 PPT 与换肤接口统一装配）
   */
  async resolveBrandKitForUser(
    userId: string,
    opts?: { brandLogoId?: string | null; brandName?: string | null },
  ): Promise<PresentationBrandKit | undefined> {
    const brandName =
      typeof opts?.brandName === 'string'
        ? opts.brandName.replace(/[\r\n]+/g, ' ').trim().slice(0, 32)
        : '';

    let logoFields: Partial<PresentationBrandKit> = {};
    if (typeof opts?.brandLogoId === 'string' && opts.brandLogoId.trim()) {
      const current = await this.getUserBrandLogo(userId);
      if (current && current.logoId === opts.brandLogoId.trim()) {
        logoFields = {
          logoId: current.logoId,
          logoAssetPath: current.assetPath,
          logoTone: current.tone,
          logoWidth: current.width,
          logoHeight: current.height,
        };
      }
    }

    if (!logoFields.logoAssetPath && !brandName) {
      return undefined;
    }

    return {
      ...logoFields,
      ...(brandName ? { brandName } : {}),
    };
  }
}
