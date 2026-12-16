import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useWorkspaceStore } from '@/stores/workspace'
import WorkspaceRulesPanel from '../WorkspaceRulesPanel.vue'

describe('WorkspaceRulesPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('展示分层作用域规则列表、支持触发模式筛选、手动规则本会话启用及新建表单实时 Glob 验证', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.hydratePreviewWorkspace()
    const ecosystemStore = useEcosystemStore()
    ecosystemStore.hydratePreviewEcosystem()

    const wrapper = mount(WorkspaceRulesPanel)

    // 初始展示全部 3 条预览规则（常驻 + Glob + 手动）
    expect(wrapper.findAll('.rule-block')).toHaveLength(3)

    // 点击「路径匹配」筛选仅保留 Glob 规则
    const globTab = wrapper.findAll('.filter-chip').find((b) => b.text().includes('路径匹配'))
    await globTab!.trigger('click')
    expect(wrapper.findAll('.rule-block')).toHaveLength(1)
    expect(wrapper.find('.rule-block').text()).toContain('Vue 3')

    // 切回「手动」并勾选本会话启用
    const manualTab = wrapper.findAll('.filter-chip').find((b) => b.text().includes('手动'))
    await manualTab!.trigger('click')
    await wrapper.find('.session-pin-btn').trigger('click')
    expect(ecosystemStore.manualActiveRuleIds).toHaveLength(1)

    // 打开新建表单并验证实时 Glob 命中测试器
    await wrapper.find('.primary-btn').trigger('click')
    expect(wrapper.find('.rule-editor-card').exists()).toBe(true)

    const testerInput = wrapper.find('.tester-input')
    await testerInput.setValue('src/views/Demo.vue')
    await testerInput.trigger('input')
    await new Promise((r) => setTimeout(r, 15))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.tester-badge').text()).toBe('命中')

    // 填写并保存新规则
    const inputs = wrapper.findAll('.rule-editor-card .field-input')
    await inputs[1]!.setValue('api-contract')
    await inputs[2]!.setValue('接口契约约束')
    await wrapper.findAll('.rule-editor-card .field-textarea')[1]!.setValue('所有 DTO 必须显式校验。')
    await wrapper.find('.rule-editor-card').trigger('submit')
    await wrapper.vm.$nextTick()

    expect(ecosystemStore.rules.some((r) => r.title === '接口契约约束')).toBe(true)
  })
})
