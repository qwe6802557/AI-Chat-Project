import { Injectable } from '@nestjs/common';
import PptxGenJS from 'pptxgenjs';
import type {
  PresentationPatchInput,
  PresentationSpec,
} from '../types/presentation.types';
import { buildPresentationPreviewHtml } from './presentation-html.builder';
import { resolveThemePalette } from './presentation-themes';
import {
  addSlideChrome,
  attachSpeakerNotes,
  buildPptxHexTokens,
  renderCoverSlide,
  renderSectionDividerSlide,
} from './presentation/pptx/pptx-chrome';
import { renderPptxContentLayout } from './presentation/pptx/pptx-layouts';
import {
  applyPresentationPatch,
  normalizeAndValidateSpec,
} from './presentation/spec-normalizer';

/**
 * 双轨演示文稿渲染服务（Facade 门面）
 * - 委托 spec-normalizer、pptx/* 与 presentation-html.builder 将 Slide DSL 同源渲染为可编辑 .pptx 与 16:9 交互放映 HTML
 */
@Injectable()
export class PresentationRendererService {
  /**
   * 校验并规范化大模型输出的 Slide DSL，防止异常结构或超限文本破坏版面
   */
  normalizeAndValidateSpec(raw: Partial<PresentationSpec>): PresentationSpec {
    return normalizeAndValidateSpec(raw);
  }

  /**
   * 对已有 PresentationSpec 应用局部修改（改主题、改品牌主色、替换/删除/追加单页）
   */
  applyPatch(
    baseSpec: PresentationSpec,
    patch: PresentationPatchInput,
  ): PresentationSpec {
    return applyPresentationPatch(baseSpec, patch);
  }

  /**
   * 生成 100% 原生可编辑的 .pptx 二进制 Buffer（含逐页原生演讲者备注）
   */
  async renderPptxBuffer(spec: PresentationSpec): Promise<Buffer> {
    const pptx = new PptxGenJS();
    pptx.layout = 'LAYOUT_WIDE';
    pptx.title = spec.title;
    pptx.subject = spec.subtitle || spec.title;
    pptx.author = spec.author || 'ERJ Chat 智能体';

    const theme = resolveThemePalette(spec.theme, spec.customAccentHex);
    const tokens = buildPptxHexTokens(theme);
    const total = spec.slides.length;

    spec.slides.forEach((slideSpec, idx) => {
      const slide = pptx.addSlide();
      slide.background = { color: tokens.canvas };
      attachSpeakerNotes(slide, slideSpec.speakerNotes);

      if (slideSpec.layout === 'cover') {
        renderCoverSlide(pptx, slide, slideSpec, spec, theme, tokens);
        return;
      }

      if (slideSpec.layout === 'section_divider') {
        renderSectionDividerSlide(
          pptx,
          slide,
          slideSpec,
          spec,
          theme,
          tokens,
          idx,
          total,
        );
        return;
      }

      addSlideChrome(pptx, slide, slideSpec, spec, theme, tokens, idx, total);
      renderPptxContentLayout(pptx, slide, slideSpec, theme, tokens);
    });

    const out = await pptx.write({ outputType: 'nodebuffer' });
    return Buffer.isBuffer(out) ? out : Buffer.from(out as Uint8Array);
  }

  /**
   * 生成同源 16:9 离线可放映交互 HTML
   */
  renderPreviewHtml(spec: PresentationSpec): string {
    const theme = resolveThemePalette(spec.theme, spec.customAccentHex);
    return buildPresentationPreviewHtml(spec, theme);
  }
}
