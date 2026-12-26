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
        latestVersion: '0.3.4',
        latestVersionCode: 304,
        minSupportedVersion: '0.1.0',
        fileName: 'ERJ-Code-0.3.4-Setup.exe',
        downloadUrl: `${baseUrl}/downloads/ERJ-Code-0.3.4-Setup.exe`,
        packageSize: '89.49 MB',
        releaseNotes: [
          '云笔记生态深度闭环：MCP 面板新增「接入云笔记」一键官方预设，原生适配无状态 Streamable HTTP MCP 工具与 1-hop 双链资源读取',
          'erjcode:// 自定义协议与 Deep Link 冷热分发：支持从囧人云笔记 /erjcode 一键唤起 ERJ Code 并自动载入正文与双链上下文，未绑定 MCP 时自动引导配置并在连接成功后无缝续接任务',
          '发版级 E2E 回归加固：新增打包态云笔记 MCP 预设与 erjcode:// 冷/热启动双链路 E2E 自动化验证（5/5 全绿）',
        ],
        forceUpdate: false,
        publishedAt: '2026-12-26T08:00:00.000Z',
      };
    }

    return {
      latestVersion: '1.5.1',
      latestVersionCode: 19,
      minSupportedVersion: '1.0.0',
      fileName: 'aichat-latest.apk',
      downloadUrl: `${baseUrl}/downloads/aichat-latest.apk`,
      packageSize: '10.31 MB',
      releaseNotes: [
        'Phase 3 移动端模块化架构升级：拆解超千行 ChatNotifier 状态机与 8 大核心交互页面/组件，消除数据层对 UI 层反向依赖与语音目录分层错位',
        '体验与稳定性修复：修复语音合成输入框每帧重建导致的控制器泄漏与中文输入法光标跳动问题，修复对话乐观扣费与选中模型真实单价对齐及异步 mounted 守卫',
        '版本元数据对齐与质量验证：同步客户端内置版本号至 v1.5.1+19，全量 Flutter 单元测试 121/121 通过且静态分析零问题',
      ],
      forceUpdate: false,
      publishedAt: '2026-12-25T03:00:00.000Z',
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
