import { ConfigService } from '@nestjs/config';
import { AppVersionService } from './app-version.service';

describe('AppVersionService', () => {
  let service: AppVersionService;

  beforeEach(() => {
    const configService = {
      get: jest.fn((_key: string, defaultValue?: string) => defaultValue),
    } as unknown as ConfigService;
    service = new AppVersionService(configService);
  });

  it('keeps default android version metadata intact', () => {
    const info = service.getLatestVersionInfo();
    expect(info.latestVersion).toBe('1.5.0');
    expect(info.downloadUrl).toBe(
      'https://aichat.yanggenbwebsite.site/downloads/aichat-latest.apk',
    );
  });

  it('returns dedicated ERJ Code metadata for windows-code and erj-code platforms', () => {
    const winCode = service.getLatestVersionInfo('windows-code');
    const aliasCode = service.getLatestVersionInfo('erj-code');

    expect(winCode.latestVersion).toBe('0.1.0');
    expect(winCode.latestVersionCode).toBe(1);
    expect(winCode.packageSize).toBe('87.98 MB');
    expect(winCode.downloadUrl).toBe(
      'https://aichat.yanggenbwebsite.site/downloads/ERJ-Code-latest-Setup.exe',
    );
    expect(aliasCode).toEqual(winCode);
  });

  it('computes hasUpdate accurately for ERJ Code semver checks', () => {
    const outdated = service.checkVersion('0.0.9', 'windows-code');
    const latest = service.checkVersion('0.1.0', 'windows-code');

    expect(outdated.hasUpdate).toBe(true);
    expect(outdated.currentVersion).toBe('0.0.9');
    expect(latest.hasUpdate).toBe(false);
    expect(latest.currentVersion).toBe('0.1.0');
  });
});
