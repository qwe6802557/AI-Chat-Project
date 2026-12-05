import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import sharp from 'sharp';
import { PRESENTATION_THEME_IDS } from '../../dto/retheme-presentation.dto';
import type {
  BrandLogoTone,
  PresentationBrandKit,
  PresentationThemeId,
} from '../../types/presentation.types';

const BRAND_LOGO_RELATIVE_PATTERN =
  /^presentations\/brands\/[a-zA-Z0-9_-]{4,64}\/logo_[a-f0-9]{8,16}\.png$/;
const BRAND_LOGO_ID_PATTERN = /^logo_[a-f0-9]{8,16}$/;
const BRAND_PRESET_ID_PATTERN = /^preset_[a-zA-Z0-9_-]{6,32}$/;
const VALID_THEME_ID_SET = new Set<string>(PRESENTATION_THEME_IDS);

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
/** 单用户最多保存的企业品牌方案数 */
export const MAX_USER_BRAND_PRESETS = 8;
/** 暂存独立 Logo 免清理保护窗口（15 分钟），避免弹窗刚上传尚未保存时被误清 */
const STAGED_LOGO_GRACE_MS = 15 * 60 * 1000;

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

/** 磁盘持久化的单套企业品牌方案记录 */
export interface BrandPresetRecord {
  id: string;
  name: string;
  theme: PresentationThemeId;
  customAccentHex?: string;
  brandName?: string;
  logoId?: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 返回给前端的完整品牌方案对象（内联装配专属 Logo 预览） */
export interface BrandPresetPayload extends BrandPresetRecord {
  logo: BrandLogoPayload | null;
}

export interface BrandPresetsListResult {
  presets: BrandPresetPayload[];
  maxPresets: number;
  currentLogo: BrandLogoPayload | null;
}

export interface BrandPresetWriteInput {
  name?: string;
  theme?: PresentationThemeId;
  customAccentHex?: string | null;
  brandName?: string | null;
  logoId?: string | null;
  isDefault?: boolean;
}

function normalizeOptionalAccentHex(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return undefined;
  return `#${cleaned.toUpperCase()}`;
}

function sanitizeShortText(raw?: string | null, maxLen = 32): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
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
 * PPT 企业品牌资产与多套品牌方案管理服务
 * - 按用户目录隔离落盘，sharp 统一清洗为透明 PNG（≤320×120）并预计算对比度亮度等级
 * - 支持最多 8 套个人企业品牌预设（presets.json）与按引用计数安全回收孤儿 Logo
 */
@Injectable()
export class PresentationBrandService {
  private getUserBrandDir(userId: string): { userSeg: string; userDir: string } {
    const userSeg = sanitizeBrandUserSegment(userId);
    const userDir = path.join(getPresentationBrandsRootDir(), userSeg);
    return { userSeg, userDir };
  }

  private async readJsonFile<T>(filePath: string): Promise<T | null> {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  private async readCurrentLogoMeta(userDir: string): Promise<BrandLogoMetadata | null> {
    const meta = await this.readJsonFile<BrandLogoMetadata>(
      path.join(userDir, 'current.json'),
    );
    if (!meta?.logoId || !meta.assetPath) return null;
    return meta;
  }

  private async readLogoCatalog(
    userDir: string,
  ): Promise<Record<string, BrandLogoMetadata>> {
    const parsed = await this.readJsonFile<Record<string, BrandLogoMetadata>>(
      path.join(userDir, 'logos.json'),
    );
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed;
  }

  private async readPresetRecords(userDir: string): Promise<BrandPresetRecord[]> {
    const parsed = await this.readJsonFile<BrandPresetRecord[]>(
      path.join(userDir, 'presets.json'),
    );
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        VALID_THEME_ID_SET.has(item.theme),
    );
  }

  private async hydrateLogoPayload(
    meta: BrandLogoMetadata | null | undefined,
  ): Promise<BrandLogoPayload | null> {
    if (!meta?.assetPath) return null;
    const absPath = resolveBrandLogoAbsolutePath(meta.assetPath);
    if (!absPath) return null;
    try {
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
   * 按 logoId 在当前用户的 current.json 与 logos.json 索引中解析有效 Logo 元数据
   */
  private async findUserLogoMetaById(
    userDir: string,
    logoId: string,
  ): Promise<BrandLogoMetadata | null> {
    const cleanId = (logoId || '').trim();
    if (!BRAND_LOGO_ID_PATTERN.test(cleanId)) return null;

    const current = await this.readCurrentLogoMeta(userDir);
    if (current && current.logoId === cleanId) {
      return current;
    }

    const catalog = await this.readLogoCatalog(userDir);
    const indexed = catalog[cleanId];
    if (indexed && indexed.logoId === cleanId) {
      return indexed;
    }

    return null;
  }

  /**
   * 基于引用集合安全回收孤儿 Logo 文件（绝不误删 current.json 或任意品牌方案引用的 Logo）
   * - forceEvictIds：用户显式删除/解绑时触发即时回收（若不再被其他引用占用）
   */
  private async gcUnreferencedLogos(
    userDir: string,
    forceEvictIds: string[] = [],
  ): Promise<void> {
    const [current, presets, catalog, dirFiles] = await Promise.all([
      this.readCurrentLogoMeta(userDir),
      this.readPresetRecords(userDir),
      this.readLogoCatalog(userDir),
      fs.readdir(userDir).catch(() => [] as string[]),
    ]);

    const referencedIds = new Set<string>();
    if (current?.logoId) {
      referencedIds.add(current.logoId);
    }
    for (const preset of presets) {
      if (preset.logoId) {
        referencedIds.add(preset.logoId);
      }
    }

    const forceSet = new Set(forceEvictIds.filter(Boolean));
    const now = Date.now();
    let catalogChanged = false;

    for (const fileName of dirFiles) {
      if (!fileName.startsWith('logo_') || !fileName.endsWith('.png')) continue;
      const logoId = fileName.slice(0, -4);
      if (referencedIds.has(logoId)) continue;

      const absPath = path.join(userDir, fileName);
      let shouldDelete = forceSet.has(logoId);
      if (!shouldDelete) {
        try {
          const stat = await fs.stat(absPath);
          if (now - stat.mtimeMs >= STAGED_LOGO_GRACE_MS) {
            shouldDelete = true;
          }
        } catch {
          shouldDelete = false;
        }
      }

      if (shouldDelete) {
        await fs.rm(absPath, { force: true });
        if (catalog[logoId]) {
          delete catalog[logoId];
          catalogChanged = true;
        }
      }
    }

    // 清理 catalog 中已不存在于磁盘的过期条目
    const existingFileSet = new Set(dirFiles);
    for (const [id, meta] of Object.entries(catalog)) {
      const fileName = `${id}.png`;
      if (!existingFileSet.has(fileName) || !meta?.assetPath) {
        delete catalog[id];
        catalogChanged = true;
      }
    }

    if (catalogChanged) {
      await atomicWriteJson(path.join(userDir, 'logos.json'), catalog);
    }
  }

  private sortPresets(presets: BrandPresetRecord[]): BrandPresetRecord[] {
    return [...presets].sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }

  private async hydratePresetRecords(
    userDir: string,
    presets: BrandPresetRecord[],
  ): Promise<BrandPresetPayload[]> {
    const [current, catalog] = await Promise.all([
      this.readCurrentLogoMeta(userDir),
      this.readLogoCatalog(userDir),
    ]);
    const payloadCache = new Map<string, BrandLogoPayload | null>();

    const resolveCachedLogo = async (
      logoId?: string,
    ): Promise<BrandLogoPayload | null> => {
      if (!logoId) return null;
      if (payloadCache.has(logoId)) {
        return payloadCache.get(logoId) ?? null;
      }
      const meta =
        (current && current.logoId === logoId ? current : null) ||
        catalog[logoId] ||
        null;
      const hydrated = await this.hydrateLogoPayload(meta);
      payloadCache.set(logoId, hydrated);
      return hydrated;
    };

    const sorted = this.sortPresets(presets);
    return Promise.all(
      sorted.map(async (preset) => {
        const logo = await resolveCachedLogo(preset.logoId);
        return {
          ...preset,
          logo,
        };
      }),
    );
  }

  /**
   * 上传并清洗当前用户的企业品牌 Logo
   * - setAsCurrent=true（默认）：同步写入 current.json，兼容单 Logo 快捷槽位
   * - setAsCurrent=false（scope=preset）：仅登记至用户 logos.json 索引，不覆盖快捷槽位
   */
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
      throw new BadRequestException('无法解析该图片文件，请上传清晰有效的 Logo 图片');
    }

    const { userSeg, userDir } = this.getUserBrandDir(userId);
    await fs.mkdir(userDir, { recursive: true });

    const hash = createHash('sha256').update(pngBuffer).digest('hex').slice(0, 12);
    const logoId = `logo_${hash}`;
    const fileName = `${logoId}.png`;
    const assetPath = `presentations/brands/${userSeg}/${fileName}`;
    const absPath = path.join(userDir, fileName);

    const setAsCurrent = options?.setAsCurrent !== false;
    const prevCurrent = setAsCurrent ? await this.readCurrentLogoMeta(userDir) : null;

    const meta: BrandLogoMetadata = {
      logoId,
      assetPath,
      tone,
      width,
      height,
      updatedAt: new Date().toISOString(),
    };

    const catalog = await this.readLogoCatalog(userDir);
    if (prevCurrent && !catalog[prevCurrent.logoId]) {
      catalog[prevCurrent.logoId] = prevCurrent;
    }
    catalog[logoId] = meta;

    const writeTasks: Promise<unknown>[] = [
      fs.writeFile(absPath, pngBuffer),
      atomicWriteJson(path.join(userDir, 'logos.json'), catalog),
    ];
    if (setAsCurrent) {
      writeTasks.push(atomicWriteJson(path.join(userDir, 'current.json'), meta));
    }
    await Promise.all(writeTasks);

    // 若替换了快捷槽位旧 Logo，则仅在无任何品牌方案引用该旧 Logo 时安全清理
    const forceEvict =
      setAsCurrent && prevCurrent?.logoId && prevCurrent.logoId !== logoId
        ? [prevCurrent.logoId]
        : [];
    await this.gcUnreferencedLogos(userDir, forceEvict);

    return {
      ...meta,
      previewDataUri: `data:image/png;base64,${pngBuffer.toString('base64')}`,
    };
  }

  /**
   * 读取当前用户快捷槽位的企业品牌 Logo（若无则返回 null）
   */
  async getUserBrandLogo(userId: string): Promise<BrandLogoPayload | null> {
    const { userDir } = this.getUserBrandDir(userId);
    const meta = await this.readCurrentLogoMeta(userDir);
    return this.hydrateLogoPayload(meta);
  }

  /**
   * 清除当前用户快捷槽位的企业品牌 Logo（保留所有已保存的多套品牌方案及其引用 Logo）
   */
  async deleteUserBrandLogo(userId: string): Promise<{ deleted: boolean }> {
    const { userDir } = this.getUserBrandDir(userId);
    const current = await this.readCurrentLogoMeta(userDir);
    if (!current) {
      return { deleted: false };
    }
    await fs.rm(path.join(userDir, 'current.json'), { force: true });
    await this.gcUnreferencedLogos(userDir, [current.logoId]);
    return { deleted: true };
  }

  /**
   * 获取当前用户全部企业品牌方案（含专属 Logo 预览、配额上限与当前快捷 Logo）
   */
  async listUserBrandPresets(userId: string): Promise<BrandPresetsListResult> {
    const { userDir } = this.getUserBrandDir(userId);
    const [records, currentLogo] = await Promise.all([
      this.readPresetRecords(userDir),
      this.getUserBrandLogo(userId),
    ]);
    const presets = await this.hydratePresetRecords(userDir, records);
    return {
      presets,
      maxPresets: MAX_USER_BRAND_PRESETS,
      currentLogo,
    };
  }

  /**
   * 新建一套个人企业品牌预设方案（单用户最多 8 套）
   */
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

    const { userDir } = this.getUserBrandDir(userId);
    await fs.mkdir(userDir, { recursive: true });

    const existing = await this.readPresetRecords(userDir);
    if (existing.length >= MAX_USER_BRAND_PRESETS) {
      throw new BadRequestException(
        `每个账号最多保存 ${MAX_USER_BRAND_PRESETS} 套企业品牌方案，请先删除旧方案后再新建`,
      );
    }

    const customAccentHex = normalizeOptionalAccentHex(input.customAccentHex);
    const brandName = sanitizeShortText(input.brandName, 32) || undefined;

    let validatedLogoId: string | undefined;
    if (typeof input.logoId === 'string' && input.logoId.trim()) {
      const logoMeta = await this.findUserLogoMetaById(userDir, input.logoId);
      const hydrated = await this.hydrateLogoPayload(logoMeta);
      if (!hydrated) {
        throw new BadRequestException('指定的企业 Logo 不存在或已失效，请重新上传');
      }
      validatedLogoId = hydrated.logoId;
      // 确保该 Logo 已登记在 logos.json，防止删除 current.json 后丢元数据
      const catalog = await this.readLogoCatalog(userDir);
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

    const presets = await this.hydratePresetRecords(userDir, nextRecords);
    const createdPayload = presets.find((p) => p.id === created.id)!;
    return {
      preset: createdPayload,
      presets,
    };
  }

  /**
   * 更新指定企业品牌预设方案（支持重命名、切换主题/主色/署名、绑定或解绑 Logo、设为默认）
   */
  async updateUserBrandPreset(
    userId: string,
    presetId: string,
    input: BrandPresetWriteInput,
  ): Promise<{ preset: BrandPresetPayload; presets: BrandPresetPayload[] }> {
    const cleanId = (presetId || '').trim();
    if (!BRAND_PRESET_ID_PATTERN.test(cleanId)) {
      throw new NotFoundException('未找到指定的企业品牌方案');
    }

    const { userDir } = this.getUserBrandDir(userId);
    const existing = await this.readPresetRecords(userDir);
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
        const logoMeta = await this.findUserLogoMetaById(userDir, input.logoId);
        const hydrated = await this.hydrateLogoPayload(logoMeta);
        if (!hydrated) {
          throw new BadRequestException('指定的企业 Logo 不存在或已失效，请重新上传');
        }
        nextRecord.logoId = hydrated.logoId;
        const catalog = await this.readLogoCatalog(userDir);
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
      await this.gcUnreferencedLogos(userDir, forceEvictLogoIds);
    }

    const presets = await this.hydratePresetRecords(userDir, nextRecords);
    const updatedPayload = presets.find((p) => p.id === nextRecord.id)!;
    return {
      preset: updatedPayload,
      presets,
    };
  }

  /**
   * 删除指定企业品牌预设方案，并安全回收不再被引用的孤儿 Logo 文件
   */
  async deleteUserBrandPreset(
    userId: string,
    presetId: string,
  ): Promise<{ deleted: boolean; presets: BrandPresetPayload[] }> {
    const cleanId = (presetId || '').trim();
    if (!BRAND_PRESET_ID_PATTERN.test(cleanId)) {
      throw new NotFoundException('未找到指定的企业品牌方案');
    }

    const { userDir } = this.getUserBrandDir(userId);
    const existing = await this.readPresetRecords(userDir);
    const target = existing.find((item) => item.id === cleanId);
    if (!target) {
      throw new NotFoundException('未找到指定的企业品牌方案');
    }

    const nextRecords = existing.filter((item) => item.id !== cleanId);
    await atomicWriteJson(path.join(userDir, 'presets.json'), nextRecords);

    if (target.logoId) {
      await this.gcUnreferencedLogos(userDir, [target.logoId]);
    }

    const presets = await this.hydratePresetRecords(userDir, nextRecords);
    return {
      deleted: true,
      presets,
    };
  }

  /**
   * 按用户归属解析有效的 PresentationBrandKit（跨快捷槽位、多品牌预设与暂存 Logo 统一解析）
   */
  async resolveBrandKitForUser(
    userId: string,
    opts?: { brandLogoId?: string | null; brandName?: string | null },
  ): Promise<PresentationBrandKit | undefined> {
    const brandName = sanitizeShortText(opts?.brandName, 32);

    let logoFields: Partial<PresentationBrandKit> = {};
    if (typeof opts?.brandLogoId === 'string' && opts.brandLogoId.trim()) {
      const { userDir } = this.getUserBrandDir(userId);
      const matchedMeta = await this.findUserLogoMetaById(
        userDir,
        opts.brandLogoId.trim(),
      );
      const hydrated = await this.hydrateLogoPayload(matchedMeta);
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
