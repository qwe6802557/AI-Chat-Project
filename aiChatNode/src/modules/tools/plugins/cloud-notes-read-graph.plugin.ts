import { Injectable, Optional } from '@nestjs/common';
import { CloudNotesIntegrationService } from '../../cloud-notes-integration/cloud-notes-integration.service';
import type {
  IToolPlugin,
  ToolExecutionContext,
  ToolExecutionResult,
  ToolMetadata,
} from '../types/tools.types';

/**
 * 囧人云笔记图谱深读工具插件
 * 允许模型在挂载云笔记对话中，依据检索结果的 noteId 主动拉取完整 Markdown 正文与 1-hop 出链/反链上下文
 */
@Injectable()
export class CloudNotesReadGraphPlugin implements IToolPlugin {
  readonly metadata: ToolMetadata = {
    id: 'cloud_notes_read_graph',
    name: 'cloud_notes_read_graph',
    title: '云笔记图谱深读',
    description:
      '按 noteId 读取用户绑定的囧人云笔记完整正文及其 1-hop 双向链接（出链摘要与反链引用，自动隔离加密安全箱）。仅在已有云笔记检索切片不足或需要展开关联笔记时调用。',
    icon: 'BookOpen',
    category: 'data',
    supportsPresetMode: false,
    supportsFunctionCall: true,
    riskLevel: 'low',
    parametersSchema: {
      type: 'object',
      properties: {
        noteId: {
          type: 'string',
          description: '目标云笔记 ID（来源于云笔记检索上下文或双链邻居列表）',
        },
      },
      required: ['noteId'],
    },
  };

  constructor(
    @Optional()
    private readonly cloudNotesService?: CloudNotesIntegrationService,
  ) {}

  async execute(
    args: Record<string, unknown>,
    context?: ToolExecutionContext,
  ): Promise<ToolExecutionResult> {
    const startTime = Date.now();
    const userId = context?.userId?.trim();
    const noteId = typeof args.noteId === 'string' ? args.noteId.trim() : '';

    if (!this.cloudNotesService) {
      return {
        status: 'error',
        output: null,
        durationMs: Date.now() - startTime,
        error: '云笔记集成服务暂不可用',
      };
    }

    if (!userId) {
      return {
        status: 'error',
        output: null,
        durationMs: Date.now() - startTime,
        error: '缺少用户身份上下文，无法读取个人云笔记',
      };
    }

    if (!noteId) {
      return {
        status: 'error',
        output: null,
        durationMs: Date.now() - startTime,
        error: '参数 noteId 不能为空',
      };
    }

    try {
      const graph = await this.cloudNotesService.readNoteGraphForUser(
        userId,
        noteId,
        7000,
      );

      const contentTruncated =
        graph.note.content.length > 6000
          ? `${graph.note.content.slice(0, 6000)}\n\n...（正文较长已截断）`
          : graph.note.content;

      return {
        status: 'success',
        durationMs: Date.now() - startTime,
        output: {
          noteId: graph.note.id,
          title: graph.note.title,
          notebookName: graph.note.notebookName,
          content: contentTruncated,
          outlinks: graph.outlinks.slice(0, 8),
          backlinks: graph.backlinks.slice(0, 8),
          unresolvedLinks: graph.note.unresolvedLinks.slice(0, 10),
        },
      };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      return {
        status: 'error',
        output: null,
        durationMs: Date.now() - startTime,
        error: errMsg,
      };
    }
  }
}
