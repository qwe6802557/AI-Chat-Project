import type { ToolMetadata } from '../types/tools.types';

const THEME_IDS_ENUM = [
  'editorial_cobalt',
  'obsidian_slate',
  'emerald_finance',
  'warm_sand',
  'obsidian_gold',
  'midnight_ocean',
  'crimson_research',
  'terracotta_atelier',
];

const QUADRANT_CELL_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    badge: { type: 'string' },
    highlight: { type: 'boolean' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          detail: { type: 'string' },
          tag: { type: 'string' },
        },
        required: ['title'],
      },
    },
  },
  required: ['title', 'items'],
};

/** 单页 Slide DSL 共享参数 Schema（供 create 与 patch 共用） */
const SLIDE_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    layout: {
      type: 'string',
      enum: [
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
      ],
    },
    kicker: { type: 'string' },
    title: { type: 'string' },
    subtitle: { type: 'string' },
    bullets: { type: 'array', items: { type: 'string' } },
    kpis: {
      type: 'array',
      description:
        'kpi_grid（最多 4 张）或 hero_metric（第 1 张为焦点大卡，其余 1~2 张为辅助卡）专用 KPI 列表',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          value: {
            type: 'string',
            description: '含单位的展示值，如 "2,850 万元" 或 "106.7%"',
          },
          delta: {
            type: 'string',
            description: '同比/较预算变化，如 "+6.7% vs 预算"',
          },
          trend: { type: 'string', enum: ['up', 'down', 'neutral'] },
          hint: { type: 'string', description: '补充说明' },
          progress: {
            type: 'number',
            description: '可选 0~100 达成率进度条百分比',
          },
        },
        required: ['label', 'value'],
      },
    },
    chart: {
      type: 'object',
      description: 'chart_split 版式专用原生图表配置',
      properties: {
        chartType: {
          type: 'string',
          enum: ['bar', 'bar_horizontal', 'line', 'pie'],
        },
        title: { type: 'string' },
        unit: { type: 'string' },
        categories: {
          type: 'array',
          items: { type: 'string' },
          description: 'X 轴类目名称数组',
        },
        series: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              values: {
                type: 'array',
                items: { type: 'number' },
                description: '与 categories 等长的数值数组',
              },
            },
            required: ['name', 'values'],
          },
        },
        targetLine: {
          type: 'object',
          description: '可选目标基准参考虚线（如预算达标线、利润率红线）',
          properties: {
            value: { type: 'number' },
            label: { type: 'string' },
          },
          required: ['value'],
        },
      },
      required: ['chartType', 'categories', 'series'],
    },
    table: {
      type: 'object',
      description: 'comparison_table 版式专用二维数据表',
      properties: {
        headers: { type: 'array', items: { type: 'string' } },
        rows: {
          type: 'array',
          items: { type: 'array', items: { type: 'string' } },
        },
        highlightColumn: {
          type: 'number',
          description: '需要高亮的列下标（从 0 开始）',
        },
      },
      required: ['headers', 'rows'],
    },
    columns: {
      type: 'array',
      description: 'two_column 版式专用左右两栏对比',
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
      description: 'timeline 版式专用阶段路线图（3~5 步）',
      items: {
        type: 'object',
        properties: {
          phase: {
            type: 'string',
            description: '阶段/时间标识，如 "10月" 或 "阶段一"',
          },
          title: { type: 'string' },
          detail: { type: 'string', description: '该阶段具体举措与量化目标' },
        },
        required: ['phase', 'title', 'detail'],
      },
    },
    bentoItems: {
      type: 'array',
      description:
        'bento_grid 版式专用非对称视觉卡片（3~5 张，可设 highlight=true 突出主卡）',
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
    funnel: {
      type: 'object',
      description:
        'funnel_flow 版式专用转化漏斗配置（3~6 个递进阶段，严禁捏造数值或转化率）',
      properties: {
        stages: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: {
                type: 'string',
                description: '阶段名称，如 "曝光触达" / "注册激活"',
              },
              value: {
                type: 'string',
                description: '含单位的展示数值，如 "12.5 万"',
              },
              numericValue: {
                type: 'number',
                description: '可选真实正数值，用于确定性计算相邻转化率',
              },
              conversionRate: {
                type: 'string',
                description: '可选显式阶段转化率，如 "32.4%"',
              },
              note: { type: 'string', description: '可选简短阶段备注' },
            },
            required: ['label'],
          },
        },
        summaryLabel: {
          type: 'string',
          description: '可选总体转化率指标标题',
        },
        summaryValue: {
          type: 'string',
          description: '可选总体转化率数值',
        },
      },
      required: ['stages'],
    },
    architecture: {
      type: 'object',
      description:
        'layered_architecture 版式专用分层架构配置（3~5 层积木栈 + 可选 1~2 条横切治理柱）',
      properties: {
        layers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: {
                type: 'string',
                description: '层级名称，如 "体验交互层" / "模型编排层"',
              },
              subtitle: { type: 'string', description: '可选层级一句话职责' },
              highlight: {
                type: 'boolean',
                description: '是否高亮为核心能力层（整页最多 1 层）',
              },
              modules: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    detail: { type: 'string' },
                    tag: { type: 'string' },
                  },
                  required: ['name'],
                },
              },
            },
            required: ['name', 'modules'],
          },
        },
        crossCuttingPillars: {
          type: 'array',
          description:
            '可选 1~2 条纵贯各层的横切治理柱（如安全合规、可观测性）',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              items: { type: 'array', items: { type: 'string' } },
            },
            required: ['title'],
          },
        },
      },
      required: ['layers'],
    },
    quadrant: {
      type: 'object',
      description:
        'quadrant_matrix 版式专用结构化 2x2 四象限战略矩阵（严禁标签重叠）',
      properties: {
        xAxisLabel: {
          type: 'string',
          description: '横向 X 轴维度名称，如 "实施可行性"',
        },
        yAxisLabel: {
          type: 'string',
          description: '纵向 Y 轴维度名称，如 "商业价值"',
        },
        xLowLabel: { type: 'string' },
        xHighLabel: { type: 'string' },
        yLowLabel: { type: 'string' },
        yHighLabel: { type: 'string' },
        topLeft: QUADRANT_CELL_SCHEMA,
        topRight: QUADRANT_CELL_SCHEMA,
        bottomLeft: QUADRANT_CELL_SCHEMA,
        bottomRight: QUADRANT_CELL_SCHEMA,
      },
      required: [
        'xAxisLabel',
        'yAxisLabel',
        'topLeft',
        'topRight',
        'bottomLeft',
        'bottomRight',
      ],
    },
    quoteAuthor: {
      type: 'string',
      description: 'quote_spotlight 版式专用引语出处或署名',
    },
    speakerNotes: {
      type: 'string',
      description:
        '本页演讲者备注（写入 .pptx 原生 Notes 并在 HTML 放映器提词器展示）',
    },
    visualPrompt: {
      type: 'string',
      description:
        '定制配图英文场景描述（仅用于 cover、image_text_split 以及 showcase 模式的 section_divider；严禁填写在数据/图表/表格/KPI/时间轴页，且画面严禁包含文字或图表）',
    },
    visualCaption: {
      type: 'string',
      description: 'image_text_split 版式右侧视觉卡片下方的简短中文图注',
    },
    takeaway: { type: 'string' },
    sourceNote: { type: 'string' },
  },
  required: ['layout', 'title'],
};

/** generate_presentation 工具元数据与参数定义 */
export const PRESENTATION_GENERATOR_METADATA: ToolMetadata = {
  id: 'generate_presentation',
  name: 'generate_presentation',
  title: 'PPT 生成引擎',
  description:
    '将结构化 Slide DSL 渲染为 100% 原生可编辑 .pptx 演示文稿与同源 16:9 在线放映预览（单次消耗 30 积分，失败自动全额退还）。支持新建（mode="create"）以及传入 basePresentationId 做局部修改（mode="patch"）。',
  icon: 'ppt',
  category: 'data',
  supportsPresetMode: false,
  supportsFunctionCall: true,
  riskLevel: 'low',
  parametersSchema: {
    type: 'object',
    properties: {
      mode: {
        type: 'string',
        enum: ['create', 'patch'],
        description:
          'create 表示新建 PPT；patch 表示基于已有 PPT 做局部增量更新',
      },
      basePresentationId: {
        type: 'string',
        description:
          'mode="patch" 时必填，传入上一版返回结果中的 presentationId',
      },
      spec: {
        type: 'object',
        description: 'mode="create" 时必填的完整演示文稿规格',
        properties: {
          title: { type: 'string' },
          subtitle: { type: 'string' },
          author: { type: 'string' },
          dateLabel: { type: 'string' },
          theme: {
            type: 'string',
            enum: THEME_IDS_ENUM,
          },
          customAccentHex: {
            type: 'string',
            description: '可选自定义品牌主色（#RRGGBB）',
          },
          density: {
            type: 'string',
            enum: ['executive', 'detailed'],
            description: '信息密度：executive 高管精简 / detailed 深度研报',
          },
          visualMode: {
            type: 'string',
            enum: ['none', 'editorial', 'showcase'],
            description:
              'AI 配图视觉档位：none 纯矢量极速 / editorial 精装配图（默认，2~3 张）/ showcase 画报配图（最多 4 张，含章节氛围底图）',
          },
          slides: {
            type: 'array',
            items: SLIDE_ITEM_SCHEMA,
          },
        },
        required: ['title', 'slides'],
      },
      patch: {
        type: 'object',
        description: 'mode="patch" 时必填的局部修改指令',
        properties: {
          updateTitle: { type: 'string' },
          updateSubtitle: { type: 'string' },
          updateTheme: {
            type: 'string',
            enum: THEME_IDS_ENUM,
          },
          updateCustomAccentHex: {
            type: 'string',
            description:
              '可选新品牌主色（#RRGGBB）；传空字符串可清除自定义品牌色',
          },
          updateVisualMode: {
            type: 'string',
            enum: ['none', 'editorial', 'showcase'],
            description: '可选切换配图视觉档位',
          },
          replaceSlides: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                slideIndex: {
                  type: 'number',
                  description: '要替换的页下标（从 0 开始）',
                },
                slide: SLIDE_ITEM_SCHEMA,
              },
              required: ['slideIndex', 'slide'],
            },
          },
          appendSlides: { type: 'array', items: SLIDE_ITEM_SCHEMA },
          removeSlideIndices: { type: 'array', items: { type: 'number' } },
        },
      },
    },
    required: [],
  },
};
