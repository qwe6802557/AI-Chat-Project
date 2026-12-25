import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import {
  PushToCloudNotesDto,
  UpsertCloudNotesBindingDto,
} from './dto/cloud-notes-integration.dto';
import {
  type CloudNotesStorageType,
  UserCloudNotesBinding,
} from './entities/user-cloud-notes-binding.entity';
import {
  buildPatMaskedPrefix,
  type CloudNotesDestinationNotebook,
  type CloudNotesGraphContextResponse,
  type CloudNotesRagCitation,
  type CloudNotesUpsertNoteResponse,
  normalizeAndValidateCloudNotesBaseUrl,
  requestCloudNotesApi,
  resolveCloudNotesApiBase,
} from './helpers/cloud-notes-client.helper';
import {
  appendSourceFootnote,
  deriveTitleFromContent,
  parseChannelCloudNotesCommand,
} from './helpers/cloud-notes-command.helper';

export interface CloudNotesBindingView {
  baseUrl: string;
  patPrefix: string;
  defaultNotebookId: string | null;
  defaultStorageType: CloudNotesStorageType;
  isEnabled: boolean;
  distillEnabled: boolean;
  distillNotebookId: string | null;
  distillFolderName: string;
  distillWeekday: number;
  lastDistilledAt: string | null;
  lastDistilledNoteId: string | null;
  lastDistilledTitle: string | null;
  lastVerifiedAt: string | null;
  lastSyncedAt: string | null;
}

export interface CloudNotesSearchForUserResult {
  baseUrl: string;
  citations: CloudNotesRagCitation[];
  warning?: string;
}

export interface CloudNotesPushResult {
  target: 'quick_memo' | 'note';
  id: string;
  title?: string;
  storageType?: CloudNotesStorageType;
  deduplicated?: boolean;
}

const DEFAULT_PUBLIC_DOMAIN = 'https://notes.yanggenbwebsite.site';

@Injectable()
export class CloudNotesIntegrationService implements OnModuleInit {
  private readonly logger = new Logger(CloudNotesIntegrationService.name);

  constructor(
    @InjectRepository(UserCloudNotesBinding)
    private readonly bindingRepo: Repository<UserCloudNotesBinding>,
    private readonly configService: ConfigService,
    @Optional() private readonly dataSource?: DataSource,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.dataSource?.isInitialized) return;
    try {
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS "user_cloud_notes_bindings" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "userId" uuid NOT NULL,
          "baseUrl" varchar(255) NOT NULL,
          "patToken" text NOT NULL,
          "patPrefix" varchar(32) NOT NULL,
          "defaultNotebookId" varchar(64) NULL,
          "defaultStorageType" varchar(16) NOT NULL DEFAULT 'permanent',
          "isEnabled" boolean NOT NULL DEFAULT true,
          "lastVerifiedAt" timestamptz NULL,
          "lastSyncedAt" timestamptz NULL,
          "createdAt" timestamptz NOT NULL DEFAULT now(),
          "updatedAt" timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT "PK_user_cloud_notes_bindings_id" PRIMARY KEY ("id"),
          CONSTRAINT "UQ_user_cloud_notes_bindings_userId" UNIQUE ("userId"),
          CONSTRAINT "FK_user_cloud_notes_bindings_userId" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
        );
      `);
      await this.dataSource.query(`
        ALTER TABLE "user_cloud_notes_bindings"
        ADD COLUMN IF NOT EXISTS "distillEnabled" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "distillNotebookId" varchar(64) NULL,
        ADD COLUMN IF NOT EXISTS "distillFolderName" varchar(64) NOT NULL DEFAULT 'AI 记忆周报',
        ADD COLUMN IF NOT EXISTS "distillWeekday" smallint NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "lastDistilledAt" timestamptz NULL,
        ADD COLUMN IF NOT EXISTS "lastDistilledNoteId" varchar(64) NULL,
        ADD COLUMN IF NOT EXISTS "lastDistilledTitle" varchar(160) NULL;
      `);
      await this.dataSource.query(`
        ALTER TABLE "chat_sessions"
        ADD COLUMN IF NOT EXISTS "useCloudNotes" boolean NOT NULL DEFAULT false;
      `);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`初始化 user_cloud_notes_bindings 表结构告警: ${msg}`);
    }
  }

  private getNetworkRouteOptions() {
    return {
      publicDomain:
        this.configService.get<string>('CLOUD_NOTES_PUBLIC_DOMAIN') ||
        DEFAULT_PUBLIC_DOMAIN,
      internalUrl:
        this.configService.get<string>('CLOUD_NOTES_INTERNAL_URL') || '',
    };
  }

  private serializeBinding(
    entity: UserCloudNotesBinding,
  ): CloudNotesBindingView {
    return {
      baseUrl: entity.baseUrl,
      patPrefix: entity.patPrefix,
      defaultNotebookId: entity.defaultNotebookId || null,
      defaultStorageType: entity.defaultStorageType || 'permanent',
      isEnabled: Boolean(entity.isEnabled),
      distillEnabled: Boolean(entity.distillEnabled),
      distillNotebookId: entity.distillNotebookId || null,
      distillFolderName: entity.distillFolderName || 'AI 记忆周报',
      distillWeekday: Number.isInteger(entity.distillWeekday)
        ? entity.distillWeekday
        : 0,
      lastDistilledAt: entity.lastDistilledAt
        ? entity.lastDistilledAt.toISOString()
        : null,
      lastDistilledNoteId: entity.lastDistilledNoteId || null,
      lastDistilledTitle: entity.lastDistilledTitle || null,
      lastVerifiedAt: entity.lastVerifiedAt
        ? entity.lastVerifiedAt.toISOString()
        : null,
      lastSyncedAt: entity.lastSyncedAt
        ? entity.lastSyncedAt.toISOString()
        : null,
    };
  }

  /**
   * 查询当前用户的云笔记绑定状态（绝不回传明文 PAT）
   */
  async getBindingStatus(userId: string) {
    const existing = await this.bindingRepo.findOne({ where: { userId } });
    const suggestedBaseUrl =
      this.configService.get<string>('CLOUD_NOTES_PUBLIC_DOMAIN') ||
      DEFAULT_PUBLIC_DOMAIN;

    return {
      bound: Boolean(existing),
      binding: existing ? this.serializeBinding(existing) : null,
      suggestedBaseUrl,
    };
  }

  /**
   * 校验 PAT 连通性并保存/更新云笔记绑定配置（PAT 经 AES-256-GCM 密文落库）
   */
  async upsertBinding(userId: string, dto: UpsertCloudNotesBindingDto) {
    const allowPrivate =
      this.configService.get<string>('NODE_ENV') !== 'production';
    const normalizedBaseUrl = normalizeAndValidateCloudNotesBaseUrl(
      dto.baseUrl,
      allowPrivate,
    );

    const existing = await this.bindingRepo.findOne({ where: { userId } });
    const incomingPat = (dto.patToken || '').trim();
    const effectivePat = incomingPat || existing?.patToken || '';

    if (!effectivePat) {
      throw new BadRequestException(
        '首次绑定请填写云笔记个人访问令牌（cn_pat_*）',
      );
    }
    if (!effectivePat.startsWith('cn_pat_')) {
      throw new BadRequestException(
        '个人访问令牌格式不正确，应以 cn_pat_ 开头',
      );
    }

    const apiBase = resolveCloudNotesApiBase(
      normalizedBaseUrl,
      this.getNetworkRouteOptions(),
    );

    // 保存前实时探活并拉取非加密笔记本清单，确认令牌与地址均有效
    const destResp = await requestCloudNotesApi<{
      destinations?: CloudNotesDestinationNotebook[];
    }>({
      apiBase,
      path: '/notes/target-destinations',
      method: 'GET',
      patToken: effectivePat,
    });
    const notebooks = Array.isArray(destResp?.destinations)
      ? destResp.destinations.map((item) => ({
          id: item.id,
          name: item.name,
          isDefault: Boolean(item.isDefault),
        }))
      : [];

    const now = new Date();
    const validNotebookIds = new Set(notebooks.map((n) => n.id));
    const fallbackDefaultNotebookId =
      notebooks.find((n) => n.isDefault)?.id || notebooks[0]?.id || null;
    const rawDefaultNotebookId =
      dto.defaultNotebookId !== undefined
        ? dto.defaultNotebookId || null
        : existing?.defaultNotebookId || null;
    const resolvedNotebookId =
      rawDefaultNotebookId && validNotebookIds.has(rawDefaultNotebookId)
        ? rawDefaultNotebookId
        : fallbackDefaultNotebookId;

    const record = existing || this.bindingRepo.create({ userId });
    record.baseUrl = normalizedBaseUrl;
    record.patToken = effectivePat;
    record.patPrefix = buildPatMaskedPrefix(effectivePat);
    record.defaultNotebookId = resolvedNotebookId;
    record.defaultStorageType =
      dto.defaultStorageType || existing?.defaultStorageType || 'permanent';
    record.isEnabled =
      dto.isEnabled !== undefined
        ? dto.isEnabled
        : (existing?.isEnabled ?? true);
    if (dto.distillEnabled !== undefined) {
      record.distillEnabled = dto.distillEnabled;
    }
    const rawDistillNotebookId =
      dto.distillNotebookId !== undefined
        ? dto.distillNotebookId || null
        : existing?.distillNotebookId || null;
    record.distillNotebookId =
      rawDistillNotebookId && validNotebookIds.has(rawDistillNotebookId)
        ? rawDistillNotebookId
        : null;
    if (dto.distillFolderName !== undefined) {
      const cleanFolder = dto.distillFolderName.trim();
      record.distillFolderName = cleanFolder || 'AI 记忆周报';
    }
    if (dto.distillWeekday !== undefined) {
      record.distillWeekday = Math.max(
        0,
        Math.min(6, Math.floor(dto.distillWeekday)),
      );
    }
    record.lastVerifiedAt = now;

    const saved = await this.bindingRepo.save(record);

    return {
      bound: true,
      binding: this.serializeBinding(saved),
      notebooks,
    };
  }

  async unbind(userId: string) {
    await this.bindingRepo.delete({ userId });
    return { bound: false };
  }

  async listNotebooks(
    userId: string,
  ): Promise<CloudNotesDestinationNotebook[]> {
    const binding = await this.requireActiveBinding(userId);
    const apiBase = resolveCloudNotesApiBase(
      binding.baseUrl,
      this.getNetworkRouteOptions(),
    );
    const destResp = await requestCloudNotesApi<{
      destinations?: CloudNotesDestinationNotebook[];
    }>({
      apiBase,
      path: '/notes/target-destinations',
      method: 'GET',
      patToken: binding.patToken,
    });

    return Array.isArray(destResp?.destinations)
      ? destResp.destinations.map((item) => ({
          id: item.id,
          name: item.name,
          isDefault: Boolean(item.isDefault),
        }))
      : [];
  }

  private async requireActiveBinding(
    userId: string,
  ): Promise<UserCloudNotesBinding> {
    const binding = await this.bindingRepo.findOne({ where: { userId } });
    if (!binding || !binding.isEnabled) {
      throw new BadRequestException(
        '尚未绑定或未启用囧人云笔记，请先前往个人中心完成绑定',
      );
    }
    return binding;
  }

  /**
   * 将对话回答或外部消息一键推送至云笔记随心记或正式笔记本（支持 clientId 幂等）
   */
  async pushContent(
    userId: string,
    dto: PushToCloudNotesDto,
  ): Promise<CloudNotesPushResult> {
    const binding = await this.requireActiveBinding(userId);
    const apiBase = resolveCloudNotesApiBase(
      binding.baseUrl,
      this.getNetworkRouteOptions(),
    );

    const rawContent = String(dto.content || '').trim();
    if (!rawContent) {
      throw new BadRequestException('推送内容不能为空');
    }

    const enrichedContent = appendSourceFootnote(rawContent, dto.sourceMeta);
    const target = dto.target === 'note' ? 'note' : 'quick_memo';
    const clientId = dto.clientId?.trim() || undefined;

    if (target === 'quick_memo') {
      const storageType: CloudNotesStorageType =
        dto.storageType || binding.defaultStorageType || 'permanent';
      const memoData = await requestCloudNotesApi<{
        _id?: string;
        id?: string;
        storageType?: CloudNotesStorageType;
      }>({
        apiBase,
        path: '/quick-notes/text',
        method: 'POST',
        patToken: binding.patToken,
        body: {
          content: enrichedContent,
          storageType,
          ...(clientId ? { clientId } : {}),
        },
      });

      await this.bindingRepo
        .update({ id: binding.id }, { lastSyncedAt: new Date() })
        .catch(() => undefined);

      return {
        target: 'quick_memo',
        id: String(memoData?._id || memoData?.id || ''),
        storageType: memoData?.storageType || storageType,
      };
    }

    // 存为正式笔记：解析目标笔记本（入参 > 绑定默认 > 云笔记默认非加密本）
    let targetNotebookId =
      (dto.notebookId || '').trim() || binding.defaultNotebookId || '';
    if (!targetNotebookId) {
      const notebooks = await this.listNotebooks(userId);
      const picked = notebooks.find((n) => n.isDefault) || notebooks[0];
      if (!picked) {
        throw new BadRequestException('未在云笔记找到可用的非加密笔记本');
      }
      targetNotebookId = picked.id;
    }

    const noteTitle =
      (dto.title || '').trim() || deriveTitleFromContent(rawContent);
    const noteResp = await requestCloudNotesApi<{
      note?: { _id?: string; id?: string; title?: string };
    }>({
      apiBase,
      path: '/notes',
      method: 'POST',
      patToken: binding.patToken,
      body: {
        title: noteTitle,
        content: enrichedContent,
        notebookId: targetNotebookId,
        type: 'note',
        ...(clientId ? { clientId } : {}),
      },
    });

    await this.bindingRepo
      .update({ id: binding.id }, { lastSyncedAt: new Date() })
      .catch(() => undefined);

    return {
      target: 'note',
      id: String(noteResp?.note?._id || noteResp?.note?.id || ''),
      title: noteResp?.note?.title || noteTitle,
    };
  }

  async findActiveBinding(
    userId: string,
  ): Promise<UserCloudNotesBinding | null> {
    const binding = await this.bindingRepo.findOne({ where: { userId } });
    if (!binding || !binding.isEnabled) {
      return null;
    }
    return binding;
  }

  /**
   * 实时调用云笔记 1024 维混合检索（用于对话「挂载我的云笔记」与工具查询）
   */
  async searchForUser(
    userId: string,
    params: {
      query: string;
      notebookId?: string;
      limit?: number;
      timeoutMs?: number;
    },
  ): Promise<CloudNotesSearchForUserResult> {
    const binding = await this.findActiveBinding(userId);
    if (!binding) {
      return {
        baseUrl: '',
        citations: [],
        warning: '尚未绑定或未启用囧人云笔记',
      };
    }

    const cleanQuery = (params.query || '').trim();
    if (!cleanQuery) {
      return { baseUrl: binding.baseUrl, citations: [] };
    }

    const apiBase = resolveCloudNotesApiBase(
      binding.baseUrl,
      this.getNetworkRouteOptions(),
    );

    const resp = await requestCloudNotesApi<{
      citations?: CloudNotesRagCitation[];
    }>({
      apiBase,
      path: '/ai/rag/search',
      method: 'POST',
      patToken: binding.patToken,
      body: {
        query: cleanQuery,
        scope: params.notebookId ? { notebookId: params.notebookId } : {},
      },
      timeoutMs: params.timeoutMs ?? 6000,
    });

    const limit = Math.max(1, Math.min(10, params.limit ?? 5));
    const list = Array.isArray(resp?.citations)
      ? resp.citations.slice(0, limit)
      : [];

    return {
      baseUrl: binding.baseUrl,
      citations: list,
    };
  }

  /**
   * 按 noteId 读取云笔记正文与 1-hop 出链/反链图谱上下文（强制服务端隔离加密安全箱）
   */
  async readNoteGraphForUser(
    userId: string,
    noteId: string,
    timeoutMs = 6000,
  ): Promise<CloudNotesGraphContextResponse> {
    const binding = await this.requireActiveBinding(userId);
    const cleanId = String(noteId || '').trim();
    if (!cleanId) {
      throw new BadRequestException('笔记 ID 不能为空');
    }
    const apiBase = resolveCloudNotesApiBase(
      binding.baseUrl,
      this.getNetworkRouteOptions(),
    );
    return requestCloudNotesApi<CloudNotesGraphContextResponse>({
      apiBase,
      path: `/notes/${encodeURIComponent(cleanId)}/graph-context`,
      method: 'GET',
      patToken: binding.patToken,
      timeoutMs,
    });
  }

  /**
   * 通过云笔记 /notes/upsert 幂等创建、追加或覆盖更新正式笔记（供 Memory Vault 周报蒸馏等后台任务使用）
   */
  async upsertNoteForUser(
    userId: string,
    payload: {
      notebookId?: string | null;
      notebook?: string;
      folder?: string;
      title: string;
      content: string;
      mode?: 'append' | 'create' | 'overwrite';
      clientId?: string;
    },
  ): Promise<CloudNotesUpsertNoteResponse> {
    const binding = await this.requireActiveBinding(userId);
    const apiBase = resolveCloudNotesApiBase(
      binding.baseUrl,
      this.getNetworkRouteOptions(),
    );

    const targetNotebookId =
      (payload.notebookId || '').trim() || binding.defaultNotebookId || '';

    const data = await requestCloudNotesApi<CloudNotesUpsertNoteResponse>({
      apiBase,
      path: '/notes/upsert',
      method: 'POST',
      patToken: binding.patToken,
      body: {
        ...(targetNotebookId ? { notebookId: targetNotebookId } : {}),
        ...(payload.notebook ? { notebook: payload.notebook } : {}),
        ...(payload.folder ? { folder: payload.folder } : {}),
        title: payload.title,
        content: payload.content,
        mode: payload.mode || 'append',
        ...(payload.clientId ? { clientId: payload.clientId } : {}),
      },
      timeoutMs: 15000,
    });

    await this.bindingRepo
      .update({ id: binding.id }, { lastSyncedAt: new Date() })
      .catch(() => undefined);

    return data;
  }

  /**
   * 拦截 5 大 IM 渠道的 /memo、/速记、/note、/笔记 指令（零积分消耗直通云笔记）
   * @returns 命中指令时返回直接回复用户的确认文本；未命中返回 null 放行原对话管线
   */
  async tryHandleChannelCommand(params: {
    userId: string;
    channelType: string;
    instanceId: string;
    fromId: string;
    content: string;
  }): Promise<string | null> {
    const parsed = parseChannelCloudNotesCommand(params.content);
    if (!parsed) {
      return null;
    }

    const binding = await this.bindingRepo.findOne({
      where: { userId: params.userId },
    });
    if (!binding || !binding.isEnabled) {
      return '尚未绑定囧人云笔记，请前往 ERJ Chat「个人中心 → 云笔记联动」配置个人访问令牌后再使用 /memo 或 /note 指令。';
    }

    // 基于 5 分钟窗口 + 发送方 + 内容摘要构建轻量幂等键，防止 IM 重试产生重复条目
    const bucket = Math.floor(Date.now() / (5 * 60 * 1000));
    const digest = createHash('sha256')
      .update(
        `${params.instanceId}:${params.fromId}:${bucket}:${params.content}`,
      )
      .digest('hex')
      .slice(0, 20);
    const clientId = `erj_im_${params.channelType}_${digest}`;

    try {
      const result = await this.pushContent(params.userId, {
        target: parsed.target,
        title: parsed.title,
        content: parsed.content,
        storageType: parsed.storageTypeOverride,
        clientId,
        sourceMeta: {
          source: 'ERJ Chat IM',
          channelType: params.channelType,
        },
      });

      if (result.target === 'quick_memo') {
        const modeLabel =
          result.storageType === 'temp' ? '临时 20 分钟' : '永久保留';
        return `已存入云笔记随心记（${modeLabel}）。`;
      }
      return `已存入云笔记《${result.title || parsed.title || '未命名笔记'}》。`;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `[IM云笔记指令] 用户[${params.userId}] 通道[${params.channelType}] 写入失败: ${msg}`,
      );
      return `写入云笔记失败：${msg}`;
    }
  }
}
