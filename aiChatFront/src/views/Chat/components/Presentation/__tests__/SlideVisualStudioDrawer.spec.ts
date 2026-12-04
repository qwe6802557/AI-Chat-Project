import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as presentationApi from '@/api/presentation'
import SlideVisualStudioDrawer from '../SlideVisualStudioDrawer.vue'

describe('SlideVisualStudioDrawer', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  const baseItem = {
    key: 'tool_ppt_1',
    status: 'success' as const,
    presentationId: 'ppt_v1',
    artifactId: 'ppt_v1',
    version: 1,
    title: '2026 战略蓝图',
    theme: 'obsidian_gold' as const,
    themeLabel: '鎏金黑炭年报',
    slideCount: 6,
  }

  it('loads visual slides summary, regenerates target slide with custom prompt/provider, and emits updated payload', async () => {
    vi.spyOn(presentationApi, 'fetchPresentationSlidesSummary').mockResolvedValueOnce({
      code: 0,
      message: 'ok',
      data: {
        presentationId: 'ppt_v1',
        artifactId: 'ppt_v1',
        version: 1,
        title: '2026 战略蓝图',
        theme: 'obsidian_gold',
        visualMode: 'showcase',
        totalSlides: 6,
        revisualCreditCost: 5,
        brandKit: null,
        slides: [
          {
            slideIndex: 0,
            layout: 'cover',
            title: '2026 战略蓝图',
            visualPrompt: 'gold architectural sculpture',
            visualCaption: '',
            hasVisual: true,
            previewDataUri: 'data:image/jpeg;base64,/9j/mock0',
            provider: 'siliconflow',
            modelId: 'Kwai-Kolors/Kolors',
            aspectRatio: '3:4',
          },
          {
            slideIndex: 2,
            layout: 'image_text_split',
            title: '多智能体协同中枢',
            visualPrompt: 'sculptural spheres',
            visualCaption: '协同网络意象',
            hasVisual: true,
            previewDataUri: 'data:image/jpeg;base64,/9j/mock2',
            provider: 'siliconflow',
            modelId: 'Kwai-Kolors/Kolors',
            aspectRatio: '3:4',
          },
        ],
      },
    } as any)

    const revisualSpy = vi
      .spyOn(presentationApi, 'revisualPresentationSlide')
      .mockResolvedValueOnce({
        code: 0,
        message: 'ok',
        data: {
          presentation: {
            presentationId: 'ppt_v2',
            artifactId: 'ppt_v1',
            version: 2,
            title: '2026 战略蓝图',
            theme: 'obsidian_gold',
            themeLabel: '鎏金黑炭年报',
            accentColor: '#E2B45C',
            visualMode: 'showcase',
            visualCount: 2,
            slideCount: 6,
            sizeBytes: 420000,
            fileName: '2026 战略蓝图.pptx',
            downloadUrl: '/files/generated/ppt_v2/download',
            previewUrl: '/files/generated/ppt_v2/preview',
            creditsCharged: 5,
            createdAt: '2026-12-05T06:50:00.000Z',
          },
          updatedSlide: {
            slideIndex: 2,
            layout: 'image_text_split',
            title: '多智能体协同中枢',
            visualPrompt: '极简玻璃展厅中的拉丝金环雕塑',
            visualCaption: '新图注',
            hasVisual: true,
            previewDataUri: 'data:image/jpeg;base64,/9j/new2',
            provider: 'zhipu',
            modelId: 'cogview-3-flash',
          },
          message: '已重绘第 3 页配图（v2，消耗 5 积分）',
        },
      } as any)

    const wrapper = mount(SlideVisualStudioDrawer, {
      props: {
        open: true,
        item: baseItem,
        initialSlideIndex: 2,
      },
      global: {
        stubs: {
          'a-drawer': {
            props: ['open'],
            template:
              '<div v-if="open" class="drawer-stub"><slot name="title" /><slot /></div>',
          },
        },
      },
    })

    await flushPromises()

    expect(wrapper.findAll('[data-studio-slide]')).toHaveLength(2)
    expect(wrapper.find('[data-studio-slide="2"]').classes()).toContain('is-active')

    await wrapper.find('[data-testid="revisual-prompt-input"]').setValue('极简玻璃展厅中的拉丝金环雕塑')
    await wrapper.find('[data-testid="revisual-caption-input"]').setValue('新图注')
    await wrapper.find('[data-provider-pref="zhipu"]').trigger('click')
    await wrapper.find('[data-testid="revisual-regenerate-btn"]').trigger('click')
    await flushPromises()

    expect(revisualSpy).toHaveBeenCalledWith('ppt_v1', {
      slideIndex: 2,
      action: 'regenerate',
      visualPrompt: '极简玻璃展厅中的拉丝金环雕塑',
      visualCaption: '新图注',
      providerPreference: 'zhipu',
    })

    const emitted = wrapper.emitted('updated')
    expect(emitted).toHaveLength(1)
    expect(emitted![0]![0]).toMatchObject({
      presentationId: 'ppt_v2',
      version: 2,
      creditsCharged: 5,
    })
    expect(emitted![0]![2]).toBe(2)

    // 防回归校验：切换到 P01 并执行 0 积分移除后，即便父组件回传新 presentationId，抽屉仍停留在 P01 不回弹至 initialSlideIndex=2
    await wrapper.setProps({
      item: { ...baseItem, presentationId: 'ppt_v2', version: 2 },
    })
    await wrapper.find('[data-studio-slide="0"]').trigger('click')
    expect(wrapper.find('[data-studio-slide="0"]').classes()).toContain('is-active')

    vi.spyOn(presentationApi, 'revisualPresentationSlide').mockResolvedValueOnce({
      code: 0,
      message: 'ok',
      data: {
        presentation: {
          presentationId: 'ppt_v3',
          artifactId: 'ppt_v1',
          version: 3,
          title: '2026 战略蓝图',
          theme: 'obsidian_gold',
          themeLabel: '鎏金黑炭年报',
          accentColor: '#E2B45C',
          visualMode: 'showcase',
          visualCount: 1,
          slideCount: 6,
          sizeBytes: 310000,
          fileName: '2026 战略蓝图.pptx',
          downloadUrl: '/files/generated/ppt_v3/download',
          previewUrl: '/files/generated/ppt_v3/preview',
          creditsCharged: 0,
          createdAt: '2026-12-05T07:02:00.000Z',
        },
        updatedSlide: {
          slideIndex: 0,
          layout: 'cover',
          title: '2026 战略蓝图',
          visualPrompt: 'gold architectural sculpture',
          visualCaption: '',
          hasVisual: false,
          previewDataUri: null,
          provider: null,
          modelId: null,
        },
        message: '已移除第 1 页配图（v3，消耗 0 积分）',
      },
    } as any)

    await wrapper.find('[data-testid="revisual-remove-btn"]').trigger('click')
    await flushPromises()
    await wrapper.setProps({
      item: { ...baseItem, presentationId: 'ppt_v3', version: 3 },
    })
    await flushPromises()

    expect(wrapper.find('[data-studio-slide="0"]').classes()).toContain('is-active')
    expect(wrapper.emitted('updated')![1]![0]).toMatchObject({
      presentationId: 'ppt_v3',
      creditsCharged: 0,
      freeActionLabel: '免费精修 · 0 积分',
    })
  })
})
