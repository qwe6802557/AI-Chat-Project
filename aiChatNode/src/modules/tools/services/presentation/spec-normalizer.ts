import { BadRequestException } from '@nestjs/common';
import type {
  PresentationDensity,
  PresentationPatchInput,
  PresentationSlideSpec,
  PresentationSpec,
  PresentationThemeId,
  PresentationVisualMode,
} from '../../types/presentation.types';
import { normalizeHexColor, PRESENTATION_THEMES } from '../presentation-themes';
import {
  clipText,
  countInfographicSlides,
  INFOGRAPHIC_LAYOUTS,
  normalizeBrandKit,
  parseNumericMetric,
  SLIDE_LAYOUT_LABELS,
  stripTakeawayPrefix,
  VALID_DENSITIES,
  VALID_LAYOUTS,
  VALID_VISUAL_MODES,
} from './normalizer/constants-and-primitives';
import { normalizeSlide } from './normalizer/slide-normalizer';

export {
  clipText,
  countInfographicSlides,
  INFOGRAPHIC_LAYOUTS,
  normalizeSlide,
  parseNumericMetric,
  SLIDE_LAYOUT_LABELS,
  stripTakeawayPrefix,
  VALID_LAYOUTS,
};

/**
 * 校验并规范化大模型输出的完整 PresentationSpec
 */
export function normalizeAndValidateSpec(
  raw: Partial<PresentationSpec>,
): PresentationSpec {
  const title = clipText(raw?.title || '', 80);
  if (!title) {
    throw new BadRequestException('PPT 标题 (title) 不能为空');
  }

  if (!Array.isArray(raw?.slides) || raw.slides.length === 0) {
    throw new BadRequestException('PPT 页面数组 (slides) 至少需要包含 1 页');
  }

  const themeId: PresentationThemeId =
    raw.theme && raw.theme in PRESENTATION_THEMES
      ? raw.theme
      : 'editorial_cobalt';

  const customAccentHex = normalizeHexColor(raw.customAccentHex);
  const density: PresentationDensity | undefined =
    raw.density && VALID_DENSITIES.has(raw.density) ? raw.density : undefined;
  const visualMode: PresentationVisualMode | undefined =
    raw.visualMode && VALID_VISUAL_MODES.has(raw.visualMode)
      ? raw.visualMode
      : undefined;
  const brandKit = normalizeBrandKit(raw.brandKit);

  return {
    title,
    ...(raw.subtitle ? { subtitle: clipText(raw.subtitle, 120) } : {}),
    author: clipText(raw.author || 'ERJ Chat 智能体', 40),
    dateLabel: clipText(
      raw.dateLabel || new Date().toISOString().slice(0, 10),
      24,
    ),
    theme: themeId,
    ...(customAccentHex ? { customAccentHex } : {}),
    ...(density ? { density } : {}),
    ...(visualMode ? { visualMode } : {}),
    ...(brandKit ? { brandKit } : {}),
    slides: raw.slides.slice(0, 20).map((s) => normalizeSlide(s)),
  };
}

/**
 * 判断单页是否包含图表、表格、KPI、时间轴或信息图等只读结构化视觉数据
 */
export function hasStructuredSlideContent(
  slide: PresentationSlideSpec,
): boolean {
  return Boolean(
    slide.kpis?.length ||
      slide.chart ||
      slide.table ||
      slide.columns ||
      slide.steps?.length ||
      slide.bentoItems?.length ||
      slide.funnel ||
      slide.architecture ||
      slide.quadrant,
  );
}

/** 单页无损文案微调输入结构 */
export interface SlideTextEditItem {
  sourceIndex: number;
  kicker?: string;
  title: string;
  subtitle?: string;
  bullets?: string[];
  takeaway?: string;
  sourceNote?: string;
  quoteAuthor?: string;
  visualCaption?: string;
  speakerNotes?: string;
}

/**
 * 0 积分多页在线微调无损合并：按 sourceIndex 克隆原页结构（完整保留图表/表格/信息图/配图资产），仅覆写白名单文字层与页面顺序
 */
export function mergeEditedPresentationSpec(
  baseSpec: PresentationSpec,
  input: {
    title?: string;
    subtitle?: string;
    slides: SlideTextEditItem[];
  },
): PresentationSpec {
  if (!Array.isArray(input.slides) || input.slides.length === 0) {
    throw new BadRequestException('演示文稿至少需要保留 1 页');
  }
  if (input.slides.length > 20) {
    throw new BadRequestException('演示文稿最多支持 20 页');
  }

  const nextSlides: PresentationSlideSpec[] = input.slides.map((item) => {
    const idx = item.sourceIndex;
    if (!Number.isInteger(idx) || idx < 0 || idx >= baseSpec.slides.length) {
      throw new BadRequestException(
        `无效的源页码 sourceIndex=${String(idx)}（当前共 ${baseSpec.slides.length} 页）`,
      );
    }

    const baseSlide = baseSpec.slides[idx];
    const merged: PresentationSlideSpec = {
      ...baseSlide,
      title: item.title.trim() || baseSlide.title,
    };

    const applyOptionalText = (
      field:
        | 'kicker'
        | 'subtitle'
        | 'takeaway'
        | 'sourceNote'
        | 'quoteAuthor'
        | 'visualCaption'
        | 'speakerNotes',
      value: string | undefined,
    ) => {
      if (value === undefined) return;
      const trimmed = value.trim();
      if (trimmed) {
        merged[field] = trimmed;
      } else {
        delete merged[field];
      }
    };

    applyOptionalText('kicker', item.kicker);
    applyOptionalText('subtitle', item.subtitle);
    applyOptionalText('takeaway', item.takeaway);
    applyOptionalText('sourceNote', item.sourceNote);
    applyOptionalText('quoteAuthor', item.quoteAuthor);
    applyOptionalText('visualCaption', item.visualCaption);
    applyOptionalText('speakerNotes', item.speakerNotes);

    if (item.bullets !== undefined) {
      const cleanedBullets = item.bullets
        .map((b) => String(b ?? '').trim())
        .filter(Boolean)
        .slice(0, 6);
      if (cleanedBullets.length > 0) {
        merged.bullets = cleanedBullets;
      } else {
        delete merged.bullets;
      }
    }

    return merged;
  });

  const nextTitle =
    input.title !== undefined && input.title.trim()
      ? input.title.trim()
      : baseSpec.title;
  const nextSubtitle =
    input.subtitle !== undefined
      ? input.subtitle.trim() || undefined
      : baseSpec.subtitle;

  return normalizeAndValidateSpec({
    ...baseSpec,
    title: nextTitle,
    subtitle: nextSubtitle,
    slides: nextSlides,
  });
}

/**
 * 对已有 PresentationSpec 应用局部修改（改主题、改品牌主色、替换/删除/追加单页）
 */
export function applyPresentationPatch(
  baseSpec: PresentationSpec,
  patch: PresentationPatchInput,
): PresentationSpec {
  let nextSlides = baseSpec.slides.map((s) => ({ ...s }));

  if (patch.removeSlideIndices?.length) {
    const removeSet = new Set(patch.removeSlideIndices);
    nextSlides = nextSlides.filter((_, idx) => !removeSet.has(idx));
  }

  if (patch.replaceSlides?.length) {
    for (const item of patch.replaceSlides) {
      if (item.slideIndex >= 0 && item.slideIndex < nextSlides.length) {
        const prev = nextSlides[item.slideIndex];
        const nextSlide = normalizeSlide(item.slide);
        // 若替换页的版式与视觉提示词未变，保留原有落盘配图引用以供零成本复用
        if (
          !nextSlide.visualAsset &&
          prev?.visualAsset &&
          prev.layout === nextSlide.layout &&
          (prev.visualPrompt || '') === (nextSlide.visualPrompt || '')
        ) {
          nextSlide.visualAsset = prev.visualAsset;
        }
        nextSlides[item.slideIndex] = nextSlide;
      }
    }
  }

  if (patch.appendSlides?.length) {
    for (const extra of patch.appendSlides) {
      nextSlides.push(normalizeSlide(extra));
    }
  }

  let nextCustomAccent = baseSpec.customAccentHex;
  if (
    patch.updateCustomAccentHex === null ||
    patch.updateCustomAccentHex === ''
  ) {
    nextCustomAccent = undefined;
  } else if (typeof patch.updateCustomAccentHex === 'string') {
    nextCustomAccent =
      normalizeHexColor(patch.updateCustomAccentHex) ??
      baseSpec.customAccentHex;
  }

  let nextBrandKit = baseSpec.brandKit;
  if (patch.updateBrandKit === null) {
    nextBrandKit = undefined;
  } else if (patch.updateBrandKit !== undefined) {
    nextBrandKit = normalizeBrandKit(patch.updateBrandKit);
  }

  return normalizeAndValidateSpec({
    ...baseSpec,
    title: patch.updateTitle ?? baseSpec.title,
    subtitle: patch.updateSubtitle ?? baseSpec.subtitle,
    theme: patch.updateTheme ?? baseSpec.theme,
    customAccentHex: nextCustomAccent,
    visualMode: patch.updateVisualMode ?? baseSpec.visualMode,
    brandKit: nextBrandKit,
    slides: nextSlides,
  });
}
