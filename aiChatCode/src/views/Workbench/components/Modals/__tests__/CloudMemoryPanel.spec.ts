import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import CloudMemoryPanel from '../CloudMemoryPanel.vue'

describe('CloudMemoryPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('展示核心档案、支持作用域筛选、手动写入与当前会话一键脱敏沉淀', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const cloudStore = useCloudSyncStore()
    cloudStore.hydratePreviewCloud()
    const agentStore = useAgentTaskStore()
    agentStore.activeSessionId = 'session-preview-1'

    const wrapper = mount(CloudMemoryPanel)

    expect(wrapper.text()).toContain('Layer 3 核心开发者档案')
    expect(wrapper.findAll('.memory-card')).toHaveLength(2)

    // 打开新增表单并写入编码记忆
    const toggleBtn = wrapper
      .findAll('.search-controls .row-btn')
      .find((b) => b.text().includes('记一条'))
    await toggleBtn!.trigger('click')
    await wrapper.vm.$nextTick()

    await wrapper.find('.create-box .field-textarea').setValue('所有云端请求必须经过脱敏校验')
    await wrapper.find('.create-box').trigger('submit')
    await wrapper.vm.$nextTick()

    expect(cloudStore.dailyMemories.length).toBe(3)
    expect(wrapper.findAll('.memory-card')).toHaveLength(3)

    // 点击从当前会话沉淀按钮
    const extractBtn = wrapper
      .findAll('.head-actions .ghost-btn')
      .find((b) => b.text().includes('从当前会话沉淀'))
    await extractBtn!.trigger('click')
    await wrapper.vm.$nextTick()

    expect(cloudStore.dailyMemories.length).toBe(4)
    expect(wrapper.find('.notice-strip').exists()).toBe(true)
  })
})
