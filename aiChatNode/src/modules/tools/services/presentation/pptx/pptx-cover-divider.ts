import type PptxGenJS from 'pptxgenjs';
import type {
  PresentationSlideSpec,
  PresentationSpec,
} from '../../../types/presentation.types';
import type { PresentationThemePalette } from '../../presentation-themes';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  renderPptxBrandLockup,
  type PptxHexTokens,
} from './pptx-chrome';
import {
  renderCoverVisualFrame,
  renderSectionBackdropVisual,
} from './pptx-visuals';

/** 渲染高对比深色建筑感封面页（支持右侧定制配图画框与左上角企业品牌锁区） */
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

  slide.addShape(pptx.ShapeType.rect, {
    x: 0.75,
    y: 1.05,
    w: 0.9,
    h: 0.07,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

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

  if (visualPath) {
    renderCoverVisualFrame(pptx, slide, visualPath, theme, tokens, deckSpec);
    return;
  }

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

/** 渲染全幅深色章节过渡页（section_divider，画报模式支持 16:9 氛围底图） */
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

  slide.addShape(pptx.ShapeType.rect, {
    x: 0.85,
    y: 2.68,
    w: 1.35,
    h: 0.08,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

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
