import type { PresentationThemeId } from '../types/presentation.types';

export interface PresentationThemePalette {
  id: PresentationThemeId;
  label: string;
  description: string;
  canvasBg: string;
  surfaceBg: string;
  surfaceSubtle: string;
  border: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  accent: string;
  accentSoft: string;
  accentInk: string;
  /** 深浅撞色封面与章节过渡页专用画布令牌 */
  coverBg: string;
  coverSurface: string;
  coverInk: string;
  coverInkMuted: string;
  coverAccent: string;
  coverDecorA: string;
  coverDecorB: string;
  chartPalette: [string, string, string, string];
  isDark: boolean;
  customAccentHex?: string;
}

const HEX_COLOR_RE = /^#?([0-9a-fA-F]{6})$/;

/**
 * 校验并标准化十六进制颜色为 #RRGGBB；不合法返回 undefined
 */
export function normalizeHexColor(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const match = raw.trim().match(HEX_COLOR_RE);
  if (!match) return undefined;
  const normalized = `#${match[1]!.toUpperCase()}`;
  // 遵循 DESIGN.md 禁止纯黑
  return normalized === '#000000' ? '#0F172A' : normalized;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function hexToHsl(hex: string): [number, number, number] {
  const [rRaw, gRaw, bRaw] = hexToRgb(hex);
  const r = rRaw / 255;
  const g = gRaw / 255;
  const b = bRaw / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [Math.round(h * 60) % 360, Math.round(s * 100), Math.round(l * 100)];
}

function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, s)) / 100;
  const ll = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/**
 * 计算两色间的 WCAG 相对亮度对比度（范围 1 ~ 21）
 */
export function computeContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * 迭代校正前景色明度，使其在目标背景上满足 WCAG AA 对比度（默认 >= 4.5）
 */
function ensureContrastColor(
  fgHex: string,
  bgHex: string,
  minRatio = 4.5,
): string {
  if (computeContrastRatio(fgHex, bgHex) >= minRatio) {
    return fgHex;
  }
  const [h, s, initialL] = hexToHsl(fgHex);
  const bgLum = relativeLuminance(bgHex);
  const step = bgLum > 0.45 ? -4 : 4;
  let l = initialL;
  for (let i = 0; i < 20; i++) {
    l = Math.max(8, Math.min(92, l + step));
    const candidate = hslToHex(h, Math.min(s, 85), l);
    if (computeContrastRatio(candidate, bgHex) >= minRatio) {
      return candidate;
    }
  }
  return bgLum > 0.45 ? '#0F172A' : '#F8FAFC';
}

/**
 * 8 套与 DESIGN.md / stitch-design-taste 严格对齐的高质感商业演示主题色板
 * - 浅色正文主题配深色撞色封面与章节页，制造强烈“发布会级”视觉节奏
 * - 深色主题采用精致炭黑/深海蓝层次，禁用纯黑 #000000 与廉价 AI 紫
 */
export const PRESENTATION_THEMES: Record<
  PresentationThemeId,
  PresentationThemePalette
> = {
  editorial_cobalt: {
    id: 'editorial_cobalt',
    label: '建筑画廊蓝',
    description: '深海钴蓝撞色封面搭配清爽白底数据页，通用商业复盘首选',
    canvasBg: '#F8FAFC',
    surfaceBg: '#FFFFFF',
    surfaceSubtle: '#F1F5F9',
    border: '#E2E8F0',
    inkPrimary: '#0F172A',
    inkSecondary: '#475569',
    inkMuted: '#64748B',
    accent: '#2563EB',
    accentSoft: '#EFF6FF',
    accentInk: '#1D4ED8',
    coverBg: '#0F1D3A',
    coverSurface: '#172A4F',
    coverInk: '#F8FAFC',
    coverInkMuted: '#94A3B8',
    coverAccent: '#60A5FA',
    coverDecorA: '#1E3A8A',
    coverDecorB: '#2563EB',
    chartPalette: ['#2563EB', '#0EA5E9', '#10B981', '#64748B'],
    isDark: false,
  },
  obsidian_slate: {
    id: 'obsidian_slate',
    label: '深炭精密商务',
    description: '全片深炭岩灰配天青亮蓝，适合高管战略与架构技术汇报',
    canvasBg: '#0F172A',
    surfaceBg: '#1E293B',
    surfaceSubtle: '#283548',
    border: '#334155',
    inkPrimary: '#F8FAFC',
    inkSecondary: '#CBD5E1',
    inkMuted: '#94A3B8',
    accent: '#38BDF8',
    accentSoft: '#172554',
    accentInk: '#7DD3FC',
    coverBg: '#0B1220',
    coverSurface: '#162033',
    coverInk: '#F8FAFC',
    coverInkMuted: '#94A3B8',
    coverAccent: '#38BDF8',
    coverDecorA: '#1E3A5F',
    coverDecorB: '#0284C7',
    chartPalette: ['#38BDF8', '#10B981', '#F59E0B', '#94A3B8'],
    isDark: true,
  },
  emerald_finance: {
    id: 'emerald_finance',
    label: '翡翠财务研报',
    description: '深森祖母绿封面配纯净浅玉财务页，专精经营利润与预算复盘',
    canvasBg: '#F8FAF9',
    surfaceBg: '#FFFFFF',
    surfaceSubtle: '#ECFDF5',
    border: '#D1FAE5',
    inkPrimary: '#0F172A',
    inkSecondary: '#475569',
    inkMuted: '#64748B',
    accent: '#059669',
    accentSoft: '#ECFDF5',
    accentInk: '#047857',
    coverBg: '#062C22',
    coverSurface: '#0D3F31',
    coverInk: '#F0FDF4',
    coverInkMuted: '#A7F3D0',
    coverAccent: '#34D399',
    coverDecorA: '#065F46',
    coverDecorB: '#10B981',
    chartPalette: ['#059669', '#0D9488', '#2563EB', '#64748B'],
    isDark: false,
  },
  warm_sand: {
    id: 'warm_sand',
    label: '暖砂编辑极简',
    description: '深胡桃棕封面配米白纸感内页，杂志级轻奢品牌与年度复盘',
    canvasBg: '#FAF8F5',
    surfaceBg: '#FFFFFF',
    surfaceSubtle: '#F5F0E8',
    border: '#E7E0D6',
    inkPrimary: '#1C1917',
    inkSecondary: '#57534E',
    inkMuted: '#78716C',
    accent: '#B45309',
    accentSoft: '#FEF3C7',
    accentInk: '#92400E',
    coverBg: '#231C18',
    coverSurface: '#342A23',
    coverInk: '#FAF8F5',
    coverInkMuted: '#D6CCC2',
    coverAccent: '#F59E0B',
    coverDecorA: '#78350F',
    coverDecorB: '#D97706',
    chartPalette: ['#B45309', '#D97706', '#0D9488', '#78716C'],
    isDark: false,
  },
  obsidian_gold: {
    id: 'obsidian_gold',
    label: '鎏金黑炭年报',
    description: '黑金奢华深炭底配香槟鎏金点缀，适合董事会年终盛典与投融路演',
    canvasBg: '#121318',
    surfaceBg: '#1C1E26',
    surfaceSubtle: '#262934',
    border: '#343846',
    inkPrimary: '#FAF8F5',
    inkSecondary: '#D4CFC7',
    inkMuted: '#9A958C',
    accent: '#E2B45C',
    accentSoft: '#2E2616',
    accentInk: '#F3D28B',
    coverBg: '#0E1015',
    coverSurface: '#1A1C24',
    coverInk: '#FAF8F5',
    coverInkMuted: '#C7BFB1',
    coverAccent: '#E2B45C',
    coverDecorA: '#5C451C',
    coverDecorB: '#C89B3C',
    chartPalette: ['#E2B45C', '#38BDF8', '#34D399', '#94A3B8'],
    isDark: true,
  },
  midnight_ocean: {
    id: 'midnight_ocean',
    label: '午夜深海科技',
    description: '极夜藏青底配青碧霓虹光带，聚焦 AI 产品发布会与数字化转型',
    canvasBg: '#0B1628',
    surfaceBg: '#12223C',
    surfaceSubtle: '#1A3052',
    border: '#243E66',
    inkPrimary: '#F1F5F9',
    inkSecondary: '#C6D4E8',
    inkMuted: '#8CA3C4',
    accent: '#2DD4BF',
    accentSoft: '#113344',
    accentInk: '#5EEAD4',
    coverBg: '#071020',
    coverSurface: '#10203B',
    coverInk: '#F8FAFC',
    coverInkMuted: '#93B4D9',
    coverAccent: '#2DD4BF',
    coverDecorA: '#0E4A5C',
    coverDecorB: '#0EA5E9',
    chartPalette: ['#2DD4BF', '#38BDF8', '#F59E0B', '#94A3B8'],
    isDark: true,
  },
  crimson_research: {
    id: 'crimson_research',
    label: '绯红投研研报',
    description: '深酒红权威封面搭配投行级高对比白底页，凸显增长警示与洞察',
    canvasBg: '#FAFAFA',
    surfaceBg: '#FFFFFF',
    surfaceSubtle: '#FEF2F2',
    border: '#E5E7EB',
    inkPrimary: '#111827',
    inkSecondary: '#4B5563',
    inkMuted: '#6B7280',
    accent: '#BE123C',
    accentSoft: '#FFF1F2',
    accentInk: '#9F1239',
    coverBg: '#2B0A14',
    coverSurface: '#451221',
    coverInk: '#FFF1F2',
    coverInkMuted: '#FDA4AF',
    coverAccent: '#FB7185',
    coverDecorA: '#881337',
    coverDecorB: '#E11D48',
    chartPalette: ['#BE123C', '#1E3A8A', '#0D9488', '#6B7280'],
    isDark: false,
  },
  terracotta_atelier: {
    id: 'terracotta_atelier',
    label: '暖陶艺术建筑',
    description: '深黛岩灰封面搭配陶土赤陶点缀，适合品牌策划与消费市场洞察',
    canvasBg: '#FBF9F6',
    surfaceBg: '#FFFFFF',
    surfaceSubtle: '#F7EFE8',
    border: '#E8DDD2',
    inkPrimary: '#1F1B18',
    inkSecondary: '#574E47',
    inkMuted: '#7C7168',
    accent: '#C2410C',
    accentSoft: '#FFF7ED',
    accentInk: '#9A3412',
    coverBg: '#1F1A17',
    coverSurface: '#322924',
    coverInk: '#FBF9F6',
    coverInkMuted: '#D6C8BC',
    coverAccent: '#FB923C',
    coverDecorA: '#7C2D12',
    coverDecorB: '#EA580C',
    chartPalette: ['#C2410C', '#0F766E', '#D97706', '#78716C'],
    isDark: false,
  },
};

/**
 * 基于用户指定品牌主色（#RRGGBB）动态派生整套和谐主题色板并做 WCAG AA 对比度校验
 */
export function resolveThemePalette(
  themeId?: string,
  customAccentHex?: string | null,
): PresentationThemePalette {
  const base =
    themeId && themeId in PRESENTATION_THEMES
      ? PRESENTATION_THEMES[themeId as PresentationThemeId]
      : PRESENTATION_THEMES.editorial_cobalt;

  const customHex = normalizeHexColor(customAccentHex);
  if (!customHex) {
    return base;
  }

  const [h, s] = hexToHsl(customHex);
  const safeSat = Math.max(36, Math.min(82, s || 60));
  const accent = ensureContrastColor(customHex, base.surfaceBg, 3.2);
  const accentInk = ensureContrastColor(
    base.isDark ? hslToHex(h, safeSat, 76) : hslToHex(h, safeSat, 36),
    base.isDark ? base.surfaceSubtle : base.surfaceBg,
    4.5,
  );
  const accentSoft = base.isDark
    ? hslToHex(h, Math.min(48, safeSat), 18)
    : hslToHex(h, Math.min(75, safeSat), 95);
  const coverBg = hslToHex(h, Math.min(46, Math.max(22, safeSat * 0.55)), 11);
  const coverSurface = hslToHex(h, Math.min(44, Math.max(20, safeSat * 0.5)), 18);
  const coverAccent = ensureContrastColor(
    hslToHex(h, Math.min(88, safeSat + 10), 66),
    coverBg,
    4.5,
  );
  const coverDecorA = hslToHex(h, Math.min(62, safeSat), 26);
  const coverDecorB = hslToHex((h + 18) % 360, Math.min(72, safeSat), 46);
  const secondaryChart = hslToHex(
    (h + 38) % 360,
    Math.min(70, safeSat),
    base.isDark ? 60 : 44,
  );
  const tertiaryChart = hslToHex(
    (h + 150) % 360,
    Math.min(58, safeSat),
    base.isDark ? 58 : 40,
  );

  return {
    ...base,
    accent,
    accentSoft,
    accentInk,
    coverBg,
    coverSurface,
    coverAccent,
    coverDecorA,
    coverDecorB,
    chartPalette: [accent, secondaryChart, tertiaryChart, base.inkMuted],
    customAccentHex: customHex,
  };
}

export function toPptHex(hexWithHash: string): string {
  return hexWithHash.replace(/^#/, '').toUpperCase();
}

/**
 * 为任意背景色自动选择更高 WCAG 对比度的正向前景与次级前景色（解决深色主题亮强调底白字对比度不足问题）
 */
export function resolveInkOnColor(bgHex: string): { text: string; muted: string } {
  const lightRatio = computeContrastRatio('#FFFFFF', bgHex);
  const darkRatio = computeContrastRatio('#0F172A', bgHex);
  if (lightRatio >= darkRatio) {
    return {
      text: ensureContrastColor('#FFFFFF', bgHex, 4.5),
      muted: ensureContrastColor('#E2E8F0', bgHex, 4.5),
    };
  }
  return {
    text: ensureContrastColor('#0F172A', bgHex, 4.5),
    muted: ensureContrastColor('#334155', bgHex, 4.5),
  };
}

/** 信息图单主色阶梯配色单元（遵循 stitch-design-taste 单主色克制与 WCAG AA 对比度约束） */
export interface TonalStepSwatch {
  bg: string;
  border: string;
  text: string;
  muted: string;
  badgeBg: string;
  badgeText: string;
}

function mixHexColors(hexA: string, hexB: string, weightA: number): string {
  const w = Math.max(0, Math.min(1, weightA));
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  return rgbToHex(
    r1 * w + r2 * (1 - w),
    g1 * w + g2 * (1 - w),
    b1 * w + b2 * (1 - w),
  );
}

/**
 * 基于当前主题单一主强调色派生 N 级建筑画廊明度阶梯
 * - 浅色主题：首档采用深校准主色锚点，其余阶梯以极克制的柔雾混色递减，杜绝廉价多色 SmartArt
 * - 深色主题：以深岩表层叠主色微光与渐弱边框层次呈现，全部文本强制通过 WCAG AA (>=4.5) 校验
 */
export function buildTonalAccentSteps(
  theme: PresentationThemePalette,
  count: number,
): TonalStepSwatch[] {
  const safeCount = Math.max(1, Math.min(6, Math.round(count)));
  const swatches: TonalStepSwatch[] = [];

  for (let i = 0; i < safeCount; i++) {
    const ratio = safeCount === 1 ? 0 : i / (safeCount - 1);
    let bg: string;
    let border: string;
    let preferredText: string;
    let preferredMuted: string;
    let badgeBg: string;
    let badgeText: string;

    if (!theme.isDark) {
      if (i === 0) {
        bg = ensureContrastColor(theme.accent, '#FFFFFF', 4.6);
        border = bg;
        preferredText = '#FFFFFF';
        preferredMuted = '#E2E8F0';
        badgeBg = mixHexColors('#0F172A', bg, 0.2);
        badgeText = '#FFFFFF';
      } else {
        const tintWeight = 0.22 - ratio * 0.16;
        const borderWeight = 0.48 - ratio * 0.28;
        bg = mixHexColors(theme.accent, theme.surfaceBg, tintWeight);
        border = mixHexColors(theme.accent, theme.border, borderWeight);
        preferredText = theme.inkPrimary;
        preferredMuted = theme.inkSecondary;
        badgeBg = theme.surfaceBg;
        badgeText = theme.accentInk;
      }
    } else {
      const tintWeight = 0.34 - ratio * 0.24;
      const borderWeight = 0.72 - ratio * 0.48;
      bg = mixHexColors(theme.accent, theme.surfaceBg, tintWeight);
      border = mixHexColors(theme.accent, theme.border, borderWeight);
      preferredText = theme.inkPrimary;
      preferredMuted = theme.inkSecondary;
      badgeBg = mixHexColors(theme.accent, theme.canvasBg, 0.22);
      badgeText = theme.accentInk;
    }

    const text = ensureContrastColor(preferredText, bg, 4.5);
    const muted = ensureContrastColor(preferredMuted, bg, 4.5);
    const candidateBadgeText = ensureContrastColor(badgeText, badgeBg, 4.5);
    const safeBadgeText =
      computeContrastRatio(candidateBadgeText, badgeBg) >= 4.5
        ? candidateBadgeText
        : resolveInkOnColor(badgeBg).text;

    swatches.push({
      bg,
      border,
      text,
      muted,
      badgeBg,
      badgeText: safeBadgeText,
    });
  }

  return swatches;
}
