import type PptxGenJS from 'pptxgenjs';
import type { PresentationSlideSpec } from '../../../../types/presentation.types';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  renderTakeawayBanner,
  type PptxHexTokens,
} from '../pptx-chrome';

/**
 * 渲染双列卡片目录页版式（agenda）
 */
export function renderAgendaLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const items = (spec.bullets || []).slice(0, 6);
  items.forEach((text, itemIdx) => {
    const col = itemIdx % 2;
    const row = Math.floor(itemIdx / 2);
    const x = 0.65 + col * 6.12;
    const y = 1.65 + row * 1.55;
    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y,
      w: 5.9,
      h: 1.32,
      fill: { color: tokens.surface },
      line: { color: tokens.border, pt: 1 },
      rectRadius: 0.08,
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 0.22,
      y: y + 0.36,
      w: 0.62,
      h: 0.6,
      fill: { color: tokens.accentSoft },
      line: { color: tokens.accentSoft, pt: 0 },
      rectRadius: 0.08,
    });
    slide.addText(String(itemIdx + 1).padStart(2, '0'), {
      x: x + 0.22,
      y: y + 0.44,
      w: 0.62,
      h: 0.44,
      align: 'center',
      fontFace: PPTX_FONT_MONO,
      fontSize: 14,
      bold: true,
      color: tokens.accent,
    });
    slide.addText(text, {
      x: x + 1.0,
      y: y + 0.22,
      w: 4.65,
      h: 0.88,
      valign: 'middle',
      fontFace: PPTX_FONT_SANS,
      fontSize: 13.5,
      bold: true,
      color: tokens.ink,
    });
  });
}

/**
 * 渲染带水平连接轨道与圆形里程碑节点的路线图（timeline）
 */
export function renderTimelineLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const steps = (spec.steps || []).slice(0, 5);
  const count = Math.max(1, steps.length);
  const gap = 0.2;
  const cardW = (12.03 - gap * (count - 1)) / count;
  const railY = 1.98;
  const cardY = 2.48;
  const cardH = spec.takeaway ? 3.28 : 4.12;
  const detailH = spec.takeaway ? 1.55 : 2.38;

  if (count > 1) {
    const startX = 0.65 + cardW / 2;
    const endX = 0.65 + (count - 1) * (cardW + gap) + cardW / 2;
    slide.addShape(pptx.ShapeType.line, {
      x: startX,
      y: railY,
      w: endX - startX,
      h: 0,
      line: { color: tokens.accent, pt: 2 },
    });
  }

  steps.forEach((step, sIdx) => {
    const x = 0.65 + sIdx * (cardW + gap);
    const centerX = x + cardW / 2;

    slide.addShape(pptx.ShapeType.ellipse, {
      x: centerX - 0.24,
      y: railY - 0.24,
      w: 0.48,
      h: 0.48,
      fill: { color: tokens.accent },
      line: { color: tokens.surface, pt: 2 },
    });
    slide.addText(String(sIdx + 1).padStart(2, '0'), {
      x: centerX - 0.24,
      y: railY - 0.16,
      w: 0.48,
      h: 0.32,
      align: 'center',
      fontFace: PPTX_FONT_MONO,
      fontSize: 10.5,
      bold: true,
      color: 'FFFFFF',
    });

    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y: cardY,
      w: cardW,
      h: cardH,
      fill: { color: tokens.surface },
      line: { color: tokens.border, pt: 1 },
      rectRadius: 0.08,
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 0.18,
      y: cardY + 0.2,
      w: Math.min(cardW - 0.36, 1.55),
      h: 0.32,
      fill: { color: tokens.accentSoft },
      line: { color: tokens.accentSoft, pt: 0 },
      rectRadius: 0.06,
    });
    slide.addText(step.phase, {
      x: x + 0.18,
      y: cardY + 0.23,
      w: Math.min(cardW - 0.36, 1.55),
      h: 0.26,
      align: 'center',
      fontFace: PPTX_FONT_MONO,
      fontSize: 9.5,
      bold: true,
      color: tokens.accentInk,
    });
    slide.addText(step.title, {
      x: x + 0.18,
      y: cardY + 0.68,
      w: cardW - 0.36,
      h: 0.68,
      valign: 'top',
      fontFace: PPTX_FONT_SANS,
      fontSize: 13,
      bold: true,
      color: tokens.ink,
    });
    slide.addText(step.detail, {
      x: x + 0.18,
      y: cardY + 1.42,
      w: cardW - 0.36,
      h: detailH,
      valign: 'top',
      fontFace: PPTX_FONT_SANS,
      fontSize: 11,
      color: tokens.ink2,
    });
  });

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.75,
      prefix: '核心结论：',
    });
  }
}

/**
 * 渲染战略金句 / 客户原声聚焦版式（quote_spotlight）
 */
export function renderQuoteSpotlightLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const boxH = spec.takeaway ? 4.12 : 4.98;
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.65,
    y: 1.6,
    w: 12.03,
    h: boxH,
    fill: { color: tokens.coverBg },
    line: { color: tokens.coverDecorA, pt: 1 },
    rectRadius: 0.12,
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.65,
    y: 1.6,
    w: 0.14,
    h: boxH,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

  slide.addText('“', {
    x: 1.12,
    y: 1.72,
    w: 1.2,
    h: 1.0,
    fontFace: PPTX_FONT_SANS,
    fontSize: 64,
    bold: true,
    color: tokens.coverAccent,
  });

  slide.addText(spec.subtitle || spec.title, {
    x: 1.35,
    y: 2.55,
    w: 10.65,
    h: 1.75,
    valign: 'top',
    fontFace: PPTX_FONT_SANS,
    fontSize: 22,
    bold: true,
    color: tokens.coverInk,
  });

  slide.addShape(pptx.ShapeType.rect, {
    x: 1.35,
    y: 1.6 + boxH - 1.05,
    w: 1.1,
    h: 0.06,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

  const attribution = spec.quoteAuthor
    ? `—  ${spec.quoteAuthor}`
    : spec.kicker
      ? `—  ${spec.kicker}`
      : '—  核心战略洞察';
  slide.addText(attribution, {
    x: 1.35,
    y: 1.6 + boxH - 0.84,
    w: 10.4,
    h: 0.42,
    fontFace: PPTX_FONT_MONO,
    fontSize: 12,
    bold: true,
    color: tokens.coverAccent,
  });

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.75,
      prefix: '核心结论：',
    });
  }
}

/**
 * 渲染编号条列总结与行动建议版式（summary）
 */
export function renderSummaryLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const bullets = (spec.bullets || []).slice(0, 6);
  const rowH = Math.min(0.72, 4.1 / Math.max(1, bullets.length));
  bullets.forEach((b, bIdx) => {
    const y = 1.62 + bIdx * (rowH + 0.1);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.65,
      y,
      w: 12.03,
      h: rowH,
      fill: { color: tokens.surface },
      line: { color: tokens.border, pt: 1 },
      rectRadius: 0.08,
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.85,
      y: y + (rowH - 0.36) / 2,
      w: 0.48,
      h: 0.36,
      fill: { color: tokens.accentSoft },
      line: { color: tokens.accentSoft, pt: 0 },
      rectRadius: 0.06,
    });
    slide.addText(String(bIdx + 1).padStart(2, '0'), {
      x: 0.85,
      y: y + (rowH - 0.28) / 2,
      w: 0.48,
      h: 0.28,
      align: 'center',
      fontFace: PPTX_FONT_MONO,
      fontSize: 10.5,
      bold: true,
      color: tokens.accentInk,
    });
    slide.addText(b, {
      x: 1.5,
      y: y + 0.06,
      w: 10.95,
      h: rowH - 0.12,
      valign: 'middle',
      fontFace: PPTX_FONT_SANS,
      fontSize: 12.5,
      color: tokens.ink,
    });
  });

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.78,
      prefix: '核心行动建议：',
    });
  }
}
