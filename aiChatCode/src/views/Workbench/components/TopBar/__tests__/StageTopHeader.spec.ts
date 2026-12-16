import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CURRENT_APP_VERSION } from '@/api/version'
import { useAppearanceStore } from '@/stores/appearance'
import { useAppUpdateStore } from '@/stores/appUpdate'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import StageTopHeader from '../StageTopHeader.vue'

describe('StageTopHeader', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('点击左上角 Logo 展开级联主菜单，支持文件/缩放二级菜单、版本展示与命令面板触发', async () => {
    const layoutStore = useWorkbenchLayoutStore()
    const wrapper = mount(StageTopHeader, {
      attachTo: document.body,
    })

    const brandBtn = wrapper.find('.brand-menu-btn')
    expect(brandBtn.exists()).toBe(true)
    expect(document.body.querySelector('.logo-menu-layer')).toBeNull()

    await brandBtn.trigger('click')
    const menuLayer = document.body.querySelector('.logo-menu-layer')
    expect(menuLayer).not.toBeNull()
    expect(menuLayer?.textContent).toContain('文件')
    expect(menuLayer?.textContent).toContain('缩放')
    expect(menuLayer?.textContent).toContain(`版本 ${CURRENT_APP_VERSION}`)
    expect(menuLayer?.textContent).toContain('检查更新')
    expect(menuLayer?.textContent).toContain('新建会话')
    expect(menuLayer?.textContent).toContain('Ctrl+N')
    expect(menuLayer?.textContent).toContain('打开命令面板')
    expect(menuLayer?.textContent).toContain('Ctrl+Shift+P')

    // 悬停或点击「缩放」切换至缩放二级菜单并执行放大
    const primaryRows = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('.primary-card .logo-menu-row'),
    )
    const zoomRow = primaryRows.find((el) => el.textContent?.includes('缩放'))
    expect(zoomRow).toBeTruthy()
    zoomRow?.click()
    await wrapper.vm.$nextTick()

    const zoomSub = document.body.querySelector('.sub-zoom')
    expect(zoomSub?.textContent).toContain('放大')
    expect(zoomSub?.textContent).toContain('缩小')
    expect(zoomSub?.textContent).toContain('重置缩放')

    const zoomInBtn = Array.from(
      zoomSub?.querySelectorAll<HTMLButtonElement>('.logo-menu-row') || [],
    ).find((el) => el.textContent?.includes('放大'))
    zoomInBtn?.click()
    await wrapper.vm.$nextTick()
    expect(layoutStore.zoomFactor).toBe(1.1)
    expect(document.body.querySelector('.logo-menu-layer')).toBeNull()

    // 重新打开并触发「打开命令面板」
    await brandBtn.trigger('click')
    const cmdBtn = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('.sub-file .logo-menu-row'),
    ).find((el) => el.textContent?.includes('打开命令面板'))
    cmdBtn?.click()
    await wrapper.vm.$nextTick()

    expect(layoutStore.searchModalOpen).toBe(true)
    expect(layoutStore.searchModalInitialQuery).toBe('>')
    wrapper.unmount()
  })

  it('检测到可用更新时在顶栏展示轻量更新胶囊并可直达系统设置通用页', async () => {
    const updateStore = useAppUpdateStore()
    const appearanceStore = useAppearanceStore()
    updateStore.latestInfo = {
      latestVersion: '0.2.2',
      latestVersionCode: 202,
      minSupportedVersion: '0.1.0',
      downloadUrl: 'https://aichat.yanggenbwebsite.site/downloads/ERJ-Code-0.2.2-Setup.exe',
      packageSize: '88.2 MB',
      releaseNotes: ['优化更新体验'],
      forceUpdate: false,
      publishedAt: '2026-12-16T10:00:00.000Z',
      hasUpdate: true,
      currentVersion: CURRENT_APP_VERSION,
    }
    updateStore.status = 'available'

    const wrapper = mount(StageTopHeader, {
      attachTo: document.body,
    })

    const pill = wrapper.find('.update-pill-btn')
    expect(pill.exists()).toBe(true)
    expect(pill.text()).toContain('v0.2.2 可用')
    expect(wrapper.find('.brand-update-dot').exists()).toBe(true)

    await pill.trigger('click')
    expect(appearanceStore.settingsOpen).toBe(true)
    expect(appearanceStore.activeSettingsSection).toBe('general')
    wrapper.unmount()
  })
})
