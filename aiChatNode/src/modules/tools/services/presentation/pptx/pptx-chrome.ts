import type PptxGenJS from 'pptxgenjs';
import type {
  PresentationSlideSpec,
  PresentationSpec,
} from '../../../types/presentation.types';
import {
  toPptHex,
  type PresentationThemePalette,
} from '../../presentation-themes';

export const PPTX_FONT_SANS = 'Microsoft YaHei';
export const PPTX_FONT_MONO = 'Consolas';

export interface PptxHexTokens {
  canvas: string;
  surface: string;
  subtle: string;
  border: string;
  ink: string;
  ink2: string;
  muted: string;
  accent: string;
  accentSoft: string;
  accentInk: string;
  coverBg: string;
  coverSurface: string;
  coverInk: string;
  coverInkMuted: string;
  coverAccent: string;
  coverDecorA: string;
  coverDecorB: string;
}

export function buildPptxHexTokens(
  theme: PresentationThemePalette,
): PptxHexTokens {
  return {
    canvas: toPptHex(theme.canvasBg),
    surface: toPptHex(theme.surfaceBg),
    subtle: toPptHex(theme.surfaceSubtle),
    border: toPptHex(theme.border),
    ink: toPptHex(theme.inkPrimary),
    ink2: toPptHex(theme.inkSecondary),
    muted: toPptHex(theme.inkMuted),
    accent: toPptHex(theme.accent),
    accentSoft: toPptHex(theme.accentSoft),
    accentInk: toPptHex(theme.accentInk),
    coverBg: toPptHex(theme.coverBg),
    coverSurface: toPptHex(theme.coverSurface),
    coverInk: toPptHex(theme.coverInk),
    coverInkMuted: toPptHex(theme.coverInkMuted),
    coverAccent: toPptHex(theme.coverAccent),
    coverDecorA: toPptHex(theme.coverDecorA),
    coverDecorB: toPptHex(theme.coverDecorB),
  };
}

/** 将逐页演讲者备注写入 .pptx 原生 Notes 轨道 */
export function attachSpeakerNotes(
  slide: PptxGenJS.Slide,
  speakerNotes?: string,
): void {
  const notes = speakerNotes?.trim();
  if (notes) {
    slide.addNotes(notes);
  }
}

/** 渲染底部结论提示横幅 */
export function renderTakeawayBanner(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  text: string,
  tokens: PptxHexTokens,
  options?: { y?: number; h?: number; prefix?: string },
): void {
  const y = options?.y ?? 5.95;
  const h = options?.h ?? 0.75;
  const display = options?.prefix ? `${options.prefix}${text}` : text;

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.65,
    y,
    w: 12.03,
    h,
    fill: { color: tokens.accentSoft },
    line: { color: tokens.accent, pt: 0.6 },
    rectRadius: 0.06,
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.65,
    y,
    w: 0.08,
    h,
    fill: { color: tokens.accent },
    line: { color: tokens.accent, pt: 0 },
  });
  slide.addText(display, {
    x: 0.9,
    y: y + 0.08,
    w: 11.55,
    h: h - 0.16,
    valign: 'middle',
    fontFace: PPTX_FONT_SANS,
    fontSize: 11.5,
    bold: true,
    color: tokens.ink,
  });
}

function toPptxLogoImageData(dataUri: string): string {
  return dataUri.startsWith('data:') ? dataUri.slice(5) : dataUri;
}

function calcBrandLogoBoxWidth(
  deckSpec: PresentationSpec,
  boxH: number,
  maxW: number,
): number {
  const w = deckSpec.brandKit?.logoWidth || 0;
  const h = deckSpec.brandKit?.logoHeight || 0;
  const ratio = w > 0 && h > 0 ? Math.max(0.55, Math.min(4.0, w / h)) : 2.2;
  return Math.min(maxW, Number((boxH * ratio).toFixed(3)));
}

/** 渲染企业品牌 Lockup（遇深浅对比度冲突时自动叠加胶囊托底） */
export function renderPptxBrandLockup(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  deckSpec: PresentationSpec,
  brandLogoDataUri: string | null | undefined,
  opts: {
    x: number;
    y: number;
    logoH: number;
    maxLogoW: number;
    surfaceIsDark: boolean;
    textColor: string;
    fontSize: number;
    labelText?: string;
    maxTotalW: number;
  },
): void {
  const tone = deckSpec.brandKit?.logoTone || 'balanced';
  let cursorX = opts.x;

  if (brandLogoDataUri) {
    const imgW = calcBrandLogoBoxWidth(deckSpec, opts.logoH, opts.maxLogoW);
    const needsLightPill = opts.surfaceIsDark && tone === 'dark';
    const needsDarkPill = !opts.surfaceIsDark && tone === 'light';
    const padX = needsLightPill || needsDarkPill ? 0.08 : 0;
    const padY = needsLightPill || needsDarkPill ? 0.04 : 0;

    if (needsLightPill || needsDarkPill) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: cursorX,
        y: opts.y - padY,
        w: imgW + padX * 2,
        h: opts.logoH + padY * 2,
        fill: {
          color: needsLightPill ? 'F8FAFC' : '0F172A',
          transparency: 8,
        },
        line: { color: needsLightPill ? 'E2E8F0' : '334155', pt: 0.5 },
        rectRadius: 0.06,
      });
    }

    slide.addImage({
      data: toPptxLogoImageData(brandLogoDataUri),
      x: cursorX + padX,
      y: opts.y,
      w: imgW,
      h: opts.logoH,
      sizing: { type: 'contain', w: imgW, h: opts.logoH },
    });
    cursorX += imgW + padX * 2 + 0.14;
  }

  if (opts.labelText) {
    const remainW = Math.max(0.8, opts.maxTotalW - (cursorX - opts.x));
    slide.addText(opts.labelText, {
      x: cursorX,
      y: opts.y - 0.02,
      w: remainW,
      h: opts.logoH + 0.04,
      valign: 'middle',
      fontFace: PPTX_FONT_MONO,
      fontSize: opts.fontSize,
      bold: true,
      color: opts.textColor,
    });
  }
}

/** 渲染标准内页眉脚装饰框架（标题、副标题、页码胶囊、页脚来源与右下角极简品牌锁区） */
export function addSlideChrome(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  deckSpec: PresentationSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
  index: number,
  total: number,
  brandLogoDataUri?: string | null,
): void {
  const numStr = String(index + 1).padStart(2, '0');
  const totalStr = String(total).padStart(2, '0');

  slide.addShape(pptx.ShapeType.rect, {
    x: 0.65,
    y: 0.38,
    w: 0.08,
    h: spec.subtitle ? 0.82 : 0.6,
    fill: { color: tokens.accent },
    line: { color: tokens.accent, pt: 0 },
  });

  slide.addText((spec.kicker || `SECTION ${numStr}`).toUpperCase(), {
    x: 0.85,
    y: 0.34,
    w: 9.2,
    h: 0.22,
    fontFace: PPTX_FONT_MONO,
    fontSize: 9.5,
    bold: true,
    color: tokens.accent,
  });

  slide.addText(spec.title, {
    x: 0.85,
    y: 0.56,
    w: 10.4,
    h: 0.44,
    fontFace: PPTX_FONT_SANS,
    fontSize: 21,
    bold: true,
    color: tokens.ink,
  });

  if (spec.subtitle) {
    slide.addText(spec.subtitle, {
      x: 0.85,
      y: 0.98,
      w: 10.4,
      h: 0.28,
      fontFace: PPTX_FONT_SANS,
      fontSize: 11.5,
      color: tokens.ink2,
    });
  }

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 11.75,
    y: 0.45,
    w: 0.93,
    h: 0.34,
    fill: { color: tokens.subtle },
    line: { color: tokens.border, pt: 0.75 },
    rectRadius: 0.06,
  });
  slide.addText(`${numStr} / ${totalStr}`, {
    x: 11.75,
    y: 0.48,
    w: 0.93,
    h: 0.28,
    align: 'center',
    fontFace: PPTX_FONT_MONO,
    fontSize: 10,
    color: tokens.muted,
  });

  slide.addShape(pptx.ShapeType.line, {
    x: 0.65,
    y: 1.32,
    w: 12.03,
    h: 0,
    line: { color: tokens.border, pt: 1 },
  });

  slide.addShape(pptx.ShapeType.line, {
    x: 0.65,
    y: 6.95,
    w: 12.03,
    h: 0,
    line: { color: tokens.border, pt: 0.75 },
  });

  slide.addText(spec.sourceNote || deckSpec.title, {
    x: 0.65,
    y: 7.02,
    w: 8.2,
    h: 0.26,
    fontFace: PPTX_FONT_SANS,
    fontSize: 9.5,
    color: tokens.muted,
  });

  const footerBrandLabel = `${deckSpec.brandKit?.brandName || 'ERJ Chat'} · ${theme.label}`;
  if (brandLogoDataUri) {
    const logoH = 0.22;
    const logoW = calcBrandLogoBoxWidth(deckSpec, logoH, 0.88);
    const tone = deckSpec.brandKit?.logoTone || 'balanced';
    const needsLightPill = theme.isDark && tone === 'dark';
    const needsDarkPill = !theme.isDark && tone === 'light';
    const padX = needsLightPill || needsDarkPill ? 0.05 : 0;
    const padY = needsLightPill || needsDarkPill ? 0.025 : 0;
    const labelW = 2.6;
    const logoX = 12.68 - labelW - logoW - padX * 2 - 0.1;

    if (needsLightPill || needsDarkPill) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: logoX,
        y: 7.04 - padY,
        w: logoW + padX * 2,
        h: logoH + padY * 2,
        fill: {
          color: needsLightPill ? 'F8FAFC' : '0F172A',
          transparency: 8,
        },
        line: { color: needsLightPill ? 'E2E8F0' : '334155', pt: 0.5 },
        rectRadius: 0.04,
      });
    }
    slide.addImage({
      data: toPptxLogoImageData(brandLogoDataUri),
      x: logoX + padX,
      y: 7.04,
      w: logoW,
      h: logoH,
      sizing: { type: 'contain', w: logoW, h: logoH },
    });
    slide.addText(footerBrandLabel, {
      x: 12.68 - labelW,
      y: 7.02,
      w: labelW,
      h: 0.26,
      align: 'right',
      fontFace: PPTX_FONT_MONO,
      fontSize: 9.5,
      color: tokens.muted,
    });
  } else {
    slide.addText(footerBrandLabel, {
      x: 9.2,
      y: 7.02,
      w: 3.48,
      h: 0.26,
      align: 'right',
      fontFace: PPTX_FONT_MONO,
      fontSize: 9.5,
      color: tokens.muted,
    });
  }
}
