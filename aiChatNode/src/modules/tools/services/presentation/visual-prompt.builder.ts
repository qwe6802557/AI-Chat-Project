import { createHash } from 'node:crypto';
import type {
  PresentationSlideSpec,
  PresentationSpec,
  PresentationThemeId,
  PresentationVisualMode,
  SlideLayoutType,
  VisualAspectRatio,
} from '../../types/presentation.types';

export type VisualSlotRole =
  | 'cover_frame'
  | 'editorial_card'
  | 'section_backdrop';

export interface VisualSlotPlan {
  slideIndex: number;
  role: VisualSlotRole;
  aspectRatio: VisualAspectRatio;
  targetWidth: number;
  targetHeight: number;
  composedPrompt: string;
  promptHash: string;
}

interface ThemeArtDirection {
  /** 主题配色与光影美学（对齐 stitch-design-taste 规范，禁用荧光霓虹与纯黑 #000000） */
  paletteMood: string;
  mediumStyle: string;
  lighting: string;
}

/**
 * 严格禁止挂载 AI 配图的数据/图表/表格/时间轴版式白名单反向集合
 */
export const DATA_VISUAL_BANNED_LAYOUTS = new Set<SlideLayoutType>([
  'kpi_grid',
  'hero_metric',
  'chart_split',
  'comparison_table',
  'timeline',
  'funnel_flow',
  'layered_architecture',
  'quadrant_matrix',
]);

/**
 * 强反文字与高工艺构图后缀，规避免费生图模型渲染乱码文字
 */
export const NO_TEXT_GUARD_CLAUSE =
  'strictly no text, no letters, no numbers, no watermark, no logo, no labels, no UI charts or wireframes, ultra-clean editorial composition, refined negative space, tactile studio craft, never use neon purple glow or pure black';

/**
 * 8 套商业主题对应的艺术指导词典（与 presentation-themes.ts 一一对应）
 */
export const THEME_ART_DIRECTIONS: Record<
  PresentationThemeId,
  ThemeArtDirection
> = {
  editorial_cobalt: {
    paletteMood:
      'architectural gallery cobalt blue, cool alabaster limestone, brushed silver steel, crisp slate navy accents',
    mediumStyle:
      'Swiss architectural editorial photography and minimalist sculptural glass-and-stone composition',
    lighting: 'soft natural gallery skylight with subtle architectural shadows',
  },
  obsidian_slate: {
    paletteMood:
      'deep charcoal obsidian slate, precision-machined anodized titanium, muted ice blue highlights, fine matte basalt texture, enclosed dark studio environment without glaring windows',
    mediumStyle:
      'precision industrial luxury photography, solid architectural geometry and clean optical glass refraction, smooth machined metallic surfaces',
    lighting: 'controlled directional rim light on matte dark architectural surfaces',
  },
  emerald_finance: {
    paletteMood:
      'deep forest emerald green, warm ivory travertine, brushed champagne brass accents, calm organic stone',
    mediumStyle:
      'institutional editorial photography, modern sustainable architecture and refined botanical-mineral minimalism',
    lighting: 'balanced morning daylight with crisp natural contrast',
  },
  warm_sand: {
    paletteMood:
      'warm alabaster sand, linen beige, muted amber ochre, tactile travertine plaster and natural oak',
    mediumStyle:
      'Kinfolk magazine editorial still life and serene minimalist architectural interior photography',
    lighting: 'warm diffused golden afternoon sunlight through sheer architecture',
  },
  obsidian_gold: {
    paletteMood:
      'warm charcoal obsidian, precision-machined brushed satin champagne gold, dark smoked walnut, enclosed matte dark gallery backdrop without bright windows',
    mediumStyle:
      'executive annual report editorial photography, crisp monolithic sculptural forms with smooth precision surfaces and coherent solid engineering structure',
    lighting: 'warm low-key studio spotlight with delicate metallic sheen and restrained dark shadows',
  },
  midnight_ocean: {
    paletteMood:
      'deep midnight marine blue, translucent glacier cyan glass, cool slate mist, crisp oceanic horizon tones',
    mediumStyle:
      'modern deep-tech editorial artwork, precision optical glass sculpture and serene atmospheric minimalism',
    lighting: 'cool calibrated ambient studio illumination with subtle depth falloff',
  },
  crimson_research: {
    paletteMood:
      'editorial burgundy crimson accent, warm gallery paper cream, deep graphite charcoal, tactile print texture',
    mediumStyle:
      'Financial Times / Monocle style conceptual editorial photography and crisp modernist geometry',
    lighting: 'clean studio softbox lighting with sharp editorial clarity',
  },
  terracotta_atelier: {
    paletteMood:
      'baked sienna terracotta clay, warm cream plaster, olive mineral stone, handcrafted ceramic warmth',
    mediumStyle:
      'architectural atelier photography, sculptural terracotta geometry and sunlit Mediterranean minimalism',
    lighting: 'natural directional sunlit gallery glow with soft warm shadows',
  },
};

const ROLE_COMPOSITION_DIRECTIVES: Record<VisualSlotRole, string> = {
  cover_frame:
    'vertical 3:4 editorial centerpiece artwork for a modern presentation cover right frame, poised minimalist architectural sculpture with crisp smooth machined edges, serene studio backdrop with zero window glare, high visual polish',
  editorial_card:
    'vertical 3:4 magazine-grade illustrative studio photograph for a split-screen editorial slide card, clean precision-machined solid forms with physically coherent structure, uncluttered calm matte background, avoid fragile floating needles or melted spheres',
  section_backdrop:
    'asymmetric wide 16:9 low-key dark atmospheric architectural backdrop, left two-thirds dominated by expansive quiet dark matte negative space for clean editorial typography, subtle sculptural lighting accent confined strictly to the right third, matte non-reflective floor, avoid bright central corridors or glaring lightboxes',
};

/**
 * 计算合成提示词 + 画幅 + 槽位角色的稳定短哈希（16 位 hex），用于 patch/retheme 复用落盘图片
 */
export function computeVisualPromptHash(
  composedPrompt: string,
  aspectRatio: VisualAspectRatio,
  role: VisualSlotRole,
): string {
  return createHash('sha256')
    .update(`${role}|${aspectRatio}|${composedPrompt}`)
    .digest('hex')
    .slice(0, 16);
}

/**
 * 清洗并提取单页的视觉主体描述；若模型未传 visualPrompt，则基于页面标题与主题语义兜底提炼抽象意象
 */
function resolveSlideSubject(
  slide: PresentationSlideSpec,
  deck: PresentationSpec,
  role: VisualSlotRole,
): string {
  const explicit = (slide.visualPrompt || '').trim();
  if (explicit) {
    return explicit.slice(0, 260);
  }

  const rawTopic =
    role === 'cover_frame'
      ? [deck.title, slide.subtitle || deck.subtitle].filter(Boolean).join(' — ')
      : [slide.title, slide.subtitle || slide.bullets?.[0]]
          .filter(Boolean)
          .join(' — ');

  const sanitizedTopic = rawTopic.replace(/[\r\n]+/g, ' ').trim().slice(0, 140);
  if (role === 'section_backdrop') {
    return `abstract minimalist architectural atmosphere evoking the concept of "${sanitizedTopic || deck.title}"`;
  }
  return `refined editorial visual metaphor representing "${sanitizedTopic || deck.title}", modern architectural and sculptural objects`;
}

/**
 * 按主题艺术指导 + 槽位构图约束 + 反文字防线拼装最终上游生图提示词
 */
export function composeVisualPrompt(params: {
  slide: PresentationSlideSpec;
  deck: PresentationSpec;
  role: VisualSlotRole;
}): string {
  const direction =
    THEME_ART_DIRECTIONS[params.deck.theme] ||
    THEME_ART_DIRECTIONS.editorial_cobalt;
  const subject = resolveSlideSubject(params.slide, params.deck, params.role);
  const roleDirective = ROLE_COMPOSITION_DIRECTIVES[params.role];

  return [
    subject,
    roleDirective,
    `Color & material palette: ${direction.paletteMood}`,
    `Art direction: ${direction.mediumStyle}`,
    `Lighting: ${direction.lighting}`,
    NO_TEXT_GUARD_CLAUSE,
  ].join('. ');
}

/**
 * 根据 visualMode 规划整份演示文稿需要生成的配图槽位
 * - none: 0 张（纯矢量极速模式）
 * - editorial（默认）: 最多 3 张（封面 1 张 + 最多 2 张 image_text_split 配图）
 * - showcase: 最多 4 张（封面 1 张 + image_text_split 配图 + 最多 2 张章节页 16:9 氛围底图）
 * - 严格禁止为数据/图表/表格/时间轴页分配配图
 */
export function planVisualSlots(spec: PresentationSpec): VisualSlotPlan[] {
  const mode: PresentationVisualMode = spec.visualMode ?? 'editorial';
  if (mode === 'none') {
    return [];
  }

  const maxSlots = mode === 'showcase' ? 4 : 3;
  const slots: VisualSlotPlan[] = [];
  const usedSlideIndices = new Set<number>();

  const pushSlot = (
    slideIndex: number,
    slide: PresentationSlideSpec,
    role: VisualSlotRole,
    aspectRatio: VisualAspectRatio,
    targetWidth: number,
    targetHeight: number,
  ) => {
    if (slots.length >= maxSlots || usedSlideIndices.has(slideIndex)) {
      return;
    }
    if (DATA_VISUAL_BANNED_LAYOUTS.has(slide.layout)) {
      return;
    }
    const composedPrompt = composeVisualPrompt({
      slide,
      deck: spec,
      role,
    });
    const promptHash = computeVisualPromptHash(
      composedPrompt,
      aspectRatio,
      role,
    );
    usedSlideIndices.add(slideIndex);
    slots.push({
      slideIndex,
      role,
      aspectRatio,
      targetWidth,
      targetHeight,
      composedPrompt,
      promptHash,
    });
  };

  // 1. 优先分配封面右侧非对称视觉画框（3:4 竖幅精装构图）
  const coverIdx = spec.slides.findIndex((s) => s.layout === 'cover');
  if (coverIdx >= 0) {
    pushSlot(
      coverIdx,
      spec.slides[coverIdx],
      'cover_frame',
      '3:4',
      960,
      1280,
    );
  }

  // 2. 为图文聚焦页（image_text_split）分配右侧视觉卡片（3:4 竖幅）
  spec.slides.forEach((slide, idx) => {
    if (slide.layout === 'image_text_split') {
      pushSlot(idx, slide, 'editorial_card', '3:4', 960, 1280);
    }
  });

  // 3. 仅画报模式（showcase）在配额充足时为章节过渡页分配 16:9 氛围底图（最多 2 张）
  if (mode === 'showcase' && slots.length < maxSlots) {
    let sectionBackdropsAdded = 0;
    spec.slides.forEach((slide, idx) => {
      if (
        slide.layout === 'section_divider' &&
        sectionBackdropsAdded < 2 &&
        slots.length < maxSlots
      ) {
        pushSlot(idx, slide, 'section_backdrop', '16:9', 1344, 768);
        sectionBackdropsAdded += 1;
      }
    });
  }

  return slots;
}
