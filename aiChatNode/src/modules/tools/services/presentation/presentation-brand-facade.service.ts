import {
  BadRequestException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  CreateBrandPresetDto,
  UpdateBrandPresetDto,
} from '../../dto/brand-preset.dto';
import { PresentationBrandService } from './presentation-brand.service';

/**
 * PPT 企业品牌资产与预设方案应用服务
 * 负责鉴权校验、异常转换以及向底层 PresentationBrandService 的统一编排
 */
@Injectable()
export class PresentationBrandFacadeService {
  constructor(
    @Optional()
    private readonly presentationBrandService?: PresentationBrandService,
  ) {}

  private requireUserId(userId?: string): string {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    return userId;
  }

  /** 获取当前用户已上传的企业品牌 Logo 元数据与预览 */
  async getBrandLogo(userId?: string) {
    const uid = this.requireUserId(userId);
    const brandLogo = this.presentationBrandService
      ? await this.presentationBrandService.getUserBrandLogo(uid)
      : null;
    return { brandLogo };
  }

  /** 上传并清洗企业品牌 Logo（透明 PNG ≤320px + 自动测算明暗对比度） */
  async uploadBrandLogo(
    file: Express.Multer.File | undefined,
    scope?: string,
    userId?: string,
  ) {
    const uid = this.requireUserId(userId);
    if (!this.presentationBrandService) {
      throw new BadRequestException('品牌资产服务尚未就绪');
    }
    if (!file) {
      throw new BadRequestException('请选择需要上传的企业 Logo 图片');
    }
    const brandLogo = await this.presentationBrandService.uploadUserBrandLogo(
      uid,
      file,
      { setAsCurrent: scope !== 'preset' },
    );
    return {
      brandLogo,
      message: '企业品牌 Logo 已保存并完成深浅对比度适配',
    };
  }

  /** 删除当前用户快捷槽位的企业品牌 Logo（不影响已保存的多套品牌方案） */
  async deleteBrandLogo(userId?: string) {
    const uid = this.requireUserId(userId);
    if (!this.presentationBrandService) {
      return { deleted: false };
    }
    return this.presentationBrandService.deleteUserBrandLogo(uid);
  }

  /** 获取当前用户全部企业品牌预设方案与配额上限 */
  async listBrandPresets(userId?: string) {
    const uid = this.requireUserId(userId);
    if (!this.presentationBrandService) {
      return { presets: [], maxPresets: 8, currentLogo: null };
    }
    return this.presentationBrandService.listUserBrandPresets(uid);
  }

  /** 新建企业品牌预设方案（单用户最多 8 套） */
  async createBrandPreset(dto: CreateBrandPresetDto, userId?: string) {
    const uid = this.requireUserId(userId);
    if (!this.presentationBrandService) {
      throw new BadRequestException('品牌资产服务尚未就绪');
    }
    const result = await this.presentationBrandService.createUserBrandPreset(
      uid,
      dto,
    );
    return {
      ...result,
      message: `已保存品牌方案「${result.preset.name}」`,
    };
  }

  /** 更新企业品牌预设方案 */
  async updateBrandPreset(
    presetId: string,
    dto: UpdateBrandPresetDto,
    userId?: string,
  ) {
    const uid = this.requireUserId(userId);
    if (!this.presentationBrandService) {
      throw new BadRequestException('品牌资产服务尚未就绪');
    }
    const result = await this.presentationBrandService.updateUserBrandPreset(
      uid,
      presetId,
      dto,
    );
    return {
      ...result,
      message: `已更新品牌方案「${result.preset.name}」`,
    };
  }

  /** 删除指定企业品牌预设方案并安全回收孤儿 Logo */
  async deleteBrandPreset(presetId: string, userId?: string) {
    const uid = this.requireUserId(userId);
    if (!this.presentationBrandService) {
      return { deleted: false, presets: [] };
    }
    const result = await this.presentationBrandService.deleteUserBrandPreset(
      uid,
      presetId,
    );
    return {
      ...result,
      message: '已删除企业品牌方案',
    };
  }
}
