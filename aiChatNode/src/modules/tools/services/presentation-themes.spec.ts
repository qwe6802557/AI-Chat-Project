import {
  computeContrastRatio,
  normalizeHexColor,
  PRESENTATION_THEMES,
  resolveThemePalette,
} from './presentation-themes';

describe('presentation-themes', () => {
  it('defines all 8 high-taste commercial themes with WCAG-compliant contrast and no pure black', () => {
    const themeIds = Object.keys(PRESENTATION_THEMES);
    expect(themeIds).toHaveLength(8);
    expect(themeIds).toEqual(
      expect.arrayContaining([
        'editorial_cobalt',
        'obsidian_slate',
        'emerald_finance',
        'warm_sand',
        'obsidian_gold',
        'midnight_ocean',
        'crimson_research',
        'terracotta_atelier',
      ]),
    );

    for (const theme of Object.values(PRESENTATION_THEMES)) {
      const serialized = JSON.stringify(theme);
      expect(serialized).not.toContain('#000000');
      expect(computeContrastRatio(theme.inkPrimary, theme.canvasBg)).toBeGreaterThanOrEqual(7);
      expect(computeContrastRatio(theme.coverInk, theme.coverBg)).toBeGreaterThanOrEqual(7);
      expect(computeContrastRatio(theme.coverAccent, theme.coverBg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('derives harmonious custom brand palette with WCAG AA contrast guard', () => {
    // 传入极亮黄色时，系统应自动压低明度以确保浅底对比度达标
    const lightDerived = resolveThemePalette('editorial_cobalt', '#FFF000');
    expect(lightDerived.customAccentHex).toBe('#FFF000');
    expect(
      computeContrastRatio(lightDerived.accentInk, lightDerived.surfaceBg),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      computeContrastRatio(lightDerived.coverAccent, lightDerived.coverBg),
    ).toBeGreaterThanOrEqual(4.5);
    expect(lightDerived.chartPalette).toHaveLength(4);

    // 传入深炭暗主题 + 品牌青色
    const darkDerived = resolveThemePalette('obsidian_gold', '#0EA5E9');
    expect(darkDerived.isDark).toBe(true);
    expect(
      computeContrastRatio(darkDerived.accentInk, darkDerived.surfaceSubtle),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('normalizes pure black and ignores invalid customAccentHex values gracefully', () => {
    expect(normalizeHexColor('#000000')).toBe('#0F172A');
    expect(normalizeHexColor('2563eb')).toBe('#2563EB');
    expect(normalizeHexColor('not-a-color')).toBeUndefined();

    const fallback = resolveThemePalette('emerald_finance', 'invalid');
    expect(fallback.accent).toBe(PRESENTATION_THEMES.emerald_finance.accent);
    expect(fallback.customAccentHex).toBeUndefined();
  });
});
