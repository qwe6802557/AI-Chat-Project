import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ClaudeAdapter } from '../adapters/claude.adapter';
import { ZaiwenAdapter } from '../adapters/zaiwen.adapter';
import { Grok2APIAdapter } from '../adapters/grok2api.adapter';
import { ZhipuAdapter } from '../adapters/zhipu.adapter';
import { SiliconFlowAdapter } from '../adapters/siliconflow.adapter';
import { OFMAdapter } from '../adapters/ofm.adapter';
import { XfyunMaaSAdapter } from '../adapters/xfyun-maas.adapter';
import { GeminiAdapter } from '../adapters/gemini.adapter';
import { DynamicOpenAIAdapterRegistry } from '../adapters/openai-compatible.adapter';
import { IProviderAdapter } from '../adapters/provider-adapter.interface';
import { AiModel } from '../../ai-provider/entities/ai-model.entity';
import { AiProvider } from '../../ai-provider/entities/ai-provider.entity';
import { ChatMessage } from '../types/completion.types';

/**
 * AI 供应商适配器路由服务
 * 负责将内置供应商与动态 OpenAI 兼容供应商映射为统一适配器实例
 */
@Injectable()
export class AiAdapterRouterService {
  constructor(
    private readonly claudeAdapter: ClaudeAdapter,
    private readonly zaiwenAdapter: ZaiwenAdapter,
    private readonly grok2apiAdapter: Grok2APIAdapter,
    private readonly zhipuAdapter: ZhipuAdapter,
    private readonly siliconFlowAdapter: SiliconFlowAdapter,
    private readonly ofmAdapter: OFMAdapter,
    private readonly xfyunMaaSAdapter: XfyunMaaSAdapter,
    private readonly geminiAdapter: GeminiAdapter,
    @Optional()
    private readonly dynamicOpenAIAdapterRegistry?: DynamicOpenAIAdapterRegistry,
  ) {}

  /**
   * 根据供应商配置或名称路由适配器：动态供应商由数据库驱动，内置供应商走环境变量渠道
   */
  resolveAdapter(providerOrName: AiProvider | string): IProviderAdapter {
    if (
      typeof providerOrName !== 'string' &&
      providerOrName.adapterType === 'openai_compatible'
    ) {
      return this.requireDynamicRegistry().getOrCreate(providerOrName);
    }

    const providerName =
      typeof providerOrName === 'string' ? providerOrName : providerOrName.name;
    const normalizedProviderName = providerName.trim().toLowerCase();

    if (
      normalizedProviderName.includes('zaiwen') ||
      providerName.includes('在问')
    ) {
      return this.zaiwenAdapter;
    }

    if (
      normalizedProviderName.includes('claude') ||
      normalizedProviderName.includes('anthropic')
    ) {
      return this.claudeAdapter;
    }

    if (
      normalizedProviderName.includes('grok2api') ||
      normalizedProviderName.includes('grok')
    ) {
      return this.grok2apiAdapter;
    }

    if (
      normalizedProviderName.includes('zhipu') ||
      normalizedProviderName.includes('智谱')
    ) {
      return this.zhipuAdapter;
    }

    if (
      normalizedProviderName.includes('siliconflow') ||
      normalizedProviderName.includes('silicon') ||
      normalizedProviderName.includes('硅基流动')
    ) {
      return this.siliconFlowAdapter;
    }

    if (
      normalizedProviderName.includes('ourfreemodel') ||
      normalizedProviderName.includes('ofm') ||
      normalizedProviderName.includes('dsh') ||
      providerName.includes('免费模型')
    ) {
      return this.ofmAdapter;
    }

    if (
      normalizedProviderName.includes('xfyun') ||
      normalizedProviderName.includes('iflytek') ||
      normalizedProviderName.includes('讯飞') ||
      normalizedProviderName.includes('spark')
    ) {
      return this.xfyunMaaSAdapter;
    }

    if (
      normalizedProviderName.includes('gemini') ||
      normalizedProviderName.includes('google')
    ) {
      return this.geminiAdapter;
    }

    if (
      normalizedProviderName.includes('microsoft') ||
      normalizedProviderName.includes('edge')
    ) {
      throw new BadRequestException(
        'Microsoft Edge-TTS 属于专用语音引擎，不提供通用文本补全接口',
      );
    }

    throw new BadRequestException(`暂不支持供应商 ${providerName}`);
  }

  /**
   * 判定指定供应商当前是否已具备可用调用凭据
   */
  isProviderConfigured(provider: AiProvider): boolean {
    if (provider.adapterType === 'openai_compatible') {
      return Boolean(provider.baseUrl?.trim() && provider.apiKey?.trim());
    }

    try {
      return this.resolveAdapter(provider).isConfigured;
    } catch {
      return false;
    }
  }

  /**
   * 解析上游真实请求模型 ID（优先使用 upstreamModelId 覆盖映射）
   */
  resolveUpstreamModelId(model: AiModel, fallbackModelId: string): string {
    return model.upstreamModelId?.trim() || model.modelId || fallbackModelId;
  }

  /** 校验模型与所属供应商均处于启用状态，并解析上游真实模型 ID */
  validateActiveModelAndResolveUpstream(
    model: AiModel,
    modelId: string,
  ): { providerName: string; upstreamModelId: string } {
    if (!model.isActive) {
      throw new BadRequestException(`模型 ${modelId} 未启用`);
    }
    if (!model.provider?.isActive) {
      throw new BadRequestException(
        `供应商 ${model.provider?.name || '未知'} 未启用`,
      );
    }
    return {
      providerName: model.provider.name,
      upstreamModelId: this.resolveUpstreamModelId(model, modelId),
    };
  }

  /**
   * 检测消息列表是否包含图片多模态内容
   */
  hasImageContent(messages: ChatMessage[]): boolean {
    return messages.some(
      (msg) =>
        Array.isArray(msg.content) &&
        msg.content.some((part) => part.type === 'image_url'),
    );
  }

  /**
   * 清理指定动态供应商缓存的适配器实例
   */
  invalidateDynamicAdapter(providerId: string): void {
    this.dynamicOpenAIAdapterRegistry?.invalidate(providerId);
  }

  /**
   * 获取已初始化的动态 OpenAI 兼容适配器注册表
   */
  requireDynamicRegistry(): DynamicOpenAIAdapterRegistry {
    if (!this.dynamicOpenAIAdapterRegistry) {
      throw new BadRequestException('动态 OpenAI 兼容适配器注册表未初始化');
    }
    return this.dynamicOpenAIAdapterRegistry;
  }
}
