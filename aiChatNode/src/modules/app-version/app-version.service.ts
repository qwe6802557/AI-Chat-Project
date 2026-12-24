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
        latestVersion: '0.3.2',
        latestVersionCode: 302,
        minSupportedVersion: '0.1.0',
        fileName: 'ERJ-Code-0.3.2-Setup.exe',
        downloadUrl: `${baseUrl}/downloads/ERJ-Code-0.3.2-Setup.exe`,
        packageSize: '89.30 MB',
        releaseNotes: [
          '凭据安全升级：BYOK API Key 与 MCP 敏感环境变量及请求头接入系统级 safeStorage（Windows DPAPI / macOS Keychain / Linux libsecret）加密落盘，启动自动完成历史明文擦除与原地平滑迁移，跨设备密文支持安全脱敏',
          '终端与 SSH 远端体验闭环：底部集成终端跟随本地切仓、Git Worktree 互切与同 SSH 主机切目录自动重启绑定，引入并发令牌杜绝孤儿 PTY 并收敛离线待连态；新增零办公库膨胀的远端二进制读取，全面打通 SSH 工作区草稿检视、预览与运行',
          '快照持久化与长程上下文稳健性：补齐 Checkpoint 跨重启按轮次精准水合与跨项目清空隔离，拦截超 4MB 省略快照误覆写 0 字节；长程对话自动压缩升级为 assistant(tool_calls) 与连续 tool 原子组剥离，杜绝孤儿消息触发 HTTP 400',
          '运行时重连自愈闭环：UtilityProcess 崩溃恢复后自动对账并收敛过期运行态与流式占位，自动重建集成终端并保障工作区就绪后再同步 MCP 默认工作目录，消除崩溃后会话假死与终端失聪',
        ],
        forceUpdate: false,
        publishedAt: '2026-12-24T03:05:00.000Z',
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
