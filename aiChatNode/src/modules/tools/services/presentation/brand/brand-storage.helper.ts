import { createHash } from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { PRESENTATION_THEME_IDS } from '../../../dto/retheme-presentation.dto';
import type {
  BrandLogoTone,
  PresentationBrandKit,
  PresentationThemeId,
} from '../../../types/presentation.types';

export const BRAND_LOGO_ID_PATTERN = /^logo_[a-f0-9]{8,16}$/;
export const BRAND_PRESET_ID_PATTERN = /^preset_[a-zA-Z0-9_-]{6,32}$/;
export const VALID_THEME_ID_SET = new Set<string>(PRESENTATION_THEME_IDS);
export const MAX_USER_BRAND_PRESETS = 8;

const BRAND_LOGO_RELATIVE_PATTERN =
  /^presentations\/brands\/[a-zA-Z0-9_-]{4,64}\/logo_[a-f0-9]{8,16}\.png$/;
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

export function normalizeOptionalAccentHex(
  raw?: string | null,
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return undefined;
  return `#${cleaned.toUpperCase()}`;
}

export function sanitizeShortText(raw?: string | null, maxLen = 32): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export async function atomicWriteJson(
  filePath: string,
  data: unknown,
): Promise<void> {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

/** 将 userId 规范化为安全隔离目录名，规避路径分隔符与异常字符 */
export function sanitizeBrandUserSegment(userId: string): string {
  const cleaned = (userId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleaned.length >= 4 && cleaned.length <= 64) {
    return cleaned;
  }
  return `u_${createHash('sha256')
    .update(String(userId || 'anon'))
    .digest('hex')
    .slice(0, 16)}`;
}

/** 获取 PPT 企业品牌资产隔离根目录（uploads/presentations/brands） */
export function getPresentationBrandsRootDir(): string {
  const configured = process.env.UPLOAD_DIR?.trim();
  const root = configured ? configured : 'uploads';
  return path.resolve(process.cwd(), root, 'presentations', 'brands');
}

export function getUserBrandDir(userId: string): {
  userSeg: string;
  userDir: string;
} {
  const userSeg = sanitizeBrandUserSegment(userId);
  const userDir = path.join(getPresentationBrandsRootDir(), userSeg);
  return { userSeg, userDir };
}

/** 校验并将品牌 Logo 相对路径解析为绝对磁盘路径（防路径穿越） */
export function resolveBrandLogoAbsolutePath(
  assetPath?: string,
): string | null {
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

/** 同步读取已落盘的品牌 Logo PNG 并编码为离线 Data URI */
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

/** 基于非透明像素加权感知亮度自动判定 Logo 明暗档位 */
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

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function readCurrentLogoMeta(
  userDir: string,
): Promise<BrandLogoMetadata | null> {
  const meta = await readJsonFile<BrandLogoMetadata>(
    path.join(userDir, 'current.json'),
  );
  if (!meta?.logoId || !meta.assetPath) return null;
  return meta;
}

export async function readLogoCatalog(
  userDir: string,
): Promise<Record<string, BrandLogoMetadata>> {
  const parsed = await readJsonFile<Record<string, BrandLogoMetadata>>(
    path.join(userDir, 'logos.json'),
  );
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  return parsed;
}

export async function readPresetRecords(
  userDir: string,
): Promise<BrandPresetRecord[]> {
  const parsed = await readJsonFile<BrandPresetRecord[]>(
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

export async function hydrateLogoPayload(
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

/** 按 logoId 在当前用户的 current.json 与 logos.json 索引中解析有效 Logo 元数据 */
export async function findUserLogoMetaById(
  userDir: string,
  logoId: string,
): Promise<BrandLogoMetadata | null> {
  const cleanId = (logoId || '').trim();
  if (!BRAND_LOGO_ID_PATTERN.test(cleanId)) return null;

  const current = await readCurrentLogoMeta(userDir);
  if (current && current.logoId === cleanId) {
    return current;
  }

  const catalog = await readLogoCatalog(userDir);
  const indexed = catalog[cleanId];
  if (indexed && indexed.logoId === cleanId) {
    return indexed;
  }

  return null;
}

/** 基于引用集合安全回收孤儿 Logo 文件（保护 current.json 与所有品牌方案引用） */
export async function gcUnreferencedLogos(
  userDir: string,
  forceEvictIds: string[] = [],
): Promise<void> {
  const [current, presets, catalog, dirFiles] = await Promise.all([
    readCurrentLogoMeta(userDir),
    readPresetRecords(userDir),
    readLogoCatalog(userDir),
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

export async function hydratePresetRecords(
  userDir: string,
  presets: BrandPresetRecord[],
): Promise<BrandPresetPayload[]> {
  const [current, catalog] = await Promise.all([
    readCurrentLogoMeta(userDir),
    readLogoCatalog(userDir),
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
    const hydrated = await hydrateLogoPayload(meta);
    payloadCache.set(logoId, hydrated);
    return hydrated;
  };

  const sorted = [...presets].sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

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
