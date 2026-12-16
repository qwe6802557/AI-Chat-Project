import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { DraftImageAttachment } from '@/utils/image-attachment'
import ImageAttachmentStrip from '../ImageAttachmentStrip.vue'

const sampleImage: DraftImageAttachment = {
  id: 'img_1',
  name: 'login-bug.png',
  mimeType: 'image/png',
  dataBase64: 'iVBORw0KGgo=',
  sizeBytes: 24_576,
  width: 1440,
  height: 900,
  source: 'workspace',
  workspaceRelativePath: 'assets/login-bug.png',
  previewDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
}

describe('ImageAttachmentStrip', () => {
  it('渲染缩略图胶片轨、等宽分辨率与工作区来源角标，并响应预览和删除事件', async () => {
    const wrapper = mount(ImageAttachmentStrip, {
      props: { images: [sampleImage] },
    })

    expect(wrapper.find('.image-strip').exists()).toBe(true)
    expect(wrapper.find('.source-badge').exists()).toBe(true)
    expect(wrapper.find('.meta-bar').text()).toBe('1440×900')
    expect(wrapper.find('.quota-pill').text()).toBe('1/4')

    await wrapper.find('.thumb-trigger').trigger('click')
    expect(wrapper.emitted('preview')).toEqual([[0]])

    await wrapper.find('.remove-btn').trigger('click')
    expect(wrapper.emitted('remove')).toEqual([['img_1']])
  })
})
