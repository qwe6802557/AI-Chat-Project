import { Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CreditsService } from '../../credits/credits.service';
import {
  CreditBusinessType,
  DEFAULT_PPT_CREDIT_COST,
} from '../../credits/types/credits.types';
import { FilesService } from '../../files/files.service';
import { PresentationRendererService } from '../services/presentation-renderer.service';
import { PresentationVisualService } from '../services/presentation/presentation-visual.service';
import { PresentationBrandService } from '../services/presentation/presentation-brand.service';
import { countInfographicSlides } from '../services/presentation/spec-normalizer';
import { resolveThemePalette } from '../services/presentation-themes';
import type {
  PresentationPatchInput,
  PresentationSpec,
  PresentationVisualMode,
} from '../types/presentation.types';
import type {
  IToolPlugin,
  ToolExecutionContext,
  ToolExecutionResult,
  ToolMetadata,
} from '../types/tools.types';
import { PRESENTATION_GENERATOR_METADATA } from './presentation-generator.schema';

/**
 * 原生 PPT 与在线 16:9 演示稿双轨生成插件
 * 内置 30 积分预扣与异常全额自动退还闭环，支持 create 新建与 patch 增量改页
 */
@Injectable()
export class PresentationGeneratorPlugin implements IToolPlugin {
  private readonly logger = new Logger(PresentationGeneratorPlugin.name);

  readonly metadata: ToolMetadata = PRESENTATION_GENERATOR_METADATA;

  constructor(
    private readonly rendererService: PresentationRendererService,
    private readonly filesService: FilesService,
    private readonly creditsService: CreditsService,
    @Optional()
    private readonly visualService?: PresentationVisualService,
    @Optional()
    private readonly brandService?: PresentationBrandService,
  ) {}

  async execute(
    args: Record<string, any>,
    context?: ToolExecutionContext,
  ): Promise<ToolExecutionResult> {
    const startTime = Date.now();
    if (!context?.userId) {
      return {
        status: 'error',
        output: null,
        error: '缺少用户身份上下文，无法生成演示文稿',
        durationMs: Date.now() - startTime,
      };
    }

    const mode: 'create' | 'patch' = args.mode === 'patch' ? 'patch' : 'create';
    let targetSpec: PresentationSpec;
    let artifactId: string;
    let version = 1;
    const presentationId = `ppt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

    // 1. 先在内存中严格校验或构建目标 Spec，不合法直接报错且绝不扣积分
    try {
      if (mode === 'patch') {
        const baseId =
          typeof args.basePresentationId === 'string'
            ? args.basePresentationId.trim()
            : '';
        if (!baseId) {
          return {
            status: 'error',
            output: null,
            error: '增量修改模式 (mode="patch") 必须传入 basePresentationId',
            durationMs: Date.now() - startTime,
          };
        }
        const loaded = await this.filesService.loadGeneratedPresentationSpec(
          baseId,
          context.userId,
        );
        const patchPayload = (args.patch || {}) as PresentationPatchInput;
        const effectiveVisualMode: PresentationVisualMode =
          patchPayload.updateVisualMode ??
          loaded.spec.visualMode ??
          context.pptStyle?.visualMode ??
          'editorial';
        targetSpec = this.rendererService.applyPatch(loaded.spec, {
          ...patchPayload,
          updateVisualMode: effectiveVisualMode,
        });
        artifactId = loaded.meta.artifactId || loaded.meta.presentationId;
        version = (loaded.meta.version || 1) + 1;
      } else {
        const rawSpec = (args.spec ?? args) as Partial<PresentationSpec>;
        const effectiveVisualMode: PresentationVisualMode =
          rawSpec.visualMode ?? context.pptStyle?.visualMode ?? 'editorial';
        targetSpec = this.rendererService.normalizeAndValidateSpec({
          ...rawSpec,
          visualMode: effectiveVisualMode,
        });
        artifactId = presentationId;
        version = 1;
      }

      // 若用户在风格面板中绑定了企业品牌 Logo 或企业署名，按用户归属安全装配到 Spec
      if (
        this.brandService &&
        !targetSpec.brandKit &&
        (context.pptStyle?.brandLogoId || context.pptStyle?.brandName)
      ) {
        const resolvedBrandKit = await this.brandService.resolveBrandKitForUser(
          context.userId,
          {
            brandLogoId: context.pptStyle?.brandLogoId,
            brandName: context.pptStyle?.brandName,
          },
        );
        if (resolvedBrandKit) {
          targetSpec = {
            ...targetSpec,
            brandKit: resolvedBrandKit,
          };
        }
      }
    } catch (validationErr: unknown) {
      return {
        status: 'error',
        output: null,
        error:
          validationErr instanceof Error
            ? validationErr.message
            : 'PPT 规格校验失败',
        durationMs: Date.now() - startTime,
      };
    }

    // 2. 预扣固定 30 积分（余额不足由 CreditsService 直接抛出并中止渲染）
    const chargeId = context.toolCallId || presentationId;
    try {
      await this.creditsService.deductDirectCredits({
        userId: context.userId,
        amount: DEFAULT_PPT_CREDIT_COST,
        businessType: CreditBusinessType.PPT_GENERATION,
        businessId: chargeId,
        remark: `智能体 PPT 生成：${targetSpec.title}`,
      });
    } catch (chargeErr: unknown) {
      return {
        status: 'error',
        output: { creditsCharged: 0, title: targetSpec.title },
        error:
          chargeErr instanceof Error
            ? chargeErr.message
            : '积分不足，无法生成 PPT',
        durationMs: Date.now() - startTime,
      };
    }

    // 3. 补全定制配图（单图异常优雅降级为矢量）并执行双轨渲染与落盘；任何失败立即全额退还 30 积分
    try {
      let visualCount = targetSpec.slides.filter((s) =>
        Boolean(s.visualAsset?.assetPath),
      ).length;
      if (this.visualService) {
        const hydrated = await this.visualService.hydrateSpecVisuals(
          targetSpec,
          presentationId,
        );
        targetSpec = hydrated.spec;
        visualCount = hydrated.totalVisualCount;
      }

      const [pptxBuffer, previewHtml] = await Promise.all([
        this.rendererService.renderPptxBuffer(targetSpec),
        Promise.resolve(this.rendererService.renderPreviewHtml(targetSpec)),
      ]);

      const saved = await this.filesService.saveGeneratedPresentation({
        presentationId,
        artifactId,
        userId: context.userId,
        sessionId: context.sessionId,
        spec: targetSpec,
        pptxBuffer,
        previewHtml,
        version,
      });

      const theme = resolveThemePalette(
        targetSpec.theme,
        targetSpec.customAccentHex,
      );
      const infographicCount = countInfographicSlides(targetSpec.slides);
      const presentation = {
        presentationId: saved.meta.presentationId,
        artifactId: saved.meta.artifactId,
        version: saved.meta.version,
        title: saved.meta.title,
        subtitle: saved.meta.subtitle,
        theme: saved.meta.theme,
        themeLabel: theme.label,
        accentColor: theme.accent,
        ...(targetSpec.customAccentHex
          ? { customAccentHex: targetSpec.customAccentHex }
          : {}),
        visualMode: targetSpec.visualMode ?? 'editorial',
        visualCount,
        infographicCount,
        hasBrandLogo: Boolean(targetSpec.brandKit?.logoAssetPath),
        ...(targetSpec.brandKit?.logoId
          ? { brandLogoId: targetSpec.brandKit.logoId }
          : {}),
        ...(targetSpec.brandKit?.brandName
          ? { brandName: targetSpec.brandKit.brandName }
          : {}),
        slideCount: saved.meta.slideCount,
        sizeBytes: saved.meta.sizeBytes,
        fileName: saved.meta.fileName,
        downloadUrl: saved.downloadUrl,
        previewUrl: saved.previewUrl,
        creditsCharged: DEFAULT_PPT_CREDIT_COST,
        createdAt: saved.meta.createdAt,
      };

      const visualNote =
        visualCount > 0 ? `，含 ${visualCount} 张定制配图` : '';
      const infographicNote =
        infographicCount > 0 ? `，含 ${infographicCount} 页矢量信息图` : '';
      return {
        status: 'success',
        output: {
          presentation,
          message: `已生成「${presentation.title}」（共 ${presentation.slideCount} 页${visualNote}${infographicNote}，主题：${theme.label}，消耗 ${DEFAULT_PPT_CREDIT_COST} 积分）。如需修改特定页，请以 mode="patch" 传入 basePresentationId="${presentation.presentationId}"。`,
        },
        durationMs: Date.now() - startTime,
      };
    } catch (renderErr: unknown) {
      const reason =
        renderErr instanceof Error ? renderErr.message : 'PPT 渲染落盘失败';
      this.logger.error(`PPT 生成失败，正在退还 30 积分: ${reason}`);
      try {
        await this.creditsService.refundDirectCredits({
          userId: context.userId,
          amount: DEFAULT_PPT_CREDIT_COST,
          businessType: CreditBusinessType.PPT_GENERATION,
          businessId: chargeId,
          remark: `PPT 生成失败全额退还积分：${targetSpec.title}`,
        });
      } catch (refundErr: unknown) {
        this.logger.error(
          `PPT 失败退还积分异常: ${refundErr instanceof Error ? refundErr.message : String(refundErr)}`,
        );
      }

      return {
        status: 'error',
        output: {
          creditsRefunded: DEFAULT_PPT_CREDIT_COST,
          title: targetSpec.title,
          reason,
        },
        error: `${reason}（已全额退还 ${DEFAULT_PPT_CREDIT_COST} 积分）`,
        durationMs: Date.now() - startTime,
      };
    }
  }
}
