import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { UserService } from '../../modules/user/user.service';
import { AiProviderService } from '../../modules/ai-provider/ai-provider.service';
import { AiModelService } from '../../modules/ai-provider/ai-model.service';
import type { AiProvider } from '../../modules/ai-provider/entities/ai-provider.entity';
import {
  DEFAULT_MODEL_BILLING_MODE,
  DEFAULT_MODEL_CREDIT_COST,
  DEFAULT_CHAT_BILLING_MODE,
  DEFAULT_CHAT_MODEL_CREDIT_COST,
  CreditBusinessType,
} from '../../modules/credits/types/credits.types';
import { QINIU_ACTIVE_CHAT_MODELS } from '../../modules/ai-provider/constants/qiniu-models';
import { CreditsService } from '../../modules/credits/credits.service';

interface SeedSummary {
  createdProviders: number;
  skippedProviders: number;
  createdModels: number;
  skippedModels: number;
}
/**
 * 数据库初始化服务
 * 应用启动时自动执行数据初始化
 */
@Injectable()
export class DatabaseSeederService implements OnModuleInit {
  private readonly logger = new Logger(DatabaseSeederService.name);
  private readonly shouldFailFast = process.env.NODE_ENV === 'production';

  constructor(
    private readonly userService: UserService,
    private readonly aiProviderService: AiProviderService,
    private readonly aiModelService: AiModelService,
    private readonly creditsService: CreditsService,
  ) {}

  /**
   * 模块初始化时执行
   */
  async onModuleInit() {
    this.logger.log('开始执行数据库初始化...');

    try {
      await this.userService.initSuperAdmin();
      this.logger.log('超级管理员初始化完成');

      // 为超级管理员配置足额测试积分（无限积分）
      const admin = await this.userService.findByUsername('admin');
      if (admin) {
        const snapshot = await this.creditsService.getSnapshotForUser(admin.id);
        if (snapshot.remaining < 10000000) {
          await this.creditsService.grantCredits({
            userId: admin.id,
            amount: 999999999,
            businessType: CreditBusinessType.SYSTEM,
            remark: '管理员默认测试无限积分',
          });
          this.logger.log('已为超级管理员注入默认测试积分: 999999999');
        }
      }

      const summary = await this.seedAiProviders();
      this.logger.log(
        `AI 种子校验完成: 新建供应商 ${summary.createdProviders} 个，跳过已存在供应商 ${summary.skippedProviders} 个，新建模型 ${summary.createdModels} 个，跳过已存在模型 ${summary.skippedModels} 个`,
      );

      this.logger.log('数据库初始化完成！');
    } catch (error) {
      this.logger.error('数据库初始化失败:', error);
      if (this.shouldFailFast) {
        throw error;
      }
      this.logger.warn(
        '当前处于非生产环境，应用将继续启动，但数据库初始化未完全成功',
      );
    }
  }

  /**
   * 初始化 AI 供应商和模型种子数据
   * 当前阶段：仅注册 Grok2API 供应商及 grok-chat-fast / grok-imagine-image-lite 等可用模型
   * 在问与 Claude 相关 seed 已暂时注释，数据库历史记录需通过 isActive=false 脚本同步禁用
   */
  private async seedAiProviders(): Promise<SeedSummary> {
    this.logger.log('开始校验 AI 供应商和模型...');

    const summary: SeedSummary = {
      createdProviders: 0,
      skippedProviders: 0,
      createdModels: 0,
      skippedModels: 0,
    };

    // ===== Claude 供应商及其模型（暂时注释，后续如需恢复请取消注释）=====
    // const claudeProviderResult = await this.ensureProvider({
    //   name: 'Claude',
    //   description: 'Anthropic Claude AI - 第三方代理服务',
    //   website: 'https://anthropic.com',
    // });
    // summary[
    //   claudeProviderResult.created ? 'createdProviders' : 'skippedProviders'
    // ] += 1;
    //
    // const claudeModelResult = await this.ensureModel({
    //   providerId: claudeProviderResult.provider.id,
    //   modelName: 'Claude Opus 4.5',
    //   modelId: 'claude-opus-4-5-20251101',
    //   inputPrice: 0.003,
    //   outputPrice: 0.015,
    //   contextLength: 200000,
    //   maxOutput: 8192,
    //   availability: 99.9,
    //   tps: 100,
    //   description: 'Anthropic 的兼容接入模型',
    //   billingMode: DEFAULT_MODEL_BILLING_MODE,
    //   creditCost: DEFAULT_MODEL_CREDIT_COST,
    // });
    // summary[
    //   claudeModelResult === 'created' ? 'createdModels' : 'skippedModels'
    // ] += 1;

    // ===== Zaiwen 供应商及其模型种子（暂时注释，ZAIWEN_CHAT_MODEL_SEEDS 已置空数组）=====
    // const zaiwenProviderResult = await this.ensureProvider({
    //   name: 'Zaiwen',
    //   description: '在问 OpenAI 兼容接口供应商',
    //   website: 'https://www.zaiwenai.com',
    // });
    // summary[
    //   zaiwenProviderResult.created ? 'createdProviders' : 'skippedProviders'
    // ] += 1;
    //
    // for (const model of ZAIWEN_CHAT_MODEL_SEEDS) {
    //   const result = await this.ensureModel({
    //     providerId: zaiwenProviderResult.provider.id,
    //     modelName: model.modelId,
    //     modelId: model.modelId,
    //     inputPrice: model.inputMultiplier,
    //     outputPrice: model.outputMultiplier,
    //     contextLength: 0,
    //     maxOutput: 0,
    //     availability: 99.9,
    //     tps: 0,
    //     description: `在问官方支持模型，输入倍率 ${model.inputMultiplier}，输出倍率 ${model.outputMultiplier}`,
    //     billingMode: DEFAULT_MODEL_BILLING_MODE,
    //     creditCost: resolveZaiwenModelCreditCost(model.modelId),
    //   });
    //   summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    // }

    // ===== Gemini (Google) 供应商通道（预留，暂不下发淘汰型号种子，后续接入新模型时按需补充）=====
    const geminiProviderResult = await this.ensureProvider({
      name: 'Gemini',
      description: 'Google Gemini 美区原生高吞吐大模型通道',
      website: 'https://ai.google.dev',
    });
    summary[
      geminiProviderResult.created ? 'createdProviders' : 'skippedProviders'
    ] += 1;

    // 彻底下架并移除官方即将淘汰的 Gemini 3.8 Flash 与 Gemini 4 Argon 模型记录
    const REMOVED_GEMINI_MODEL_IDS = [
      'gemini-3.8-flash-low',
      'gemini-3.8-flash-medium',
      'gemini-3.8-flash-high',
      'gemini-4-argon-low',
      'gemini-4-argon-medium',
      'gemini-4-argon-high',
    ];
    for (const removedId of REMOVED_GEMINI_MODEL_IDS) {
      try {
        const existing = await this.aiModelService.findByModelIdOrNull(removedId);
        if (existing) {
          await this.aiModelService.remove(existing.id);
          this.logger.log(`已彻底下架并移除淘汰模型: ${removedId}`);
        }
      } catch (err) {
        this.logger.warn(`移除淘汰模型 ${removedId} 失败: ${err}`);
      }
    }

    // ===== Grok2API 供应商及模型种子 =====
    const grok2apiProviderResult = await this.ensureProvider({
      name: 'Grok2API',
      description: '本机 Grok2API OpenAI 兼容服务',
      website: 'http://127.0.0.1:18000',
    });
    summary[
      grok2apiProviderResult.created ? 'createdProviders' : 'skippedProviders'
    ] += 1;

    const GROK2API_CHAT_MODELS = [
      {
        modelId: 'grok-chat-fast',
        modelName: 'Grok Chat Fast',
        description: '本机 Grok2API 快速聊天模型',
        sortOrder: 1,
        isActive: true,
      },
      {
        modelId: 'Console/grok-4.5',
        modelName: 'Grok 4.5',
        description: '本机 Grok2API 4.5 旗舰聊天模型（Console 通道）',
        sortOrder: 2,
        isActive: true,
      },
      {
        modelId: 'Console/grok-4.3',
        modelName: 'Grok 4.3',
        description: '本机 Grok2API 4.3 高性能聊天模型（Console 通道）',
        sortOrder: 3,
        isActive: true,
      },
    ];

    const GROK2API_IMAGE_MODELS = [
      {
        modelId: 'grok-imagine-image-lite',
        modelName: 'Grok Imagine Image Lite',
        description: 'Grok Web 图片生成轻量模型（上游风控假图池降级，已下架停用）',
        sortOrder: 98,
        isActive: false,
        category: 'image' as const,
        creditCost: 100,
      },
      {
        modelId: 'grok-imagine-image-2.0',
        modelName: 'Grok Imagine Image 2.0',
        description: 'Grok 2.0 官方图片生成旗舰模型（已下架停用）',
        sortOrder: 99,
        isActive: false,
        category: 'image' as const,
        creditCost: 100,
      },
    ];

    // 显式下架已停用/不可用的历史模型
    const DEPRECATED_MODEL_IDS = [
      'grok-4.3',
      'grok-build-0.1',
      'grok-4.5',
      'grok-4.6',
      'grok-4.7',
      'grok-composer-2.5-fast',
      'grok-imagine-image-lite',
      'grok-imagine-image-2.0',
      'gemini-2.5-flash-image',
      'gemini-3.0-pro-image-preview',
      'moonshotai/Kimi-K3',
      'spark-x2.5',
    ];
    for (const deprecatedId of DEPRECATED_MODEL_IDS) {
      try {
        const existing = await this.aiModelService.findByModelIdOrNull(deprecatedId);
        if (existing && (existing.isActive || existing.isDefault)) {
          await this.aiModelService.update(existing.id, {
            isActive: false,
            isDefault: false,
          });
          this.logger.log(`已下架不可用模型: ${deprecatedId}`);
        }
      } catch (err) {
        this.logger.warn(`下架模型 ${deprecatedId} 失败: ${err}`);
      }
    }

    for (const model of GROK2API_CHAT_MODELS) {
      const result = await this.ensureModel({
        providerId: grok2apiProviderResult.provider.id,
        modelName: model.modelName,
        modelId: model.modelId,
        inputPrice: 0,
        outputPrice: 0,
        contextLength: 0,
        maxOutput: 0,
        availability: 99.9,
        tps: 0,
        description: model.description,
        billingMode: DEFAULT_CHAT_BILLING_MODE,
        creditCost: DEFAULT_CHAT_MODEL_CREDIT_COST,
        sortOrder: model.sortOrder,
        isActive: model.isActive,
        category: 'chat',
      });
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }

    for (const model of GROK2API_IMAGE_MODELS) {
      const result = await this.ensureModel({
        providerId: grok2apiProviderResult.provider.id,
        modelName: model.modelName,
        modelId: model.modelId,
        inputPrice: 0,
        outputPrice: 0,
        contextLength: 0,
        maxOutput: 0,
        availability: 100,
        tps: 0,
        description: model.description,
        billingMode: DEFAULT_MODEL_BILLING_MODE,
        creditCost: model.creditCost,
        sortOrder: model.sortOrder,
        isActive: model.isActive,
        category: model.category,
      });
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }

    const GROK2API_VOICE_MODELS = [
      {
        modelId: 'grok-voice-think-fast-1.0',
        modelName: 'Grok 语音极速版 1.0',
        description: 'Grok 原生语音极速思考与拟真朗读模型 1.0',
        sortOrder: 1,
        isActive: true,
        category: 'voice' as const,
        creditCost: 20,
      },
      {
        modelId: 'grok-voice-think-fast-2.0',
        modelName: 'Grok 语音极速版 2.0',
        description: 'Grok 原生语音极速思考与拟真朗读模型 2.0，更低延迟与高自然度',
        sortOrder: 2,
        isActive: true,
        category: 'voice' as const,
        creditCost: 20,
      },
      {
        modelId: 'grok-voice-latest',
        modelName: 'Grok 语音最新版',
        description: 'Grok 官方最新语音大模型，全音色自然表达与流式输出',
        sortOrder: 3,
        isActive: true,
        category: 'voice' as const,
        creditCost: 20,
      },
      {
        modelId: 'grok-stt',
        modelName: 'Grok 语音识别 STT',
        description: 'Grok 官方高精度语音转文字识别模型',
        sortOrder: 4,
        isActive: true,
        category: 'voice' as const,
        creditCost: 20,
      },
    ];

    for (const model of GROK2API_VOICE_MODELS) {
      const result = await this.ensureModel({
        providerId: grok2apiProviderResult.provider.id,
        modelName: model.modelName,
        modelId: model.modelId,
        inputPrice: 0,
        outputPrice: 0,
        contextLength: 0,
        maxOutput: 0,
        availability: 100,
        tps: 0,
        description: model.description,
        billingMode: DEFAULT_MODEL_BILLING_MODE,
        creditCost: model.creditCost,
        sortOrder: model.sortOrder,
        isActive: model.isActive,
        category: model.category,
      });
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }

    // ===== Zhipu (智谱 AI) 供应商及模型种子 =====
    const zhipuProviderResult = await this.ensureProvider({
      name: 'Zhipu',
      description: '智谱 AI 大模型开放平台 (BigModel)',
      website: 'https://open.bigmodel.cn',
    });
    summary[
      zhipuProviderResult.created ? 'createdProviders' : 'skippedProviders'
    ] += 1;

    const ZHIPU_CHAT_MODELS = [
      {
        modelId: 'glm-4-flash',
        modelName: 'GLM-4-Flash',
        description: '智谱 AI 官方永久免费通用大模型，毫秒级快速响应与日常通用问答',
        sortOrder: 8,
        isActive: true,
        supportsVision: false,
      },
      {
        modelId: 'glm-4v-flash',
        modelName: 'GLM-4V-Flash 视觉理解',
        description: '智谱 AI 官方永久免费多模态视觉大模型，支持图表识别、文档看图与知识库视觉检索',
        sortOrder: 8,
        isActive: true,
        supportsVision: true,
        maxOutput: 1024,
      },
    ];

    for (const model of ZHIPU_CHAT_MODELS) {
      const result = await this.ensureModel({
        providerId: zhipuProviderResult.provider.id,
        modelName: model.modelName,
        modelId: model.modelId,
        inputPrice: 0,
        outputPrice: 0,
        contextLength: 128000,
        maxOutput: model.maxOutput ?? 4096,
        availability: 99.9,
        tps: 60,
        description: model.description,
        billingMode: DEFAULT_CHAT_BILLING_MODE,
        creditCost: DEFAULT_CHAT_MODEL_CREDIT_COST,
        sortOrder: model.sortOrder,
        isActive: model.isActive,
        category: 'chat',
        supportsVision: model.supportsVision,
      });
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }

    const ZHIPU_IMAGE_MODELS = [
      {
        modelId: 'cogview-3-flash',
        modelName: 'CogView-3 Flash (智谱)',
        description: '智谱 AI 官方永久免费文生图主力模型，中文理解精准，原生支持横屏/竖屏/方图全比例',
        sortOrder: 1,
        isActive: true,
        category: 'image' as const,
        creditCost: 10,
      },
    ];

    for (const model of ZHIPU_IMAGE_MODELS) {
      const result = await this.ensureModel({
        providerId: zhipuProviderResult.provider.id,
        modelName: model.modelName,
        modelId: model.modelId,
        inputPrice: 0,
        outputPrice: 0,
        contextLength: 0,
        maxOutput: 0,
        availability: 100,
        tps: 0,
        description: model.description,
        billingMode: DEFAULT_MODEL_BILLING_MODE,
        creditCost: model.creditCost,
        sortOrder: model.sortOrder,
        isActive: model.isActive,
        category: model.category,
      });
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }

    // ===== SiliconFlow (硅基流动) 供应商及模型种子 =====
    const siliconFlowProviderResult = await this.ensureProvider({
      name: 'SiliconFlow',
      description: '硅基流动 SiliconCloud 开源模型服务',
      website: 'https://cloud.siliconflow.cn',
    });
    summary[
      siliconFlowProviderResult.created ? 'createdProviders' : 'skippedProviders'
    ] += 1;

    const SILICONFLOW_CHAT_MODELS = [
      {
        modelId: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
        modelName: 'DeepSeek-R1-Distill (7B)',
        description: '硅基流动 DeepSeek-R1 蒸馏模型，具备强大深度思考与思维链推导能力',
        sortOrder: 9,
        isActive: true,
        supportsVision: false,
      },
      {
        modelId: 'Qwen/Qwen2.5-Coder-7B-Instruct',
        modelName: 'Qwen2.5-Coder (7B)',
        description: '硅基流动通义千问代码特化模型，专注算法编写、架构设计与工程调试',
        sortOrder: 10,
        isActive: true,
        supportsVision: false,
      },
      {
        modelId: 'Qwen/Qwen2.5-VL-72B-Instruct',
        modelName: 'Qwen2.5-VL (72B 视觉)',
        description: '硅基流动通义千问高精度多模态视觉模型，擅长复杂报表、图表与图文混排文档深度理解',
        sortOrder: 11,
        isActive: false,
        supportsVision: true,
      },
    ];

    for (const model of SILICONFLOW_CHAT_MODELS) {
      const result = await this.ensureModel({
        providerId: siliconFlowProviderResult.provider.id,
        modelName: model.modelName,
        modelId: model.modelId,
        inputPrice: 0,
        outputPrice: 0,
        contextLength: 128000,
        maxOutput: 4096,
        availability: 99.9,
        tps: 50,
        description: model.description,
        billingMode: DEFAULT_CHAT_BILLING_MODE,
        creditCost: DEFAULT_CHAT_MODEL_CREDIT_COST,
        sortOrder: model.sortOrder,
        isActive: model.isActive,
        category: 'chat',
        supportsVision: model.supportsVision,
      });
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }

    const SILICONFLOW_IMAGE_MODELS = [
      {
        modelId: 'Kwai-Kolors/Kolors',
        modelName: 'Kolors 可图 (硅基流动)',
        description: '硅基流动免费极速高清文生图备用模型，细节质感细腻，约 5 秒出图',
        sortOrder: 2,
        isActive: true,
        category: 'image' as const,
        creditCost: 10,
      },
    ];

    for (const model of SILICONFLOW_IMAGE_MODELS) {
      const result = await this.ensureModel({
        providerId: siliconFlowProviderResult.provider.id,
        modelName: model.modelName,
        modelId: model.modelId,
        inputPrice: 0,
        outputPrice: 0,
        contextLength: 0,
        maxOutput: 0,
        availability: 100,
        tps: 0,
        description: model.description,
        billingMode: DEFAULT_MODEL_BILLING_MODE,
        creditCost: model.creditCost,
        sortOrder: model.sortOrder,
        isActive: model.isActive,
        category: model.category,
      });
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }

    // ===== Qiniu (七牛云) 生图模型已下架停用（走账户现金计费，不走 Token 配额包） =====
    const qiniuProvider = await this.aiProviderService.findByName('Qiniu');
    if (qiniuProvider) {
      const QINIU_IMAGE_MODELS = [
        {
          modelId: 'gemini-2.5-flash-image',
          modelName: 'Gemini 2.5 Flash Image (七牛)',
          description: '七牛云 Google Nano Banana 文生图模型（直接扣除账户余额非配额包，已下架停用）',
          sortOrder: 96,
          isActive: false,
          category: 'image' as const,
          creditCost: 100,
        },
        {
          modelId: 'gemini-3.0-pro-image-preview',
          modelName: 'Gemini 3.0 Pro Image (七牛)',
          description: '七牛云 Google Nano Banana Pro 文生图模型（直接扣除账户余额非配额包，已下架停用）',
          sortOrder: 97,
          isActive: false,
          category: 'image' as const,
          creditCost: 100,
        },
      ];

      for (const model of QINIU_IMAGE_MODELS) {
        const result = await this.ensureModel({
          providerId: qiniuProvider.id,
          modelName: model.modelName,
          modelId: model.modelId,
          inputPrice: 0,
          outputPrice: 0,
          contextLength: 0,
          maxOutput: 0,
          availability: 100,
          tps: 0,
          description: model.description,
          billingMode: DEFAULT_MODEL_BILLING_MODE,
          creditCost: model.creditCost,
          sortOrder: model.sortOrder,
          isActive: model.isActive,
          category: model.category,
        });
        summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
      }

      // ===== 幂等同步七牛云 OpenAI 兼容在役对话模型并下架退役项 =====
      const qiniuSync = await this.aiModelService.syncQiniuActiveModels(
        qiniuProvider.id,
      );
      summary.createdModels += qiniuSync.created;
      summary.skippedModels += Math.max(
        0,
        QINIU_ACTIVE_CHAT_MODELS.length - qiniuSync.created,
      );
    }

    const SILICONFLOW_VIDEO_MODELS = [
      {
        modelId: 'Wan-AI/Wan2.2-T2V-A14B',
        modelName: 'Wan2.2 文生视频 A14B',
        description: 'Wan2.2 官方文生视频大模型，支持 16:9/9:16/1:1 高清生成',
        sortOrder: 1,
        isActive: true,
        category: 'video' as const,
        creditCost: 200,
      },
      {
        modelId: 'Wan-AI/Wan2.2-I2V-A14B',
        modelName: 'Wan2.2 图生视频 A14B',
        description: 'Wan2.2 官方图生视频大模型，支持首帧生动运镜与动态生成',
        sortOrder: 2,
        isActive: true,
        category: 'video' as const,
        creditCost: 200,
      },
    ];

    for (const model of SILICONFLOW_VIDEO_MODELS) {
      const result = await this.ensureModel({
        providerId: siliconFlowProviderResult.provider.id,
        modelName: model.modelName,
        modelId: model.modelId,
        inputPrice: 0,
        outputPrice: 0,
        contextLength: 0,
        maxOutput: 0,
        availability: 100,
        tps: 0,
        description: model.description,
        billingMode: DEFAULT_MODEL_BILLING_MODE,
        creditCost: model.creditCost,
        sortOrder: model.sortOrder,
        isActive: model.isActive,
        category: model.category,
      });
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }

    // ===== OurFreeModel (dsh-our-free-model) 本地免密网关通道 =====
    const ofmProviderResult = await this.ensureProvider({
      name: 'OurFreeModel',
      description: 'Our Free Model (dsh-our-free-model) 本地免密聚合网关通道',
      website: 'https://github.com/Ebony-Vinyl/dsh-our-free-model',
    });
    summary[
      ofmProviderResult.created ? 'createdProviders' : 'skippedProviders'
    ] += 1;

    const OUR_FREE_MODELS = [
      {
        modelId: 'deepseek-ai/DeepSeek-V4.1-Flash',
        modelName: 'DeepSeek-V4.1-Flash (EAC 协付)',
        description: 'Our Free Model EAC 通道：DeepSeek 前沿快速对话模型，已解锁 GitHub 协付通道',
        sortOrder: 11,
        isActive: true,
      },
      {
        modelId: 'z-ai/glm-5.3',
        modelName: 'GLM-5.3 (EAC 协付)',
        description: 'Our Free Model EAC 通道：智谱前沿旗舰大模型，全能逻辑推理与代码理解',
        sortOrder: 12,
        isActive: true,
      },
      {
        modelId: 'openai/gpt-oss-20b',
        modelName: 'GPT-OSS-20B (EAC 协付)',
        description: 'Our Free Model EAC 通道：高吞吐低延迟开源前沿模型，日常通用与极速问答',
        sortOrder: 13,
        isActive: true,
      },
      {
        modelId: 'kilo-auto/free',
        modelName: 'Kilo-Auto (OFM Free)',
        description: 'Our Free Model 免密通道：Kilo AI 自动优选免费前沿大模型',
        sortOrder: 14,
        isActive: true,
      },
    ];

    for (const model of OUR_FREE_MODELS) {
      const result = await this.ensureModel({
        providerId: ofmProviderResult.provider.id,
        modelName: model.modelName,
        modelId: model.modelId,
        inputPrice: 0,
        outputPrice: 0,
        contextLength: 128000,
        maxOutput: 4096,
        availability: 99.9,
        tps: 60,
        description: model.description,
        billingMode: DEFAULT_CHAT_BILLING_MODE,
        creditCost: DEFAULT_CHAT_MODEL_CREDIT_COST,
        sortOrder: model.sortOrder,
        isActive: model.isActive,
        category: 'chat',
      });
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }

        // ===== iFLYTEK (科大讯飞) 供应商及星火大模型与语音模型种子 =====
    const iflytekProviderResult = await this.ensureProvider({
      name: 'iFLYTEK',
      description: '科大讯飞星辰 MaaS 大模型与智能语音开放平台',
      website: 'https://www.xfyun.cn',
    });
    summary[
      iflytekProviderResult.created ? 'createdProviders' : 'skippedProviders'
    ] += 1;

    const IFLYTEK_MODELS = [
      {
        modelId: 'spark-x2.6',
        modelName: 'Spark-X2.6 (深度推理)',
        description:
          '科大讯飞旗舰 293B-A30B MoE 深度推理大模型，原生 1M 上下文与完整思考链，单次 1 积分',
        category: 'chat' as const,
        creditCost: 1,
        sortOrder: 10,
        isActive: true,
      },
      {
        modelId: 'spark-x2.6-4b',
        modelName: 'Spark-X2.6-4B (轻量开源)',
        description:
          '端侧轻量高效语言模型，支持 1M 上下文与 0 元畅享调用，单次 0 积分',
        category: 'chat' as const,
        creditCost: 0,
        sortOrder: 12,
        isActive: true,
      },
      {
        modelId: 'xfyun-tts',
        modelName: '科大讯飞高保真语音 (TTS)',
        description:
          '科大讯飞官方高保真在线语音合成，涵盖小燕/小露/许久/小婧/许小宝等精品发音人，单次 1 积分',
        category: 'voice' as const,
        creditCost: 1,
        sortOrder: 10,
        isActive: true,
      },
      {
        modelId: 'xfyun-iat',
        modelName: '科大讯飞语音听写 (STT)',
        description:
          '科大讯飞流式极速语音识别引擎，支持中英文与方言高精度转写，单次 1 积分',
        category: 'voice' as const,
        creditCost: 1,
        sortOrder: 11,
        isActive: true,
      },
    ];

    for (const model of IFLYTEK_MODELS) {
      const result = await this.ensureModel({
        providerId: iflytekProviderResult.provider.id,
        modelName: model.modelName,
        modelId: model.modelId,
        inputPrice: 0,
        outputPrice: 0,
        contextLength: 0,
        maxOutput: 0,
        availability: 100,
        tps: 0,
        description: model.description,
        billingMode: DEFAULT_MODEL_BILLING_MODE,
        creditCost: model.creditCost,
        sortOrder: model.sortOrder,
        isActive: model.isActive,
        category: model.category,
      });
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }

    // 同步数据库中内置历史聊天模型计费模式（保留七牛云种子配置的固定档/阶梯按量模式与讯飞自定义积分）
    try {
      const qiniuSeedMap = new Map(
        QINIU_ACTIVE_CHAT_MODELS.map((item) => [item.modelId, item]),
      );
      const allModels = await this.aiModelService.findAll();
      for (const m of allModels) {
        if (
          (m.category === 'chat' ||
            (!m.category &&
              m.modelId !== 'grok-imagine-image-lite' &&
              m.modelId !== 'grok-imagine-image-2.0')) &&
          !m.modelId.startsWith('spark-') &&
          !m.modelId.startsWith('xfyun-')
        ) {
          const qiniuSeed = qiniuSeedMap.get(m.modelId);
          if (qiniuSeed) {
            const expectedBillingMode =
              qiniuSeed.billingMode ?? DEFAULT_CHAT_BILLING_MODE;
            if (m.billingMode !== expectedBillingMode) {
              await this.aiModelService.update(m.id, {
                billingMode: expectedBillingMode,
              });
            }
            continue;
          }
          if (
            m.creditCost !== DEFAULT_CHAT_MODEL_CREDIT_COST ||
            m.billingMode !== DEFAULT_CHAT_BILLING_MODE
          ) {
            await this.aiModelService.update(m.id, {
              creditCost: DEFAULT_CHAT_MODEL_CREDIT_COST,
              billingMode: DEFAULT_CHAT_BILLING_MODE,
            });
            this.logger.log(
              `已同步聊天模型 ${m.modelId} 为固定 ${DEFAULT_CHAT_MODEL_CREDIT_COST} 积分 ${DEFAULT_CHAT_BILLING_MODE}`,
            );
          }
        }
      }

      // 检查是否已存在启用的默认聊天模型，若无则优先初始化可用模型为默认
      const hasActiveDefaultChat = allModels.some(
        (m) => m.category === 'chat' && m.isDefault && m.isActive,
      );
      if (!hasActiveDefaultChat) {
        const defaultCandidate =
          allModels.find(
            (m) =>
              m.modelId === 'deepseek/deepseek-v4.1-flash-1214' && m.isActive,
          ) ||
          allModels.find((m) => m.modelId === 'qiniu/conatus-free' && m.isActive) ||
          allModels.find((m) => m.modelId === 'spark-x2.6-4b' && m.isActive) ||
          allModels.find((m) => m.modelId === 'grok-chat-fast' && m.isActive) ||
          allModels.find((m) => m.category === 'chat' && m.isActive);
        if (defaultCandidate) {
          await this.aiModelService.setDefaultModel(defaultCandidate.id);
          this.logger.log(`初始化系统默认聊天模型为: ${defaultCandidate.modelName}`);
        }
      }

      // 检查是否已存在启用的默认生图模型，若无则初始化 cogview-3-flash 为默认
      const hasActiveDefaultImage = allModels.some(
        (m) => m.category === 'image' && m.isDefault && m.isActive,
      );
      if (!hasActiveDefaultImage) {
        const defaultCandidate =
          allModels.find((m) => m.modelId === 'cogview-3-flash' && m.isActive) ||
          allModels.find((m) => m.modelId === 'Kwai-Kolors/Kolors' && m.isActive) ||
          allModels.find((m) => m.category === 'image' && m.isActive);
        if (defaultCandidate) {
          await this.aiModelService.setDefaultModel(defaultCandidate.id);
          this.logger.log(`初始化系统默认生图模型为: ${defaultCandidate.modelName}`);
        }
      }

      // 检查是否已存在默认视频模型，若无则初始化 Wan-AI/Wan2.2-T2V-A14B 为默认
      const hasDefaultVideo = allModels.some((m) => m.category === 'video' && m.isDefault);
      if (!hasDefaultVideo) {
        const defaultCandidate =
          allModels.find((m) => m.modelId === 'Wan-AI/Wan2.2-T2V-A14B') ||
          allModels.find((m) => m.category === 'video' && m.isActive);
        if (defaultCandidate) {
          await this.aiModelService.setDefaultModel(defaultCandidate.id);
          this.logger.log(`初始化系统默认视频模型为: ${defaultCandidate.modelName}`);
        }
      }

      // 检查是否已存在默认语音模型，若无则初始化 grok-voice-think-fast-1.0 为默认
      const hasDefaultVoice = allModels.some((m) => m.category === 'voice' && m.isDefault);
      if (!hasDefaultVoice) {
        const defaultCandidate =
          allModels.find((m) => m.modelId === 'grok-voice-think-fast-1.0') ||
          allModels.find((m) => m.category === 'voice' && m.isActive);
        if (defaultCandidate) {
          await this.aiModelService.setDefaultModel(defaultCandidate.id);
          this.logger.log(`初始化系统默认语音模型为: ${defaultCandidate.modelName}`);
        }
      }
    } catch (err) {
      this.logger.warn(`同步已有聊天模型积分配置失败: ${err}`);
    }

    return summary;
  }

  /**
   * 确保供应商存在
   */
  private async ensureProvider(payload: {
    name: string;
    description: string;
    website: string;
  }): Promise<{ provider: AiProvider; created: boolean }> {
    const existingProvider = await this.aiProviderService.findByName(
      payload.name,
    );
    if (existingProvider) {
      this.logger.log(`供应商已存在，跳过覆盖: ${payload.name}`);
      return {
        provider: existingProvider,
        created: false,
      };
    }

    const provider = await this.aiProviderService.create({
      name: payload.name,
      description: payload.description,
      website: payload.website,
      isActive: true,
    });

    this.logger.log(`供应商创建成功: ${payload.name} (${provider.id})`);
    return { provider, created: true };
  }

  /**
   * 确保模型存在
   */
  private async ensureModel(payload: {
    providerId: string;
    modelName: string;
    modelId: string;
    inputPrice: number;
    outputPrice: number;
    contextLength: number;
    maxOutput: number;
    availability: number;
    tps: number;
    description: string;
    billingMode?: string;
    creditCost?: number;
    sortOrder?: number;
    isActive?: boolean;
    category?: 'chat' | 'image' | 'video' | 'voice';
    supportsVision?: boolean;
  }): Promise<'created' | 'skipped'> {
    const existingModel = await this.aiModelService.findByModelIdOrNull(
      payload.modelId,
    );

    if (existingModel) {
      // 保留管理员在模型管理控制台手动切换的 isActive 与 supportsVision 状态，启动时不强制回写覆盖
      const needsSortUpdate =
        payload.sortOrder !== undefined &&
        existingModel.sortOrder !== payload.sortOrder;
      const needsCategoryUpdate =
        payload.category !== undefined &&
        existingModel.category !== payload.category;
      const needsBillingModeUpdate =
        payload.billingMode !== undefined &&
        existingModel.billingMode !== payload.billingMode;
      const needsCreditCostUpdate =
        payload.creditCost !== undefined &&
        existingModel.creditCost !== payload.creditCost;
      const needsNameUpdate =
        payload.modelName !== undefined &&
        existingModel.modelName !== payload.modelName;
      const needsDescUpdate =
        payload.description !== undefined &&
        existingModel.description !== payload.description;

      if (
        needsSortUpdate ||
        needsCategoryUpdate ||
        needsBillingModeUpdate ||
        needsCreditCostUpdate ||
        needsNameUpdate ||
        needsDescUpdate
      ) {
        await this.aiModelService.update(existingModel.id, {
          modelName: payload.modelName ?? existingModel.modelName,
          description: payload.description ?? existingModel.description,
          sortOrder: payload.sortOrder ?? existingModel.sortOrder,
          category: payload.category ?? existingModel.category,
          billingMode: payload.billingMode ?? existingModel.billingMode,
          creditCost: payload.creditCost ?? existingModel.creditCost,
        });
        this.logger.log(`模型已更新配置(名称/描述/排序/分类/计费): ${payload.modelId}`);
      } else {
        this.logger.log(`模型已存在，跳过覆盖: ${payload.modelId}`);
      }
      return 'skipped';
    }

    await this.aiModelService.create({
      providerId: payload.providerId,
      modelName: payload.modelName,
      modelId: payload.modelId,
      inputPrice: payload.inputPrice,
      outputPrice: payload.outputPrice,
      contextLength: payload.contextLength,
      maxOutput: payload.maxOutput,
      availability: payload.availability,
      tps: payload.tps,
      description: payload.description,
      isActive: payload.isActive ?? true,
      billingMode: payload.billingMode || DEFAULT_MODEL_BILLING_MODE,
      creditCost: payload.creditCost ?? DEFAULT_MODEL_CREDIT_COST,
      sortOrder: payload.sortOrder ?? 0,
      category: payload.category ?? 'chat',
      supportsVision: payload.supportsVision ?? false,
    });

    this.logger.log(`模型创建成功: ${payload.modelId}`);
    return 'created';
  }
}
