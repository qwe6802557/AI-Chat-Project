import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import CloudRagTraceDetail from '../CloudRagTraceDetail.vue'

describe('CloudRagTraceDetail', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('渲染 RAG 命中引用列表并支持点击在分屏中预览原文上下文', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const cloudStore = useCloudSyncStore()
    const layoutStore = useWorkbenchLayoutStore()

    const wrapper = mount(CloudRagTraceDetail, {
      props: {
        citations: [
          {
            chunkId: 'chunk-arch-1',
            documentId: 'doc-1',
            documentTitle: 'aiChatNode 混合 RAG 与记忆分层契约.md',
            knowledgeBaseId: 'preview-kb-arch',
            knowledgeBaseName: 'aiChatProjects 架构规范库',
            chunkIndex: 4,
            score: 0.918,
            hitSource: 'hybrid',
            content: 'Prompt Prefix 缓存要求不在每轮重排 system prompt，首轮温和召回记忆即可。',
          },
        ],
      },
    })

    expect(wrapper.text()).toContain('命中 1 条云端知识库切片')
    expect(wrapper.text()).toContain('aiChatNode 混合 RAG 与记忆分层契约.md')
    expect(wrapper.text()).toContain('Chunk #4')
    expect(wrapper.text()).toContain('0.918')

    await wrapper.find('.cit-preview-btn').trigger('click')
    await new Promise((r) => setTimeout(r, 10))
    expect(layoutStore.viewMode).toBe('split')
    expect(cloudStore.activeKnowledgePreview?.chunkId).toBe('chunk-arch-1')
    expect(cloudStore.activeKnowledgePreview?.context?.targetChunk.content).toContain(
      'Prompt Prefix',
    )
  })
})
