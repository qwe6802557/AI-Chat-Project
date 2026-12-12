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
    expect(document.documentElement.dataset.theme).toBe('light')

    appearance.setThemePreference('dark')
    expect(appearance.resolvedTheme).toBe('dark')
    expect(appearance.isDark).toBe(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(terminal.themeMode).toBe('slate-dark')

    appearance.setContrast('high')
    appearance.setCodeFontSize(14)
    expect(document.documentElement.dataset.contrast).toBe('high')
    expect(document.documentElement.style.getPropertyValue('--erj-code-font-size')).toBe('14px')

    // 重新实例化 Store 验证持久化恢复
    setActivePinia(createPinia())
    const restored = useAppearanceStore()
    expect(restored.themePreference).toBe('dark')
    expect(restored.contrast).toBe('high')
    expect(restored.codeFontSize).toBe(14)
  })
})
