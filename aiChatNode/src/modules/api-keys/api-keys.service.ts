import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'node:crypto';
import { IsNull, Repository } from 'typeorm';
import { User } from '../user/entities/user.entity';
import { TraceStorageService } from '../observability/services/trace-storage.service';
import { UserApiKey } from './entities/user-api-key.entity';
import type { CreateApiKeyDto, UpdateApiKeyDto } from './dto';

export interface AuthenticatedApiKeyResult {
  key: UserApiKey;
  user: Pick<User, 'id' | 'username' | 'role' | 'isActive'>;
}

export interface ApiKeySummaryView {
  id: string;
  name: string;
  keyPrefix: string;
  isActive: boolean;
  expiresAt: string | null;
  allowedModels: string[] | null;
  rpmLimit: number;
  creditLimit: number | null;
  creditsUsed: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  requestCount: number;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class ApiKeysService {
  private readonly logger = new Logger(ApiKeysService.name);
  static readonly KEY_PREFIX = 'sk-erj-';
  static readonly MAX_ACTIVE_KEYS_PER_USER = 20;
  static readonly DEFAULT_RPM_LIMIT = 60;

  constructor(
    @InjectRepository(UserApiKey)
    private readonly keyRepo: Repository<UserApiKey>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly traceStorage: TraceStorageService,
  ) {}

  static hashRawKey(rawKey: string): string {
    return createHash('sha256').update(rawKey.trim(), 'utf8').digest('hex');
  }

  static buildMaskedPrefix(rawKey: string): string {
    const clean = rawKey.trim();
    if (clean.length <= 16) {
      return `${clean.slice(0, 10)}****`;
    }
    return `${clean.slice(0, 12)}****${clean.slice(-4)}`;
  }

  private normalizeAllowedModels(models?: string[] | null): string[] | null {
    if (!models || !Array.isArray(models) || models.length === 0) {
      return null;
    }
    const clean = Array.from(
      new Set(models.map((m) => String(m).trim()).filter(Boolean)),
    );
    return clean.length > 0 ? clean : null;
  }

  private parseOptionalFutureDate(raw?: string | null): Date | null {
    if (raw === undefined || raw === null || raw === '') {
      return null;
    }
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) {
      throw new BadRequestException('过期时间格式无效');
    }
    if (dt.getTime() <= Date.now()) {
      throw new BadRequestException('过期时间必须晚于当前时刻');
    }
    return dt;
  }

  toSummaryView(entity: UserApiKey): ApiKeySummaryView {
    return {
      id: entity.id,
      name: entity.name,
      keyPrefix: entity.keyPrefix,
      isActive: Boolean(entity.isActive && !entity.revokedAt),
      expiresAt: entity.expiresAt ? entity.expiresAt.toISOString() : null,
      allowedModels:
        Array.isArray(entity.allowedModels) && entity.allowedModels.length > 0
          ? [...entity.allowedModels]
          : null,
      rpmLimit: Number(entity.rpmLimit || ApiKeysService.DEFAULT_RPM_LIMIT),
      creditLimit:
        entity.creditLimit === null || entity.creditLimit === undefined
          ? null
          : Number(entity.creditLimit),
      creditsUsed: Number(entity.creditsUsed || 0),
      totalPromptTokens: Number(entity.totalPromptTokens || 0),
      totalCompletionTokens: Number(entity.totalCompletionTokens || 0),
      requestCount: Number(entity.requestCount || 0),
      lastUsedAt: entity.lastUsedAt ? entity.lastUsedAt.toISOString() : null,
      lastUsedIp: entity.lastUsedIp || null,
      revokedAt: entity.revokedAt ? entity.revokedAt.toISOString() : null,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  async listKeys(userId: string): Promise<ApiKeySummaryView[]> {
    const keys = await this.keyRepo.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
    return keys.map((k) => this.toSummaryView(k));
  }

  async createKey(
    userId: string,
    dto: CreateApiKeyDto,
  ): Promise<{ key: ApiKeySummaryView; plainKey: string }> {
    const activeCount = await this.keyRepo.count({
      where: { userId, isActive: true, revokedAt: IsNull() },
    });
    if (activeCount >= ApiKeysService.MAX_ACTIVE_KEYS_PER_USER) {
      throw new BadRequestException(
        `每个账号最多同时持有 ${ApiKeysService.MAX_ACTIVE_KEYS_PER_USER} 个活跃 API Key，请先清理或吊销闲置密钥`,
      );
    }

    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('密钥名称不能为空');
    }

    const expiresAt = this.parseOptionalFutureDate(dto.expiresAt);
    const allowedModels = this.normalizeAllowedModels(dto.allowedModels);
    const rpmLimit = dto.rpmLimit ?? ApiKeysService.DEFAULT_RPM_LIMIT;
    const creditLimit =
      dto.creditLimit === undefined || dto.creditLimit === null
        ? null
        : Math.max(1, Math.trunc(dto.creditLimit));

    const secretToken = randomBytes(27).toString('base64url');
    const plainKey = `${ApiKeysService.KEY_PREFIX}${secretToken}`;
    const keyHash = ApiKeysService.hashRawKey(plainKey);
    const keyPrefix = ApiKeysService.buildMaskedPrefix(plainKey);

    const entity = this.keyRepo.create({
      userId,
      name,
      keyHash,
      keyPrefix,
      isActive: true,
      expiresAt,
      allowedModels,
      rpmLimit,
      creditLimit,
      creditsUsed: 0,
      totalPromptTokens: 0,
      totalCompletionTokens: 0,
      requestCount: 0,
      lastUsedAt: null,
      lastUsedIp: null,
      revokedAt: null,
    });

    const saved = await this.keyRepo.save(entity);
    this.logger.log(`用户 ${userId} 创建个人 API Key: ${saved.keyPrefix}`);

    return {
      key: this.toSummaryView(saved),
      plainKey,
    };
  }

  private async findOwnedKey(userId: string, id: string): Promise<UserApiKey> {
    const found = await this.keyRepo.findOne({ where: { id, userId } });
    if (!found) {
      throw new NotFoundException('API Key 不存在或无权限操作');
    }
    return found;
  }

  async updateKey(
    userId: string,
    id: string,
    dto: UpdateApiKeyDto,
  ): Promise<ApiKeySummaryView> {
    const entity = await this.findOwnedKey(userId, id);
    if (entity.revokedAt) {
      throw new BadRequestException('已吊销的 API Key 不支持编辑，请新建密钥');
    }

    if (dto.name !== undefined) {
      const cleanName = dto.name.trim();
      if (!cleanName) {
        throw new BadRequestException('密钥名称不能为空');
      }
      entity.name = cleanName;
    }
    if (dto.isActive !== undefined) {
      entity.isActive = dto.isActive;
    }
    if (dto.expiresAt !== undefined) {
      entity.expiresAt = this.parseOptionalFutureDate(dto.expiresAt);
    }
    if (dto.allowedModels !== undefined) {
      entity.allowedModels = this.normalizeAllowedModels(dto.allowedModels);
    }
    if (dto.rpmLimit !== undefined) {
      entity.rpmLimit = dto.rpmLimit;
    }
    if (dto.creditLimit !== undefined) {
      entity.creditLimit =
        dto.creditLimit === null
          ? null
          : Math.max(1, Math.trunc(dto.creditLimit));
    }

    const saved = await this.keyRepo.save(entity);
    return this.toSummaryView(saved);
  }

  async revokeKey(userId: string, id: string): Promise<ApiKeySummaryView> {
    const entity = await this.findOwnedKey(userId, id);
    if (!entity.revokedAt) {
      entity.revokedAt = new Date();
      entity.isActive = false;
      await this.keyRepo.save(entity);
      this.logger.log(`用户 ${userId} 吊销 API Key: ${entity.keyPrefix}`);
    }
    return this.toSummaryView(entity);
  }

  async deleteKey(userId: string, id: string): Promise<{ success: boolean }> {
    const entity = await this.findOwnedKey(userId, id);
    await this.keyRepo.remove(entity);
    this.logger.log(`用户 ${userId} 删除 API Key: ${entity.keyPrefix}`);
    return { success: true };
  }

  async getKeyStats(userId: string, id: string, days = 7) {
    const key = await this.findOwnedKey(userId, id);
    const traces = await this.traceStorage.listTraces(userId, {
      source: 'api_gateway',
      apiKeyId: key.id,
      days,
      page: 1,
      pageSize: 20,
    });
    return {
      key: this.toSummaryView(key),
      recentTraces: traces.items,
      traceTotal: traces.total,
    };
  }

  /**
   * 校验原始 sk-erj-* Key 并返回绑定租户主体（供 GatewayAuthGuard 调用）
   */
  async authenticateRawKey(
    rawKey: string,
  ): Promise<AuthenticatedApiKeyResult | null> {
    const trimmed = rawKey.trim();
    if (!trimmed.startsWith(ApiKeysService.KEY_PREFIX)) {
      return null;
    }

    const keyHash = ApiKeysService.hashRawKey(trimmed);
    const key = await this.keyRepo.findOne({ where: { keyHash } });
    if (!key) {
      return null;
    }

    const user = await this.userRepo.findOne({
      where: { id: key.userId },
      select: ['id', 'username', 'role', 'isActive'],
    });
    if (!user) {
      return null;
    }

    return { key, user };
  }

  /**
   * 原子累加密钥消耗统计，避免高并发调用覆盖计数
   */
  async recordKeyUsage(
    apiKeyId: string,
    delta: {
      creditsDelta?: number;
      promptTokens?: number;
      completionTokens?: number;
      clientIp?: string | null;
    },
  ): Promise<void> {
    const credits = Math.max(0, Math.trunc(delta.creditsDelta || 0));
    const promptTokens = Math.max(0, Math.trunc(delta.promptTokens || 0));
    const completionTokens = Math.max(
      0,
      Math.trunc(delta.completionTokens || 0),
    );
    const cleanIp = delta.clientIp?.trim().slice(0, 64) || null;

    await this.keyRepo
      .createQueryBuilder()
      .update(UserApiKey)
      .set({
        creditsUsed: () => `"creditsUsed" + ${credits}`,
        totalPromptTokens: () => `"totalPromptTokens" + ${promptTokens}`,
        totalCompletionTokens: () =>
          `"totalCompletionTokens" + ${completionTokens}`,
        requestCount: () => '"requestCount" + 1',
        lastUsedAt: () => 'NOW()',
        ...(cleanIp ? { lastUsedIp: cleanIp } : {}),
      })
      .where('id = :id', { id: apiKeyId })
      .execute();
  }
}
