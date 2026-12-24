import type PptxGenJS from 'pptxgenjs';
import type {
  PresentationSlideSpec,
  SlideBentoItem,
} from '../../../../types/presentation.types';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  renderTakeawayBanner,
  type PptxHexTokens,
} from '../pptx-chrome';

/**
 * 渲染非对称 Bento 视觉网格版式（bento_grid：1 大主卡 + 2~4 辅卡）
 */
export function renderBentoGridLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const rawItems = (spec.bentoItems || []).slice(0, 5);
  if (rawItems.length === 0) return;

  const highlightIdx = Math.max(
    0,
    rawItems.findIndex((it) => it.highlight),
  );
  const spotlight: SlideBentoItem = rawItems[highlightIdx];
  const rest = rawItems.filter((_, idx) => idx !== highlightIdx);
  const mainH = spec.takeaway ? 4.18 : 5.05;
  const spotW = rest.length > 0 ? 4.8 : 12.03;

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.65,
    y: 1.58,
    w: spotW,
    h: mainH,
    fill: { color: tokens.coverBg },
    line: { color: tokens.coverDecorA, pt: 1 },
    rectRadius: 0.1,
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.65,
    y: 1.58,
    w: spotW,
    h: 0.08,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

  let spotY = 1.9;
  if (spotlight.tag) {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.95,
      y: spotY,
      w: Math.min(2.4, spotW - 0.6),
      h: 0.32,
      fill: { color: tokens.coverSurface },
      line: { color: tokens.coverAccent, pt: 0.5 },
      rectRadius: 0.12,
    });
    slide.addText(spotlight.tag, {
      x: 1.05,
      y: spotY + 0.03,
      w: Math.min(2.2, spotW - 0.8),
      h: 0.26,
      fontFace: PPTX_FONT_MONO,
      fontSize: 9.5,
      bold: true,
      color: tokens.coverAccent,
    });
    spotY += 0.48;
  }
  if (spotlight.metric) {
    slide.addText(spotlight.metric, {
      x: 0.95,
      y: spotY,
      w: spotW - 0.6,
      h: 0.86,
      fontFace: PPTX_FONT_MONO,
      fontSize: 32,
      bold: true,
      color: tokens.coverAccent,
    });
    spotY += 0.94;
  }
  slide.addText(spotlight.title, {
    x: 0.95,
    y: spotY,
    w: spotW - 0.6,
    h: 0.54,
    fontFace: PPTX_FONT_SANS,
    fontSize: 16,
    bold: true,
    color: tokens.coverInk,
  });
  slide.addText(spotlight.detail, {
    x: 0.95,
    y: spotY + 0.58,
    w: spotW - 0.6,
    h: Math.max(0.7, 1.58 + mainH - spotY - 0.78),
    valign: 'top',
    fontFace: PPTX_FONT_SANS,
    fontSize: 11.5,
    color: tokens.coverInkMuted,
  });

  if (rest.length > 0) {
    const rightX = 5.68;
    const rightW = 7.0;
    const gap = 0.2;

    const drawSecondaryCard = (
      item: SlideBentoItem,
      x: number,
      y: number,
      w: number,
      h: number,
    ) => {
      slide.addShape(pptx.ShapeType.roundRect, {
        x,
        y,
        w,
        h,
        fill: { color: tokens.surface },
        line: { color: tokens.border, pt: 1 },
        rectRadius: 0.08,
      });
      let cy = y + 0.2;
      if (item.tag) {
        slide.addText(item.tag.toUpperCase(), {
          x: x + 0.22,
          y: cy,
          w: w - 0.44,
          h: 0.22,
          fontFace: PPTX_FONT_MONO,
          fontSize: 8.5,
          bold: true,
          color: tokens.accent,
        });
        cy += 0.24;
      }
      if (item.metric) {
        slide.addText(item.metric, {
          x: x + 0.22,
          y: cy,
          w: w - 0.44,
          h: 0.48,
          fontFace: PPTX_FONT_MONO,
          fontSize: 20,
          bold: true,
          color: tokens.ink,
        });
        cy += 0.5;
      }
      slide.addText(item.title, {
        x: x + 0.22,
        y: cy,
        w: w - 0.44,
        h: 0.34,
        fontFace: PPTX_FONT_SANS,
        fontSize: 13,
        bold: true,
        color: tokens.ink,
      });
      slide.addText(item.detail, {
        x: x + 0.22,
        y: cy + 0.38,
        w: w - 0.44,
        h: Math.max(0.45, y + h - cy - 0.52),
        valign: 'top',
        fontFace: PPTX_FONT_SANS,
        fontSize: 10.5,
        color: tokens.ink2,
      });
    };

    if (rest.length <= 2) {
      const cardH = (mainH - gap * (rest.length - 1)) / rest.length;
      rest.forEach((item, idx) => {
        drawSecondaryCard(
          item,
          rightX,
          1.58 + idx * (cardH + gap),
          rightW,
          cardH,
        );
      });
    } else if (rest.length === 3) {
      const rowH = (mainH - gap) / 2;
      drawSecondaryCard(rest[0], rightX, 1.58, rightW, rowH);
      const halfW = (rightW - gap) / 2;
      drawSecondaryCard(rest[1], rightX, 1.58 + rowH + gap, halfW, rowH);
      drawSecondaryCard(
        rest[2],
        rightX + halfW + gap,
        1.58 + rowH + gap,
        halfW,
        rowH,
      );
    } else {
      const rowH = (mainH - gap) / 2;
      const halfW = (rightW - gap) / 2;
      rest.slice(0, 4).forEach((item, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        drawSecondaryCard(
          item,
          rightX + col * (halfW + gap),
          1.58 + row * (rowH + gap),
          halfW,
          rowH,
        );
      });
    }
  }

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.75,
      prefix: '核心结论：',
    });
  }
}
