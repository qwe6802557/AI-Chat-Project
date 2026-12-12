import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAppearanceStore } from '../appearance'
import { useTerminalStore } from '../terminal'

describe('useAppearanceStore', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.removeAttribute('data-contrast')
    setActivePinia(createPinia())
  })

  it('支持系统/浅色/深色三态切换并同步 DOM 令牌、持久化与终端配色', () => {
    const appearance = useAppearanceStore()
    const terminal = useTerminalStore()

    appearance.initAppearance()
    expect(appearance.resolvedTheme).toBe('light')
    expect(appearance.codeFontSize).toBe(14)
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.style.getPropertyValue('--erj-font-size')).toBe('14px')
    expect(document.documentElement.style.getPropertyValue('--erj-code-font-size')).toBe('14px')

    appearance.setThemePreference('dark')
    expect(appearance.resolvedTheme).toBe('dark')
    expect(appearance.isDark).toBe(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(terminal.themeMode).toBe('slate-dark')

    appearance.setContrast('high')
    appearance.setCodeFontSize(16)
    expect(document.documentElement.dataset.contrast).toBe('high')
    expect(document.documentElement.style.getPropertyValue('--erj-font-size')).toBe('16px')
    expect(document.documentElement.style.getPropertyValue('--erj-code-font-size')).toBe('16px')

    // 重新实例化 Store 验证持久化恢复
    setActivePinia(createPinia())
    const restored = useAppearanceStore()
    expect(restored.themePreference).toBe('dark')
    expect(restored.contrast).toBe('high')
    expect(restored.codeFontSize).toBe(16)

    // 模拟旧版无 fontScaleVersion 的 13px 缓存自动迁移至默认 14px
    localStorage.setItem(
      'erj_code_appearance_v1',
      JSON.stringify({ themePreference: 'dark', codeFontSize: 13 }),
    )
    setActivePinia(createPinia())
    const migrated = useAppearanceStore()
    expect(migrated.themePreference).toBe('dark')
    expect(migrated.codeFontSize).toBe(14)
  })
})
