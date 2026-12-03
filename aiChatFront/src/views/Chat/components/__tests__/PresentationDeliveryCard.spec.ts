import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PresentationDeliveryCard from '../PresentationDeliveryCard.vue'
import { useArtifactStore } from '../../stores/useArtifactStore'
import type { ToolCallItem } from '@/interface/chat'

describe('PresentationDeliveryCard', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  it('renders delivery card with slide telemetry, download link, and opens ArtifactWorkspace on preview click', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response('<!DOCTYPE html><html><body>Slide Deck Preview</body></html>', {
          status: 200,
        }),
      )

    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_ppt_1',
        name: 'generate_presentation',
        status: 'success',
        output: {
          presentation: {
            presentationId: 'ppt_v2_id',
            artifactId: 'ppt_deck_1',
            version: 2,
            title: 'Q3 经营复盘报告',
            themeLabel: '建筑画廊蓝',
            accentColor: '#2563EB',
            slideCount: 8,
            sizeBytes: 184320,
            fileName: 'Q3 经营复盘报告.pptx',
            downloadUrl: '/files/generated/ppt_v2_id/download?expires=1&signature=abc',
            previewUrl: '/files/generated/ppt_v2_id/preview?expires=1&signature=def',
            creditsCharged: 30,
          },
        },
      },
    ]

    const wrapper = mount(PresentationDeliveryCard, {
      props: {
        messageId: 'msg-1',
        toolCalls,
      },
    })

    expect(wrapper.find('.ppt-title').text()).toBe('Q3 经营复盘报告')
    expect(wrapper.find('.version-chip').text()).toBe('v2')
    expect(wrapper.text()).toContain('8 页')
    expect(wrapper.text()).toContain('建筑画廊蓝')
    expect(wrapper.text()).toContain('消耗 30 积分')

    const downloadLink = wrapper.find('a.is-secondary')
    expect(downloadLink.attributes('href')).toContain('/files/generated/ppt_v2_id/download')

    await wrapper.find('button.is-primary').trigger('click')
    await Promise.resolve()
    await Promise.resolve()

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const artifactStore = useArtifactStore()
    expect(artifactStore.isWorkspaceOpen).toBe(true)
    expect(artifactStore.activeArtifactId).toBe('ppt_deck_1')
    expect(artifactStore.currentVersion?.content).toContain('Slide Deck Preview')
  })

  it('renders refund badge when generate_presentation failed after deduction', () => {
    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_ppt_fail',
        name: 'generate_presentation',
        status: 'error',
        error: '渲染异常（已全额退还 30 积分）',
        output: {
          creditsRefunded: 30,
          title: 'Q3 经营复盘报告',
          reason: '渲染异常',
        },
      },
    ]

    const wrapper = mount(PresentationDeliveryCard, {
      props: {
        messageId: 'msg-2',
        toolCalls,
      },
    })

    expect(wrapper.find('.ppt-delivery-card.is-refunded').exists()).toBe(true)
    expect(wrapper.text()).toContain('30 积分已全额退还')
  })
})
