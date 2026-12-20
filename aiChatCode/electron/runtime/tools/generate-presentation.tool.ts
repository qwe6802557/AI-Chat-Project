import type { SharedPresentationSummary } from '@erj/shared'
import type { ILocalTool } from './tool.interface'

const THEME_IDS = [
  'editorial_cobalt',
  'obsidian_slate',
  'emerald_finance',
  'warm_sand',
  'obsidian_gold',
  'midnight_ocean',
  'crimson_research',
  'terracotta_atelier',
]

const LAYOUT_TYPES = [
  'cover',
  'section_divider',
  'agenda',
  'kpi_grid',
  'hero_metric',
  'bento_grid',
  'chart_split',
  'comparison_table',
  'two_column',
  'timeline',
  'quote_spotlight',
  'image_text_split',
  'funnel_flow',
  'layered_architecture',
  'quadrant_matrix',
  'summary',
]

const SLIDE_SCHEMA = {
  type: 'object',
  properties: {
    layout: { type: 'string', enum: LAYOUT_TYPES },
    kicker: { type: 'string' },
    title: { type: 'string' },
    subtitle: { type: 'string' },
    bullets: { type: 'array', items: { type: 'string' } },
    kpis: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          value: { type: 'string' },
          delta: { type: 'string' },
          trend: { type: 'string', enum: ['up', 'down', 'neutral'] },
          hint: { type: 'string' },
          progress: { type: 'number' },
        },
        required: ['label', 'value'],
      },
    },
    chart: {
      type: 'object',
      properties: {
        chartType: { type: 'string', enum: ['bar', 'bar_horizontal', 'line', 'pie'] },
        title: { type: 'string' },
        unit: { type: 'string' },
        categories: { type: 'array', items: { type: 'string' } },
        series: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              values: { type: 'array', items: { type: 'number' } },
            },
            required: ['name', 'values'],
          },
        },
      },
      required: ['chartType', 'categories', 'series'],
    },
    table: {
      type: 'object',
      properties: {
        headers: { type: 'array', items: { type: 'string' } },
        rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
        highlightColumn: { type: 'number' },
      },
      required: ['headers', 'rows'],
    },
    columns: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          heading: { type: 'string' },
          points: { type: 'array', items: { type: 'string' } },
          accentTag: { type: 'string' },
        },
        required: ['heading', 'points'],
      },
    },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          phase: { type: 'string' },
          title: { type: 'string' },
          detail: { type: 'string' },
        },
        required: ['phase', 'title', 'detail'],
      },
    },
    bentoItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          metric: { type: 'string' },
          detail: { type: 'string' },
          tag: { type: 'string' },
          highlight: { type: 'boolean' },
        },
        required: ['title', 'detail'],
      },
    },
    funnel: { type: 'object' },
    architecture: { type: 'object' },
    quadrant: { type: 'object' },
    quoteAuthor: { type: 'string' },
    speakerNotes: { type: 'string' },
    visualPrompt: { type: 'string' },
    visualCaption: { type: 'string' },
    takeaway: { type: 'string' },
    sourceNote: { type: 'string' },
  },
  required: ['layout', 'title'],
}

/**
 * 云端 ERJ PPT 引擎工具（受「ERJ PPT 引擎」插件开关与登录态双门控）
 */
export const generatePresentationTool: ILocalTool = {
  name: 'generate_presentation',
  title: '生成或增量修订 PPT 演示文稿',
  readonly: false,
  source: 'cloud',
  definition: {
    type: 'function',
    function: {
      name: 'generate_presentation',
      description:
        '调用云端 ERJ PPT 引擎，将结构化 Slide DSL 渲染为原生可编辑 .pptx 与同源 16:9 交互 HTML 预览（单次消耗 30 积分，失败全额退还）。支持 create 新建与 patch 增量改页。',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['create', 'patch'] },
          basePresentationId: { type: 'string' },
          spec: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              subtitle: { type: 'string' },
              author: { type: 'string' },
              dateLabel: { type: 'string' },
              theme: { type: 'string', enum: THEME_IDS },
              customAccentHex: { type: 'string' },
              density: { type: 'string', enum: ['executive', 'detailed'] },
              visualMode: { type: 'string', enum: ['none', 'editorial', 'showcase'] },
              slides: { type: 'array', items: SLIDE_SCHEMA },
            },
            required: ['title', 'slides'],
          },
          patch: {
            type: 'object',
            properties: {
              updateTitle: { type: 'string' },
              updateSubtitle: { type: 'string' },
              updateTheme: { type: 'string', enum: THEME_IDS },
              updateCustomAccentHex: { type: 'string' },
              updateVisualMode: { type: 'string', enum: ['none', 'editorial', 'showcase'] },
              replaceSlides: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    slideIndex: { type: 'number' },
                    slide: SLIDE_SCHEMA,
                  },
                  required: ['slideIndex', 'slide'],
                },
              },
              appendSlides: { type: 'array', items: SLIDE_SCHEMA },
              removeSlideIndices: { type: 'array', items: { type: 'number' } },
            },
          },
        },
        required: [],
      },
    },
  },
  async execute(args, ctx) {
    if (!ctx.cloudSyncClient || !ctx.cloudSyncClient.hasCredentials()) {
      return {
        ok: false,
        summary: '未登录云端账号，无法调用 PPT 引擎',
        content: '请先在左下角登录主站账号后再使用 ERJ PPT 引擎生成演示文稿。',
      }
    }

    try {
      const record = await ctx.cloudSyncClient.executeCloudTool(
        {
          name: 'generate_presentation',
          args,
          sessionId: ctx.sessionId,
          toolCallId: ctx.toolCallId,
          pptStyle: ctx.pptStyle,
        },
        undefined,
        ctx.abortSignal,
        90_000,
      )

      if (record.result.status !== 'success') {
        return {
          ok: false,
          summary: record.result.error || 'PPT 生成失败',
          content: record.result.error || '云端 PPT 引擎返回失败状态',
        }
      }

      const output = record.result.output as {
        presentation?: SharedPresentationSummary
        message?: string
      } | null
      if (output?.presentation) {
        ctx.onPresentationGenerated?.(output.presentation)
      }

      return {
        ok: true,
        summary: output?.presentation
          ? `已生成「${output.presentation.title}」（${output.presentation.slideCount} 页，v${output.presentation.version}）`
          : '演示文稿生成完成',
        content: JSON.stringify(output ?? record.result.output, null, 2),
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        summary: `PPT 引擎调用失败：${msg}`,
        content: `调用云端 PPT 引擎失败：${msg}`,
      }
    }
  },
}
