import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import sharp from 'sharp';
import {
  computeLogoLuminanceTone,
  loadBrandLogoDataUriSync,
  MAX_USER_BRAND_PRESETS,
  PresentationBrandService,
  resolveBrandLogoAbsolutePath,
} from './presentation-brand.service';

describe('PresentationBrandService', () => {
  const originalUploadDir = process.env.UPLOAD_DIR;
  let tempDir: string;
  let service: PresentationBrandService;

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ppt-brand-test-'));
    process.env.UPLOAD_DIR = tempDir;
  });

  beforeEach(() => {
    service = new PresentationBrandService();
  });

  afterAll(async () => {
    if (originalUploadDir === undefined) {
      delete process.env.UPLOAD_DIR;
    } else {
      process.env.UPLOAD_DIR = originalUploadDir;
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  async function makeSolidPng(
    r: number,
    g: number,
    b: number,
    width = 480,
    height = 160,
  ): Promise<Buffer> {
    return sharp({
      create: {
        width,
        height,
        channels: 4,
        background: { r, g, b, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
  }

  it('computes dark, light, and balanced luminance tones accurately while ignoring transparent pixels', () => {
    // 1 个全透明像素 + 1 个深炭色像素 -> dark
    const darkRgba = Buffer.from([255, 255, 255, 0, 15, 23, 42, 255]);
    expect(computeLogoLuminanceTone(darkRgba)).toBe('dark');

    // 1 个纯白像素 -> light
    const lightRgba = Buffer.from([248, 250, 252, 255]);
    expect(computeLogoLuminanceTone(lightRgba)).toBe('light');

    // 1 个中明度蓝像素 -> balanced (0.299*37 + 0.587*99 + 0.114*235 ≈ 96 -> let's test #25A0D8)
    const balancedRgba = Buffer.from([37, 160, 216, 255]);
    expect(computeLogoLuminanceTone(balancedRgba)).toBe('balanced');
  });

  it('rejects path traversal attempts in resolveBrandLogoAbsolutePath', () => {
    expect(resolveBrandLogoAbsolutePath('../secret.png')).toBeNull();
    expect(resolveBrandLogoAbsolutePath('presentations/brands/../../etc/passwd')).toBeNull();
    expect(resolveBrandLogoAbsolutePath('presentations/visuals/ppt_x_s0.jpg')).toBeNull();
  });

  it('uploads, resizes to <=320x120 PNG, detects tone, resolves BrandKit, replaces stale files, and deletes cleanly', async () => {
    const darkPng = await makeSolidPng(15, 23, 42, 640, 240);
    const first = await service.uploadUserBrandLogo('user-brand-01', {
      buffer: darkPng,
      mimetype: 'image/png',
      originalname: 'company-dark.png',
    });

    expect(first.tone).toBe('dark');
    expect(first.width).toBeLessThanOrEqual(320);
    expect(first.height).toBeLessThanOrEqual(120);
    expect(first.previewDataUri).toMatch(/^data:image\/png;base64,/);

    const loaded = await service.getUserBrandLogo('user-brand-01');
    expect(loaded?.logoId).toBe(first.logoId);

    const resolvedKit = await service.resolveBrandKitForUser('user-brand-01', {
      brandLogoId: first.logoId,
      brandName: '星澜科技战略部',
    });
    expect(resolvedKit).toMatchObject({
      logoId: first.logoId,
      logoTone: 'dark',
      brandName: '星澜科技战略部',
    });

    const dataUri = loadBrandLogoDataUriSync(resolvedKit);
    expect(dataUri).toMatch(/^data:image\/png;base64,/);

    // 传入不属于自己的 logoId 不会挂载 logoAssetPath
    const mismatched = await service.resolveBrandKitForUser('user-brand-01', {
      brandLogoId: 'logo_ffffffffffff',
      brandName: '仅署名',
    });
    expect(mismatched?.logoAssetPath).toBeUndefined();
    expect(mismatched?.brandName).toBe('仅署名');

    // 上传浅色新 Logo 替换旧文件，并自动清理旧文件
    const lightPng = await makeSolidPng(250, 250, 250, 200, 80);
    const second = await service.uploadUserBrandLogo('user-brand-01', {
      buffer: lightPng,
      mimetype: 'image/png',
      originalname: 'company-white.png',
    });
    expect(second.tone).toBe('light');
    expect(second.logoId).not.toBe(first.logoId);

    const del = await service.deleteUserBrandLogo('user-brand-01');
    expect(del.deleted).toBe(true);
    expect(await service.getUserBrandLogo('user-brand-01')).toBeNull();
  });

  it('rejects oversized or unsupported file formats', async () => {
    await expect(
      service.uploadUserBrandLogo('user-err', {
        buffer: Buffer.from('not-an-image'),
        mimetype: 'text/plain',
        originalname: 'notes.txt',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.uploadUserBrandLogo('user-err', {
        buffer: Buffer.alloc(2 * 1024 * 1024 + 10),
        mimetype: 'image/png',
        originalname: 'huge.png',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('supports multi-brand presets CRUD, exclusive default, scoped logo uploads, cross-preset BrandKit resolution, and safe orphan logo GC', async () => {
    const userId = 'user-multi-brand';

    // 1. 先上传快捷槽位 Logo（暗蓝）
    const quickLogo = await service.uploadUserBrandLogo(userId, {
      buffer: await makeSolidPng(15, 23, 42, 240, 80),
      mimetype: 'image/png',
      originalname: 'quick.png',
    });

    // 2. 为独立品牌方案上传专属 Logo（不覆盖 current.json）
    const presetLogo = await service.uploadUserBrandLogo(
      userId,
      {
        buffer: await makeSolidPng(240, 180, 70, 260, 90),
        mimetype: 'image/png',
        originalname: 'gold-client.png',
      },
      { setAsCurrent: false },
    );
    expect(presetLogo.logoId).not.toBe(quickLogo.logoId);
    expect((await service.getUserBrandLogo(userId))?.logoId).toBe(quickLogo.logoId);

    // 3. 新建 2 套品牌方案（第 2 套设为默认，应自动取消第 1 套默认）
    const p1 = await service.createUserBrandPreset(userId, {
      name: '星澜蓝路演',
      theme: 'editorial_cobalt',
      customAccentHex: '#2563eb',
      brandName: '星澜科技',
      logoId: quickLogo.logoId,
      isDefault: true,
    });
    expect(p1.preset.customAccentHex).toBe('#2563EB');
    expect(p1.preset.isDefault).toBe(true);
    expect(p1.preset.logo?.logoId).toBe(quickLogo.logoId);

    const p2 = await service.createUserBrandPreset(userId, {
      name: '鎏金董事会',
      theme: 'obsidian_gold',
      customAccentHex: '#E2B45C',
      brandName: '星澜董事会',
      logoId: presetLogo.logoId,
      isDefault: true,
    });
    expect(p2.presets).toHaveLength(2);
    expect(p2.presets[0].id).toBe(p2.preset.id);
    expect(p2.presets[0].isDefault).toBe(true);
    expect(p2.presets[1].isDefault).toBe(false);

    // 4. 清除快捷槽位 Logo 不得破坏已保存方案引用的 Logo（包括 quickLogo 与 presetLogo）
    const delQuick = await service.deleteUserBrandLogo(userId);
    expect(delQuick.deleted).toBe(true);
    expect(await service.getUserBrandLogo(userId)).toBeNull();

    const kitFromPreset1 = await service.resolveBrandKitForUser(userId, {
      brandLogoId: quickLogo.logoId,
      brandName: '星澜科技',
    });
    expect(kitFromPreset1?.logoId).toBe(quickLogo.logoId);
    expect(loadBrandLogoDataUriSync(kitFromPreset1)).toMatch(/^data:image\/png;base64,/);

    const kitFromPreset2 = await service.resolveBrandKitForUser(userId, {
      brandLogoId: presetLogo.logoId,
      brandName: '星澜董事会',
    });
    expect(kitFromPreset2?.logoId).toBe(presetLogo.logoId);

    // 5. 更新方案：重命名并解绑 presetLogo -> presetLogo 不再被引用，应被安全回收
    const updated = await service.updateUserBrandPreset(userId, p2.preset.id, {
      name: '鎏金纯文字版',
      customAccentHex: null,
      logoId: null,
    });
    expect(updated.preset.name).toBe('鎏金纯文字版');
    expect(updated.preset.customAccentHex).toBeUndefined();
    expect(updated.preset.logo).toBeNull();
    expect(
      await service.resolveBrandKitForUser(userId, { brandLogoId: presetLogo.logoId }),
    ).toBeUndefined();

    // 6. 删除方案 p1 后，其专属 quickLogo 也应被回收，且剩余列表仅剩 p2
    const delRes = await service.deleteUserBrandPreset(userId, p1.preset.id);
    expect(delRes.deleted).toBe(true);
    expect(delRes.presets).toHaveLength(1);
    expect(
      await service.resolveBrandKitForUser(userId, { brandLogoId: quickLogo.logoId }),
    ).toBeUndefined();

    // 7. 删除不存在的方案抛出 NotFoundException
    await expect(
      service.deleteUserBrandPreset(userId, 'preset_notexist12'),
    ).rejects.toThrow(NotFoundException);
  });

  it('enforces max 8 presets limit per user', async () => {
    const userId = 'user-limit-check';
    for (let i = 1; i <= MAX_USER_BRAND_PRESETS; i += 1) {
      await service.createUserBrandPreset(userId, {
        name: `品牌方案 ${i}`,
        theme: 'editorial_cobalt',
      });
    }
    const list = await service.listUserBrandPresets(userId);
    expect(list.presets).toHaveLength(MAX_USER_BRAND_PRESETS);
    expect(list.maxPresets).toBe(MAX_USER_BRAND_PRESETS);

    await expect(
      service.createUserBrandPreset(userId, {
        name: '超限方案 9',
        theme: 'warm_sand',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
