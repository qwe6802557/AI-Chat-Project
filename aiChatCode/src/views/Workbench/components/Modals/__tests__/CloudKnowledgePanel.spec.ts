import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import CloudKnowledgePanel from '../CloudKnowledgePanel.vue'

describe('CloudKnowledgePanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('支持切换默认挂载知识库、展开文档引用 @kb 并运行混合 RAG 测试检索', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const cloudStore = useCloudSyncStore()
    cloudStore.hydratePreviewCloud()
    const layoutStore = useWorkbenchLayoutStore()
    layoutStore.openMcpModal('cloud-kb')

    const wrapper = mount(CloudKnowledgePanel)

    const cards = wrapper.findAll('.kb-card')
    expect(cards).toHaveLength(2)
    expect(cards[0].text()).toContain('已默认挂载')

    // 为第二个知识库设为默认挂载
    await cards[1].find('.bind-btn').trigger('click')
    expect(cloudStore.boundKbIds).toContain('preview-kb-ui')

    // 展开文档抽屉并点击插入 @kb
    await cards[0].findAll('.row-btn')[0]!.trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.doc-row').length).toBeGreaterThanOrEqual(2)
    await wrapper.find('.doc-attach-btn').trigger('click')
    expect(wrapper.emitted('attach-context')?.[0]?.[0]).toMatchObject({
      kind: 'kb',
      value: 'kbdoc:preview-kb-arch::preview-doc-1',
    })

    // 运行混合 RAG 测试检索并跳转分屏预览
    await wrapper.find('.sandbox-form .field-input').setValue('Prompt Cache')
    await wrapper.find('.sandbox-form').trigger('submit')
    await new Promise((r) => setTimeout(r, 15))
    await wrapper.vm.$nextTick()

    expect(wrapper.findAll('.hit-row').length).toBeGreaterThanOrEqual(1)
    await wrapper.find('.preview-link-btn').trigger('click')
    expect(layoutStore.viewMode).toBe('split')
    expect(cloudStore.activeKnowledgePreview?.title).toContain('aiChatNode')
  })
})
