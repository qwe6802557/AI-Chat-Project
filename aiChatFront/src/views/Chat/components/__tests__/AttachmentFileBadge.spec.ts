import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { getAttachmentBadgeVariant } from '@/hooks/useFileUpload'
import AttachmentFileBadge from '../AttachmentFileBadge.vue'
import FilePreview from '../FilePreview.vue'

describe('AttachmentFileBadge & getAttachmentBadgeVariant', () => {
  it('按文件扩展名统一映射 Stitch 语义色系（含 xlsx/xls 归属 data、代码归属 Slate code）', () => {
    expect(getAttachmentBadgeVariant('report.pdf')).toBe('pdf')
    expect(getAttachmentBadgeVariant('spec.docx')).toBe('word')
    expect(getAttachmentBadgeVariant('q3_sales.xlsx')).toBe('data')
    expect(getAttachmentBadgeVariant('metrics.csv')).toBe('data')
    expect(getAttachmentBadgeVariant('payload.json')).toBe('data')
    expect(getAttachmentBadgeVariant('app.ts')).toBe('code')
    expect(getAttachmentBadgeVariant('notes.markdown')).toBe('code')
  })

  it('支持 sm / md / lg 尺寸并正确渲染单色徽标标签', () => {
    const codeBadge = mount(AttachmentFileBadge, {
      props: { name: 'handler.ts', size: 'sm' },
    })
    expect(codeBadge.find('.doc-badge').classes()).toEqual(
      expect.arrayContaining(['doc-badge', 'is-code', 'size-sm']),
    )
    expect(codeBadge.text()).toBe('TS')

    const excelBadge = mount(AttachmentFileBadge, {
      props: { name: 'Q3区域销售.xlsx', size: 'lg' },
    })
    expect(excelBadge.find('.doc-badge').classes()).toEqual(
      expect.arrayContaining(['doc-badge', 'is-data', 'size-lg']),
    )
    expect(excelBadge.text()).toBe('XLSX')
  })

  it('FilePreview 复用 AttachmentFileBadge 渲染代码与表格附件卡片', () => {
    const wrapper = mount(FilePreview, {
      props: {
        files: [
          {
            id: 'f-code',
            name: 'server.py',
            size: 1024,
            type: 'document',
            status: 'uploaded',
            charCount: 320,
          } as any,
          {
            id: 'f-xls',
            name: 'budget.xlsx',
            size: 4096,
            type: 'document',
            status: 'uploaded',
            charCount: 980,
          } as any,
        ],
      },
      global: {
        stubs: {
          DocumentPreviewModal: true,
        },
      },
    })

    const badges = wrapper.findAll('.doc-badge')
    expect(badges).toHaveLength(2)
    expect(badges[0]!.classes()).toContain('is-code')
    expect(badges[0]!.text()).toBe('PY')
    expect(badges[1]!.classes()).toContain('is-data')
    expect(badges[1]!.text()).toBe('XLSX')
  })
})
