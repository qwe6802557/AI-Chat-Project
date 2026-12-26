import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CURRENT_APP_VERSION } from '@/api/version'
import { useAppearanceStore } from '@/stores/appearance'
import { useAppUpdateStore } from '@/stores/appUpdate'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import StageTopHeader from '../StageTopHeader'

describe('StageTopHeader', () => {
  const originalErjCodeAPI = window.erjCodeAPI

  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    window.erjCodeAPI = undefined
  })

  afterEach(() => {
    window.erjCodeAPI = originalErjCodeAPI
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
    // 默认打开不展开二级子菜单，悬停至「文件」后才显示
    expect(document.body.querySelector('.sub-file')).toBeNull()
    expect(document.body.querySelector('.sub-zoom')).toBeNull()

    const primaryRows = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('.primary-card .logo-menu-row'),
    )
    const fileRow = primaryRows.find((el) => el.textContent?.includes('文件'))
    expect(fileRow).toBeTruthy()
    fileRow?.dispatchEvent(new MouseEvent('mouseenter'))
    await wrapper.vm.$nextTick()

    const fileSub = document.body.querySelector('.sub-file')
    expect(fileSub?.textContent).toContain('新建会话')
    expect(fileSub?.textContent).toContain('Ctrl+N')
    expect(fileSub?.textContent).toContain('打开命令面板')
    expect(fileSub?.textContent).toContain('Ctrl+Shift+P')

    // 悬停或点击「缩放」切换至缩放二级菜单并执行放大
    const zoomRow = primaryRows.find((el) => el.textContent?.includes('缩放'))
    expect(zoomRow).toBeTruthy()
    zoomRow?.dispatchEvent(new MouseEvent('mouseenter'))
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

    // 重新打开、悬停「文件」并触发「打开命令面板」
    await brandBtn.trigger('click')
    expect(document.body.querySelector('.sub-file')).toBeNull()
    const reopenFileRow = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('.primary-card .logo-menu-row'),
    ).find((el) => el.textContent?.includes('文件'))
    reopenFileRow?.dispatchEvent(new MouseEvent('mouseenter'))
    await wrapper.vm.$nextTick()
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

  it('Windows 桌面端渲染一体化窗口控制按钮并同步逻辑缩放与最大化状态，macOS 隐藏 Win 按钮并预留红绿灯安全区', async () => {
    const listenerHolder: { onChange?: (maximized: boolean) => void } = {}
    const windowMinimize = vi.fn().mockResolvedValue(undefined)
    const windowToggleMaximize = vi.fn().mockResolvedValue(true)
    const windowClose = vi.fn().mockResolvedValue(undefined)
    const setZoomFactor = vi.fn(async (factor: number) => factor)

    window.erjCodeAPI = {
      platform: 'win32',
      versions: { node: '22', chrome: '132', electron: '39' },
      selectWorkspaceDirectory: vi.fn(),
      selectAttachmentFiles: vi.fn().mockResolvedValue([]),
      getPathForFile: vi.fn(() => ''),
      openLocalFile: vi.fn().mockResolvedValue({ opened: true }),
      saveArtifactAs: vi.fn().mockResolvedValue({ saved: false }),
      saveCredentials: vi.fn(),
      loadCredentials: vi.fn(),
      clearCredentials: vi.fn(),
      saveByokApiKey: vi.fn().mockResolvedValue({ persisted: true, encrypted: true }),
      loadByokApiKey: vi.fn().mockResolvedValue(null),
      clearByokApiKey: vi.fn().mockResolvedValue(true),
      requestRuntimePort: vi.fn(),
      getAppVersion: vi.fn().mockResolvedValue(CURRENT_APP_VERSION),
      getZoomFactor: vi.fn().mockResolvedValue(1),
      setZoomFactor,
      windowMinimize,
      windowToggleMaximize,
      windowClose,
      windowIsMaximized: vi.fn().mockResolvedValue(false),
      setWindowTheme: vi.fn().mockResolvedValue(undefined),
      writeRichClipboard: vi.fn().mockResolvedValue(true),
      onWindowMaximizedChange: vi.fn((cb) => {
        listenerHolder.onChange = cb
        return () => {
          listenerHolder.onChange = undefined
        }
      }),
      downloadUpdate: vi.fn(),
      cancelUpdateDownload: vi.fn(),
      installDownloadedUpdate: vi.fn(),
      openExternalUrl: vi.fn(),
      saveMarkdownFile: vi.fn(),
      revealInFolder: vi.fn(),
      consumePendingDeepLink: vi.fn().mockResolvedValue(null),
      onDeepLinkTask: vi.fn(() => () => undefined),
      onUpdateProgress: vi.fn(() => () => undefined),
    }

    const layoutStore = useWorkbenchLayoutStore()
    await layoutStore.syncZoomFactor()
    expect(setZoomFactor).toHaveBeenCalledWith(1)
    expect(layoutStore.zoomFactor).toBe(1)

    const wrapper = mount(StageTopHeader, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.find('.stage-top-header').classes()).toContain('has-win-controls')
    expect(wrapper.find('.window-controls').exists()).toBe(true)

    await wrapper.find('button[aria-label="最小化窗口"]').trigger('click')
    expect(windowMinimize).toHaveBeenCalledTimes(1)

    await wrapper.find('button[aria-label="最大化窗口"]').trigger('click')
    await flushPromises()
    expect(windowToggleMaximize).toHaveBeenCalledTimes(1)
    expect(wrapper.find('button[aria-label="还原窗口"]').exists()).toBe(true)

    listenerHolder.onChange?.(false)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('button[aria-label="最大化窗口"]').exists()).toBe(true)

    await wrapper.find('button[aria-label="关闭窗口"]').trigger('click')
    expect(windowClose).toHaveBeenCalledTimes(1)
    wrapper.unmount()

    window.erjCodeAPI = {
      ...window.erjCodeAPI,
      platform: 'darwin',
    }
    const macWrapper = mount(StageTopHeader, { attachTo: document.body })
    expect(macWrapper.find('.stage-top-header').classes()).toContain('is-macos')
    expect(macWrapper.find('.window-controls').exists()).toBe(false)
    macWrapper.unmount()
  })

  it('右上角渲染工具观测按钮，点击弹出四标签工具卡片并与 Logo 菜单互斥', async () => {
    const wrapper = mount(StageTopHeader, { attachTo: document.body })

    const toolsBtn = wrapper.find('.header-right .tools-trigger-btn')
    expect(toolsBtn.exists()).toBe(true)
    expect(document.body.querySelector('.usage-tools-card')).toBeNull()

    // 先打开 Logo 菜单，再点右上角工具观测图标应自动收起 Logo 菜单
    await wrapper.find('.brand-menu-btn').trigger('click')
    expect(document.body.querySelector('.logo-menu-layer')).not.toBeNull()

    // 悬停显示自定义圆角淡出提示框（保持现有文案），点击后自动收起
    await toolsBtn.trigger('mouseenter')
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('.tools-hover-tooltip')?.textContent?.trim()).toBe(
      '工具观测（概览 / 请求 / 错误 / 积分换算）',
    )

    await toolsBtn.trigger('click')
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('.logo-menu-layer')).toBeNull()
    expect(document.body.querySelector('.tools-hover-tooltip')).toBeNull()

    const card = document.body.querySelector('.usage-tools-card')
    expect(card).not.toBeNull()
    const tabLabels = Array.from(card?.querySelectorAll('.tools-tab-btn') || []).map((el) =>
      el.textContent?.trim(),
    )
    expect(tabLabels).toEqual(['概览', '请求事件', '错误事件', '积分换算'])

    // Esc 关闭浮层
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('.usage-tools-card')).toBeNull()
    wrapper.unmount()
  })
})
