import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import ChunkContextDrawer from '../ChunkContextDrawer.vue'
import {
  getKnowledgeChunkContext,
  getKnowledgeChunks,
  updateKnowledgeChunk,
} from '@/api/knowledge'
import type { ChunkContextResponse, KnowledgeChunkItem } from '@/interface/knowledge'

vi.mock('@/api/knowledge', () => ({
  getKnowledgeChunkContext: vi.fn(),
  getKnowledgeChunks: vi.fn(),
  updateKnowledgeChunk: vi.fn(),
}))

const mockGetContext = vi.mocked(getKnowledgeChunkContext)
const mockGetChunks = vi.mocked(getKnowledgeChunks)
const mockUpdateChunk = vi.mocked(updateKnowledgeChunk)

const createChunk = (overrides: Partial<KnowledgeChunkItem> = {}): KnowledgeChunkItem => ({
  id: 'chunk-2',
  documentId: 'doc-1',
  knowledgeBaseId: 'kb-1',
  chunkIndex: 2,
  content: '采用 Hybrid RRF 与 BGE-Reranker 进行多路精排。',
  charCount: 28,
  isEnabled: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
})

const createContextPayload = (windowSize = 1): ChunkContextResponse => ({
  document: {
    id: 'doc-1',
    knowledgeBaseId: 'kb-1',
    title: 'RAG 架构白皮书.pdf',
    fileName: 'rag.pdf',
    fileType: 'pdf',
    chunkCount: 6,
    charCount: 1600,
  },
  prevChunks: [createChunk({ id: 'chunk-1', chunkIndex: 1, content: '上文邻接切片内容。' })],
  targetChunk: createChunk(),
  nextChunks: [createChunk({ id: 'chunk-3', chunkIndex: 3, content: '下文邻接切片内容。' })],
  window: windowSize,
})

const createDrawerWrapper = () =>
  mount(ChunkContextDrawer, {
    props: {
      open: false,
      mode: 'context',
      chunkId: 'chunk-2',
      searchQuery: 'BGE-Reranker',
    },
    global: {
      stubs: {
        'a-drawer': {
          props: ['open', 'title', 'width'],
          template: '<div v-if="open" class="a-drawer-stub" :data-width="width"><slot /></div>',
        },
        'a-switch': {
          props: ['checked', 'loading'],
          emits: ['change', 'update:checked'],
          template:
            '<button type="button" class="a-switch-stub" :data-checked="checked" @click="$emit(\'change\', !checked)" />',
        },
        'a-textarea': {
          props: ['value'],
          emits: ['update:value'],
          template:
            '<textarea class="a-textarea-stub" :value="value" @input="$emit(\'update:value\', ($event.target).value)" />',
        },
        'a-input': {
          props: ['value'],
          emits: ['update:value'],
          template:
            '<input class="a-input-stub" :value="value" @input="$emit(\'update:value\', ($event.target).value)" />',
        },
        'a-pagination': {
          props: ['current', 'pageSize', 'total'],
          template: '<div class="a-pagination-stub" />',
        },
      },
    },
  })

describe('ChunkContextDrawer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('打开上下文抽屉时加载邻接切片并支持展开上下文窗口', async () => {
    mockGetContext
      .mockResolvedValueOnce({
        code: 0,
        message: 'ok',
        data: createContextPayload(1),
      } as unknown as Awaited<ReturnType<typeof getKnowledgeChunkContext>>)
      .mockResolvedValueOnce({
        code: 0,
        message: 'ok',
        data: createContextPayload(2),
      } as unknown as Awaited<ReturnType<typeof getKnowledgeChunkContext>>)

    const wrapper = createDrawerWrapper()
    await wrapper.setProps({ open: true })
    await flushPromises()

    expect(mockGetContext).toHaveBeenNthCalledWith(1, 'chunk-2', 1)
    expect(wrapper.find('.a-drawer-stub').attributes('data-width')).toBe('520')
    expect(wrapper.find('.arch-mono-badge').text()).toBe('CHUNK CONTEXT')
    expect(wrapper.find('.arch-title').text()).toBe('命中切片上下文预览')
    expect(wrapper.find('.target-hit .target-tag').text()).toBe('当前命中')
    expect(wrapper.find('.target-hit mark.chunk-highlight-mark').text()).toBe('BGE-Reranker')
    expect(wrapper.text()).toContain('上文 · 切片 #2')
    expect(wrapper.text()).toContain('下文 · 切片 #4')

    await wrapper.find('.expand-neighbor-btn').trigger('click')
    await flushPromises()

    expect(mockGetContext).toHaveBeenNthCalledWith(2, 'chunk-2', 2)
    expect(wrapper.text()).toContain('当前窗口: ±2 段')
  })

  it('支持就地编辑切片正文并触发向量重算与 chunk-updated 事件', async () => {
    const updatedText = '已修订：采用 Hybrid RRF + BGE-Reranker 混合重排链路。'
    mockGetContext.mockResolvedValueOnce({
      code: 0,
      message: 'ok',
      data: createContextPayload(1),
    } as unknown as Awaited<ReturnType<typeof getKnowledgeChunkContext>>)

    mockUpdateChunk.mockResolvedValueOnce({
      code: 0,
      message: 'ok',
      data: createChunk({ content: updatedText, charCount: updatedText.length }),
    } as unknown as Awaited<ReturnType<typeof updateKnowledgeChunk>>)

    const wrapper = createDrawerWrapper()
    await wrapper.setProps({ open: true })
    await flushPromises()

    await wrapper.find('.target-hit .mini-action-btn').trigger('click')
    await wrapper.find('.target-hit .a-textarea-stub').setValue(updatedText)
    await wrapper.find('.target-hit .save-edit-btn').trigger('click')
    await flushPromises()

    expect(mockUpdateChunk).toHaveBeenCalledWith('chunk-2', { content: updatedText })
    expect(wrapper.find('.target-hit').text()).toContain(updatedText)
    expect(wrapper.emitted('chunk-updated')).toHaveLength(1)
  })

  it('支持切换至整篇切片治理视图并停用指定切片', async () => {
    const docChunk = createChunk({ id: 'chunk-2', isEnabled: true })
    mockGetContext.mockResolvedValueOnce({
      code: 0,
      message: 'ok',
      data: createContextPayload(1),
    } as unknown as Awaited<ReturnType<typeof getKnowledgeChunkContext>>)

    mockGetChunks.mockResolvedValueOnce({
      code: 0,
      message: 'ok',
      data: {
        items: [docChunk],
        total: 1,
      },
    } as unknown as Awaited<ReturnType<typeof getKnowledgeChunks>>)

    mockUpdateChunk.mockResolvedValueOnce({
      code: 0,
      message: 'ok',
      data: { ...docChunk, isEnabled: false },
    } as unknown as Awaited<ReturnType<typeof updateKnowledgeChunk>>)

    const wrapper = createDrawerWrapper()
    await wrapper.setProps({ open: true })
    await flushPromises()

    await wrapper.find('.switch-mode-btn').trigger('click')
    await flushPromises()

    expect(mockGetChunks).toHaveBeenCalledWith('doc-1', 1, 20, {
      keyword: undefined,
      enabledOnly: false,
    })

    await wrapper.find('.chunk-list-stack .a-switch-stub').trigger('click')
    await flushPromises()

    expect(mockUpdateChunk).toHaveBeenCalledWith('chunk-2', { isEnabled: false })
    expect(wrapper.find('.disabled-tag').text()).toBe('已停用')
    expect(wrapper.emitted('chunk-updated')).toHaveLength(1)
  })
})
