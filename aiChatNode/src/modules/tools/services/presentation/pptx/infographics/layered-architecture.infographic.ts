import type PptxGenJS from 'pptxgenjs';
import type { PresentationSlideSpec } from '../../../../types/presentation.types';
import {
  buildTonalAccentSteps,
  resolveInkOnColor,
  toPptHex,
  type PresentationThemePalette,
} from '../../../presentation-themes';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  renderTakeawayBanner,
  type PptxHexTokens,
} from '../pptx-chrome';

/** 渲染分层架构图版式（3~5 层横向模块化积木栈 + 0~2 条纵向横切治理柱） */
export function renderLayeredArchitectureLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
): void {
  const arch = spec.architecture;
  if (!arch || arch.layers.length < 2) return;

  const layers = arch.layers.slice(0, 5);
  const pillars = (arch.crossCuttingPillars || []).slice(0, 2);
  const n = layers.length;
  const swatches = buildTonalAccentSteps(theme, n);

  const areaTop = 1.52;
  const areaH = spec.takeaway ? 4.28 : 5.16;
  const startX = 0.65;
  const totalW = 12.03;

  const pillarGap = 0.14;
  const pillarW = pillars.length === 1 ? 1.72 : pillars.length === 2 ? 1.38 : 0;
  const pillarsTotalW =
    pillars.length > 0
      ? pillars.length * pillarW + (pillars.length - 1) * pillarGap + 0.22
      : 0;
  const stackW = totalW - pillarsTotalW;

  const rowGap = n >= 5 ? 0.11 : 0.14;
  const rowH = (areaH - rowGap * (n - 1)) / n;
  const anchorW = Math.min(2.38, stackW * 0.24);

  layers.forEach((layer, idx) => {
    const sw = swatches[idx];
    const y = areaTop + idx * (rowH + rowGap);
    const isHi = Boolean(layer.highlight);

    slide.addShape(pptx.ShapeType.roundRect, {
      x: startX,
      y,
      w: stackW,
      h: rowH,
      fill: { color: isHi ? tokens.accentSoft : tokens.surface },
      line: { color: isHi ? tokens.accent : tokens.border, pt: isHi ? 1.4 : 1 },
      rectRadius: 0.08,
    });

    const accentOn = resolveInkOnColor(theme.accent);
    const anchorBg = isHi ? tokens.accent : toPptHex(sw.bg);
    const anchorText = isHi ? toPptHex(accentOn.text) : toPptHex(sw.text);
    const anchorMuted = isHi ? toPptHex(accentOn.muted) : toPptHex(sw.muted);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: startX + 0.08,
      y: y + 0.08,
      w: anchorW,
      h: rowH - 0.16,
      fill: { color: anchorBg },
      line: { color: isHi ? tokens.accent : toPptHex(sw.border), pt: 0.8 },
      rectRadius: 0.06,
    });

    slide.addText(`L${idx + 1}`, {
      x: startX + 0.18,
      y: y + 0.13,
      w: 0.45,
      h: 0.2,
      fontFace: PPTX_FONT_MONO,
      fontSize: 9,
      bold: true,
      color: anchorMuted,
    });

    const showLayerSub = Boolean(layer.subtitle) && rowH >= 0.92;
    slide.addText(layer.name, {
      x: startX + 0.18,
      y: showLayerSub ? y + 0.32 : y + 0.28,
      w: anchorW - 0.2,
      h: showLayerSub ? 0.34 : rowH - 0.4,
      valign: showLayerSub ? 'top' : 'middle',
      fontFace: PPTX_FONT_SANS,
      fontSize: n >= 5 ? 11 : 12.2,
      bold: true,
      color: anchorText,
    });

    if (showLayerSub && layer.subtitle) {
      slide.addText(layer.subtitle, {
        x: startX + 0.18,
        y: y + rowH - 0.34,
        w: anchorW - 0.2,
        h: 0.24,
        fontFace: PPTX_FONT_SANS,
        fontSize: 8.8,
        color: anchorMuted,
      });
    }

    const mods = layer.modules.slice(0, 5);
    const modsStartX = startX + anchorW + 0.2;
    const modsAvailW = stackW - anchorW - 0.32;
    const modGap = 0.1;
    const modW =
      (modsAvailW - modGap * Math.max(0, mods.length - 1)) /
      Math.max(1, mods.length);

    mods.forEach((mod, mIdx) => {
      const mx = modsStartX + mIdx * (modW + modGap);
      const my = y + 0.1;
      const mh = rowH - 0.2;

      slide.addShape(pptx.ShapeType.roundRect, {
        x: mx,
        y: my,
        w: modW,
        h: mh,
        fill: { color: isHi ? tokens.surface : tokens.subtle },
        line: { color: isHi ? tokens.accent : tokens.border, pt: 0.8 },
        rectRadius: 0.06,
      });

      const showDetail = Boolean(mod.detail) && mh >= 0.68;
      slide.addText(mod.name, {
        x: mx + 0.1,
        y: showDetail ? my + 0.08 : my + 0.05,
        w: modW - 0.2,
        h: showDetail ? mh * 0.45 : mh - 0.1,
        align: 'center',
        valign: 'middle',
        fontFace: PPTX_FONT_SANS,
        fontSize: mods.length >= 4 || n >= 5 ? 10 : 11,
        bold: true,
        color: tokens.ink,
      });

      if (showDetail && mod.detail) {
        slide.addText(mod.detail, {
          x: mx + 0.08,
          y: my + mh * 0.5,
          w: modW - 0.16,
          h: mh * 0.44,
          align: 'center',
          valign: 'top',
          fontFace: PPTX_FONT_SANS,
          fontSize: 8.6,
          color: tokens.muted,
        });
      }
    });

    if (idx < n - 1) {
      const tickX = startX + 0.08 + anchorW / 2;
      slide.addShape(pptx.ShapeType.line, {
        x: tickX,
        y: y + rowH + 0.01,
        w: 0,
        h: Math.max(0.06, rowGap - 0.02),
        line: { color: tokens.accent, pt: 1.1 },
      });
    }
  });

  if (pillars.length > 0) {
    const pillarsOriginX = startX + stackW + 0.22;
    pillars.forEach((pillar, pIdx) => {
      const px = pillarsOriginX + pIdx * (pillarW + pillarGap);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: px,
        y: areaTop,
        w: pillarW,
        h: areaH,
        fill: { color: tokens.subtle },
        line: { color: tokens.border, pt: 1 },
        rectRadius: 0.08,
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: px,
        y: areaTop,
        w: pillarW,
        h: 0.07,
        fill: { color: tokens.accent },
        line: { color: tokens.accent, pt: 0 },
      });
      slide.addText('CROSS-CUT', {
        x: px + 0.1,
        y: areaTop + 0.16,
        w: pillarW - 0.2,
        h: 0.2,
        align: 'center',
        fontFace: PPTX_FONT_MONO,
        fontSize: 8.2,
        bold: true,
        color: tokens.accentInk,
      });
      slide.addText(pillar.title, {
        x: px + 0.1,
        y: areaTop + 0.38,
        w: pillarW - 0.2,
        h: 0.56,
        align: 'center',
        valign: 'middle',
        fontFace: PPTX_FONT_SANS,
        fontSize: 11,
        bold: true,
        color: tokens.ink,
      });

      const items = (pillar.items || []).slice(0, 4);
      if (items.length > 0) {
        const listTop = areaTop + 1.06;
        const availH = areaH - 1.2;
        const itemH = Math.min(0.76, availH / items.length);
        items.forEach((text, iIdx) => {
          const iy = listTop + iIdx * itemH;
          slide.addShape(pptx.ShapeType.roundRect, {
            x: px + 0.12,
            y: iy + 0.04,
            w: pillarW - 0.24,
            h: itemH - 0.1,
            fill: { color: tokens.surface },
            line: { color: tokens.border, pt: 0.75 },
            rectRadius: 0.05,
          });
          slide.addText(text, {
            x: px + 0.16,
            y: iy + 0.06,
            w: pillarW - 0.32,
            h: itemH - 0.14,
            align: 'center',
            valign: 'middle',
            fontFace: PPTX_FONT_SANS,
            fontSize: 9.2,
            color: tokens.ink2,
          });
        });
      }
    });
  }

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.78,
      prefix: '架构要点：',
    });
  }
}
