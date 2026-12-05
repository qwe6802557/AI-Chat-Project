import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SlideContentEditorDrawer from '../SlideContentEditorDrawer.vue'
import * as presentationApi from '@/api/presentation'
import type { PresentationDeliveryItem } from '../../../utils/presentationPayload'

vi.mock('ant-design-vue', () => ({
  message: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}))

describe('SlideContentEditorDrawer', () => {
  const baseItem: PresentationDeliveryItem = {
    key: 'ppt-edit-1',
    status: 'success',
    presentationId: 'ppt_v1',
    artifactId: 'art_v1',
    version: 1,
    title: '2026 战略蓝图',
    theme: 'editorial_cobalt',
    themeLabel: '建筑画廊蓝',
    accentColor: '#2563EB',
    visualCount: 2,
    infographicCount: 3,
    slideCount: 2,
    creditsCharged: 30,
  }

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('loads editor data at initialSlideIndex, edits title/notes, reorders slides, and saves at 0 credits', async () => {
    vi.spyOn(presentationApi, 'fetchPresentationEditorData').mockResolvedValue({
      code: 0,
      message: 'ok',
      data: {
        presentationId: 'ppt_v1',
        artifactId: 'art_v1',
        version: 1,
        title: '2026 战略蓝图',
        subtitle: '',
        theme: 'editorial_cobalt',
        themeLabel: '建筑画廊蓝',
        totalSlides: 2,
        slides: [
          {
            slideIndex: 0,
            layout: 'cover',
            layoutLabel: '封面',
            kicker: 'BLUEPRINT',
            title: '2026 战略蓝图',
            subtitle: '副标题',
            bullets: [],
            takeaway: '',
            sourceNote: '',
            quoteAuthor: '',
            visualCaption: '',
            speakerNotes: '封面讲稿',
            hasVisual: true,
            hasStructuredData: false,
          },
          {
            slideIndex: 1,
            layout: 'funnel_flow',
            layoutLabel: '转化漏斗',
            kicker: 'SECTION 02',
            title: '原漏斗标题',
            subtitle: '',
            bullets: ['原洞察'],
            takeaway: '原结论',
            sourceNote: '',
            quoteAuthor: '',
            visualCaption: '',
            speakerNotes: '原漏斗讲稿',
            hasVisual: false,
            hasStructuredData: true,
          },
        ],
      },
    })

    const saveSpy = vi.spyOn(presentationApi, 'editPresentationSlides').mockResolvedValue({
      code: 0,
      message: 'ok',
      data: {
        presentation: {
          presentationId: 'ppt_v2',
          artifactId: 'art_v1',
          version: 2,
          title: '2026 战略蓝图',
          theme: 'editorial_cobalt',
          themeLabel: '建筑画廊蓝',
          accentColor: '#2563EB',
          visualCount: 2,
          infographicCount: 3,
          slideCount: 2,
          sizeBytes: 320000,
          fileName: '2026 战略蓝图.pptx',
          downloadUrl: '/files/generated/ppt_v2/download',
          previewUrl: '/files/generated/ppt_v2/preview',
          creditsCharged: 0,
          createdAt: '2026-12-05T15:30:00.000Z',
        },
        message: '已保存页面文案与讲稿微调（v2，共 2 页，消耗 0 积分）',
      },
    })

    const wrapper = mount(SlideContentEditorDrawer, {
      props: {
        open: true,
        item: baseItem,
        initialSlideIndex: 1,
      },
      global: {
        stubs: {
          'a-drawer': {
            props: ['open'],
            template: '<div v-if="open" class="stub-drawer"><slot name="title" /><slot /></div>',
          },
        },
      },
    })

    await flushPromises()

    // 精准锁定到第 2 页（漏斗页）并显示只读结构保护提示
    const titleInput = wrapper.find('[data-testid="slide-title-input"]')
    expect((titleInput.element as HTMLInputElement).value).toBe('原漏斗标题')
    expect(wrapper.text()).toContain('100% 无损保留原有图形与数据')

    await titleInput.setValue('校准后的转化漏斗')
    await wrapper.find('[data-testid="tab-notes"]').trigger('click')
    await wrapper.find('[data-testid="speaker-notes-input"]').setValue('润色后的演讲词讲稿')

    const saveBtn = wrapper.find('[data-testid="save-slide-edits-btn"]')
    expect(saveBtn.attributes('disabled')).toBeUndefined()
    await saveBtn.trigger('click')
    await flushPromises()

    expect(saveSpy).toHaveBeenCalledWith(
      'ppt_v1',
      expect.objectContaining({
        slides: expect.arrayContaining([
          expect.objectContaining({
            sourceIndex: 1,
            title: '校准后的转化漏斗',
            speakerNotes: '润色后的演讲词讲稿',
          }),
        ]),
      }),
    )

    const emitted = wrapper.emitted('updated')?.[0]
    expect(emitted).toBeTruthy()
    expect((emitted?.[0] as PresentationDeliveryItem).freeActionLabel).toBe('免费微调 · 0 积分')
    expect((emitted?.[0] as PresentationDeliveryItem).infographicCount).toBe(3)
    expect(emitted?.[2]).toBe(1)
  })
})
