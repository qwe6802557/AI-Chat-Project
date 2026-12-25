import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { ChatMessage } from '../../chat/entities/chat.entity';
import { AgentCoreProfile } from '../../memory/entities/agent-core-profile.entity';
import { AgentDailyMemory } from '../../memory/entities/agent-daily-memory.entity';
import { MemoryLlmService } from '../../memory/services/memory-llm.service';
import { CloudNotesIntegrationService } from '../cloud-notes-integration.service';
import { buildIsoWeekKey } from '../constants/cloud-notes-distill.constants';
import { UserCloudNotesBinding } from '../entities/user-cloud-notes-binding.entity';

interface DistilledWeeklyMarkdownPayload extends Record<string, unknown> {
  title?: string;
  markdown?: string;
  highlights?: string[];
  linkedTopics?: string[];
}

export interface DistillMemoryToCloudNotesOptions {
  days?: number;
  notebookId?: string;
  folderName?: string;
  dryRun?: boolean;
  title?: string;
  markdown?: string;
}

export interface DistillMemoryToCloudNotesResult {
  skipped?: boolean;
  reason?: string;
  preview: boolean;
  weekKey: string;
  title: string;
  markdown: string;
  noteId?: string;
  action?: 'created' | 'appended' | 'overwritten';
  notebookName?: string;
  folderName?: string;
  stats: {
    days: number;
    dailyMemoryCount: number;
    chatTurnCount: number;
    hasCoreProfile: boolean;
  };
}

const MAX_DAILY_MEMORIES = 80;
const MAX_CHAT_TURNS = 15;
const MAX_CHAT_SNIPPET_CHARS = 500;
const TRIVIAL_MESSAGE_MIN_LENGTH = 12;
const DEFAULT_LLM_DISTILL_TIMEOUT_MS = 20_000;

function formatShortDate(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${m}/${d}`;
}

/**
 * Memory Vault → Cloud-Notes「热 / 冷记忆分层」结构化蒸馏引擎
 * 将近期高频情境记忆（Layer 2）、长期核心画像（Layer 3）与高价值对话提炼为结构化 Markdown 周报并幂等落库云笔记
 */
@Injectable()
export class CloudNotesMemoryDistillerService {
  private readonly logger = new Logger(CloudNotesMemoryDistillerService.name);

  constructor(
    @InjectRepository(UserCloudNotesBinding)
    private readonly bindingRepo: Repository<UserCloudNotesBinding>,
    @InjectRepository(AgentDailyMemory)
    private readonly dailyMemoryRepo: Repository<AgentDailyMemory>,
    @InjectRepository(AgentCoreProfile)
    private readonly coreProfileRepo: Repository<AgentCoreProfile>,
    @InjectRepository(ChatMessage)
    private readonly chatMessageRepo: Repository<ChatMessage>,
    private readonly cloudNotesService: CloudNotesIntegrationService,
    @Optional()
    private readonly memoryLlmService?: MemoryLlmService,
  ) {}

  /**
   * 扫描开启周度自动蒸馏且符合当天星期或已超过 6 天未蒸馏的活跃绑定用户
   */
  async listDueAutoDistillUsers(now = new Date()): Promise<string[]> {
    const bindings = await this.bindingRepo.find({
      where: { isEnabled: true, distillEnabled: true },
      select: ['userId', 'distillWeekday', 'lastDistilledAt'],
    });

    const sixDaysAgoMs = now.getTime() - 6 * 24 * 60 * 60 * 1000;
    const dueIds: string[] = [];

    for (const b of bindings) {
      if (b.lastDistilledAt && b.lastDistilledAt.getTime() > sixDaysAgoMs) {
        continue;
      }
      dueIds.push(b.userId);
    }

    return dueIds;
  }

  /**
   * 执行单用户的热记忆 → 冷知识 Markdown 周报蒸馏（支持 dryRun 预览）
   */
  async distillUserMemoryToCloudNotes(
    userId: string,
    options: DistillMemoryToCloudNotesOptions = {},
  ): Promise<DistillMemoryToCloudNotesResult> {
    const days = Math.max(1, Math.min(30, Math.floor(options.days ?? 7)));
    const dryRun = Boolean(options.dryRun);
    const now = new Date();
    const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const weekKey = buildIsoWeekKey(now);
    const defaultTitle = `AI 记忆周报 · ${weekKey} (${formatShortDate(since)} - ${formatShortDate(now)})`;

    const binding = await this.bindingRepo.findOne({ where: { userId } });
    if (!dryRun && (!binding || !binding.isEnabled)) {
      throw new Error(
        '尚未绑定或未启用囧人云笔记，请先在「个人中心 → 云笔记联动」完成绑定',
      );
    }

    const [dailyMemories, coreProfile, recentMessages] = await Promise.all([
      this.dailyMemoryRepo.find({
        where: { userId, createdAt: MoreThanOrEqual(since) },
        order: { createdAt: 'ASC' },
        take: MAX_DAILY_MEMORIES,
      }),
      this.coreProfileRepo.findOne({ where: { userId } }),
      this.chatMessageRepo.find({
        where: { userId, createdAt: MoreThanOrEqual(since) },
        select: ['id', 'userMessage', 'aiMessage', 'model', 'createdAt'],
        order: { createdAt: 'DESC' },
        take: 40,
      }),
    ]);

    const highValueTurns = recentMessages
      .filter(
        (m) =>
          (m.userMessage?.trim().length || 0) >= TRIVIAL_MESSAGE_MIN_LENGTH &&
          (m.aiMessage?.trim().length || 0) >= 60,
      )
      .slice(0, MAX_CHAT_TURNS)
      .reverse();

    const stats = {
      days,
      dailyMemoryCount: dailyMemories.length,
      chatTurnCount: highValueTurns.length,
      hasCoreProfile: Boolean(coreProfile?.rawSummary?.trim()),
    };

    const presetMarkdown = !dryRun ? options.markdown?.trim() : '';
    let finalTitle = defaultTitle;
    let finalMarkdown = '';

    if (presetMarkdown) {
      finalTitle = options.title?.trim().slice(0, 140) || defaultTitle;
      finalMarkdown = presetMarkdown;
    } else {
      if (dailyMemories.length === 0 && highValueTurns.length === 0) {
        return {
          skipped: true,
          reason: `近 ${days} 天内暂无可沉淀的新增情境记忆或高价值对话`,
          preview: dryRun,
          weekKey,
          title: defaultTitle,
          markdown: '',
          stats,
        };
      }

      const generated = await this.synthesizeStructuredMarkdown({
        defaultTitle,
        weekKey,
        days,
        dailyMemories,
        coreProfile,
        highValueTurns,
      });

      finalTitle = generated.title || defaultTitle;
      finalMarkdown = generated.markdown;
    }

    if (dryRun) {
      return {
        preview: true,
        weekKey,
        title: finalTitle,
        markdown: finalMarkdown,
        folderName:
          options.folderName?.trim() ||
          binding?.distillFolderName ||
          'AI 记忆周报',
        stats,
      };
    }

    const targetNotebookId =
      options.notebookId?.trim() ||
      binding?.distillNotebookId ||
      binding?.defaultNotebookId ||
      undefined;
    const targetFolder =
      options.folderName?.trim() || binding?.distillFolderName || 'AI 记忆周报';
    const clientId = `erj_distill_${userId}_${weekKey}`;

    const upserted = await this.cloudNotesService.upsertNoteForUser(userId, {
      notebookId: targetNotebookId,
      folder: targetFolder,
      title: finalTitle,
      content: finalMarkdown,
      mode: 'overwrite',
      clientId,
    });

    const noteId = String(upserted.note?._id || upserted.note?.id || '');
    if (binding) {
      await this.bindingRepo
        .update(
          { id: binding.id },
          {
            lastDistilledAt: now,
            lastDistilledNoteId: noteId || null,
            lastDistilledTitle: upserted.note?.title || finalTitle,
          },
        )
        .catch(() => undefined);
    }

    this.logger.log(
      `[MemoryDistill] 用户 ${userId} 完成热冷记忆蒸馏 -> 《${finalTitle}》(${upserted.action}, noteId=${noteId})`,
    );

    return {
      preview: false,
      weekKey,
      title: upserted.note?.title || finalTitle,
      markdown: finalMarkdown,
      noteId,
      action: upserted.action,
      notebookName: upserted.notebook?.name,
      folderName: upserted.folder?.name || targetFolder,
      stats,
    };
  }

  private async synthesizeStructuredMarkdown(params: {
    defaultTitle: string;
    weekKey: string;
    days: number;
    dailyMemories: AgentDailyMemory[];
    coreProfile: AgentCoreProfile | null;
    highValueTurns: ChatMessage[];
  }): Promise<{ title: string; markdown: string }> {
    const {
      defaultTitle,
      weekKey,
      days,
      dailyMemories,
      coreProfile,
      highValueTurns,
    } = params;

    if (this.memoryLlmService) {
      try {
        const memoryLines = dailyMemories
          .map(
            (m) =>
              `- [${m.dateKey}][${m.source}/${m.category}] ${m.content.trim()}`,
          )
          .join('\n');

        const chatLines = highValueTurns
          .map((turn, idx) => {
            const q = (turn.userMessage || '')
              .trim()
              .slice(0, 220)
              .replace(/\s+/g, ' ');
            const a = (turn.aiMessage || '')
              .trim()
              .slice(0, MAX_CHAT_SNIPPET_CHARS)
              .replace(/\s+/g, ' ');
            return `${idx + 1}. 问：${q}\n   答摘要：${a}`;
          })
          .join('\n');

        const systemPrompt = `你是一名资深个人知识架构师，负责将用户近 ${days} 天在 ERJ Chat 与 ERJ Code 中产生的“热记忆”（日常情境记忆 + 高价值对话片段）蒸馏为一份可直接归档到「囧人云笔记」的长期结构化 Markdown 周报。

严格要求：
1. 去噪与结构化：去除寒暄和重复内容，提炼真正可复用的技术决策、架构方案、踩坑复盘与待办。
2. Markdown 章节清晰，固定包含：
   - ## 本周核心进展与关键决策
   - ## 技术踩坑与可复用经验
   - ## 待办事项与后续跟进（使用 Markdown 复选框 - [ ]）
   - ## 长期认知与偏好变化
   - ## 建议关联双链（如涉及明确专题，用 [[专题名]] 语法标出 2-5 个双链线索）
3. 风格客观凝练，不使用 Emoji，不编造未在素材中出现的事实。
4. 必须输出严格合法 JSON 对象：
{
  "title": "${defaultTitle}",
  "markdown": "## 本周核心进展与关键决策\\n..."
}`;

        const userPrompt = `【统计周期】近 ${days} 天（${weekKey}）

【长期核心画像摘要 (Layer 3)】
${coreProfile?.rawSummary || '暂无'}

【日常工作情境记忆 (Layer 2，共 ${dailyMemories.length} 条)】
${memoryLines || '暂无'}

【近期高价值对话精选（共 ${highValueTurns.length} 轮）】
${chatLines || '暂无'}`;

        const timeoutMs =
          Number(process.env.CLOUD_NOTES_DISTILL_LLM_TIMEOUT_MS) ||
          DEFAULT_LLM_DISTILL_TIMEOUT_MS;
        let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
        const llmPromise =
          this.memoryLlmService.completeJson<DistilledWeeklyMarkdownPayload>(
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            {
              preferredModelEnvKey: 'MEMORY_DISTILLER_MODEL',
              temperature: 0.2,
            },
          );
        // 避免超时后悬挂的底层 Promise 触发 UnhandledRejection
        llmPromise.catch(() => undefined);

        const res = await Promise.race([
          llmPromise,
          new Promise<never>((_, reject) => {
            timeoutHandle = setTimeout(() => {
              reject(new Error(`LLM 蒸馏超时 (${timeoutMs}ms)`));
            }, timeoutMs);
          }),
        ]).finally(() => {
          if (timeoutHandle) {
            clearTimeout(timeoutHandle);
          }
        });

        const md = typeof res.markdown === 'string' ? res.markdown.trim() : '';
        if (md.length >= 40) {
          const footer = `\n\n---\n> 由 ERJ Chat Memory Vault 热冷记忆分层引擎自动蒸馏 · 周期 ${weekKey}（覆盖 ${dailyMemories.length} 条情境记忆与 ${highValueTurns.length} 轮高价值对话）`;
          return {
            title:
              typeof res.title === 'string' && res.title.trim()
                ? res.title.trim().slice(0, 140)
                : defaultTitle,
            markdown: `${md}${footer}`,
          };
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `[MemoryDistill] LLM 蒸馏异常，已回退为确定性结构化模板: ${msg}`,
        );
      }
    }

    return {
      title: defaultTitle,
      markdown: this.buildDeterministicFallbackMarkdown(params),
    };
  }

  private buildDeterministicFallbackMarkdown(params: {
    weekKey: string;
    days: number;
    dailyMemories: AgentDailyMemory[];
    coreProfile: AgentCoreProfile | null;
    highValueTurns: ChatMessage[];
  }): string {
    const { weekKey, days, dailyMemories, coreProfile, highValueTurns } =
      params;
    const decisions = dailyMemories.filter((m) => m.category === 'decision');
    const todos = dailyMemories.filter((m) => m.category === 'todo');
    const facts = dailyMemories.filter(
      (m) => m.category === 'fact' || m.category === 'preference',
    );

    const sections: string[] = [];

    sections.push('## 本周核心进展与关键决策');
    if (decisions.length > 0) {
      decisions.forEach((d) =>
        sections.push(`- [${d.dateKey}] ${d.content.trim()}`),
      );
    } else if (highValueTurns.length > 0) {
      highValueTurns
        .slice(0, 6)
        .forEach((t) =>
          sections.push(
            `- ${(t.userMessage || '').trim().slice(0, 120).replace(/\s+/g, ' ')}`,
          ),
        );
    } else {
      sections.push('- 本周期暂未记录显式决策条目。');
    }

    sections.push('', '## 事实沉淀与偏好更新');
    if (facts.length > 0) {
      facts.forEach((f) =>
        sections.push(`- [${f.dateKey}][${f.category}] ${f.content.trim()}`),
      );
    } else {
      sections.push('- 暂无新增偏好或长期事实。');
    }

    sections.push('', '## 待办事项与后续跟进');
    if (todos.length > 0) {
      todos.forEach((t) =>
        sections.push(`- [ ] [${t.dateKey}] ${t.content.trim()}`),
      );
    } else {
      sections.push('- [ ] 复盘本周关键任务并补充下一步行动项');
    }

    if (coreProfile?.rawSummary?.trim()) {
      sections.push('', '## 当前核心画像快照', coreProfile.rawSummary.trim());
    }

    sections.push(
      '',
      '---',
      `> 由 ERJ Chat Memory Vault 归档 · 周期 ${weekKey}（近 ${days} 天，覆盖 ${dailyMemories.length} 条情境记忆与 ${highValueTurns.length} 轮高价值对话）`,
    );

    return sections.join('\n');
  }
}
