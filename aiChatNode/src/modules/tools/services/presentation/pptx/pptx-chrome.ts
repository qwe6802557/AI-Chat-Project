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

/**
 * 将逐页演讲者备注写入 .pptx 原生 Notes 轨道
 */
export function attachSpeakerNotes(
  slide: PptxGenJS.Slide,
  speakerNotes?: string,
): void {
  const notes = speakerNotes?.trim();
  if (notes) {
    slide.addNotes(notes);
  }
}

/**
 * 渲染底部结论提示横幅（通用复用组件）
 */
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

import {
  renderCoverVisualFrame,
  renderSectionBackdropVisual,
} from './pptx-visuals';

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

/**
 * 渲染封面左上角极简品牌 Lockup（Logo + 企业署名，遇深色背景与深色 Logo 冲突时自动加象牙雾白托底）
 */
function renderPptxBrandLockup(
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
        fill: { color: needsLightPill ? 'F8FAFC' : '0F172A', transparency: 8 },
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

/**
 * 渲染高对比深色建筑感封面页（覆盖深浅全部 8 套主题，支持右侧非对称定制配图画框与左上角企业品牌位）
 */
export function renderCoverSlide(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  deckSpec: PresentationSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
  visualPath?: string,
  brandLogoDataUri?: string | null,
): void {
  slide.background = { color: tokens.coverBg };
  const hasVisual = Boolean(visualPath);
  const titleW = hasVisual ? 6.45 : 7.45;
  const subW = hasVisual ? 6.35 : 7.3;
  const dividerW = hasVisual ? 6.25 : 7.2;

  // 封面左上角独立企业品牌锁区（与 y=1.05 装饰条保持充足净空，零重叠）
  if (brandLogoDataUri || deckSpec.brandKit?.brandName) {
    renderPptxBrandLockup(pptx, slide, deckSpec, brandLogoDataUri, {
      x: 0.75,
      y: 0.44,
      logoH: 0.34,
      maxLogoW: 1.5,
      surfaceIsDark: true,
      textColor: tokens.coverInk,
      fontSize: 10.5,
      labelText: deckSpec.brandKit?.brandName || undefined,
      maxTotalW: hasVisual ? 6.2 : 7.2,
    });
  }

  // 左侧顶部细装饰条
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.75,
    y: 1.05,
    w: 0.9,
    h: 0.07,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

  // Kicker 胶囊
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.75,
    y: 1.42,
    w: 3.1,
    h: 0.36,
    fill: { color: tokens.coverSurface },
    line: { color: tokens.coverAccent, pt: 0.75 },
    rectRadius: 0.06,
  });
  slide.addText((spec.kicker || 'DATA INTELLIGENCE REPORT').toUpperCase(), {
    x: 0.88,
    y: 1.46,
    w: 2.86,
    h: 0.28,
    fontFace: PPTX_FONT_MONO,
    fontSize: 9.5,
    bold: true,
    color: tokens.coverAccent,
  });

  // 主标题
  slide.addText(spec.title, {
    x: 0.75,
    y: 2.02,
    w: titleW,
    h: 1.9,
    valign: 'top',
    fontFace: PPTX_FONT_SANS,
    fontSize: hasVisual ? 31 : 33,
    bold: true,
    color: tokens.coverInk,
  });

  // 副标题
  if (spec.subtitle) {
    slide.addText(spec.subtitle, {
      x: 0.75,
      y: 4.02,
      w: subW,
      h: 1.05,
      valign: 'top',
      fontFace: PPTX_FONT_SANS,
      fontSize: 15,
      color: tokens.coverInkMuted,
    });
  }

  // 底部元数据分隔线与署名
  slide.addShape(pptx.ShapeType.line, {
    x: 0.75,
    y: 5.75,
    w: dividerW,
    h: 0,
    line: { color: tokens.coverSurface, pt: 1.2 },
  });
  slide.addText(
    `${deckSpec.author || 'ERJ Chat 智能体'}   ·   ${deckSpec.dateLabel}   ·   ${deckSpec.slides.length} 页演示文稿`,
    {
      x: 0.75,
      y: 5.95,
      w: subW,
      h: 0.36,
      fontFace: PPTX_FONT_MONO,
      fontSize: 11,
      color: tokens.coverInkMuted,
    },
  );

  // 若存在定制配图则渲染右侧 45% 精装视觉画框，否则回退建筑几何色块
  if (visualPath) {
    renderCoverVisualFrame(pptx, slide, visualPath, theme, tokens, deckSpec);
    return;
  }

  // 右侧多层建筑几何色块与主题徽标
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 8.85,
    y: 0.78,
    w: 3.72,
    h: 1.5,
    fill: { color: tokens.coverDecorA },
    line: { color: tokens.coverAccent, pt: 0.75 },
    rectRadius: 0.12,
  });
  slide.addText(theme.label, {
    x: 9.15,
    y: 1.15,
    w: 3.12,
    h: 0.36,
    fontFace: PPTX_FONT_SANS,
    fontSize: 13.5,
    bold: true,
    color: tokens.coverInk,
  });
  slide.addText(
    `${String(deckSpec.slides.length).padStart(2, '0')} SLIDES DECK`,
    {
      x: 9.15,
      y: 1.56,
      w: 3.12,
      h: 0.28,
      fontFace: PPTX_FONT_MONO,
      fontSize: 10,
      color: tokens.coverAccent,
    },
  );

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 8.85,
    y: 2.5,
    w: 3.72,
    h: 2.75,
    fill: { color: tokens.coverDecorB },
    line: { color: tokens.coverDecorB, pt: 0 },
    rectRadius: 0.12,
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 9.25,
    y: 2.95,
    w: 2.92,
    h: 1.85,
    fill: { color: tokens.coverSurface },
    line: { color: tokens.coverAccent, pt: 0.6 },
    rectRadius: 0.1,
  });
  slide.addText('01', {
    x: 9.45,
    y: 3.2,
    w: 2.5,
    h: 0.9,
    fontFace: PPTX_FONT_MONO,
    fontSize: 38,
    bold: true,
    color: tokens.coverAccent,
  });
  slide.addText('EXECUTIVE PRESENTATION', {
    x: 9.45,
    y: 4.18,
    w: 2.5,
    h: 0.3,
    fontFace: PPTX_FONT_MONO,
    fontSize: 9,
    color: tokens.coverInkMuted,
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 8.85,
    y: 5.46,
    w: 3.72,
    h: 1.24,
    fill: { color: tokens.coverSurface },
    line: { color: tokens.coverDecorA, pt: 1 },
    rectRadius: 0.12,
  });
  slide.addText(deckSpec.dateLabel || '', {
    x: 9.15,
    y: 5.88,
    w: 3.12,
    h: 0.38,
    fontFace: PPTX_FONT_MONO,
    fontSize: 12,
    color: tokens.coverInkMuted,
  });
}

/**
 * 渲染全幅深色章节过渡页（section_divider，画报模式下支持 16:9 氛围底图 + 深色蒙版）
 */
export function renderSectionDividerSlide(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  deckSpec: PresentationSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
  index: number,
  total: number,
  visualPath?: string,
  brandLogoDataUri?: string | null,
): void {
  slide.background = { color: tokens.coverBg };
  if (visualPath) {
    renderSectionBackdropVisual(pptx, slide, visualPath, tokens);
  }
  const numStr = String(index + 1).padStart(2, '0');
  const totalStr = String(total).padStart(2, '0');

  // 右侧垂直建筑装饰条
  slide.addShape(pptx.ShapeType.rect, {
    x: 11.4,
    y: 0,
    w: 1.93,
    h: 7.5,
    fill: { color: tokens.coverSurface },
    line: { color: tokens.coverSurface, pt: 0 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 11.24,
    y: 0,
    w: 0.16,
    h: 7.5,
    fill: { color: tokens.coverDecorB },
    line: { color: tokens.coverDecorB, pt: 0 },
  });

  // 超大章节序号水印
  slide.addText(numStr, {
    x: 0.85,
    y: 1.15,
    w: 3.6,
    h: 1.35,
    fontFace: PPTX_FONT_MONO,
    fontSize: 72,
    bold: true,
    color: tokens.coverDecorA,
  });

  // 强调横条
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.85,
    y: 2.68,
    w: 1.35,
    h: 0.08,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

  // 章节 Kicker
  slide.addText((spec.kicker || `PART ${numStr}`).toUpperCase(), {
    x: 0.85,
    y: 2.95,
    w: 9.2,
    h: 0.34,
    fontFace: PPTX_FONT_MONO,
    fontSize: 11.5,
    bold: true,
    color: tokens.coverAccent,
  });

  // 章节主标题
  slide.addText(spec.title, {
    x: 0.85,
    y: 3.38,
    w: 9.6,
    h: 1.5,
    valign: 'top',
    fontFace: PPTX_FONT_SANS,
    fontSize: 34,
    bold: true,
    color: tokens.coverInk,
  });

  if (spec.subtitle) {
    slide.addText(spec.subtitle, {
      x: 0.85,
      y: 4.95,
      w: 9.4,
      h: 0.9,
      valign: 'top',
      fontFace: PPTX_FONT_SANS,
      fontSize: 15,
      color: tokens.coverInkMuted,
    });
  }

  // 右侧页码竖向标识与底部页脚
  slide.addText(`${numStr} / ${totalStr}`, {
    x: 11.55,
    y: 6.72,
    w: 1.5,
    h: 0.35,
    align: 'center',
    fontFace: PPTX_FONT_MONO,
    fontSize: 11,
    bold: true,
    color: tokens.coverAccent,
  });
  const sectionFooterLabel = deckSpec.brandKit?.brandName
    ? `${deckSpec.brandKit.brandName}   ·   ${deckSpec.title}`
    : `${deckSpec.title}   ·   ${theme.label}`;
  if (brandLogoDataUri) {
    renderPptxBrandLockup(pptx, slide, deckSpec, brandLogoDataUri, {
      x: 0.85,
      y: 6.76,
      logoH: 0.26,
      maxLogoW: 1.05,
      surfaceIsDark: true,
      textColor: tokens.coverInkMuted,
      fontSize: 10,
      labelText: sectionFooterLabel,
      maxTotalW: 9.4,
    });
  } else {
    slide.addText(sectionFooterLabel, {
      x: 0.85,
      y: 6.78,
      w: 9.4,
      h: 0.3,
      fontFace: PPTX_FONT_MONO,
      fontSize: 10,
      color: tokens.coverInkMuted,
    });
  }
}

/**
 * 渲染标准内页眉脚装饰框架（标题、副标题、页码胶囊、页脚来源与右下角极简品牌锁区）
 */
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

  // 左侧标题色条点缀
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
        fill: { color: needsLightPill ? 'F8FAFC' : '0F172A', transparency: 8 },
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
