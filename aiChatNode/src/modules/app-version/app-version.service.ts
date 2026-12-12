import { Injectable } from '@nestjs/common';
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

/**
 * 移动端/跨端应用版本升级服务
 */
@Injectable()
export class AppVersionService {
  constructor(private readonly configService: ConfigService) {}

  /**
   * 获取最新版本信息与配置
   */
  getLatestVersionInfo(platform = 'android'): AppVersionInfo {
    const normalizedPlatform = (platform || 'android').trim().toLowerCase();
    const baseUrl = this.configService.get<string>(
      'APP_URL',
      'https://aichat.yanggenbwebsite.site',
    );

    if (
      normalizedPlatform === 'windows-code' ||
      normalizedPlatform === 'erj-code' ||
      normalizedPlatform === 'code'
    ) {
      return {
        latestVersion: '0.1.0',
        latestVersionCode: 1,
        minSupportedVersion: '0.1.0',
        downloadUrl: `${baseUrl}/downloads/ERJ-Code-latest-Setup.exe`,
        packageSize: '87.98 MB',
        releaseNotes: [
          '首发 ERJ Code 桌面编码智能体工作台，采用独立 UtilityProcess 本地 Runtime 与三级安全权限引擎',
          '内置 7 大本地编码工具、Checkpoint 快照回滚、CodeMirror 6 块级 Diff 审阅与 node-pty 原生终端',
          '支持浅色与曜石深色双主题、Agent/Plan/Ask 独立模式切换、三档字号联动及云端网关/自有 Key 双路由',
        ],
        forceUpdate: false,
        publishedAt: '2026-12-13T03:30:00.000Z',
      };
    }

    const isAndroid = normalizedPlatform === 'android';

    return {
      latestVersion: '1.5.0',
      latestVersionCode: 18,
      minSupportedVersion: '1.0.0',
      downloadUrl: isAndroid
        ? `${baseUrl}/downloads/aichat-latest.apk`
        : `${baseUrl}/downloads/aichat-latest.apk`,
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
   * 对比客户端版本并下发升级策略
   */
  checkVersion(
    currentVersion = '1.0.0',
    platform = 'android',
  ): VersionCheckResult {
    const latestInfo = this.getLatestVersionInfo(platform);
    const hasUpdate =
      this.compareSemver(latestInfo.latestVersion, currentVersion) > 0;

    return {
      ...latestInfo,
      hasUpdate,
      currentVersion,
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
