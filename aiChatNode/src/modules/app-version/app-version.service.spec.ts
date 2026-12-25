import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppVersionService } from './app-version.service';

describe('AppVersionService', () => {
  const createService = (env: Record<string, string | undefined> = {}) => {
    const configService = {
      get: jest.fn((key: string, defaultValue?: string) =>
        key in env ? env[key] : defaultValue,
      ),
    } as unknown as ConfigService;
    return new AppVersionService(configService);
  };

  it('keeps default android version metadata intact', () => {
    const service = createService();
    const info = service.getLatestVersionInfo();
    expect(info.latestVersion).toBe('1.5.1');
    expect(info.downloadUrl).toBe(
      'https://aichat.yanggenbwebsite.site/downloads/aichat-latest.apk',
    );
  });

  it('returns dedicated ERJ Code 0.3.3 metadata for windows-code and erj-code platforms', () => {
    const service = createService();
    const winCode = service.getLatestVersionInfo('windows-code');
    const aliasCode = service.getLatestVersionInfo('erj-code');

    expect(winCode.latestVersion).toBe('0.3.3');
    expect(winCode.latestVersionCode).toBe(303);
    expect(winCode.fileName).toBe('ERJ-Code-0.3.3-Setup.exe');
    expect(winCode.downloadUrl).toBe(
      'https://aichat.yanggenbwebsite.site/downloads/ERJ-Code-0.3.3-Setup.exe',
    );
    expect(aliasCode).toEqual(winCode);
  });

  it('computes hasUpdate and minSupportedVersion forceUpdate accurately', () => {
    const service = createService();
    const outdated = service.checkVersion('0.3.2', 'windows-code');
    const latest = service.checkVersion('0.3.3', 'windows-code');
    const belowMin = service.checkVersion('0.0.9', 'windows-code');

    expect(outdated.hasUpdate).toBe(true);
    expect(outdated.forceUpdate).toBe(false);
    expect(outdated.currentVersion).toBe('0.3.2');
    expect(latest.hasUpdate).toBe(false);
    expect(belowMin.hasUpdate).toBe(true);
    expect(belowMin.forceUpdate).toBe(true);
  });

  it('loads and hot-reloads release manifest with sha256 when APP_VERSION_MANIFEST_PATH is configured', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erj-manifest-'));
    const manifestPath = path.join(tempDir, 'releases-manifest.json');

    try {
      const writeManifest = (version: string, sha256: string, mtimeOffsetSec: number) => {
        fs.writeFileSync(
          manifestPath,
          JSON.stringify({
            'windows-code': {
              latestVersion: version,
              latestVersionCode: 3,
              minSupportedVersion: '0.1.0',
              fileName: `ERJ-Code-${version}-Setup.exe`,
              downloadUrl: `/downloads/ERJ-Code-${version}-Setup.exe`,
              packageSize: '88.42 MB',
              fileSizeBytes: 92715008,
              sha256,
              releaseNotes: [`Release ${version}`],
              forceUpdate: false,
              publishedAt: '2026-12-16T10:00:00.000Z',
            },
          }),
          'utf8',
        );
        const targetTime = new Date(Date.now() + mtimeOffsetSec * 1000);
        fs.utimesSync(manifestPath, targetTime, targetTime);
      };

      const shaFirst = 'A'.repeat(64);
      const shaSecond = 'b'.repeat(64);
      writeManifest('0.2.0', shaFirst, 0);

      const service = createService({
        APP_URL: 'https://aichat.yanggenbwebsite.site/',
        APP_VERSION_MANIFEST_PATH: manifestPath,
      });

      const first = service.checkVersion('0.1.0', 'windows-code');
      expect(first.hasUpdate).toBe(true);
      expect(first.latestVersion).toBe('0.2.0');
      expect(first.downloadUrl).toBe(
        'https://aichat.yanggenbwebsite.site/downloads/ERJ-Code-0.2.0-Setup.exe',
      );
      expect(first.sha256).toBe('a'.repeat(64));
      expect(first.fileSizeBytes).toBe(92715008);

      // 更新清单并推进 mtime，无需重启实例即返回新版本
      writeManifest('0.2.1', shaSecond, 10);
      const second = service.checkVersion('0.2.0', 'windows-code');
      expect(second.hasUpdate).toBe(true);
      expect(second.latestVersion).toBe('0.2.1');
      expect(second.sha256).toBe(shaSecond);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('throws explicitly instead of silently falling back when configured manifest is missing or malformed', () => {
    const missingService = createService({
      APP_VERSION_MANIFEST_PATH: path.join(os.tmpdir(), 'non-existent-erj-manifest.json'),
    });
    expect(() => missingService.getLatestVersionInfo('windows-code')).toThrow(
      InternalServerErrorException,
    );

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erj-bad-manifest-'));
    const badPath = path.join(tempDir, 'broken.json');
    try {
      fs.writeFileSync(badPath, '{not-valid-json', 'utf8');
      const brokenService = createService({
        APP_VERSION_MANIFEST_PATH: badPath,
      });
      expect(() => brokenService.getLatestVersionInfo('windows-code')).toThrow(
        InternalServerErrorException,
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
