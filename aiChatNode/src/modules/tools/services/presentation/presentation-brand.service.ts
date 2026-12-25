import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import sharp from 'sharp';
import type {
  BrandLogoTone,
  PresentationBrandKit,
} from '../../types/presentation.types';
import {
  atomicWriteJson,
  BRAND_PRESET_ID_PATTERN,
  computeLogoLuminanceTone,
  findUserLogoMetaById,
  gcUnreferencedLogos,
  getPresentationBrandsRootDir,
  getUserBrandDir,
  hydrateLogoPayload,
  hydratePresetRecords,
  loadBrandLogoDataUriSync,
  MAX_USER_BRAND_PRESETS,
  normalizeOptionalAccentHex,
  readCurrentLogoMeta,
  readLogoCatalog,
  readPresetRecords,
  resolveBrandLogoAbsolutePath,
  sanitizeBrandUserSegment,
  sanitizeShortText,
  VALID_THEME_ID_SET,
  type BrandLogoMetadata,
  type BrandLogoPayload,
  type BrandPresetPayload,
  type BrandPresetRecord,
  type BrandPresetsListResult,
  type BrandPresetWriteInput,
} from './brand/brand-storage.helper';

export {
  computeLogoLuminanceTone,
  getPresentationBrandsRootDir,
  loadBrandLogoDataUriSync,
  MAX_USER_BRAND_PRESETS,
  resolveBrandLogoAbsolutePath,
  sanitizeBrandUserSegment,
  type BrandLogoMetadata,
  type BrandLogoPayload,
  type BrandPresetPayload,
  type BrandPresetRecord,
  type BrandPresetsListResult,
  type BrandPresetWriteInput,
};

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

/**
 * PPT 企业品牌资产与多套品牌方案管理服务
 * 按用户目录隔离落盘，支持 Logo 透明 PNG 清洗、最多 8 套个人品牌预设与孤儿 Logo 安全回收
 */
@Injectable()
export class PresentationBrandService {
  /** 上传并清洗当前用户的企业品牌 Logo */
  async uploadUserBrandLogo(
    userId: string,
    file: { buffer: Buffer; mimetype?: string; originalname?: string },
    options?: { setAsCurrent?: boolean },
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
      throw new BadRequestException(
        '无法解析该图片文件，请上传清晰有效的 Logo 图片',
      );
    }

    const { userSeg, userDir } = getUserBrandDir(userId);
    await fs.mkdir(userDir, { recursive: true });

    const hash = createHash('sha256')
      .update(pngBuffer)
      .digest('hex')
      .slice(0, 12);
    const logoId = `logo_${hash}`;
    const fileName = `${logoId}.png`;
    const assetPath = `presentations/brands/${userSeg}/${fileName}`;
    const absPath = path.join(userDir, fileName);

    const setAsCurrent = options?.setAsCurrent !== false;
    const prevCurrent = setAsCurrent
      ? await readCurrentLogoMeta(userDir)
      : null;

    const meta: BrandLogoMetadata = {
      logoId,
      assetPath,
      tone,
      width,
      height,
      updatedAt: new Date().toISOString(),
    };

    const catalog = await readLogoCatalog(userDir);
    if (prevCurrent && !catalog[prevCurrent.logoId]) {
      catalog[prevCurrent.logoId] = prevCurrent;
    }
    catalog[logoId] = meta;

    const writeTasks: Promise<unknown>[] = [
      fs.writeFile(absPath, pngBuffer),
      atomicWriteJson(path.join(userDir, 'logos.json'), catalog),
    ];
    if (setAsCurrent) {
      writeTasks.push(
        atomicWriteJson(path.join(userDir, 'current.json'), meta),
      );
    }
    await Promise.all(writeTasks);

    const forceEvict =
      setAsCurrent && prevCurrent?.logoId && prevCurrent.logoId !== logoId
        ? [prevCurrent.logoId]
        : [];
    await gcUnreferencedLogos(userDir, forceEvict);

    return {
      ...meta,
      previewDataUri: `data:image/png;base64,${pngBuffer.toString('base64')}`,
    };
  }

  /** 读取当前用户快捷槽位的企业品牌 Logo */
  async getUserBrandLogo(userId: string): Promise<BrandLogoPayload | null> {
    const { userDir } = getUserBrandDir(userId);
    const meta = await readCurrentLogoMeta(userDir);
    return hydrateLogoPayload(meta);
  }

  /** 清除当前用户快捷槽位的企业品牌 Logo（保留所有已保存品牌方案引用的 Logo） */
  async deleteUserBrandLogo(userId: string): Promise<{ deleted: boolean }> {
    const { userDir } = getUserBrandDir(userId);
    const current = await readCurrentLogoMeta(userDir);
    if (!current) {
      return { deleted: false };
    }
    await fs.rm(path.join(userDir, 'current.json'), { force: true });
    await gcUnreferencedLogos(userDir, [current.logoId]);
    return { deleted: true };
  }

  /** 获取当前用户全部企业品牌方案 */
  async listUserBrandPresets(userId: string): Promise<BrandPresetsListResult> {
    const { userDir } = getUserBrandDir(userId);
    const [records, currentLogo] = await Promise.all([
      readPresetRecords(userDir),
      this.getUserBrandLogo(userId),
    ]);
    const presets = await hydratePresetRecords(userDir, records);
    return {
      presets,
      maxPresets: MAX_USER_BRAND_PRESETS,
      currentLogo,
    };
  }

  /** 新建一套个人企业品牌预设方案（单用户最多 8 套） */
  async createUserBrandPreset(
    userId: string,
    input: BrandPresetWriteInput,
  ): Promise<{ preset: BrandPresetPayload; presets: BrandPresetPayload[] }> {
    const name = sanitizeShortText(input.name, 24);
    if (!name) {
      throw new BadRequestException('请输入有效的品牌方案名称');
    }
    if (!input.theme || !VALID_THEME_ID_SET.has(input.theme)) {
      throw new BadRequestException('请选择合法的商业演示主题');
    }

    const { userDir } = getUserBrandDir(userId);
    await fs.mkdir(userDir, { recursive: true });

    const existing = await readPresetRecords(userDir);
    if (existing.length >= MAX_USER_BRAND_PRESETS) {
      throw new BadRequestException(
        `每个账号最多保存 ${MAX_USER_BRAND_PRESETS} 套企业品牌方案，请先删除旧方案后再新建`,
      );
    }

    const customAccentHex = normalizeOptionalAccentHex(input.customAccentHex);
    const brandName = sanitizeShortText(input.brandName, 32) || undefined;

    let validatedLogoId: string | undefined;
    if (typeof input.logoId === 'string' && input.logoId.trim()) {
      const logoMeta = await findUserLogoMetaById(userDir, input.logoId);
      const hydrated = await hydrateLogoPayload(logoMeta);
      if (!hydrated) {
        throw new BadRequestException(
          '指定的企业 Logo 不存在或已失效，请重新上传',
        );
      }
      validatedLogoId = hydrated.logoId;
      const catalog = await readLogoCatalog(userDir);
      if (!catalog[hydrated.logoId] && logoMeta) {
        catalog[hydrated.logoId] = logoMeta;
        await atomicWriteJson(path.join(userDir, 'logos.json'), catalog);
      }
    }

    const now = new Date().toISOString();
    const isDefault = Boolean(input.isDefault);
    const nextRecords = existing.map((item) =>
      isDefault ? { ...item, isDefault: false } : item,
    );

    const created: BrandPresetRecord = {
      id: `preset_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      name,
      theme: input.theme,
      ...(customAccentHex ? { customAccentHex } : {}),
      ...(brandName ? { brandName } : {}),
      ...(validatedLogoId ? { logoId: validatedLogoId } : {}),
      isDefault,
      createdAt: now,
      updatedAt: now,
    };

    nextRecords.push(created);
    await atomicWriteJson(path.join(userDir, 'presets.json'), nextRecords);

    const presets = await hydratePresetRecords(userDir, nextRecords);
    const createdPayload = presets.find((p) => p.id === created.id)!;
    return {
      preset: createdPayload,
      presets,
    };
  }

  /** 更新指定企业品牌预设方案 */
  async updateUserBrandPreset(
    userId: string,
    presetId: string,
    input: BrandPresetWriteInput,
  ): Promise<{ preset: BrandPresetPayload; presets: BrandPresetPayload[] }> {
    const cleanId = (presetId || '').trim();
    if (!BRAND_PRESET_ID_PATTERN.test(cleanId)) {
      throw new NotFoundException('未找到指定的企业品牌方案');
    }

    const { userDir } = getUserBrandDir(userId);
    const existing = await readPresetRecords(userDir);
    const targetIdx = existing.findIndex((item) => item.id === cleanId);
    if (targetIdx < 0) {
      throw new NotFoundException('未找到指定的企业品牌方案');
    }

    const currentRecord = existing[targetIdx];
    const nextRecord: BrandPresetRecord = { ...currentRecord };

    if (input.name !== undefined) {
      const nextName = sanitizeShortText(input.name, 24);
      if (!nextName) {
        throw new BadRequestException('品牌方案名称不能为空');
      }
      nextRecord.name = nextName;
    }

    if (input.theme !== undefined) {
      if (!VALID_THEME_ID_SET.has(input.theme)) {
        throw new BadRequestException('请选择合法的商业演示主题');
      }
      nextRecord.theme = input.theme;
    }

    if (input.customAccentHex !== undefined) {
      if (input.customAccentHex === null || input.customAccentHex === '') {
        delete nextRecord.customAccentHex;
      } else {
        const normalized = normalizeOptionalAccentHex(input.customAccentHex);
        if (!normalized) {
          throw new BadRequestException('自定义品牌主色格式不合法');
        }
        nextRecord.customAccentHex = normalized;
      }
    }

    if (input.brandName !== undefined) {
      const cleaned = sanitizeShortText(input.brandName, 32);
      if (cleaned) {
        nextRecord.brandName = cleaned;
      } else {
        delete nextRecord.brandName;
      }
    }

    const forceEvictLogoIds: string[] = [];
    if (input.logoId !== undefined) {
      const prevLogoId = currentRecord.logoId;
      if (input.logoId === null || input.logoId === '') {
        delete nextRecord.logoId;
        if (prevLogoId) {
          forceEvictLogoIds.push(prevLogoId);
        }
      } else {
        const logoMeta = await findUserLogoMetaById(userDir, input.logoId);
        const hydrated = await hydrateLogoPayload(logoMeta);
        if (!hydrated) {
          throw new BadRequestException(
            '指定的企业 Logo 不存在或已失效，请重新上传',
          );
        }
        nextRecord.logoId = hydrated.logoId;
        const catalog = await readLogoCatalog(userDir);
        if (!catalog[hydrated.logoId] && logoMeta) {
          catalog[hydrated.logoId] = logoMeta;
          await atomicWriteJson(path.join(userDir, 'logos.json'), catalog);
        }
        if (prevLogoId && prevLogoId !== hydrated.logoId) {
          forceEvictLogoIds.push(prevLogoId);
        }
      }
    }

    if (input.isDefault !== undefined) {
      nextRecord.isDefault = Boolean(input.isDefault);
    }

    nextRecord.updatedAt = new Date().toISOString();

    const nextRecords = existing.map((item, idx) => {
      if (idx === targetIdx) return nextRecord;
      if (nextRecord.isDefault) {
        return { ...item, isDefault: false };
      }
      return item;
    });

    await atomicWriteJson(path.join(userDir, 'presets.json'), nextRecords);
    if (forceEvictLogoIds.length > 0) {
      await gcUnreferencedLogos(userDir, forceEvictLogoIds);
    }

    const presets = await hydratePresetRecords(userDir, nextRecords);
    const updatedPayload = presets.find((p) => p.id === nextRecord.id)!;
    return {
      preset: updatedPayload,
      presets,
    };
  }

  /** 删除指定企业品牌预设方案并回收孤儿 Logo 文件 */
  async deleteUserBrandPreset(
    userId: string,
    presetId: string,
  ): Promise<{ deleted: boolean; presets: BrandPresetPayload[] }> {
    const cleanId = (presetId || '').trim();
    if (!BRAND_PRESET_ID_PATTERN.test(cleanId)) {
      throw new NotFoundException('未找到指定的企业品牌方案');
    }

    const { userDir } = getUserBrandDir(userId);
    const existing = await readPresetRecords(userDir);
    const target = existing.find((item) => item.id === cleanId);
    if (!target) {
      throw new NotFoundException('未找到指定的企业品牌方案');
    }

    const nextRecords = existing.filter((item) => item.id !== cleanId);
    await atomicWriteJson(path.join(userDir, 'presets.json'), nextRecords);

    if (target.logoId) {
      await gcUnreferencedLogos(userDir, [target.logoId]);
    }

    const presets = await hydratePresetRecords(userDir, nextRecords);
    return {
      deleted: true,
      presets,
    };
  }

  /** 按用户归属解析有效的 PresentationBrandKit */
  async resolveBrandKitForUser(
    userId: string,
    opts?: { brandLogoId?: string | null; brandName?: string | null },
  ): Promise<PresentationBrandKit | undefined> {
    const brandName = sanitizeShortText(opts?.brandName, 32);

    let logoFields: Partial<PresentationBrandKit> = {};
    if (typeof opts?.brandLogoId === 'string' && opts.brandLogoId.trim()) {
      const { userDir } = getUserBrandDir(userId);
      const matchedMeta = await findUserLogoMetaById(
        userDir,
        opts.brandLogoId.trim(),
      );
      const hydrated = await hydrateLogoPayload(matchedMeta);
      if (hydrated) {
        logoFields = {
          logoId: hydrated.logoId,
          logoAssetPath: hydrated.assetPath,
          logoTone: hydrated.tone,
          logoWidth: hydrated.width,
          logoHeight: hydrated.height,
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
