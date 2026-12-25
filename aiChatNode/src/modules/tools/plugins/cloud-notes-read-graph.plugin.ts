import { Injectable, Optional } from '@nestjs/common';
import { CloudNotesIntegrationService } from '../../cloud-notes-integration/cloud-notes-integration.service';
import type {
  IToolPlugin,
  ToolExecutionContext,
  ToolExecutionResult,
  ToolMetadata,
} from '../types/tools.types';

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

/**
 * 囧人云笔记图谱深读工具插件
 * 允许模型在挂载云笔记对话中，依据 noteId 或标题/关键词主动拉取完整 Markdown 正文与 1-hop 出链/反链上下文
 */
@Injectable()
export class CloudNotesReadGraphPlugin implements IToolPlugin {
  readonly metadata: ToolMetadata = {
    id: 'cloud_notes_read_graph',
    name: 'cloud_notes_read_graph',
    title: '云笔记图谱深读',
    description:
      '读取用户绑定的囧人云笔记完整正文及其 1-hop 双向链接（出链摘要与反链引用，自动隔离加密安全箱）。支持传入 24 位 noteId，或直接传入标题/关键词 query 自动检索定位后深读。',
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
          description:
            '目标云笔记 24 位十六进制 ID（来源于云笔记检索上下文或双链邻居列表；如暂未知 ID 请改传 query）',
        },
        query: {
          type: 'string',
          description:
            '当未知 noteId 时，传入笔记标题或语义检索关键词，工具将自动定位最相关笔记并读取其全文与双链图谱',
        },
      },
      required: [],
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
    const rawNoteId = typeof args.noteId === 'string' ? args.noteId.trim() : '';
    const rawQuery = typeof args.query === 'string' ? args.query.trim() : '';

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

    if (!rawNoteId && !rawQuery) {
      return {
        status: 'error',
        output: null,
        durationMs: Date.now() - startTime,
        error: '参数 noteId 或 query 至少需提供一个',
      };
    }

    try {
      let resolvedNoteId = OBJECT_ID_RE.test(rawNoteId) ? rawNoteId : '';
      // 模型若将标题误填进 noteId 或主动传 query，先经 1024 维检索自动解析真实 noteId
      if (!resolvedNoteId) {
        const lookupKeyword = rawQuery || rawNoteId;
        const searchRes = await this.cloudNotesService.searchForUser(userId, {
          query: lookupKeyword,
          limit: 1,
          timeoutMs: 12000,
        });
        resolvedNoteId = String(searchRes.citations?.[0]?.noteId || '').trim();
        if (!resolvedNoteId) {
          return {
            status: 'error',
            output: null,
            durationMs: Date.now() - startTime,
            error: `未在个人云笔记（非加密区）中检索到与「${lookupKeyword}」匹配的笔记`,
          };
        }
      }

      const graph = await this.cloudNotesService.readNoteGraphForUser(
        userId,
        resolvedNoteId,
        8000,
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
