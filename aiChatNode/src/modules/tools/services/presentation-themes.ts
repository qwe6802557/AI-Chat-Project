import type { PresentationThemeId } from '../types/presentation.types';

export interface PresentationThemePalette {
  id: PresentationThemeId;
  label: string;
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
  chartPalette: [string, string, string, string];
  isDark: boolean;
}

/**
 * 4 套与 DESIGN.md / Stitch 设计系统严格对齐的商业演示主题色板
 */
export const PRESENTATION_THEMES: Record<
  PresentationThemeId,
  PresentationThemePalette
> = {
  editorial_cobalt: {
    id: 'editorial_cobalt',
    label: '建筑画廊蓝',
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
    chartPalette: ['#2563EB', '#0EA5E9', '#10B981', '#64748B'],
    isDark: false,
  },
  obsidian_slate: {
    id: 'obsidian_slate',
    label: '深炭精密商务',
    canvasBg: '#0F172A',
    surfaceBg: '#1E293B',
    surfaceSubtle: '#334155',
    border: '#334155',
    inkPrimary: '#F8FAFC',
    inkSecondary: '#CBD5E1',
    inkMuted: '#94A3B8',
    accent: '#38BDF8',
    accentSoft: '#172554',
    accentInk: '#7DD3FC',
    chartPalette: ['#38BDF8', '#10B981', '#F59E0B', '#94A3B8'],
    isDark: true,
  },
  emerald_finance: {
    id: 'emerald_finance',
    label: '翡翠财务研报',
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
    chartPalette: ['#059669', '#0D9488', '#2563EB', '#64748B'],
    isDark: false,
  },
  warm_sand: {
    id: 'warm_sand',
    label: '暖砂编辑极简',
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
    chartPalette: ['#B45309', '#D97706', '#0D9488', '#78716C'],
    isDark: false,
  },
};

export function resolveThemePalette(
  themeId?: string,
): PresentationThemePalette {
  if (themeId && themeId in PRESENTATION_THEMES) {
    return PRESENTATION_THEMES[themeId as PresentationThemeId];
  }
  return PRESENTATION_THEMES.editorial_cobalt;
}

export function toPptHex(hexWithHash: string): string {
  return hexWithHash.replace(/^#/, '').toUpperCase();
}
