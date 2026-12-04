import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { ImageGeneration } from './entities/image-generation.entity';
import { CreateImageGenerationDto } from './dto/create-image-generation.dto';
import { CreditsService } from '../credits/credits.service';
import { AiModelService } from '../ai-provider/ai-model.service';
import { AiModel } from '../ai-provider/entities/ai-model.entity';
import { UserService } from '../user/user.service';
import { CreditBusinessType } from '../credits/types/credits.types';

export interface UpstreamImageItem {
  url?: string;
  b64_json?: string;
}

export interface UpstreamImageResponse {
  created?: number;
  data?: UpstreamImageItem[];
  images?: UpstreamImageItem[];
}

type ImageUpstreamChannel =
  | 'zhipu'
  | 'siliconflow'
  | 'openai_compatible'
  | 'grok2api';

interface ResolvedImageRoute {
  channel: ImageUpstreamChannel;
  baseUrl: string;
  apiKey?: string;
  upstreamModelId: string;
}

@Injectable()
export class ImagesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ImagesService.name);
  private timeoutSweepTimer?: NodeJS.Timeout;
  private isDestroyed = false;
  private static readonly IMAGE_TIMEOUT_MS = 3 * 60 * 1000;

  constructor(
    @InjectRepository(ImageGeneration)
    private readonly imageRepo: Repository<ImageGeneration>,
    private readonly configService: ConfigService,
    private readonly creditsService: CreditsService,
    private readonly aiModelService: AiModelService,
    private readonly userService: UserService,
  ) {}

  async onModuleInit() {
    try {
      await this.sweepTimeoutTasks();
      this.timeoutSweepTimer = setInterval(() => {
        this.sweepTimeoutTasks().catch((err) =>
          this.logger.warn(`生图定时巡检执行异常: ${err.message}`),
        );
      }, 60000);
    } catch (err: any) {
      this.logger.warn(`初始化生图超时巡检失败: ${err.message}`);
    }
  }

  onModuleDestroy() {
    this.isDestroyed = true;
    if (this.timeoutSweepTimer) {
      clearInterval(this.timeoutSweepTimer);
    }
  }

  /**
   * 检测并自愈超时生图任务
   */
  async healTimeoutTask(task: ImageGeneration): Promise<ImageGeneration> {
    if (task.status !== 'pending') {
      return task;
    }

    const elapsed = Date.now() - new Date(task.createdAt).getTime();
    if (elapsed <= ImagesService.IMAGE_TIMEOUT_MS) {
      return task;
    }

    task.status = 'failed';
    task.errorMessage = '生图任务超时，已自动退还积分';
    const updated = await this.imageRepo.save(task);

    if (task.costCredits > 0) {
      await this.creditsService.refundDirectCredits({
        userId: task.userId,
        amount: task.costCredits,
        businessType: CreditBusinessType.IMAGE_GENERATION,
        businessId: task.id,
        modelId: task.modelId,
        remark: '生图超时退款',
      });
      this.logger.warn(`生图任务 ${task.id} 超时，已自愈为失败并退还 ${task.costCredits} 积分`);
    }

    return updated;
  }

  /**
   * 定时巡检自愈所有超时的僵尸生图任务
   */
  async sweepTimeoutTasks(): Promise<void> {
    if (this.isDestroyed) return;
    try {
      const threshold = new Date(Date.now() - ImagesService.IMAGE_TIMEOUT_MS);
      const timeoutTasks = await this.imageRepo.find({
        where: {
          status: 'pending',
          createdAt: LessThan(threshold),
        },
        take: 50,
      });

      for (const task of timeoutTasks) {
        await this.healTimeoutTask(task);
      }
    } catch (err: any) {
      this.logger.warn(`生图超时巡检失败: ${err.message}`);
    }
  }

  /**
   * 获取本地图片转存目录
   */
  private getUploadDir(): string {
    const root = process.env.UPLOAD_DIR?.trim() || 'uploads';
    return path.resolve(process.cwd(), root, 'images');
  }

  /**
   * 生成图片主流程：积分校验、扣费、多供应商路由调用、本地转存
   */
  async generateImages(
    userId: string,
    dto: CreateImageGenerationDto,
  ): Promise<ImageGeneration> {
    const defaultModel =
      this.configService.get<string>('DEFAULT_IMAGE_MODEL') ||
      'cogview-3-flash';
    const modelId = dto.model || defaultModel;

    const user = await this.userService.findById(userId);
    const isAdmin = user?.role === 'admin';

    const model = await this.aiModelService.findByModelIdOrNull(
      modelId,
      true,
      true,
    );
    if (!isAdmin && model && !model.isActive) {
      throw new BadRequestException(
        `模型 ${model.modelName || modelId} 当前已被管理员停用，暂不可用`,
      );
    }

    const unitCredits = model ? model.creditCost : 100;
    const numGenerations = dto.n ?? 1;
    const totalCost = unitCredits * numGenerations;

    if (!isAdmin && totalCost > 0) {
      const snapshot = await this.creditsService.getSnapshotForUser(userId);
      if (snapshot.remaining < totalCost) {
        throw new BadRequestException(
          `积分不足，本次生成需要 ${totalCost} 积分，剩余 ${snapshot.remaining} 积分`,
        );
      }
    }

    const aspectRatio = dto.aspect_ratio || '1:1';
    const resolution = dto.resolution || '1k';
    const quality = dto.quality || 'medium';

    const task = this.imageRepo.create({
      userId,
      prompt: dto.prompt,
      modelId,
      aspectRatio,
      resolution,
      quality,
      numGenerations,
      imageUrls: [],
      costCredits: totalCost,
      status: 'pending',
    });
    const savedTask = await this.imageRepo.save(task);

    if (totalCost > 0) {
      await this.creditsService.deductDirectCredits({
        userId,
        amount: totalCost,
        businessType: CreditBusinessType.IMAGE_GENERATION,
        businessId: savedTask.id,
        modelId,
        remark: `生图：${dto.prompt.slice(0, 30)}`,
      });
    }

    try {
      const route = this.resolveUpstreamRoute(modelId, model);
      const items = await this.requestUpstreamImages(route, {
        prompt: dto.prompt,
        numGenerations,
        aspectRatio,
        resolution,
        quality,
      });

      if (items.length === 0) {
        throw new Error('上游接口未返回任何图片数据');
      }

      const localUrls: string[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const savedUrl = await this.downloadAndSaveImage(
          savedTask.id,
          i,
          item,
          route.baseUrl,
        );
        localUrls.push(savedUrl);
      }

      savedTask.status = 'success';
      savedTask.imageUrls = localUrls;
      return await this.imageRepo.save(savedTask);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(`生图任务失败: ${msg}`, error instanceof Error ? error.stack : undefined);

      savedTask.status = 'failed';
      savedTask.errorMessage = msg;
      await this.imageRepo.save(savedTask);

      if (totalCost > 0) {
        await this.creditsService.refundDirectCredits({
          userId,
          amount: totalCost,
          businessType: CreditBusinessType.IMAGE_GENERATION,
          businessId: savedTask.id,
          modelId,
          remark: `生图失败退款：${msg.slice(0, 50)}`,
        });
      }

      throw new BadRequestException(`生图失败: ${msg}`);
    }
  }

  /**
   * 按模型所属供应商解析生图上游地址与认证凭据
   */
  private resolveUpstreamRoute(
    modelId: string,
    model: AiModel | null,
  ): ResolvedImageRoute {
    const provider = model?.provider;
    const providerName = (provider?.name || '').trim().toLowerCase();
    const upstreamModelId = model?.upstreamModelId?.trim() || modelId;

    // 1. 智谱 AI（CogView / GLM-Image）
    if (
      providerName === 'zhipu' ||
      modelId.toLowerCase().startsWith('cogview-') ||
      modelId.toLowerCase() === 'glm-image'
    ) {
      const baseUrl =
        provider?.baseUrl?.trim() ||
        this.configService.get<string>('ZHIPU_BASE_URL') ||
        'https://open.bigmodel.cn/api/paas/v4';
      const apiKey =
        provider?.apiKey?.trim() ||
        this.configService.get<string>('ZHIPU_API_KEY');
      if (!apiKey) {
        throw new Error('智谱生图凭据未配置（ZHIPU_API_KEY）');
      }
      return { channel: 'zhipu', baseUrl, apiKey, upstreamModelId };
    }

    // 2. 硅基流动（Kolors / Z-Image / Qwen-Image 等）
    if (
      providerName === 'siliconflow' ||
      /^(Kwai-Kolors|Tongyi-MAI|Qwen|OpenMOSS-Team)\//i.test(modelId)
    ) {
      const baseUrl =
        provider?.baseUrl?.trim() ||
        this.configService.get<string>('SILICONFLOW_BASE_URL') ||
        'https://api.siliconflow.cn/v1';
      const apiKey =
        provider?.apiKey?.trim() ||
        this.configService.get<string>('SILICONFLOW_API_KEY');
      if (!apiKey) {
        throw new Error('硅基流动生图凭据未配置（SILICONFLOW_API_KEY）');
      }
      return { channel: 'siliconflow', baseUrl, apiKey, upstreamModelId };
    }

    // 3. 动态 OpenAI 兼容供应商（如七牛云 Gemini Image）
    if (
      provider?.adapterType === 'openai_compatible' ||
      providerName === 'qiniu'
    ) {
      const baseUrl =
        provider?.baseUrl?.trim() ||
        this.configService.get<string>('QINIU_BASE_URL') ||
        'https://api.qnaigc.com/v1';
      const apiKey =
        provider?.apiKey?.trim() ||
        this.configService.get<string>('QINIU_API_KEY');
      if (!apiKey) {
        throw new Error(`供应商 ${provider?.name || 'Qiniu'} 生图凭据未配置`);
      }
      return { channel: 'openai_compatible', baseUrl, apiKey, upstreamModelId };
    }

    // 4. 默认兼容 Grok2API 通道
    const baseUrl =
      this.configService.get<string>('IMAGE_API_BASE_URL') ||
      this.configService.get<string>('GROK2API_BASE_URL') ||
      'http://1.15.171.111:8000/v1';
    const apiKey =
      this.configService.get<string>('IMAGE_API_KEY') ||
      this.configService.get<string>('GROK2API_KEY') ||
      this.configService.get<string>('GROK2API_API_KEY');

    return { channel: 'grok2api', baseUrl, apiKey, upstreamModelId };
  }

  /**
   * 按供应商协议组装载荷并拉取上游生图结果
   */
  private async requestUpstreamImages(
    route: ResolvedImageRoute,
    params: {
      prompt: string;
      numGenerations: number;
      aspectRatio: string;
      resolution: string;
      quality: string;
    },
  ): Promise<UpstreamImageItem[]> {
    const upstreamUrl = `${route.baseUrl.replace(/\/+$/, '')}/images/generations`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(route.apiKey ? { Authorization: `Bearer ${route.apiKey}` } : {}),
    };

    if (route.channel === 'siliconflow') {
      const payload = {
        model: route.upstreamModelId,
        prompt: params.prompt,
        image_size: this.mapSiliconFlowImageSize(
          params.aspectRatio,
          route.upstreamModelId,
        ),
        batch_size: params.numGenerations,
      };
      const resData = await this.postJsonWithRetry(upstreamUrl, headers, payload);
      return resData.images || resData.data || [];
    }

    if (route.channel === 'zhipu') {
      const size = this.mapZhipuImageSize(params.aspectRatio);
      const items: UpstreamImageItem[] = [];
      // 智谱 CogView 单次调用固定返回 1 张，按需循环补足目标张数
      for (let i = 0; i < params.numGenerations; i++) {
        const resData = await this.postJsonWithRetry(upstreamUrl, headers, {
          model: route.upstreamModelId,
          prompt: params.prompt,
          size,
        });
        items.push(...(resData.data || []));
      }
      return items;
    }

    if (route.channel === 'openai_compatible') {
      const size = this.mapOpenAiImageSize(params.aspectRatio);
      const items: UpstreamImageItem[] = [];
      // 兼容仅支持单张直出的网关（如七牛云 Gemini Image），按张数循环请求确保数量准确
      for (let i = 0; i < params.numGenerations; i++) {
        const resData = await this.postJsonWithRetry(upstreamUrl, headers, {
          model: route.upstreamModelId,
          prompt: params.prompt,
          n: 1,
          size,
        });
        items.push(...(resData.data || resData.images || []));
      }
      return items;
    }

    const resData = await this.postJsonWithRetry(upstreamUrl, headers, {
      model: route.upstreamModelId,
      prompt: params.prompt,
      n: params.numGenerations,
      aspect_ratio: params.aspectRatio,
      resolution: params.resolution,
      quality: params.quality,
      response_format: 'url',
    });
    return resData.data || [];
  }

  /**
   * 发送上游生图 JSON 请求，遇 502/503 自动等待 1.5 秒重试一次
   */
  private async postJsonWithRetry(
    upstreamUrl: string,
    headers: Record<string, string>,
    payload: Record<string, unknown>,
  ): Promise<UpstreamImageResponse> {
    let response = await fetch(upstreamUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok && (response.status === 502 || response.status === 503)) {
      this.logger.warn(`上游返回 ${response.status}，将在 1.5 秒后自动重试一次...`);
      await new Promise((r) => setTimeout(r, 1500));
      response = await fetch(upstreamUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
    }

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`上游生图响应异常 (${response.status}): ${errorText}`);
    }

    return (await response.json()) as UpstreamImageResponse;
  }

  /**
   * 将前端比例映射为智谱 CogView 官方支持的像素尺寸
   */
  private mapZhipuImageSize(aspectRatio: string): string {
    switch (aspectRatio) {
      case '16:9':
        return '1344x768';
      case '9:16':
        return '768x1344';
      case '4:3':
      case '3:2':
        return '1152x864';
      case '3:4':
      case '2:3':
        return '864x1152';
      case '1:1':
      default:
        return '1024x1024';
    }
  }

  /**
   * 将前端比例映射为硅基流动各模型支持的 image_size（Kolors 不支持横屏时回退 1024x1024）
   */
  private mapSiliconFlowImageSize(
    aspectRatio: string,
    upstreamModelId: string,
  ): string {
    if (upstreamModelId.toLowerCase().includes('kolors')) {
      switch (aspectRatio) {
        case '3:4':
          return '960x1280';
        case '2:3':
          return '768x1024';
        case '9:16':
          return '720x1280';
        case '1:1':
        case '16:9':
        case '3:2':
        case '4:3':
        default:
          return '1024x1024';
      }
    }
    return this.mapOpenAiImageSize(aspectRatio);
  }

  /**
   * 通用 OpenAI 兼容生图尺寸映射
   */
  private mapOpenAiImageSize(aspectRatio: string): string {
    switch (aspectRatio) {
      case '16:9':
        return '1344x768';
      case '9:16':
        return '768x1344';
      case '4:3':
        return '1152x864';
      case '3:4':
        return '864x1152';
      case '3:2':
        return '1248x832';
      case '2:3':
        return '832x1248';
      case '1:1':
      default:
        return '1024x1024';
    }
  }

  /**
   * 将远端生图数据转存到本地磁盘，并返回访问相对路径
   */
  private async downloadAndSaveImage(
    taskId: string,
    index: number,
    item: UpstreamImageItem,
    baseUrl?: string,
  ): Promise<string> {
    const uploadDir = this.getUploadDir();
    await fs.mkdir(uploadDir, { recursive: true });

    const filename = `${taskId}_${index}.png`;
    const targetPath = path.join(uploadDir, filename);

    if (item.b64_json) {
      const buffer = Buffer.from(item.b64_json, 'base64');
      await fs.writeFile(targetPath, buffer);
    } else if (item.url) {
      let downloadUrl = item.url;
      if (baseUrl) {
        try {
          const upstreamOrigin = new URL(baseUrl).origin;
          const parsed = new URL(downloadUrl, upstreamOrigin);
          if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') {
            downloadUrl = `${upstreamOrigin}${parsed.pathname}${parsed.search}`;
          }
        } catch {
          // ignore parsing error
        }
      }

      const res = await fetch(downloadUrl);
      if (!res.ok) {
        throw new Error(`无法下载远端图片: ${downloadUrl}`);
      }
      const arrayBuffer = await res.arrayBuffer();
      await fs.writeFile(targetPath, Buffer.from(arrayBuffer));
    } else {
      throw new Error('图片数据缺失 url 与 b64_json');
    }

    return `/images/media/${filename}`;
  }

  /**
   * 分页拉取当前用户的生成历史记录
   */
  async getHistory(
    userId: string,
    page: number = 1,
    pageSize: number = 20,
  ): Promise<{
    items: ImageGeneration[];
    total: number;
    page: number;
    pageSize: number;
    hasMore: boolean;
  }> {
    const take = Math.min(Math.max(1, pageSize), 50);
    const skip = (Math.max(1, page) - 1) * take;

    const [items, total] = await this.imageRepo.findAndCount({
      where: { userId },
      order: { createdAt: 'DESC' },
      skip,
      take,
    });

    const healedItems = await Promise.all(
      items.map((item) => this.healTimeoutTask(item)),
    );

    return {
      items: healedItems,
      total,
      page,
      pageSize: take,
      hasMore: skip + items.length < total,
    };
  }

  /**
   * 安全获取本地转存图片文件物理路径
   */
  async getMediaFilePath(filename: string): Promise<string> {
    if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/.test(filename)) {
      throw new BadRequestException('非法的图片文件名');
    }

    const filePath = path.join(this.getUploadDir(), filename);
    try {
      await fs.access(filePath);
      return filePath;
    } catch {
      throw new NotFoundException('请求的图片不存在');
    }
  }

  /**
   * 删除生图记录并物理清理关联的本地图片资源
   */
  async deleteImageTask(
    userId: string,
    taskId: string,
  ): Promise<{ success: boolean; message: string }> {
    const task = await this.imageRepo.findOne({
      where: { id: taskId },
    });

    if (!task) {
      throw new NotFoundException('未找到该生图记录');
    }

    const user = await this.userService.findById(userId);
    const isAdmin = user?.role === 'admin';
    if (task.userId !== userId && !isAdmin) {
      throw new ForbiddenException('无权删除该生图记录');
    }

    const uploadDir = this.getUploadDir();

    // 1. 根据任务存储的 imageUrls 物理删除磁盘图片
    if (Array.isArray(task.imageUrls)) {
      for (const url of task.imageUrls) {
        const filename = path.basename(url);
        if (/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/.test(filename)) {
          const filePath = path.join(uploadDir, filename);
          await fs.unlink(filePath).catch(() => {});
        }
      }
    }

    // 2. 防御性扫描清理以当前 taskId 开头的残留切片或文件
    try {
      const files = await fs.readdir(uploadDir);
      for (const file of files) {
        if (file.startsWith(`${taskId}_`)) {
          await fs.unlink(path.join(uploadDir, file)).catch(() => {});
        }
      }
    } catch {
      // 忽略目录不存在或权限问题
    }

    // 3. 从数据库中彻底删除实体
    await this.imageRepo.remove(task);

    return {
      success: true,
      message: '生图记录及关联图片资源已成功删除',
    };
  }
}
