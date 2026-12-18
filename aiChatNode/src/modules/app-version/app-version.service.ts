import * as fs from 'node:fs';
import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * 应用版本元数据接口
 */
export interface AppVersionInfo {
  latestVersion: string;
  latestVersionCode: number;
  minSupportedVersion: string;
  downloadUrl: string;
  packageSize: string;
  fileName?: string;
  fileSizeBytes?: number;
  sha256?: string;
  releaseNotes: string[];
  forceUpdate: boolean;
  publishedAt: string;
}

/**
 * 版本检查结果响应结构
 */
export interface VersionCheckResult extends AppVersionInfo {
  hasUpdate: boolean;
  currentVersion: string;
}

type SupportedPlatformKey = 'android' | 'windows-code';

interface ManifestPlatformEntry {
  latestVersion: string;
  latestVersionCode: number;
  minSupportedVersion: string;
  downloadUrl: string;
  packageSize: string;
  fileName?: string;
  fileSizeBytes?: number;
  sha256?: string;
  releaseNotes: string[];
  forceUpdate?: boolean;
  publishedAt: string;
}

type ReleaseManifestDocument = Partial<
  Record<SupportedPlatformKey, ManifestPlatformEntry>
>;

interface ManifestCacheEntry {
  path: string;
  mtimeMs: number;
  data: ReleaseManifestDocument;
}

/**
 * 跨端应用版本升级服务
 * 支持通过 APP_VERSION_MANIFEST_PATH 加载动态 JSON 清单，发版替换清单即可即时生效而无需重启服务
 */
@Injectable()
export class AppVersionService {
  private manifestCache: ManifestCacheEntry | null = null;

  constructor(private readonly configService: ConfigService) {}

  /**
   * 获取最新版本信息与配置
   */
  getLatestVersionInfo(platform = 'android'): AppVersionInfo {
    const platformKey = this.resolvePlatformKey(platform);
    const baseUrl = this.resolveBaseUrl();
    const manifestPath = this.configService
      .get<string>('APP_VERSION_MANIFEST_PATH', '')
      ?.trim();

    if (manifestPath) {
      const manifest = this.loadManifestStrict(manifestPath);
      const entry = manifest[platformKey];
      if (!entry) {
        throw new InternalServerErrorException(
          `版本清单缺少平台条目: ${platformKey}`,
        );
      }
      return this.normalizeVersionInfo(entry, baseUrl);
    }

    return this.getBuiltInVersionInfo(platformKey, baseUrl);
  }

  /**
   * 对比客户端版本并下发升级策略
   */
  checkVersion(
    currentVersion = '1.0.0',
    platform = 'android',
  ): VersionCheckResult {
    const latestInfo = this.getLatestVersionInfo(platform);
    const hasUpdate =
      this.compareSemver(latestInfo.latestVersion, currentVersion) > 0;
    const belowMinSupported =
      this.compareSemver(latestInfo.minSupportedVersion, currentVersion) > 0;

    return {
      ...latestInfo,
      forceUpdate: Boolean(latestInfo.forceUpdate || belowMinSupported),
      hasUpdate,
      currentVersion,
    };
  }

  private resolvePlatformKey(platform?: string): SupportedPlatformKey {
    const normalized = (platform || 'android').trim().toLowerCase();
    if (
      normalized === 'windows-code' ||
      normalized === 'erj-code' ||
      normalized === 'code'
    ) {
      return 'windows-code';
    }
    return 'android';
  }

  private resolveBaseUrl(): string {
    return this.configService
      .get<string>('APP_URL', 'https://aichat.yanggenbwebsite.site')
      .replace(/\/+$/, '');
  }

  private resolveDownloadUrl(rawUrl: string, baseUrl: string): string {
    if (/^https?:\/\//i.test(rawUrl)) {
      return rawUrl;
    }
    const normalizedPath = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
    return `${baseUrl}${normalizedPath}`;
  }

  /**
   * 严格加载并校验外部版本清单；若清单缺失或损坏直接报错而非静默回退
   */
  private loadManifestStrict(manifestPath: string): ReleaseManifestDocument {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(manifestPath);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new InternalServerErrorException(
        `无法读取版本清单文件 (${manifestPath}): ${reason}`,
      );
    }

    if (
      this.manifestCache &&
      this.manifestCache.path === manifestPath &&
      this.manifestCache.mtimeMs === stat.mtimeMs
    ) {
      return this.manifestCache.data;
    }

    let parsed: unknown;
    try {
      const raw = fs.readFileSync(manifestPath, 'utf8');
      parsed = JSON.parse(raw);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new InternalServerErrorException(
        `版本清单 JSON 解析失败 (${manifestPath}): ${reason}`,
      );
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new InternalServerErrorException(
        `版本清单根节点必须为 JSON 对象 (${manifestPath})`,
      );
    }

    const doc = parsed as ReleaseManifestDocument;
    this.manifestCache = {
      path: manifestPath,
      mtimeMs: stat.mtimeMs,
      data: doc,
    };
    return doc;
  }

  private normalizeVersionInfo(
    entry: ManifestPlatformEntry,
    baseUrl: string,
  ): AppVersionInfo {
    if (
      typeof entry.latestVersion !== 'string' ||
      !entry.latestVersion.trim() ||
      typeof entry.downloadUrl !== 'string' ||
      !entry.downloadUrl.trim() ||
      !Array.isArray(entry.releaseNotes)
    ) {
      throw new InternalServerErrorException('版本清单条目缺少必要元数据字段');
    }

    return {
      latestVersion: entry.latestVersion.trim(),
      latestVersionCode: Number(entry.latestVersionCode) || 1,
      minSupportedVersion:
        (entry.minSupportedVersion || entry.latestVersion).trim(),
      downloadUrl: this.resolveDownloadUrl(entry.downloadUrl.trim(), baseUrl),
      packageSize: (entry.packageSize || '').trim(),
      fileName: entry.fileName?.trim() || undefined,
      fileSizeBytes:
        typeof entry.fileSizeBytes === 'number' && entry.fileSizeBytes > 0
          ? entry.fileSizeBytes
          : undefined,
      sha256: entry.sha256?.trim().toLowerCase() || undefined,
      releaseNotes: entry.releaseNotes.map((item) => String(item)),
      forceUpdate: Boolean(entry.forceUpdate),
      publishedAt: (entry.publishedAt || '').trim(),
    };
  }

  /**
   * 未配置外部清单路径时的开发态内置版本元数据
   */
  private getBuiltInVersionInfo(
    platformKey: SupportedPlatformKey,
    baseUrl: string,
  ): AppVersionInfo {
    if (platformKey === 'windows-code') {
      return {
        latestVersion: '0.2.5',
        latestVersionCode: 205,
        minSupportedVersion: '0.1.0',
        fileName: 'ERJ-Code-0.2.5-Setup.exe',
        downloadUrl: `${baseUrl}/downloads/ERJ-Code-0.2.5-Setup.exe`,
        packageSize: '88.4 MB',
        releaseNotes: [
          '新增云边协同 RAG 知识库与编码长期记忆：支持挂载云端知识库、@kb 上下文引用、分屏邻接切片只读预览，以及与主站物理隔离的作用域长期记忆召回与脱敏提炼',
          '新增个人 API Key（sk-erj-*）快捷签发联动：在「模型与自有 Key」设置中可一键基于当前 ERJ 账号签发密钥并自动回填 OpenAI 兼容网关配置',
          '新增本地与 SSH 远端 Worktree 合并冲突结构化引导卡：主仓冲突自动洁净回滚，支持点击冲突文件直达编辑器、复制基线同步命令、打开 Worktree 终端或一键派发 Agent 同步基线解冲突',
          '强化 SSH 多步 MFA 动态验证码认证体验（支持 2FA/TOTP/Authenticator/Duo 推送空回车确认、步序提示与取消即中止握手），并完成浅色/深色/高对比度双主题视觉对比度与弹窗滚动精修',
        ],
        forceUpdate: false,
        publishedAt: '2026-12-18T02:35:00.000Z',
      };
    }

    return {
      latestVersion: '1.5.0',
      latestVersionCode: 18,
      minSupportedVersion: '1.0.0',
      fileName: 'aichat-latest.apk',
      downloadUrl: `${baseUrl}/downloads/aichat-latest.apk`,
      packageSize: '10.31 MB',
      releaseNotes: [
        '重构 ERJ Chat 浅色画廊视觉体系，统一深度思考全宽面板并收纳常规工具调用',
        '支持多表格分析、双轨 PPT 演示文稿工作室、品牌套件与扩展插件工具中心',
        '移动端极致瘦身：原生库压缩 + R8 混淆与资源裁剪，安装包降至 10.31 MB，修复多账号缓存隔离与推理模型识别',
      ],
      forceUpdate: false,
      publishedAt: '2026-12-07T03:40:00.000Z',
    };
  }

  /**
   * 语义化版本号对比工具
   * @returns 1: v1 > v2, -1: v1 < v2, 0: v1 == v2
   */
  private compareSemver(v1: string, v2: string): number {
    const clean1 = v1
      .replace(/^v/, '')
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
    const clean2 = v2
      .replace(/^v/, '')
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);

    const maxLength = Math.max(clean1.length, clean2.length);
    for (let i = 0; i < maxLength; i++) {
      const num1 = clean1[i] ?? 0;
      const num2 = clean2[i] ?? 0;
      if (num1 > num2) return 1;
      if (num1 < num2) return -1;
    }
    return 0;
  }
}
