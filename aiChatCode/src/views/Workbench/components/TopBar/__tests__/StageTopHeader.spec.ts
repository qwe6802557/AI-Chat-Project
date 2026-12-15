import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
    expect(menuLayer?.textContent).toContain('版本 0.1.0')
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
})
