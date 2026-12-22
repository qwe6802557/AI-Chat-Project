import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DraftFileAttachment } from '../file-attachment'
import type { DraftImageAttachment } from '../image-attachment'
import {
  buildMessageClipboardHtml,
  parseErjClipboardHtml,
  parseErjClipboardPayload,
  writeMessageToClipboard,
  writeSingleImageToClipboard,
} from '../message-clipboard'

const PNG_1X1_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PNG_1X1_URL = `data:image/png;base64,${PNG_1X1_B64}`

function makeDraftImage(id: string, name: string, wsPath?: string): DraftImageAttachment {
  return {
    id,
    name,
    mimeType: 'image/png',
    dataBase64: PNG_1X1_B64,
    sizeBytes: 68,
    width: 437,
    height: 436,
    source: wsPath ? 'workspace' : 'drop',
    ...(wsPath ? { workspaceRelativePath: wsPath } : {}),
    previewDataUrl: PNG_1X1_URL,
  }
}

describe('message-clipboard', () => {
  const originalErjCodeAPI = window.erjCodeAPI

  beforeEach(() => {
    window.erjCodeAPI = undefined
  })

  afterEach(() => {
    window.erjCodeAPI = originalErjCodeAPI
    vi.restoreAllMocks()
  })

  it('构建并无损解析多图复合剪贴板 HTML，保留原文件名、分辨率与工作区路径且安全转义特殊字符', () => {
    const img1 = makeDraftImage('img_1', 'shot<"1">.png', 'docs/a.png')
    const img2 = makeDraftImage('img_2', 'shot-2.png')
    const html = buildMessageClipboardHtml('对比 <a & b> 两张图', [img1, img2])

    expect(html).toContain('data-erj-message-clip="1"')
    expect(html).toContain('&lt;a &amp; b&gt;')

    const parsed = parseErjClipboardHtml(html)
    expect(parsed).toHaveLength(2)
    expect(parsed?.[0]).toMatchObject({
      name: 'shot<"1">.png',
      mimeType: 'image/png',
      width: 437,
      height: 436,
      workspaceRelativePath: 'docs/a.png',
      dataBase64: PNG_1X1_B64,
      previewDataUrl: PNG_1X1_URL,
    })
    expect(parsed?.[1]?.name).toBe('shot-2.png')
    expect(parseErjClipboardHtml('<p>普通外部富文本</p>')).toBeNull()
  })

  it('桌面端复制图文消息写入 text+html+image，复制纯图消息省略 text，单图复制仅写入纯位图', async () => {
    const writeRichClipboard = vi.fn().mockResolvedValue(true)
    window.erjCodeAPI = {
      writeRichClipboard,
    } as unknown as Window['erjCodeAPI']

    const img1 = makeDraftImage('img_1', 'rabbit.png')
    const img2 = makeDraftImage('img_2', 'coffee.png')

    const mixedRes = await writeMessageToClipboard({
      text: '这是什么',
      images: [img1, img2],
    })
    expect(mixedRes).toEqual({ hasText: true, imageCount: 2, fileCount: 0 })
    expect(writeRichClipboard).toHaveBeenLastCalledWith({
      text: '这是什么',
      html: expect.stringContaining('data-erj-message-clip="1"'),
      imageDataUrl: PNG_1X1_URL,
    })

    const pureImageRes = await writeMessageToClipboard({
      text: '',
      images: [img1],
    })
    expect(pureImageRes).toEqual({ hasText: false, imageCount: 1, fileCount: 0 })
    const purePayload = writeRichClipboard.mock.calls[1]?.[0] as Record<string, unknown>
    expect(purePayload.text).toBeUndefined()
    expect(purePayload.imageDataUrl).toBe(PNG_1X1_URL)
    expect(String(purePayload.html)).toContain('rabbit.png')

    await writeSingleImageToClipboard(PNG_1X1_URL, 'image/png')
    expect(writeRichClipboard).toHaveBeenLastCalledWith({
      imageDataUrl: PNG_1X1_URL,
    })
  })

  it('支持文字 + 图片 + 通用文件附件复合复制与跨会话无损粘贴恢复', async () => {
    const writeRichClipboard = vi.fn().mockResolvedValue(true)
    window.erjCodeAPI = {
      writeRichClipboard,
    } as unknown as Window['erjCodeAPI']

    const img = makeDraftImage('img_1', 'chart.png')
    const file: DraftFileAttachment = {
      id: 'file_1',
      name: '销售报表.xlsx',
      ext: '.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      category: 'spreadsheet',
      sizeBytes: 4096,
      source: 'drop',
      existingSessionId: 'sess_src',
      existingWorkspaceRoot: '',
      existingAttachmentFileName: 'file_1.xlsx',
      summaryLabel: '2 Sheet · 150 行',
      estimatedTokens: 600,
    }

    const res = await writeMessageToClipboard({
      text: '请汇总这份表格',
      images: [img],
      files: [file],
    })
    expect(res).toEqual({ hasText: true, imageCount: 1, fileCount: 1 })

    const html = buildMessageClipboardHtml('请汇总这份表格', [img], [file])
    const restored = parseErjClipboardPayload(html)
    expect(restored?.images).toHaveLength(1)
    expect(restored?.files).toHaveLength(1)
    expect(restored?.files[0]).toMatchObject({
      name: '销售报表.xlsx',
      ext: '.xlsx',
      category: 'spreadsheet',
      existingSessionId: 'sess_src',
      existingAttachmentFileName: 'file_1.xlsx',
      summaryLabel: '2 Sheet · 150 行',
    })
  })
})
