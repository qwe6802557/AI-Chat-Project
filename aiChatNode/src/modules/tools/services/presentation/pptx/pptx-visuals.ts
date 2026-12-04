import type PptxGenJS from 'pptxgenjs';
import type {
  PresentationSlideSpec,
  PresentationSpec,
} from '../../../types/presentation.types';
import type { PresentationThemePalette } from '../../presentation-themes';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  type PptxHexTokens,
} from './pptx-chrome';

/**
 * 将 data:image/jpeg;base64,... 转为 PptxGenJS ImageProps.data 规范格式（去掉 data: 前缀）
 */
function toPptxImageData(dataUri: string): string {
  return dataUri.startsWith('data:') ? dataUri.slice(5) : dataUri;
}

/**
 * 渲染封面右侧非对称精装画框（45% 视觉展区，与左侧 55% 排版区零文字重叠）
 */
export function renderCoverVisualFrame(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  visualDataUri: string,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
  deckSpec: PresentationSpec,
): void {
  const frameX = 7.72;
  const frameY = 0.64;
  const frameW = 4.92;
  const frameH = 6.22;

  // 外层画廊深色装裱底框
  slide.addShape(pptx.ShapeType.roundRect, {
    x: frameX,
    y: frameY,
    w: frameW,
    h: frameH,
    fill: { color: tokens.coverSurface },
    line: { color: tokens.coverDecorA, pt: 1 },
    rectRadius: 0.14,
  });

  // 顶部细强调线
  slide.addShape(pptx.ShapeType.rect, {
    x: frameX + 0.16,
    y: frameY + 0.14,
    w: 0.68,
    h: 0.05,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

  // 核心 3:4 定制视觉图（cover 模式自适应裁切）
  const imgX = frameX + 0.16;
  const imgY = frameY + 0.3;
  const imgW = frameW - 0.32;
  const imgH = 5.26;
  slide.addImage({
    data: toPptxImageData(visualDataUri),
    x: imgX,
    y: imgY,
    w: imgW,
    h: imgH,
    sizing: {
      type: 'cover',
      w: imgW,
      h: imgH,
    },
  });

  // 底部极简画廊元数据注脚（绝不压在图片上）
  slide.addText(theme.label, {
    x: imgX,
    y: frameY + frameH - 0.5,
    w: 2.6,
    h: 0.32,
    valign: 'middle',
    fontFace: PPTX_FONT_SANS,
    fontSize: 10.5,
    bold: true,
    color: tokens.coverInk,
  });
  slide.addText(
    `${String(deckSpec.slides.length).padStart(2, '0')} SLIDES`,
    {
      x: frameX + frameW - 1.76,
      y: frameY + frameH - 0.5,
      w: 1.6,
      h: 0.32,
      align: 'right',
      valign: 'middle',
      fontFace: PPTX_FONT_MONO,
      fontSize: 9.5,
      bold: true,
      color: tokens.coverAccent,
    },
  );
}

/**
 * 渲染画报模式章节过渡页的 16:9 氛围底图 + 76% 主题深色保护蒙版
 */
export function renderSectionBackdropVisual(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  visualDataUri: string,
  tokens: PptxHexTokens,
): void {
  slide.addImage({
    data: toPptxImageData(visualDataUri),
    x: 0,
    y: 0,
    w: 13.333,
    h: 7.5,
    sizing: {
      type: 'cover',
      w: 13.333,
      h: 7.5,
    },
  });

  // 全幅 76% 不透明主题深色保护层，确保高对比文字可读性
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 13.333,
    h: 7.5,
    fill: { color: tokens.coverBg, transparency: 24 },
    line: { color: tokens.coverBg, pt: 0 },
  });

  // 左侧主标题阅读区额外柔暗护眼叠层
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 9.1,
    h: 7.5,
    fill: { color: tokens.coverBg, transparency: 38 },
    line: { color: tokens.coverBg, pt: 0 },
  });
}

/**
 * 渲染图文聚焦页（image_text_split）：左 54% 结构化洞察要点 + 右 44% 精装视觉卡片
 * - 当无配图或降级时，右侧自动呈现高对比深色建筑感摘要卡片
 */
export function renderImageTextSplitLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
  visualDataUri?: string,
): void {
  const bullets = (spec.bullets || []).slice(0, 4);
  const hasTakeaway = Boolean(spec.takeaway);

  const leftX = 0.65;
  const leftW = 6.38;
  const bodyTopY = 1.62;
  const listAreaH = hasTakeaway ? 4.02 : 5.02;

  // 左侧卡片容器
  slide.addShape(pptx.ShapeType.roundRect, {
    x: leftX,
    y: bodyTopY,
    w: leftW,
    h: listAreaH,
    fill: { color: tokens.surface },
    line: { color: tokens.border, pt: 1 },
    rectRadius: 0.1,
  });

  const displayBullets =
    bullets.length > 0 ? bullets : [spec.subtitle || spec.title];
  const rowGap = 0.12;
  const innerPadY = 0.22;
  const usableH = listAreaH - innerPadY * 2;
  const rowH = Math.min(
    1.05,
    (usableH - rowGap * Math.max(0, displayBullets.length - 1)) /
      Math.max(1, displayBullets.length),
  );

  displayBullets.forEach((text, idx) => {
    const y = bodyTopY + innerPadY + idx * (rowH + rowGap);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: leftX + 0.22,
      y: y + Math.max(0.04, (rowH - 0.42) / 2),
      w: 0.46,
      h: 0.42,
      fill: { color: tokens.accentSoft },
      line: { color: tokens.accentSoft, pt: 0 },
      rectRadius: 0.06,
    });
    slide.addText(String(idx + 1).padStart(2, '0'), {
      x: leftX + 0.22,
      y: y + Math.max(0.04, (rowH - 0.42) / 2),
      w: 0.46,
      h: 0.42,
      align: 'center',
      valign: 'middle',
      fontFace: PPTX_FONT_MONO,
      fontSize: 10.5,
      bold: true,
      color: tokens.accent,
    });
    slide.addText(text, {
      x: leftX + 0.82,
      y,
      w: leftW - 1.04,
      h: rowH,
      valign: 'middle',
      fontFace: PPTX_FONT_SANS,
      fontSize: 12.5,
      color: tokens.ink,
    });
  });

  // 左侧底部可选结论条（限制在左栏宽度内，避免侵犯右侧画框）
  if (spec.takeaway) {
    const tY = bodyTopY + listAreaH + 0.18;
    const tH = 0.84;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: leftX,
      y: tY,
      w: leftW,
      h: tH,
      fill: { color: tokens.accentSoft },
      line: { color: tokens.border, pt: 0.75 },
      rectRadius: 0.08,
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: leftX,
      y: tY,
      w: 0.09,
      h: tH,
      fill: { color: tokens.accent },
      line: { color: tokens.accent, pt: 0 },
    });
    slide.addText(`核心洞察：${spec.takeaway}`, {
      x: leftX + 0.24,
      y: tY + 0.08,
      w: leftW - 0.36,
      h: tH - 0.16,
      valign: 'middle',
      fontFace: PPTX_FONT_SANS,
      fontSize: 11,
      bold: true,
      color: tokens.ink,
    });
  }

  // 右侧 44% 精装视觉卡片
  const mediaX = 7.36;
  const mediaY = 1.62;
  const mediaW = 5.32;
  const mediaH = 5.04;

  if (visualDataUri) {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: mediaX,
      y: mediaY,
      w: mediaW,
      h: mediaH,
      fill: { color: tokens.surface },
      line: { color: tokens.border, pt: 1 },
      rectRadius: 0.12,
    });

    const hasCaption = Boolean(spec.visualCaption);
    const imgPad = 0.14;
    const imgW = mediaW - imgPad * 2;
    const imgH = hasCaption ? mediaH - imgPad * 2 - 0.44 : mediaH - imgPad * 2;

    slide.addImage({
      data: toPptxImageData(visualDataUri),
      x: mediaX + imgPad,
      y: mediaY + imgPad,
      w: imgW,
      h: imgH,
      sizing: {
        type: 'cover',
        w: imgW,
        h: imgH,
      },
    });

    if (spec.visualCaption) {
      slide.addText(spec.visualCaption, {
        x: mediaX + imgPad,
        y: mediaY + mediaH - 0.46,
        w: imgW,
        h: 0.34,
        valign: 'middle',
        fontFace: PPTX_FONT_MONO,
        fontSize: 9.5,
        color: tokens.muted,
      });
    }
    return;
  }

  // 纯矢量模式或生图异常降级：呈现建筑感深色视觉焦点卡片
  slide.addShape(pptx.ShapeType.roundRect, {
    x: mediaX,
    y: mediaY,
    w: mediaW,
    h: mediaH,
    fill: { color: tokens.coverBg },
    line: { color: tokens.coverDecorA, pt: 1 },
    rectRadius: 0.12,
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: mediaX + 0.36,
    y: mediaY + 0.44,
    w: 0.85,
    h: 0.06,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });
  slide.addText((spec.kicker || 'EDITORIAL FOCUS').toUpperCase(), {
    x: mediaX + 0.36,
    y: mediaY + 0.68,
    w: mediaW - 0.72,
    h: 0.32,
    fontFace: PPTX_FONT_MONO,
    fontSize: 10,
    bold: true,
    color: tokens.coverAccent,
  });
  slide.addText(spec.visualCaption || spec.subtitle || spec.title, {
    x: mediaX + 0.36,
    y: mediaY + 1.25,
    w: mediaW - 0.72,
    h: 2.35,
    valign: 'top',
    fontFace: PPTX_FONT_SANS,
    fontSize: 18,
    bold: true,
    color: tokens.coverInk,
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: mediaX + 0.36,
    y: mediaY + mediaH - 0.86,
    w: mediaW - 0.72,
    h: 0.48,
    fill: { color: tokens.coverSurface },
    line: { color: tokens.coverDecorA, pt: 0.75 },
    rectRadius: 0.08,
  });
  slide.addText('VISUAL SPOTLIGHT · EDITORIAL EDITION', {
    x: mediaX + 0.52,
    y: mediaY + mediaH - 0.78,
    w: mediaW - 1.04,
    h: 0.32,
    valign: 'middle',
    fontFace: PPTX_FONT_MONO,
    fontSize: 9,
    color: tokens.coverInkMuted,
  });
}
