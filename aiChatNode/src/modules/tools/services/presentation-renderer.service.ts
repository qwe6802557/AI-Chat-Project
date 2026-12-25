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
} from './presentation/pptx/pptx-chrome';
import {
  renderCoverSlide,
  renderSectionDividerSlide,
} from './presentation/pptx/pptx-cover-divider';
import { renderPptxContentLayout } from './presentation/pptx/pptx-layouts';
import {
  applyPresentationPatch,
  normalizeAndValidateSpec,
} from './presentation/spec-normalizer';
import { loadVisualDataUriMapSync } from './presentation/presentation-visual.service';
import { loadBrandLogoDataUriSync } from './presentation/presentation-brand.service';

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
    const visualDataUris = loadVisualDataUriMapSync(spec);
    const brandLogoDataUri = loadBrandLogoDataUriSync(spec.brandKit);
    const total = spec.slides.length;

    spec.slides.forEach((slideSpec, idx) => {
      const slide = pptx.addSlide();
      slide.background = { color: tokens.canvas };
      attachSpeakerNotes(slide, slideSpec.speakerNotes);
      const slideVisualDataUri = visualDataUris.get(idx);

      if (slideSpec.layout === 'cover') {
        renderCoverSlide(
          pptx,
          slide,
          slideSpec,
          spec,
          theme,
          tokens,
          slideVisualDataUri,
          brandLogoDataUri,
        );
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
          slideVisualDataUri,
          brandLogoDataUri,
        );
        return;
      }

      addSlideChrome(
        pptx,
        slide,
        slideSpec,
        spec,
        theme,
        tokens,
        idx,
        total,
        brandLogoDataUri,
      );
      renderPptxContentLayout(
        pptx,
        slide,
        slideSpec,
        theme,
        tokens,
        slideVisualDataUri,
      );
    });

    const out = await pptx.write({ outputType: 'nodebuffer' });
    return Buffer.isBuffer(out) ? out : Buffer.from(out as Uint8Array);
  }

  /**
   * 生成同源 16:9 离线可放映交互 HTML（自动内联已落盘定制配图与企业品牌 Logo 为离线 Data URI）
   */
  renderPreviewHtml(spec: PresentationSpec): string {
    const theme = resolveThemePalette(spec.theme, spec.customAccentHex);
    const visualDataUris = loadVisualDataUriMapSync(spec);
    const brandLogoDataUri = loadBrandLogoDataUriSync(spec.brandKit);
    return buildPresentationPreviewHtml(
      spec,
      theme,
      visualDataUris,
      brandLogoDataUri,
    );
  }
}
