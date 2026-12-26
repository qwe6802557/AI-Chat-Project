import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { RedisService } from '../../../common/redis/redis.service';
import { AIClientService } from '../../chat/services/ai-client.service';
import { CreditsService } from '../../credits/credits.service';
import {
  CreditBusinessType,
  DEFAULT_PPT_CREDIT_COST,
} from '../../credits/types/credits.types';
import { FilesService } from '../../files/files.service';
import { extractJsonFromLlmOutput } from '../../memory/utils/memory-json.util';
import { PresentationRendererService } from '../../tools/services/presentation-renderer.service';
import { resolveThemePalette } from '../../tools/services/presentation-themes';
import { PresentationVisualService } from '../../tools/services/presentation/presentation-visual.service';
import type {
  PresentationSpec,
  PresentationThemeId,
  PresentationVisualMode,
} from '../../tools/types/presentation.types';
import { synthesizeWithEdgeTts } from '../../voice/providers/edge-tts.provider';
import { VoiceService } from '../../voice/voice.service';
import type { SearchSource } from '../../web-search/types/web-search.types';
import { WebSearchService } from '../../web-search/web-search.service';
import type {
  GatewayFactCheckDto,
  GatewayPresentationFromMarkdownDto,
  GatewaySpeechDto,
} from '../dto/gateway-tools.dto';
import type { GatewayClientPrincipal } from '../guards/gateway-auth.guard';
import {
  buildFallbackPresentationSpecFromMarkdown,
  extractFallbackFactCheckQueries,
  markdownToSpokenScript,
  splitTextForTts,
} from '../helpers/gateway-heavy-tools.helper';

export type GatewayPptJobStatus =
  | 'queued'
  | 'planning'
  | 'rendering'
  | 'completed'
  | 'failed';

export interface GatewayPptJobPresentationResult {
  presentationId: string;
  title: string;
  subtitle?: string;
  theme: PresentationThemeId;
  themeLabel: string;
  accentColor: string;
  visualMode: PresentationVisualMode;
  slideCount: number;
  sizeBytes: number;
  fileName: string;
  previewPath: string;
  downloadPath: string;
  previewUrl: string;
  downloadUrl: string;
  creditsCharged: number;
  createdAt: string;
}

export interface GatewayPptJobRecord {
  jobId: string;
  ownerKey: string;
  status: GatewayPptJobStatus;
  progress: number;
  stageLabel: string;
  title: string;
  result?: GatewayPptJobPresentationResult;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FactCheckFinding {
  claim: string;
  status: 'verified' | 'outdated' | 'supplemented' | 'uncertain';
  correction: string;
  sourceIds: number[];
}

export interface GatewayFactCheckResult {
  title: string;
  summary: string;
  queries: string[];
  findings: FactCheckFinding[];
  revisedMarkdown: string;
  sources: SearchSource[];
  fallbackUsed: boolean;
}

export interface GatewaySpeechResult {
  filename: string;
  audioPath: string;
  audioUrl: string;
  voice: string;
  speed: number;
  mode: 'direct' | 'podcast_script';
  scriptCharCount: number;
  scriptPreview: string;
  sizeBytes: number;
  estimatedDurationSec: number;
  creditsCharged: number;
}

const PPT_JOB_REDIS_PREFIX = 'aichat:gw:ppt_job:';
const PPT_JOB_TTL_SECONDS = 2 * 60 * 60;
const MAX_IN_MEMORY_JOBS = 120;
const LLM_JSON_TIMEOUT_MS = 28_000;

/**
 * OpenAI 统一网关重型生产力工具引擎（供 Cloud-Notes 等生态站点反向唤起）
 * 集成异步 PPT 生成、联网事实核查增补与零成本 Edge-TTS 语音播客合成
 */
@Injectable()
export class GatewayHeavyToolsService {
  private readonly logger = new Logger(GatewayHeavyToolsService.name);
  private readonly memoryJobs = new Map<string, GatewayPptJobRecord>();

  constructor(
    private readonly configService: ConfigService,
    private readonly aiClientService: AIClientService,
    private readonly presentationRenderer: PresentationRendererService,
    private readonly filesService: FilesService,
    private readonly webSearchService: WebSearchService,
    private readonly voiceService: VoiceService,
    @Optional() private readonly creditsService?: CreditsService,
    @Optional() private readonly visualService?: PresentationVisualService,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  private resolvePublicApiBase(): string {
    const configured = (
      this.configService.get<string>('AICHAT_PUBLIC_API_BASE') ||
      this.configService.get<string>('PUBLIC_API_BASE_URL') ||
      ''
    )
      .trim()
      .replace(/\/+$/, '');
    if (configured) return configured;

    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    return isProd
      ? 'https://aichat.yanggenbwebsite.site/api'
      : `http://127.0.0.1:${this.configService.get<string>('PORT') || '3000'}`;
  }

  private resolveOwnerKey(principal?: GatewayClientPrincipal): string {
    if (!principal) return 'system';
    if (principal.isLegacyKey) return 'legacy:system';
    return `user:${principal.id}`;
  }

  private resolveBillingUserId(
    principal?: GatewayClientPrincipal,
  ): string | null {
    if (!principal || principal.isLegacyKey || !principal.id) {
      return null;
    }
    return principal.id;
  }

  private resolveStorageUserId(principal?: GatewayClientPrincipal): string {
    return principal?.id?.trim() || 'gateway-system';
  }

  private async saveJobRecord(record: GatewayPptJobRecord): Promise<void> {
    if (this.memoryJobs.size >= MAX_IN_MEMORY_JOBS) {
      const first = this.memoryJobs.keys().next();
      if (!first.done) this.memoryJobs.delete(first.value);
    }
    this.memoryJobs.set(record.jobId, record);

    if (this.redisService) {
      try {
        await this.redisService.set(
          `${PPT_JOB_REDIS_PREFIX}${record.jobId}`,
          JSON.stringify(record),
          { EX: PPT_JOB_TTL_SECONDS },
        );
      } catch (err: unknown) {
        this.logger.warn(
          `写入 PPT 任务状态至 Redis 失败（已保留内存态）: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  private async loadJobRecord(
    jobId: string,
  ): Promise<GatewayPptJobRecord | null> {
    const inMem = this.memoryJobs.get(jobId);
    if (inMem) return inMem;

    if (this.redisService) {
      try {
        const raw = await this.redisService.get(
          `${PPT_JOB_REDIS_PREFIX}${jobId}`,
        );
        if (raw) {
          const parsed = JSON.parse(raw) as GatewayPptJobRecord;
          this.memoryJobs.set(jobId, parsed);
          return parsed;
        }
      } catch {
        // 忽略 Redis 读取异常
      }
    }
    return null;
  }

  private async resolvePreferredChatModelId(): Promise<string> {
    const configured = (
      this.configService.get<string>('DEFAULT_CHAT_MODEL') ||
      process.env.DEFAULT_CHAT_MODEL ||
      ''
    ).trim();

    const activeModels = await this.aiClientService.getAvailableModels();
    const chatModels = activeModels.filter(
      (m) =>
        m.isActive && m.category === 'chat' && m.provider?.isActive !== false,
    );
    if (configured && chatModels.some((m) => m.modelId === configured)) {
      return configured;
    }
    const defaultModel = chatModels.find((m) => m.isDefault) || chatModels[0];
    if (!defaultModel) {
      throw new ServiceUnavailableException('当前无可用的对话大模型');
    }
    return defaultModel.modelId;
  }

  private async runLlmJsonWithTimeout<T extends Record<string, unknown>>(
    systemPrompt: string,
    userPrompt: string,
    timeoutMs = LLM_JSON_TIMEOUT_MS,
  ): Promise<T> {
    const modelId = await this.resolvePreferredChatModelId();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const callPromise = this.aiClientService.createChatCompletion(
      modelId,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      { temperature: 0.2 },
    );
    callPromise.catch(() => undefined);

    const completion = await Promise.race([
      callPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`模型结构化生成超时 (${timeoutMs}ms)`)),
          timeoutMs,
        );
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });

    return extractJsonFromLlmOutput<T>(completion.content);
  }

  /**
   * 提交异步笔记转 PPT 任务，立即返回 jobId 供前端轮询
   */
  async submitPresentationJob(
    dto: GatewayPresentationFromMarkdownDto,
    principal?: GatewayClientPrincipal,
  ): Promise<GatewayPptJobRecord> {
    const jobId = `gwppt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const nowIso = new Date().toISOString();
    const record: GatewayPptJobRecord = {
      jobId,
      ownerKey: this.resolveOwnerKey(principal),
      status: 'queued',
      progress: 10,
      stageLabel: '已入队，正在准备演示文稿大纲规划',
      title: dto.title.trim(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await this.saveJobRecord(record);

    void this.executePresentationJob(jobId, dto, principal);
    return record;
  }

  /**
   * 查询指定 PPT 异步任务状态
   */
  async getPresentationJobStatus(
    jobId: string,
    principal?: GatewayClientPrincipal,
  ): Promise<GatewayPptJobRecord> {
    const cleanId = String(jobId || '').trim();
    if (!/^gwppt_[a-f0-9]{16}$/.test(cleanId)) {
      throw new BadRequestException('PPT 任务 ID 格式不正确');
    }
    const record = await this.loadJobRecord(cleanId);
    if (!record) {
      throw new NotFoundException('未找到对应的 PPT 生成任务或任务已过期');
    }
    const callerOwner = this.resolveOwnerKey(principal);
    if (record.ownerKey !== callerOwner && !principal?.isLegacyKey) {
      throw new NotFoundException('未找到对应的 PPT 生成任务');
    }
    return record;
  }

  private async updateJob(
    jobId: string,
    patch: Partial<GatewayPptJobRecord>,
  ): Promise<void> {
    const current = await this.loadJobRecord(jobId);
    if (!current) return;
    await this.saveJobRecord({
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  }

  private async executePresentationJob(
    jobId: string,
    dto: GatewayPresentationFromMarkdownDto,
    principal?: GatewayClientPrincipal,
  ): Promise<void> {
    const theme: PresentationThemeId = dto.theme || 'editorial_cobalt';
    const visualMode: PresentationVisualMode = dto.visualMode || 'none';
    const slideCount = Math.max(5, Math.min(16, dto.slideCount ?? 8));
    const billingUserId = this.resolveBillingUserId(principal);
    const presentationId = `ppt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    let creditsCharged = 0;

    try {
      if (billingUserId && this.creditsService) {
        await this.creditsService.deductDirectCredits({
          userId: billingUserId,
          amount: DEFAULT_PPT_CREDIT_COST,
          businessType: CreditBusinessType.PPT_GENERATION,
          businessId: presentationId,
          remark: `云笔记转 PPT：${dto.title.slice(0, 40)}`,
        });
        creditsCharged = DEFAULT_PPT_CREDIT_COST;
      }

      await this.updateJob(jobId, {
        status: 'planning',
        progress: 35,
        stageLabel: '正在提炼笔记结构并规划幻灯片页面布局',
      });

      let rawSpec: Partial<PresentationSpec>;
      try {
        rawSpec = await this.planPresentationSpecWithLlm({
          title: dto.title,
          markdown: dto.markdown,
          theme,
          visualMode,
          slideCount,
          author: dto.author,
        });
      } catch (planErr: unknown) {
        this.logger.warn(
          `[GatewayPPT] LLM 规划降级为确定性章节转幻灯片: ${planErr instanceof Error ? planErr.message : String(planErr)}`,
        );
        rawSpec = buildFallbackPresentationSpecFromMarkdown({
          title: dto.title,
          markdown: dto.markdown,
          theme,
          visualMode,
          author: dto.author,
          maxSlides: slideCount,
        });
      }

      let targetSpec: PresentationSpec;
      try {
        targetSpec = this.presentationRenderer.normalizeAndValidateSpec({
          ...rawSpec,
          theme,
          visualMode,
          author: dto.author?.trim() || rawSpec.author || '囧人云笔记',
        });
      } catch {
        targetSpec = this.presentationRenderer.normalizeAndValidateSpec(
          buildFallbackPresentationSpecFromMarkdown({
            title: dto.title,
            markdown: dto.markdown,
            theme,
            visualMode,
            author: dto.author,
            maxSlides: slideCount,
          }),
        );
      }

      await this.updateJob(jobId, {
        status: 'rendering',
        progress: 70,
        stageLabel: '正在渲染原生可编辑 .pptx 与 16:9 交互放映页',
      });

      if (this.visualService && visualMode !== 'none') {
        try {
          const hydrated = await this.visualService.hydrateSpecVisuals(
            targetSpec,
            presentationId,
          );
          targetSpec = hydrated.spec;
        } catch (visualErr: unknown) {
          this.logger.warn(
            `[GatewayPPT] 配图水合降级为纯矢量: ${visualErr instanceof Error ? visualErr.message : String(visualErr)}`,
          );
        }
      }

      const [pptxBuffer, previewHtml] = await Promise.all([
        this.presentationRenderer.renderPptxBuffer(targetSpec),
        Promise.resolve(
          this.presentationRenderer.renderPreviewHtml(targetSpec),
        ),
      ]);

      const saved = await this.filesService.saveGeneratedPresentation({
        presentationId,
        artifactId: presentationId,
        userId: this.resolveStorageUserId(principal),
        spec: targetSpec,
        pptxBuffer,
        previewHtml,
        version: 1,
      });

      const palette = resolveThemePalette(
        targetSpec.theme,
        targetSpec.customAccentHex,
      );
      const publicApiBase = this.resolvePublicApiBase();

      await this.updateJob(jobId, {
        status: 'completed',
        progress: 100,
        stageLabel: '演示文稿已生成完毕',
        result: {
          presentationId: saved.meta.presentationId,
          title: saved.meta.title,
          subtitle: saved.meta.subtitle,
          theme: targetSpec.theme,
          themeLabel: palette.label,
          accentColor: palette.accent,
          visualMode: targetSpec.visualMode ?? visualMode,
          slideCount: saved.meta.slideCount,
          sizeBytes: saved.meta.sizeBytes,
          fileName: saved.meta.fileName,
          previewPath: saved.previewUrl,
          downloadPath: saved.downloadUrl,
          previewUrl: `${publicApiBase}${saved.previewUrl}`,
          downloadUrl: `${publicApiBase}${saved.downloadUrl}`,
          creditsCharged,
          createdAt: saved.meta.createdAt,
        },
      });
    } catch (err: unknown) {
      const reason =
        err instanceof Error ? err.message : 'PPT 生成过程出现异常';
      this.logger.error(`[GatewayPPT] 任务 ${jobId} 失败: ${reason}`);

      if (creditsCharged > 0 && billingUserId && this.creditsService) {
        await this.creditsService
          .refundDirectCredits({
            userId: billingUserId,
            amount: creditsCharged,
            businessType: CreditBusinessType.PPT_GENERATION,
            businessId: presentationId,
            remark: `云笔记转 PPT 失败全额退还：${dto.title.slice(0, 40)}`,
          })
          .catch(() => undefined);
      }

      await this.updateJob(jobId, {
        status: 'failed',
        progress: 100,
        stageLabel: '演示文稿生成失败',
        error: reason,
      });
    }
  }

  private async planPresentationSpecWithLlm(params: {
    title: string;
    markdown: string;
    theme: PresentationThemeId;
    visualMode: PresentationVisualMode;
    slideCount: number;
    author?: string;
  }): Promise<Partial<PresentationSpec>> {
    const systemPrompt = `你是一名资深演示文稿架构师。请把用户的 Markdown 技术/知识笔记提炼为结构紧凑、视觉表达清晰的 ${params.slideCount} 页演示文稿 JSON 规格（PresentationSpec）。
严格要求：
1. 仅输出一个严格合法 JSON 对象，字段：title, subtitle, slides[]。
2. slides 第 1 页必须为 layout="cover"，最后一页为 layout="summary"，中间页优先交替使用 "agenda"、"bento_grid"、"two_column"、"timeline"、"kpi_grid"、"comparison_table"、"layered_architecture"。
3. 每页仅包含简洁要点（bullets 每条 <= 42 字，最多 5 条；two_column 用 columns: { leftTitle, leftBullets, rightTitle, rightBullets }；timeline 用 steps: [{ title, desc }]），绝不直接粘贴大段原文或原始代码块，不使用 Emoji。
4. 每页附带一句简练的 speakerNotes 演讲备注。`;

    const userPrompt = `【笔记标题】${params.title}
【期望页数】${params.slideCount}
【笔记正文】
${params.markdown.slice(0, 14000)}`;

    const parsed = await this.runLlmJsonWithTimeout<Record<string, unknown>>(
      systemPrompt,
      userPrompt,
      26_000,
    );

    return {
      title:
        typeof parsed.title === 'string' && parsed.title.trim()
          ? parsed.title.trim()
          : params.title,
      subtitle:
        typeof parsed.subtitle === 'string'
          ? parsed.subtitle.trim()
          : undefined,
      author: params.author?.trim() || '囧人云笔记',
      theme: params.theme,
      visualMode: params.visualMode,
      slides: Array.isArray(parsed.slides)
        ? (parsed.slides as PresentationSpec['slides'])
        : [],
    };
  }

  /**
   * 执行联网事实核查并产出可直接用于 DiffViewer 并排审查的修订版 Markdown
   */
  async factCheckMarkdown(
    dto: GatewayFactCheckDto,
  ): Promise<GatewayFactCheckResult> {
    const cleanTitle = dto.title.trim();
    const maxSources = Math.max(2, Math.min(8, dto.maxSources ?? 5));

    let queries = extractFallbackFactCheckQueries(cleanTitle, dto.markdown);
    try {
      const qRes = await this.runLlmJsonWithTimeout<{ queries?: unknown }>(
        '你是信息检索专家。根据笔记标题、正文与核查焦点，提炼 2-3 条适合搜索引擎验证时效性与准确性的简短查询词。仅输出严格 JSON：{"queries":["查询词1","查询词2"]}',
        `标题：${cleanTitle}\n核查重点：${dto.focusPrompt || '核验过时版本、废弃 API 与关键事实准确性'}\n正文节选：\n${dto.markdown.slice(0, 3500)}`,
        10_000,
      );
      if (Array.isArray(qRes.queries)) {
        const cleaned = qRes.queries
          .map((q) => (typeof q === 'string' ? q.trim() : ''))
          .filter((q) => q.length >= 2)
          .slice(0, 3);
        if (cleaned.length > 0) queries = cleaned;
      }
    } catch {
      // 回退确定性关键词提取
    }

    const searchRuns = await Promise.allSettled(
      queries.map((q) => this.webSearchService.search(q)),
    );

    const dedupSources: SearchSource[] = [];
    const seenUrl = new Set<string>();
    for (const run of searchRuns) {
      if (run.status !== 'fulfilled') continue;
      for (const src of run.value.sources || []) {
        const key = (src.url || src.title || '').trim();
        if (!key || seenUrl.has(key)) continue;
        seenUrl.add(key);
        dedupSources.push({
          ...src,
          id: dedupSources.length + 1,
        });
        if (dedupSources.length >= maxSources) break;
      }
      if (dedupSources.length >= maxSources) break;
    }

    const sourcePrompt =
      dedupSources.length > 0
        ? dedupSources
            .map(
              (s) =>
                `[${s.id}] ${s.title} (${s.sitename || s.url})\nURL: ${s.url}\n摘要: ${s.snippet}`,
            )
            .join('\n\n')
        : '（未获取到外部网页摘要，请仅基于通用确定性工程知识标注疑似过时项，严禁编造外部链接）';

    const today = new Date().toISOString().slice(0, 10);

    try {
      const revised = await this.runLlmJsonWithTimeout<{
        summary?: unknown;
        findings?: unknown;
        revisedMarkdown?: unknown;
      }>(
        `你是一名严谨的技术编辑与事实核查专家（当前日期：${today}）。
请结合最新联网检索结果核查用户的 Markdown 笔记：
1. 尽量保持原笔记的章节结构、代码块与双链 [[...]] 语法不变，仅精准修订过时事实、废弃 API/版本号，并在合适位置补充最新进展与 [编号] 引用。
2. 必须输出严格合法 JSON 对象：
{
  "summary": "一句总体核查结论",
  "findings": [
    { "claim": "原文论断或要点", "status": "verified|outdated|supplemented|uncertain", "correction": "核查结论或修订说明", "sourceIds": [1] }
  ],
  "revisedMarkdown": "完整的修订后 Markdown 正文（直接可用于 Diff 对比与一键覆盖）"
}
3. 严禁使用 Emoji，严禁凭空捏造不存在的事实或 URL。`,
        `【笔记标题】${cleanTitle}
【核查重点】${dto.focusPrompt || '检查技术细节时效性并增补最新实践'}

【最新联网检索依据】
${sourcePrompt}

【原始 Markdown 笔记】
${dto.markdown.slice(0, 16000)}`,
        32_000,
      );

      const revisedMd =
        typeof revised.revisedMarkdown === 'string'
          ? revised.revisedMarkdown.trim()
          : '';
      if (revisedMd.length >= 20) {
        const rawFindings = Array.isArray(revised.findings)
          ? revised.findings
          : [];
        const findings: FactCheckFinding[] = rawFindings
          .slice(0, 10)
          .map((item) => {
            const obj = (item || {}) as Record<string, unknown>;
            const st =
              typeof obj.status === 'string' ? obj.status : 'supplemented';
            const validStatus: FactCheckFinding['status'] =
              st === 'verified' ||
              st === 'outdated' ||
              st === 'supplemented' ||
              st === 'uncertain'
                ? st
                : 'supplemented';
            const claimText =
              typeof obj.claim === 'string' ? obj.claim.slice(0, 180) : '';
            const correctionText =
              typeof obj.correction === 'string'
                ? obj.correction.slice(0, 320)
                : '';
            return {
              claim: claimText,
              status: validStatus,
              correction: correctionText,
              sourceIds: Array.isArray(obj.sourceIds)
                ? obj.sourceIds
                    .map((n) => Number(n))
                    .filter((n) => Number.isInteger(n) && n > 0)
                : [],
            };
          })
          .filter((f) => f.claim || f.correction);

        return {
          title: cleanTitle,
          summary:
            typeof revised.summary === 'string' && revised.summary.trim()
              ? revised.summary.trim()
              : `已完成联网核查，共参考 ${dedupSources.length} 条最新来源`,
          queries,
          findings,
          revisedMarkdown: revisedMd,
          sources: dedupSources,
          fallbackUsed: false,
        };
      }
    } catch (err: unknown) {
      this.logger.warn(
        `[GatewayFactCheck] LLM 修订异常，已回退附加联网参考摘要: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const appendixLines =
      dedupSources.length > 0
        ? [
            '',
            '---',
            `## 联网事实核查与参考增补（${today}）`,
            ...dedupSources.map(
              (s) =>
                `- [${s.id}] [${s.title}](${s.url})：${String(s.snippet || '').slice(0, 180)}`,
            ),
          ].join('\n')
        : '';

    return {
      title: cleanTitle,
      summary:
        dedupSources.length > 0
          ? `已检索到 ${dedupSources.length} 条最新联网参考并在文末生成核查增补区块`
          : '当前暂未匹配到外部联网来源，建议指定更具体的核查关键词后重试',
      queries,
      findings: dedupSources.slice(0, 5).map((s) => ({
        claim: s.title,
        status: 'supplemented' as const,
        correction: String(s.snippet || '').slice(0, 220),
        sourceIds: [s.id],
      })),
      revisedMarkdown: `${dto.markdown.trimEnd()}${appendixLines}`,
      sources: dedupSources,
      fallbackUsed: true,
    };
  }

  /**
   * 笔记转语音播客：清洗 Markdown（或可选 LLM 改编口语讲稿）并经零成本 Edge-TTS 合成持久化 MP3
   */
  async synthesizeSpeechFromMarkdown(
    dto: GatewaySpeechDto,
    principal?: GatewayClientPrincipal,
  ): Promise<GatewaySpeechResult> {
    const mode = dto.mode === 'podcast_script' ? 'podcast_script' : 'direct';
    const voice =
      dto.voice && dto.voice.includes('Neural')
        ? dto.voice.trim()
        : 'zh-CN-XiaoxiaoNeural';
    const speed =
      typeof dto.speed === 'number' && Number.isFinite(dto.speed)
        ? Math.max(0.75, Math.min(2.0, dto.speed))
        : 1.0;

    let spokenScript = markdownToSpokenScript(dto.input, dto.title);
    if (!spokenScript) {
      throw new BadRequestException(
        '可朗读文本内容为空，请确认笔记包含有效正文',
      );
    }

    if (mode === 'podcast_script') {
      try {
        const scriptRes = await this.runLlmJsonWithTimeout<{
          script?: unknown;
        }>(
          '你是一名专业知识播客撰稿人。请把用户的技术/知识笔记改编为 3-5 分钟自然流畅、适合通勤收听的单人口播稿（不要保留 Markdown 符号、代码块、URL 或 Emoji，口语自然有节奏）。仅输出严格 JSON：{"script":"口播正文"}',
          `标题：${dto.title || '个人笔记'}\n原文：\n${spokenScript.slice(0, 8000)}`,
          20_000,
        );
        if (
          typeof scriptRes.script === 'string' &&
          scriptRes.script.trim().length >= 30
        ) {
          spokenScript = scriptRes.script.trim().slice(0, 12000);
        }
      } catch (err: unknown) {
        this.logger.warn(
          `[GatewaySpeech] AI 播客脚本改编降级为确定性清洗文本: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const billingUserId = this.resolveBillingUserId(principal);
    const taskId = randomUUID().replace(/-/g, '').slice(0, 16);
    const filename = `tts_gw_${taskId}.mp3`;
    const uploadDir = this.voiceService.getUploadDir();
    await fs.mkdir(uploadDir, { recursive: true });
    const targetPath = path.join(uploadDir, filename);

    let creditsCharged = 0;
    if (billingUserId && this.creditsService) {
      await this.creditsService.deductDirectCredits({
        userId: billingUserId,
        amount: 1,
        businessType: CreditBusinessType.VOICE_TTS,
        businessId: `gw_tts_${taskId}`,
        modelId: 'edge-tts',
        remark: `云笔记语音播客：${(dto.title || spokenScript).slice(0, 30)}`,
      });
      creditsCharged = 1;
    }

    const chunks = splitTextForTts(spokenScript, 900);
    const tempPartPaths: string[] = [];

    try {
      if (chunks.length === 1) {
        await synthesizeWithEdgeTts({
          text: chunks[0],
          voiceId: voice,
          speed,
          targetPath,
          logger: this.logger,
        });
      } else {
        const buffers: Buffer[] = [];
        for (let i = 0; i < chunks.length; i++) {
          const partPath = path.join(uploadDir, `tts_gw_${taskId}_p${i}.mp3`);
          tempPartPaths.push(partPath);
          await synthesizeWithEdgeTts({
            text: chunks[i],
            voiceId: voice,
            speed,
            targetPath: partPath,
            logger: this.logger,
          });
          buffers.push(await fs.readFile(partPath));
        }
        await fs.writeFile(targetPath, Buffer.concat(buffers));
      }

      const stat = await fs.stat(targetPath);
      if (stat.size === 0) {
        throw new Error('语音合成音频大小为 0 字节');
      }

      const audioPath = `/voice/media/${filename}`;
      const publicApiBase = this.resolvePublicApiBase();
      const estimatedDurationSec = Math.max(
        3,
        Math.round(spokenScript.length / (4.4 * speed)),
      );

      return {
        filename,
        audioPath,
        audioUrl: `${publicApiBase}${audioPath}`,
        voice,
        speed,
        mode,
        scriptCharCount: spokenScript.length,
        scriptPreview: spokenScript.slice(0, 260),
        sizeBytes: stat.size,
        estimatedDurationSec,
        creditsCharged,
      };
    } catch (err: unknown) {
      await fs.unlink(targetPath).catch(() => undefined);
      if (creditsCharged > 0 && billingUserId && this.creditsService) {
        await this.creditsService
          .refundDirectCredits({
            userId: billingUserId,
            amount: creditsCharged,
            businessType: CreditBusinessType.VOICE_TTS,
            businessId: `gw_tts_${taskId}`,
            remark: '云笔记语音播客合成失败退还积分',
          })
          .catch(() => undefined);
      }
      throw new ServiceUnavailableException(
        err instanceof Error ? err.message : '语音播客合成失败，请稍后重试',
      );
    } finally {
      await Promise.all(
        tempPartPaths.map((p) => fs.unlink(p).catch(() => undefined)),
      );
    }
  }
}
