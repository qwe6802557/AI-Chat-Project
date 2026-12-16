import { describe, expect, it } from 'vitest'
import {
  formatByteSize,
  isWorkspaceImagePath,
  MAX_IMAGES_PER_TURN,
  normalizeImageMime,
  processImageBlobToAttachment,
  toRuntimeImageInput,
  validateDraftImageQuota,
  type DraftImageAttachment,
} from '../image-attachment'

function makeFakeDraft(id: string, base64Len = 100): DraftImageAttachment {
  const b64 = 'A'.repeat(base64Len)
  return {
    id,
    name: `${id}.png`,
    mimeType: 'image/png',
    dataBase64: b64,
    sizeBytes: Math.floor((base64Len * 3) / 4),
    width: 800,
    height: 600,
    source: 'paste',
    previewDataUrl: `data:image/png;base64,${b64}`,
  }
}

describe('image-attachment 工具集', () => {
  it('正确识别工作区图片路径、MIME 类型与等宽体积文案', () => {
    expect(isWorkspaceImagePath('assets/screenshots/landing.png')).toBe(true)
    expect(isWorkspaceImagePath('docs/mockup.WEBP')).toBe(true)
    expect(isWorkspaceImagePath('src/App.vue')).toBe(false)

    expect(normalizeImageMime('image/jpg')).toBe('image/jpeg')
    expect(normalizeImageMime('', 'demo.webp')).toBe('image/webp')
    expect(normalizeImageMime('image/svg+xml', 'icon.svg')).toBeNull()

    expect(formatByteSize(512)).toBe('512 B')
    expect(formatByteSize(223 * 1024)).toBe('223 KB')
    expect(formatByteSize(1.25 * 1024 * 1024)).toBe('1.25 MB')
  })

  it('严格校验单轮最多 4 张图片与 3.2MB 总载荷配额', () => {
    const four = Array.from({ length: MAX_IMAGES_PER_TURN }, (_, idx) =>
      makeFakeDraft(`img_${idx}`),
    )
    expect(validateDraftImageQuota(four).ok).toBe(true)
    const fifth = validateDraftImageQuota(four, makeFakeDraft('img_5'))
    expect(fifth.ok).toBe(false)

    const largeTwo = [makeFakeDraft('big_1', 1_800_000), makeFakeDraft('big_2', 1_800_000)]
    const overQuota = validateDraftImageQuota(largeTwo)
    expect(overQuota.ok).toBe(false)
  })

  it('可将有效 PNG Blob 转为草稿附件并剥离预览字段生成 Runtime 输入', async () => {
    const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])
    const blob = new Blob([bytes], { type: 'image/png' })
    const draft = await processImageBlobToAttachment(blob, {
      name: 'bug.png',
      source: 'paste',
    })
    expect(draft.name).toBe('bug.png')
    expect(draft.mimeType).toBe('image/png')
    expect(draft.previewDataUrl.startsWith('data:image/png;base64,')).toBe(true)

    const runtimeInput = toRuntimeImageInput(draft)
    expect('previewDataUrl' in runtimeInput).toBe(false)
    expect(runtimeInput.dataBase64).toBe(draft.dataBase64)
  })
})
