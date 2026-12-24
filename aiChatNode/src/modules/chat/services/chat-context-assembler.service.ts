import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { FilesService } from '../../files/files.service';
import {
  normalizeHexColor,
  PRESENTATION_THEMES,
} from '../../tools/services/presentation-themes';
import { ToolRegistryService } from '../../tools/tools.registry.service';
import type { PptStylePreference } from '../../tools/types/presentation.types';
import type { FileDataDto } from '../dto';
import type { ChatMessage as ChatRecord } from '../entities/chat.entity';
import type { FinalizedAssistantPayload } from '../types/chat-service.types';
import type {
  ChatMessage,
  CompletionResponse,
  MultimodalContent,
} from '../types/completion.types';
import { extractAssistantContent } from '../utils/assistant-content.util';

/**
 * 聊天上下文与工具提示词组装服务
 * 负责多模态附件校验/拼接、历史文档挂载、PPT 意图识别与工具声明挂载
 */
@Injectable()
export class ChatContextAssemblerService {
  private readonly logger = new Logger(ChatContextAssemblerService.name);

  readonly SUPPORTED_IMAGE_TYPES = [
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/bmp',
  ];

  private readonly DATA_PPT_TOOL_NAMES = [
    'inspect_spreadsheets',
    'query_spreadsheets',
    'generate_presentation',
  ] as const;

  private readonly DATA_PPT_SYSTEM_INSTRUCTION = [
    '【数据分析与演示文稿生成规范】',
    '- 遇到 Excel/CSV 表格数据分析需求时，严禁凭肉眼猜测或心算汇总数字：先一次调用 inspect_spreadsheets 探查全部表格结构，再用 1~3 次 query_spreadsheets 通过 join + groupBy + derivedMetrics（支持 pct 达成率/费用率、multiply+scale 计算毛利额、pct_of_total 计算占比）一次性算齐跨表指标，避免将零散四则运算拆成大量 calculator 调用。',
    '- 指标核实完毕后立即调用 generate_presentation 输出结构化 Slide DSL。积极组合 16 种高级商业版式制造视觉节奏：深色封面（cover）、章节过渡页（section_divider）、目录（agenda）、KPI 达成进度看板（kpi_grid，推荐传入 0~100 的 progress）、焦点指标大卡（hero_metric）、非对称 Bento 视觉网格（bento_grid，3~5 张 bentoItems）、原生图表洞察（chart_split，有预算/红线时可配 targetLine 基准虚线）、对比明细表（comparison_table）、双栏对比（two_column）、连接轨道路线图（timeline）、观点金句聚焦（quote_spotlight）、图文聚焦（image_text_split，左 56% 观点洞察 + 右 44% 定制视觉图）、转化漏斗图（funnel_flow，3~6 级转化阶段 + 右侧转化洞察，无真实数值时绝不虚构转化率）、分层架构图（layered_architecture，3~5 层积木栈 + 可选 1~2 条横切治理柱）、四象限战略矩阵（quadrant_matrix，双轴 2x2 结构化象限槽位，至多 1 个 highlight 核心象限）与总结建议（summary），确保每页核心数字均来自真实查询结果且不重复“核心结论：”前缀。',
    '- AI 定制配图规范：在精装（editorial，默认）或画报（showcase）模式下，为封面页（cover）与 1~2 页定性洞察/战略愿景页（使用 image_text_split 版式）撰写简洁英文 visualPrompt（描述具象建筑/材质/静物光影，严禁在画面中要求文字、字母或图表，并可附中文 visualCaption）。严禁在 kpi_grid / hero_metric / chart_split / comparison_table / timeline / funnel_flow / layered_architecture / quadrant_matrix 等数据与矢量信息图页设置 visualPrompt，确保商业数据与架构图清晰零干扰。',
    '- 可根据汇报气质挑选 8 套商业主题：editorial_cobalt（建筑画廊蓝）、obsidian_slate（深炭精密商务）、emerald_finance（翡翠财务研报）、warm_sand（暖砂编辑极简）、obsidian_gold（鎏金黑炭年报）、midnight_ocean（午夜深海科技）、crimson_research（绯红投研研报）、terracotta_atelier（暖陶艺术建筑）。',
    '- 当用户对已有 PPT 进行局部修改（如调整某页图表、改文案或改结构）时，优先使用 mode="patch" 并传入上一版返回的 basePresentationId 进行增量重渲染。',
  ].join('\n');

  constructor(
    private readonly filesService: FilesService,
    private readonly toolRegistryService: ToolRegistryService,
  ) {}

  /** 统计附件列表中受支持的图片数量 */
  countSupportedImages(files: FileDataDto[]): number {
    return files.filter((f) => this.SUPPORTED_IMAGE_TYPES.includes(f.type))
      .length;
  }

  /** 主聊天链路已收敛为 fileIds 引用，拦截 base64 内联文件 */
  ensureNoInlineFiles(files?: FileDataDto[]): void {
    if (!files || files.length === 0) {
      return;
    }

    throw new BadRequestException(
      '聊天接口已不再接受 base64 文件，请先调用 /files/upload 上传文件，再通过 fileIds 引用附件',
    );
  }

  /** 构建多模态与文档增强消息内容 */
  buildMultimodalContent(
    textContent: string,
    files?: FileDataDto[],
  ): string | MultimodalContent[] {
    if (!files || files.length === 0) {
      return textContent;
    }

    const imageParts: MultimodalContent[] = [];
    const documentBlocks: string[] = [];

    for (const file of files) {
      if (this.SUPPORTED_IMAGE_TYPES.includes(file.type)) {
        imageParts.push({
          type: 'image_url',
          image_url: {
            url: file.base64,
            detail: 'auto',
          },
        });
        this.logger.debug(`添加图片附件: ${file.name} (${file.type})`);
      } else if (file.extractedText && file.extractedText.trim()) {
        const charCount = file.charCount ?? file.extractedText.length;
        documentBlocks.push(
          `【附件文档：${file.name}（共 ${charCount} 字符）】\n\`\`\`\n${file.extractedText}\n\`\`\``,
        );
        this.logger.debug(`注入文档内容: ${file.name} (${charCount} 字符)`);
      }
    }

    const userPrompt = textContent?.trim() || '请分析上述附件内容';
    const combinedText =
      documentBlocks.length > 0
        ? `${documentBlocks.join('\n\n')}\n\n【用户提问】：\n${userPrompt}`
        : textContent;

    if (imageParts.length === 0) {
      return combinedText;
    }

    const contentParts: MultimodalContent[] = [...imageParts];
    if (combinedText && combinedText.trim()) {
      contentParts.push({
        type: 'text',
        text: combinedText,
      });
    }

    return contentParts;
  }

  /** 将历史消息中关联的已解析文档内容挂载至历史用户提问，支持同会话多轮追问 */
  formatHistoryUserMessage(msg: ChatRecord): string {
    const docBlocks = (msg.attachments || [])
      .filter((att) => Boolean(att.extractedText?.trim()))
      .map((att) => {
        const count = att.charCount ?? att.extractedText!.length;
        return `【附件文档：${att.originalName}（共 ${count} 字符）】\n\`\`\`\n${att.extractedText}\n\`\`\``;
      });

    if (docBlocks.length === 0) {
      return msg.userMessage;
    }

    return `${docBlocks.join('\n\n')}\n\n【用户提问】：\n${msg.userMessage}`;
  }

  /** 拆分模型返回内容中的思考过程与最终正文 */
  finalizeAssistantPayload(
    completion: Pick<CompletionResponse, 'content' | 'reasoning'>,
  ): FinalizedAssistantPayload {
    if (completion.reasoning) {
      return {
        content: completion.content,
        reasoning: completion.reasoning,
      };
    }

    const extracted = extractAssistantContent(completion.content);
    return {
      content: extracted.answer,
      reasoning: extracted.reasoning,
    };
  }

  private buildPptStyleInstruction(pptStyle?: PptStylePreference): string {
    if (!pptStyle) return '';
    const lines: string[] = [];
    if (pptStyle.theme && pptStyle.theme in PRESENTATION_THEMES) {
      const palette = PRESENTATION_THEMES[pptStyle.theme];
      lines.push(
        `- 用户在风格定制器中预设了默认主题 theme="${palette.id}"（${palette.label}），请优先使用该主题（若用户本轮消息中明确指定了其他风格，则以用户消息为准）。`,
      );
    }
    const accentHex = normalizeHexColor(pptStyle.customAccentHex);
    if (accentHex) {
      lines.push(
        `- 用户指定了品牌主色 customAccentHex="${accentHex}"，请在 generate_presentation 的 spec.customAccentHex 中原样传入。`,
      );
    }
    if (pptStyle.density === 'executive') {
      lines.push(
        '- 信息密度偏好：高管精简（spec.density="executive"），控制在 8~10 页，每页要点精炼至 3 条以内，强化 hero_metric / bento_grid / section_divider 视觉冲击力。',
      );
    } else if (pptStyle.density === 'detailed') {
      lines.push(
        '- 信息密度偏好：深度研报（spec.density="detailed"），展开 10~14 页，充分呈现分区域/分产品线明细表、图表目标基准线与路线图细节。',
      );
    }
    if (pptStyle.includeSpeakerNotes) {
      lines.push(
        '- 演讲词开关已开启：请为每一页（含封面与章节页）编写 1~2 句自然口语化、可直接上台讲述的演讲者备注，写入每页的 speakerNotes 字段。',
      );
    }
    if (pptStyle.visualMode === 'none') {
      lines.push(
        '- 配图档位：纯矢量极速模式（spec.visualMode="none"），全篇使用几何矢量卡片与原生图表排版，无需使用 image_text_split 或填写 visualPrompt。',
      );
    } else if (pptStyle.visualMode === 'showcase') {
      lines.push(
        '- 配图档位：画报精装模式（spec.visualMode="showcase"，最多 4 张定制配图）。请为 cover 页、1~2 页 image_text_split 战略/场景页以及关键 section_divider 章节页编写精炼的英文 visualPrompt（画廊级摄影或极简雕塑材质意象，严禁包含任何文字/数字/图表）。',
      );
    } else if (pptStyle.visualMode === 'editorial') {
      lines.push(
        '- 配图档位：精装配图模式（spec.visualMode="editorial"，2~3 张定制配图）。请为 cover 页与 1~2 页核心洞察页（采用 image_text_split 版式）编写简洁英文 visualPrompt 与中文 visualCaption，数据/图表/表格页保持纯净矢量排版。',
      );
    }
    return lines.length > 0
      ? `\n\n【用户预设 PPT 风格偏好】\n${lines.join('\n')}`
      : '';
  }

  private isSpreadsheetFilename(name?: string): boolean {
    const lower = (name || '').toLowerCase();
    return (
      lower.endsWith('.xlsx') ||
      lower.endsWith('.xls') ||
      lower.endsWith('.csv')
    );
  }

  private hasPresentationIntent(message: string): boolean {
    const lower = (message || '').toLowerCase();
    return /(ppt|pptx|幻灯片|演示文稿|汇报材料|汇报稿|复盘报告)/.test(lower);
  }

  /** 合并工具配置并在检测到表格附件或 PPT 意图时自动挂载数据分析与演示文稿引擎 */
  async resolveAgentToolsAndPrompt(params: {
    userId: string;
    sessionId?: string;
    userMessage: string;
    attachmentIds: string[];
    fileDataForAI: FileDataDto[];
    enabledTools?: string[] | null;
    roleTools?: string[] | null;
    pptStyle?: PptStylePreference;
    messages: ChatMessage[];
  }): Promise<{
    openAiTools: Array<{
      type: 'function';
      function: { name: string; description: string; parameters: any };
    }>;
    mergedTools: string[];
    isDataPptActive: boolean;
  }> {
    const baseTools = new Set([
      ...(params.enabledTools || []),
      ...(params.roleTools || []),
    ]);

    let hasSpreadsheet = params.fileDataForAI.some((f) =>
      this.isSpreadsheetFilename(f.name),
    );
    if (
      !hasSpreadsheet &&
      params.sessionId &&
      typeof this.filesService.findUserSpreadsheetAttachments === 'function'
    ) {
      const existingSheets =
        await this.filesService.findUserSpreadsheetAttachments({
          userId: params.userId,
          sessionId: params.sessionId,
          attachmentIds: params.attachmentIds,
        });
      hasSpreadsheet = existingSheets.length > 0;
    }

    const explicitDataTool = this.DATA_PPT_TOOL_NAMES.some((t) =>
      baseTools.has(t),
    );
    const isDataPptActive =
      hasSpreadsheet ||
      explicitDataTool ||
      this.hasPresentationIntent(params.userMessage);

    if (isDataPptActive) {
      for (const toolName of this.DATA_PPT_TOOL_NAMES) {
        baseTools.add(toolName);
      }
      const pptInstruction = `${this.DATA_PPT_SYSTEM_INSTRUCTION}${this.buildPptStyleInstruction(params.pptStyle)}`;
      const sysIdx = params.messages.findIndex((m) => m.role === 'system');
      if (sysIdx >= 0) {
        const prevContent = params.messages[sysIdx].content;
        const prevContentText =
          typeof prevContent === 'string'
            ? prevContent
            : JSON.stringify(prevContent);
        params.messages[sysIdx] = {
          ...params.messages[sysIdx],
          content: `${prevContentText}\n\n${pptInstruction}`,
        };
      } else {
        params.messages.unshift({
          role: 'system',
          content: pptInstruction,
        });
      }
    }

    const mergedTools = Array.from(baseTools);
    const openAiTools = mergedTools.length
      ? this.toolRegistryService.toOpenAITools(mergedTools)
      : [];

    return { openAiTools, mergedTools, isDataPptActive };
  }

  /** 整合联网搜索、RAG 上下文附图与用户提问 */
  assembleFinalUserContent(params: {
    userContent: string | MultimodalContent[];
    ragContext: {
      promptText: string;
      visualParts: MultimodalContent[];
    };
    webSearchContextPrompt?: string;
  }): string | MultimodalContent[] {
    const { userContent, ragContext, webSearchContextPrompt } = params;
    const hasRagVisuals = ragContext.visualParts.length > 0;

    if (!hasRagVisuals && typeof userContent === 'string') {
      let text = userContent;
      if (ragContext.promptText) {
        text = `${ragContext.promptText}\n\n${text}`;
      }
      if (webSearchContextPrompt) {
        text = `${webSearchContextPrompt}\n\n【用户提问】：\n${text}`;
      }
      return text;
    }

    const parts: MultimodalContent[] = [];
    if (webSearchContextPrompt) {
      parts.push({
        type: 'text',
        text: `${webSearchContextPrompt}\n\n【用户提问】：`,
      });
    }
    if (ragContext.promptText) {
      parts.push({ type: 'text', text: `${ragContext.promptText}\n\n` });
    }
    if (hasRagVisuals) {
      parts.push(...ragContext.visualParts);
    }
    if (typeof userContent === 'string') {
      if (userContent) {
        parts.push({ type: 'text', text: userContent });
      }
    } else {
      parts.push(...userContent);
    }

    return parts;
  }
}
