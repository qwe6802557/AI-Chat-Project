import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useWorkspaceStore } from '@/stores/workspace'
import HooksManagerPanel from '../HooksManagerPanel.vue'

describe('HooksManagerPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('在仓库 Hooks 未信任时展示安全横幅并支持一键信任、预设模板创建与执行轨迹切换', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.hydratePreviewWorkspace()
    const ecosystemStore = useEcosystemStore()
    ecosystemStore.hydratePreviewEcosystem()

    // 模拟工作区 .agents/hooks.json 尚未信任状态
    ecosystemStore.workspaceHookTrust = {
      workspaceRoot: workspaceStore.workspaceRoot,
      hasWorkspaceHooks: true,
      trusted: false,
      configHash: 'sha256-untrusted',
      pendingHooks: [...ecosystemStore.workspaceHooks],
    }

    const wrapper = mount(HooksManagerPanel)

    // 展示未信任安全横幅并一键信任
    expect(wrapper.find('.trust-banner').exists()).toBe(true)
    await wrapper.find('.trust-confirm-btn').trigger('click')
    await wrapper.vm.$nextTick()
    expect(ecosystemStore.workspaceHookTrust.trusted).toBe(true)
    expect(wrapper.find('.trust-banner').exists()).toBe(false)

    // 点击「禁强制 Push」预设模板并提交保存
    const presetBtn = wrapper.findAll('.preset-chip').find((b) => b.text().includes('禁强制 Push'))
    await presetBtn!.trigger('click')
    expect(wrapper.find('.hook-editor-card').exists()).toBe(true)
    await wrapper.find('.hook-editor-card').trigger('submit')
    await wrapper.vm.$nextTick()
    expect(ecosystemStore.allHooks.some((h) => h.name === '禁止强制 git push')).toBe(true)

    // 点击试运行自动切换至执行轨迹视图并展示日志项
    const dryBtn = wrapper.findAll('.hook-actions .row-btn')[0]
    await dryBtn!.trigger('click')
    await new Promise((r) => setTimeout(r, 15))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.logs-list').exists()).toBe(true)
    expect(wrapper.findAll('.log-item').length).toBeGreaterThanOrEqual(3)
  })
})
