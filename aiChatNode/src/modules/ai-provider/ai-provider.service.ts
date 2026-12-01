import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AiProvider,
  type AiProviderAdapterType,
} from './entities/ai-provider.entity';
import { CreateProviderDto } from './dto/create-provider.dto';
import { UpdateProviderDto } from './dto/update-provider.dto';
import { maskApiKey } from './transformers/encrypted-string.transformer';
import { normalizeAndValidateBaseUrl } from './utils/provider-url.util';

export interface PublicAiProviderPayload {
  id: string;
  name: string;
  accessCount: number;
  description?: string;
  website?: string;
  isActive: boolean;
  adapterType: AiProviderAdapterType;
  createdAt: Date;
  updatedAt: Date;
  models?: AiProvider['models'];
}

export interface AdminAiProviderPayload extends PublicAiProviderPayload {
  baseUrl: string | null;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  modelCount: number;
  isConfigured?: boolean;
}

@Injectable()
export class AiProviderService {
  private readonly logger = new Logger(AiProviderService.name);

  constructor(
    @InjectRepository(AiProvider)
    private providerRepository: Repository<AiProvider>,
  ) {}

  /**
   * 序列化面向常规登录用户的供应商字段，严格屏蔽敏感凭据与内部接口地址
   */
  serializePublicProvider(provider: AiProvider): PublicAiProviderPayload {
    return {
      id: provider.id,
      name: provider.name,
      accessCount: provider.accessCount,
      description: provider.description,
      website: provider.website,
      isActive: provider.isActive,
      adapterType: provider.adapterType || 'builtin',
      createdAt: provider.createdAt,
      updatedAt: provider.updatedAt,
      ...(provider.models ? { models: provider.models } : {}),
    };
  }

  /**
   * 序列化面向超管的供应商管理字段，仅返回脱敏掩码而不暴露明文 API Key
   */
  serializeAdminProvider(
    provider: AiProvider,
    extra?: { isConfigured?: boolean; modelCount?: number },
  ): AdminAiProviderPayload {
    const rawKey = typeof provider.apiKey === 'string' ? provider.apiKey.trim() : '';

    return {
      id: provider.id,
      name: provider.name,
      accessCount: provider.accessCount,
      description: provider.description,
      website: provider.website,
      isActive: provider.isActive,
      adapterType: provider.adapterType || 'builtin',
      baseUrl: provider.baseUrl ?? null,
      hasApiKey: Boolean(rawKey),
      apiKeyMasked: maskApiKey(rawKey),
      modelCount: extra?.modelCount ?? provider.models?.length ?? 0,
      isConfigured: extra?.isConfigured,
      createdAt: provider.createdAt,
      updatedAt: provider.updatedAt,
    };
  }

  /**
   * 创建供应商
   */
  async create(createProviderDto: CreateProviderDto): Promise<AiProvider> {
    const existingProvider = await this.providerRepository.findOne({
      where: { name: createProviderDto.name },
    });

    if (existingProvider) {
      throw new ConflictException('供应商名称已存在');
    }

    const adapterType: AiProviderAdapterType =
      createProviderDto.adapterType ?? 'builtin';

    let normalizedBaseUrl: string | null = null;
    let normalizedApiKey: string | null = null;

    if (adapterType === 'openai_compatible') {
      normalizedBaseUrl = normalizeAndValidateBaseUrl(
        createProviderDto.baseUrl || '',
      );
      const rawApiKey = createProviderDto.apiKey?.trim() || '';
      if (!rawApiKey) {
        throw new BadRequestException('动态供应商 API Key 不能为空');
      }
      normalizedApiKey = rawApiKey;
    } else if (createProviderDto.baseUrl?.trim() || createProviderDto.apiKey?.trim()) {
      throw new BadRequestException(
        '内置供应商由环境变量驱动，不支持在数据库配置 Base URL 或 API Key',
      );
    }

    const provider = this.providerRepository.create({
      name: createProviderDto.name.trim(),
      description: createProviderDto.description?.trim() || undefined,
      website: createProviderDto.website?.trim() || undefined,
      isActive: createProviderDto.isActive ?? true,
      adapterType,
      baseUrl: normalizedBaseUrl,
      apiKey: normalizedApiKey,
    });
    const savedProvider = await this.providerRepository.save(provider);

    this.logger.log(
      `供应商创建成功: ${savedProvider.name} (${savedProvider.id})`,
    );

    return this.findOneWithSecret(savedProvider.id);
  }

  /**
   * 获取所有供应商（不包含加密密钥）
   */
  async findAll(includeModels = false): Promise<AiProvider[]> {
    const query = this.providerRepository.createQueryBuilder('provider');

    if (includeModels) {
      query.leftJoinAndSelect('provider.models', 'model');
    }

    query.orderBy('provider.createdAt', 'ASC');

    return query.getMany();
  }

  /**
   * 获取所有供应商并显式解密加载 API Key（仅供超管管理态或内部适配器路由使用）
   */
  async findAllWithSecrets(includeModels = false): Promise<AiProvider[]> {
    const query = this.providerRepository
      .createQueryBuilder('provider')
      .addSelect('provider.apiKey')
      .orderBy('provider.createdAt', 'ASC');

    if (includeModels) {
      query.leftJoinAndSelect('provider.models', 'model');
    }

    return query.getMany();
  }

  /**
   * 根据ID获取供应商（不包含密钥）
   */
  async findOne(id: string, includeModels = false): Promise<AiProvider> {
    const query = this.providerRepository.createQueryBuilder('provider');

    query.where('provider.id = :id', { id });

    if (includeModels) {
      query.leftJoinAndSelect('provider.models', 'model');
    }

    const provider = await query.getOne();

    if (!provider) {
      throw new NotFoundException('供应商不存在');
    }

    return provider;
  }

  /**
   * 根据ID获取供应商并加载解密后的 API Key（仅供内部鉴权与更新使用）
   */
  async findOneWithSecret(
    id: string,
    includeModels = false,
  ): Promise<AiProvider> {
    const query = this.providerRepository
      .createQueryBuilder('provider')
      .addSelect('provider.apiKey')
      .where('provider.id = :id', { id });

    if (includeModels) {
      query.leftJoinAndSelect('provider.models', 'model');
    }

    const provider = await query.getOne();

    if (!provider) {
      throw new NotFoundException('供应商不存在');
    }

    return provider;
  }

  /**
   * 更新供应商（动态供应商支持空密钥保持原值，并使用 save 触发加密转换器）
   */
  async update(
    id: string,
    updateProviderDto: UpdateProviderDto,
  ): Promise<AiProvider> {
    const provider = await this.findOneWithSecret(id, true);

    if (updateProviderDto.name && updateProviderDto.name !== provider.name) {
      const existingProvider = await this.providerRepository.findOne({
        where: { name: updateProviderDto.name },
      });

      if (existingProvider) {
        throw new ConflictException('供应商名称已存在');
      }
    }

    const currentAdapterType: AiProviderAdapterType =
      provider.adapterType || 'builtin';

    if (currentAdapterType === 'builtin') {
      if (
        (updateProviderDto.adapterType &&
          updateProviderDto.adapterType !== 'builtin') ||
        updateProviderDto.baseUrl?.trim() ||
        updateProviderDto.apiKey?.trim()
      ) {
        throw new BadRequestException(
          '内置环境变量供应商不可变更为动态模式或覆盖接口密钥',
        );
      }
    } else {
      if (
        updateProviderDto.adapterType &&
        updateProviderDto.adapterType !== 'openai_compatible'
      ) {
        throw new BadRequestException('动态供应商不支持降级为内置模式');
      }

      if (updateProviderDto.baseUrl !== undefined) {
        provider.baseUrl = normalizeAndValidateBaseUrl(
          updateProviderDto.baseUrl,
        );
      }

      if (
        updateProviderDto.apiKey !== undefined &&
        updateProviderDto.apiKey.trim() !== ''
      ) {
        provider.apiKey = updateProviderDto.apiKey.trim();
      }
    }

    if (updateProviderDto.name !== undefined) {
      provider.name = updateProviderDto.name.trim();
    }
    if (updateProviderDto.description !== undefined) {
      provider.description = updateProviderDto.description;
    }
    if (updateProviderDto.website !== undefined) {
      provider.website = updateProviderDto.website;
    }
    if (updateProviderDto.accessCount !== undefined) {
      provider.accessCount = updateProviderDto.accessCount;
    }
    if (updateProviderDto.isActive !== undefined) {
      provider.isActive = updateProviderDto.isActive;
    }

    await this.providerRepository.save(provider);
    this.logger.log(`供应商更新成功: ${id}`);

    return this.findOneWithSecret(id, true);
  }

  /**
   * 删除供应商
   */
  async remove(id: string): Promise<void> {
    await this.findOne(id);
    await this.providerRepository.delete(id);
    this.logger.log(`供应商删除成功: ${id}`);
  }

  /**
   * 增加访问量
   */
  async incrementAccessCount(id: string): Promise<void> {
    await this.providerRepository.increment({ id }, 'accessCount', 1);
    this.logger.log(`供应商访问量+1: ${id}`);
  }

  /**
   * 根据名称查找供应商
   */
  async findByName(name: string): Promise<AiProvider | null> {
    return this.providerRepository.findOne({ where: { name } });
  }
}
