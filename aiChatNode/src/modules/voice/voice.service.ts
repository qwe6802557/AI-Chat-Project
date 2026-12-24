import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import * as fs from 'fs/promises';
import * as path from 'path';
import { Repository } from 'typeorm';
import { CreditsService } from '../credits/credits.service';
import { CreditBusinessType } from '../credits/types/credits.types';
import {
  DEFAULT_FALLBACK_GROK_VOICES,
  EDGE_VOICES,
  type VoiceItem,
  XFYUN_VOICES,
} from './constants/voice-catalog.constants';
import { CreateTtsDto, QueryVoiceHistoryDto } from './dto/voice.dto';
import { VoiceTask } from './entities/voice-task.entity';
import {
  formatEdgeTtsError as formatEdgeTtsErrorHelper,
  synthesizeWithEdgeTts as runEdgeTtsSynthesis,
} from './providers/edge-tts.provider';
import {
  fetchUpstreamGrokVoices,
  synthesizeWithUpstreamGrokTts,
  transcribeWithUpstreamGrokStt,
  type UpstreamVoiceConfig,
} from './providers/grok-voice.provider';
import {
  synthesizeWithXfyunTts,
  type XfyunCredentials,
} from './providers/xfyun-voice.provider';

export { EDGE_VOICES, XFYUN_VOICES, type VoiceItem };

@Injectable()
export class VoiceService {
  private readonly logger = new Logger(VoiceService.name);
  public static readonly TTS_UNIT_COST = 20;
  public static readonly STT_UNIT_COST = 20;

  // 内置备用音色字典（在上游临时异常或未配置网络时保底）
  private cachedVoices: VoiceItem[] = [...DEFAULT_FALLBACK_GROK_VOICES];

  constructor(
    @InjectRepository(VoiceTask)
    private readonly voiceTaskRepo: Repository<VoiceTask>,
    private readonly creditsService: CreditsService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * 获取音频本地转存目录
   */
  public getUploadDir(): string {
    return path.resolve(process.cwd(), 'uploads', 'voice');
  }

  private getUpstreamConfig(): UpstreamVoiceConfig {
    const baseUrl =
      this.configService.get<string>('GROK2API_BASE_URL') ||
      this.configService.get<string>('VOICE_API_BASE_URL') ||
      'http://1.15.171.111:8000/v1';
    const apiKey =
      this.configService.get<string>('GROK2API_KEY') ||
      this.configService.get<string>('GROK2API_API_KEY') ||
      this.configService.get<string>('VOICE_API_KEY');
    return { baseUrl: baseUrl.replace(/\/+$/, ''), apiKey };
  }

  private getXfyunCredentials(): XfyunCredentials {
    return {
      appId: this.configService.get<string>('XFYUN_APPID') || '49a48188',
      apiSecret:
        this.configService.get<string>('XFYUN_API_SECRET') ||
        'ZGZmMWY1ODFlN2E2M2Y1NzlmODFiZWE4',
      apiKey:
        this.configService.get<string>('XFYUN_API_KEY') ||
        '5135581869d8f6d5d054e4a208a35040',
    };
  }

  /**
   * 格式化 Edge-TTS 异常为友好中文提示，避免暴露 Python 堆栈
   */
  public formatEdgeTtsError(rawStderr: string): string {
    return formatEdgeTtsErrorHelper(rawStderr);
  }

  /**
   * 使用系统 edge-tts 引擎执行零成本神经网络语音合成（保留签名兼容单测 spy）
   */
  private async synthesizeWithEdgeTts(
    text: string,
    voiceId: string,
    speed: number,
    targetPath: string,
  ): Promise<void> {
    await runEdgeTtsSynthesis({
      text,
      voiceId,
      speed,
      targetPath,
      logger: this.logger,
    });
  }

  /**
   * 获取可用音色列表
   */
  async getVoices(model?: string): Promise<{ voices: VoiceItem[] }> {
    if (model === 'xfyun-tts' || model?.startsWith('xfyun')) {
      return { voices: XFYUN_VOICES };
    }
    if (!model || model === 'edge-tts') {
      return { voices: EDGE_VOICES };
    }

    try {
      const voices = await fetchUpstreamGrokVoices(
        model,
        this.getUpstreamConfig(),
      );
      if (voices) {
        this.cachedVoices = voices;
        return { voices: this.cachedVoices };
      }
    } catch (err) {
      this.logger.warn(`获取上游音色列表失败，回退缓存字典: ${String(err)}`);
    }
    return { voices: this.cachedVoices };
  }

  /**
   * 提交 TTS 文本转语音任务
   */
  async createTts(userId: string, dto: CreateTtsDto): Promise<VoiceTask> {
    const model = dto.model || 'edge-tts';
    const isEdgeTts = model === 'edge-tts';
    const isXfyunTts = model === 'xfyun-tts' || model.startsWith('xfyun');
    const costCredits =
      isEdgeTts || isXfyunTts ? 1 : VoiceService.TTS_UNIT_COST;
    const speed = dto.speed || 1.0;
    const language = dto.language || 'zh';
    const voiceId = isEdgeTts
      ? dto.voiceId && dto.voiceId.includes('Neural')
        ? dto.voiceId
        : 'zh-CN-XiaoxiaoNeural'
      : isXfyunTts
        ? dto.voiceId || 'x4_xiaoyan'
        : dto.voiceId || 'eve';

    const savedTask = await this.voiceTaskRepo.save(
      this.voiceTaskRepo.create({
        userId,
        type: 'tts',
        model,
        voiceId,
        language,
        speed,
        text: dto.text,
        costCredits,
        status: 'pending',
      }),
    );

    await this.creditsService.deductDirectCredits({
      userId,
      amount: costCredits,
      businessType: CreditBusinessType.VOICE_TTS,
      businessId: savedTask.id,
      modelId: model,
      remark: `语音合成：${dto.text.slice(0, 30)}`,
    });

    const uploadDir = this.getUploadDir();
    await fs.mkdir(uploadDir, { recursive: true });
    const filename = `tts_${savedTask.id}.mp3`;
    const targetPath = path.join(uploadDir, filename);

    try {
      if (isEdgeTts) {
        await this.synthesizeWithEdgeTts(dto.text, voiceId, speed, targetPath);
        if ((await fs.stat(targetPath)).size === 0) {
          throw new Error('Edge-TTS 合成音频大小为 0 字节');
        }
      } else if (isXfyunTts) {
        await synthesizeWithXfyunTts({
          text: dto.text,
          voiceId,
          speed,
          targetPath,
          credentials: this.getXfyunCredentials(),
        });
        if ((await fs.stat(targetPath)).size === 0) {
          throw new Error('科大讯飞语音合成音频大小为 0 字节');
        }
      } else {
        await synthesizeWithUpstreamGrokTts({
          model,
          text: dto.text,
          voiceId,
          language,
          speed,
          targetPath,
          config: this.getUpstreamConfig(),
        });
      }

      savedTask.status = 'success';
      savedTask.audioUrl = `/voice/media/${filename}`;
      return await this.voiceTaskRepo.save(savedTask);
    } catch (error) {
      const isTimeout =
        (error instanceof Error && error.name === 'TimeoutError') ||
        String(error).includes('TimeoutError');
      const rawMsg = error instanceof Error ? error.message : String(error);
      const msg = isTimeout
        ? '语音生成响应超时，已全额退还积分'
        : isEdgeTts
          ? this.formatEdgeTtsError(rawMsg)
          : rawMsg;
      this.logger.error(`TTS 语音合成失败: ${msg}`);

      savedTask.status = 'failed';
      savedTask.errorMessage = msg;
      await this.voiceTaskRepo.save(savedTask);

      await this.creditsService.refundDirectCredits({
        userId,
        amount: costCredits,
        businessType: CreditBusinessType.VOICE_TTS,
        businessId: savedTask.id,
        modelId: model,
        remark: `语音合成失败退款：${msg.slice(0, 50)}`,
      });
      throw new BadRequestException(`语音合成失败: ${msg}`);
    }
  }

  /**
   * 提交 STT 语音识别转文字任务
   */
  async createStt(
    userId: string,
    file: Express.Multer.File,
    language?: string,
    model?: string,
  ): Promise<VoiceTask> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('请上传有效的音频文件');
    }

    const sttModel = model || 'grok-stt';
    const isXfyunIat = sttModel === 'xfyun-iat' || sttModel.startsWith('xfyun');
    const lang = language || 'zh';
    const costCredits = isXfyunIat ? 1 : VoiceService.STT_UNIT_COST;

    const savedTask = await this.voiceTaskRepo.save(
      this.voiceTaskRepo.create({
        userId,
        type: 'stt',
        model: sttModel,
        language: lang,
        speed: 1.0,
        text: '',
        costCredits,
        status: 'pending',
      }),
    );

    await this.creditsService.deductDirectCredits({
      userId,
      amount: costCredits,
      businessType: CreditBusinessType.VOICE_STT,
      businessId: savedTask.id,
      modelId: sttModel,
      remark: '语音识别转文字',
    });

    try {
      const extMatch = file.originalname?.match(/\.([a-zA-Z0-9]+)$/);
      const ext = extMatch ? extMatch[1].toLowerCase() : 'mp3';
      const uploadDir = this.getUploadDir();
      await fs.mkdir(uploadDir, { recursive: true });
      const filename = `stt_${savedTask.id}.${ext}`;
      await fs.writeFile(path.join(uploadDir, filename), file.buffer);
      savedTask.audioUrl = `/voice/media/${filename}`;

      const result = await transcribeWithUpstreamGrokStt({
        file,
        ext,
        model: sttModel,
        language: lang,
        config: this.getUpstreamConfig(),
      });

      savedTask.status = 'success';
      savedTask.text = result.text;
      savedTask.duration = result.duration;
      return await this.voiceTaskRepo.save(savedTask);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(`STT 语音识别失败: ${msg}`);

      savedTask.status = 'failed';
      savedTask.errorMessage = msg;
      await this.voiceTaskRepo.save(savedTask);

      await this.creditsService.refundDirectCredits({
        userId,
        amount: costCredits,
        businessType: CreditBusinessType.VOICE_STT,
        businessId: savedTask.id,
        modelId: sttModel,
        remark: `语音识别失败退款：${msg.slice(0, 50)}`,
      });
      throw new BadRequestException(`语音识别失败: ${msg}`);
    }
  }

  /**
   * 分页查询当前用户的语音历史任务
   */
  async getHistory(
    userId: string,
    query: QueryVoiceHistoryDto,
  ): Promise<{
    items: VoiceTask[];
    total: number;
    page: number;
    pageSize: number;
    hasMore: boolean;
  }> {
    const page = Math.max(1, query.page || 1);
    const pageSize = Math.min(Math.max(1, query.pageSize || 20), 50);
    const skip = (page - 1) * pageSize;

    const qb = this.voiceTaskRepo.createQueryBuilder('task');
    qb.where('task.userId = :userId', { userId });
    if (query.type && query.type !== 'all') {
      qb.andWhere('task.type = :type', { type: query.type });
    }
    qb.orderBy('task.createdAt', 'DESC').skip(skip).take(pageSize);

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      total,
      page,
      pageSize,
      hasMore: skip + items.length < total,
    };
  }

  /**
   * 安全获取本地音频文件物理路径
   */
  async getMediaFilePath(filename: string): Promise<string> {
    if (!/^[a-zA-Z0-9_.-]+\.(mp3|wav|m4a|webm|ogg|aac)$/i.test(filename)) {
      throw new BadRequestException('非法的音频文件名');
    }

    const filePath = path.join(this.getUploadDir(), filename);
    try {
      await fs.access(filePath);
      return filePath;
    } catch {
      throw new NotFoundException('请求的音频文件不存在');
    }
  }
}
