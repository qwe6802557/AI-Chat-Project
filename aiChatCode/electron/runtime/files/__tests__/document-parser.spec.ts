import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  decodeTextBuffer,
  DocumentParserService,
  MAX_INLINE_FILE_CHARS,
} from '../document-parser.service'

describe('DocumentParserService', () => {
  const parser = new DocumentParserService()
  let tempDir = ''

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-doc-parser-'))
  })

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('支持多 Sheet xlsx 导出、探测、按表分页切片、列筛选、关键词检索与数值列聚合统计', async () => {
    const exported = parser.buildExportBuffer({
      format: 'xlsx',
      sheets: [
        {
          name: '销售明细',
          headers: ['大区', '产品', '销售额'],
          rows: [
            ['华东', 'ERJ-Pro', 1200],
            ['华南', 'ERJ-Lite', 800],
            ['华东', 'ERJ-Max', 2500],
          ],
        },
        {
          name: '汇总',
          headers: ['大区', '合计'],
          rows: [
            ['华东', 3700],
            ['华南', 800],
          ],
        },
      ],
    })

    expect(exported.ext).toBe('.xlsx')
    expect(exported.summaryLabel).toContain('2 Sheet')

    const xlsxPath = path.join(tempDir, 'sales.xlsx')
    await fs.writeFile(xlsxPath, exported.buffer)

    const inspected = await parser.inspectFile(xlsxPath, 'sales.xlsx')
    expect(inspected.category).toBe('spreadsheet')
    expect(inspected.sheetNames).toEqual(['销售明细', '汇总'])

    const slice = await parser.readDocumentSlice(xlsxPath, 'sales.xlsx', {
      sheet: '销售明细',
      query: '华东',
      columns: ['产品', '销售额'],
      summarizeColumn: '销售额',
    })
    expect(slice.content).toContain('ERJ-Pro')
    expect(slice.content).toContain('ERJ-Max')
    expect(slice.content).not.toContain('ERJ-Lite')
    expect(slice.content).toContain('总和=3700')
    expect(slice.content).toContain('均值=1850')

    const preview = await parser.readPreviewFromFile(xlsxPath, 'sales.xlsx', {
      sheet: '汇总',
    })
    expect(preview.kind).toBe('spreadsheet')
    expect(preview.activeSheet).toBe('汇总')
    expect(preview.headers).toEqual(['大区', '合计'])
    expect(preview.rows).toHaveLength(2)
  })

  it('自动识别 GB18030 中文编码文件并在导出 CSV 时附加 UTF-8 BOM 防 Excel 乱码', async () => {
    // GB18030 字节序列："姓名,城市\r\n张三,北京"
    const gbBytes = Buffer.from([
      0xd0, 0xd5, 0xc3, 0xfb, 0x2c, 0xb3, 0xc7, 0xca, 0xd0, 0x0d, 0x0a,
      0xd5, 0xc5, 0xc8, 0xfd, 0x2c, 0xb1, 0xb1, 0xbe, 0xa9,
    ])
    const decoded = decodeTextBuffer(gbBytes)
    expect(decoded.encoding).toBe('GB18030')
    expect(decoded.text).toContain('姓名,城市')
    expect(decoded.text).toContain('张三,北京')

    const csvPath = path.join(tempDir, 'gbk-data.csv')
    await fs.writeFile(csvPath, gbBytes)
    const slice = await parser.readDocumentSlice(csvPath, 'gbk-data.csv')
    expect(slice.content).toContain('张三')
    expect(slice.content).toContain('北京')

    const exportedCsv = parser.buildExportBuffer({
      format: 'csv',
      sheets: [
        {
          name: 'Sheet1',
          headers: ['部门', '备注'],
          rows: [['研发部', '包含,逗号与"引号"']],
        },
      ],
    })
    expect(exportedCsv.buffer[0]).toBe(0xef)
    expect(exportedCsv.buffer[1]).toBe(0xbb)
    expect(exportedCsv.buffer[2]).toBe(0xbf)
    const text = exportedCsv.buffer.subarray(3).toString('utf8')
    expect(text).toContain('"包含,逗号与""引号"""')
  })

  it('解析 PPTX 幻灯片正文与演讲者备注，支持按页切片', async () => {
    const encoder = new TextEncoder()
    const pptxBytes = zipSync({
      'ppt/slides/slide1.xml': encoder.encode(
        '<p:sld><a:p><a:t>第一页标题 &amp; 概览</a:t></a:p></p:sld>',
      ),
      'ppt/notesSlides/notesSlide1.xml': encoder.encode(
        '<p:notes><a:p><a:t>开场强调性能指标</a:t></a:p></p:notes>',
      ),
      'ppt/slides/slide2.xml': encoder.encode(
        '<p:sld><a:p><a:t>第二页架构图</a:t></a:p></p:sld>',
      ),
    })
    const pptxPath = path.join(tempDir, 'deck.pptx')
    await fs.writeFile(pptxPath, Buffer.from(pptxBytes))

    const inspected = await parser.inspectFile(pptxPath, 'deck.pptx')
    expect(inspected.category).toBe('presentation')
    expect(inspected.pageCount).toBe(2)

    const slice = await parser.readDocumentSlice(pptxPath, 'deck.pptx', {
      startPage: 1,
      endPage: 1,
    })
    expect(slice.content).toContain('第一页标题 & 概览')
    expect(slice.content).toContain('开场强调性能指标')
    expect(slice.content).not.toContain('第二页架构图')
  })

  it('双阶上下文注入：小文本直注全文，超阈值大文件切换结构骨架并引导按需深读', async () => {
    const smallPath = path.join(tempDir, 'notes.txt')
    await fs.writeFile(smallPath, '第一行说明\n第二行关键结论', 'utf8')
    const smallMeta = await parser.inspectFile(smallPath, 'notes.txt')

    const largePath = path.join(tempDir, 'huge.log')
    const largeLines = Array.from({ length: 1200 }, (_, i) => `2026-12-22 INFO line-${i + 1} ${'x'.repeat(24)}`)
    await fs.writeFile(largePath, largeLines.join('\n'), 'utf8')
    const largeMeta = await parser.inspectFile(largePath, 'huge.log')
    expect(largeLines.join('\n').length).toBeGreaterThan(MAX_INLINE_FILE_CHARS)

    const block = await parser.buildPromptAttachmentContext(
      [
        {
          absolutePath: smallPath,
          meta: {
            ...smallMeta,
            id: 'file_small',
            attachmentFileName: 'file_small.txt',
            source: 'drop',
          },
        },
        {
          absolutePath: largePath,
          meta: {
            ...largeMeta,
            id: 'file_large',
            attachmentFileName: 'file_large.log',
            source: 'drop',
          },
        },
      ],
      false,
    )

    expect(block).toContain('id="file_small"')
    expect(block).toContain('mode="full"')
    expect(block).toContain('第二行关键结论')
    expect(block).toContain('id="file_large"')
    expect(block).toContain('mode="outline"')
    expect(block).toContain('read_attachment_file')
  })

  it('明确拦截旧版二进制 .doc/.ppt 与可执行/压缩包文件', async () => {
    await expect(parser.inspectBuffer(Buffer.from('abc'), 'legacy.doc')).rejects.toThrow(
      /另存为 \.docx/,
    )
    await expect(parser.inspectBuffer(Buffer.from('abc'), 'setup.exe')).rejects.toThrow(
      /暂不支持 \.exe/,
    )
  })
})
