import { describe, expect, it } from 'vitest'
import { renderSafeMarkdown } from '../markdown'

describe('renderSafeMarkdown', () => {
  it('将 GFM 表格包裹在水平滚动容器中并保留表头与单元格结构', () => {
    const md = [
      '按类型划分：',
      '',
      '| 类别 | 数量 | 说明 |',
      '| --- | --- | --- |',
      '| 隐藏目录 | 11 | `.git`、`.vscode` |',
      '| 普通目录 | 48 | 项目与文档 |',
    ].join('\n')

    const html = renderSafeMarkdown(md)
    expect(html).toContain('<div class="erj-md-table-wrap"><table>')
    expect(html).toContain('<thead>')
    expect(html).toContain('<th>数量</th>')
    expect(html).toContain('<td>11</td>')
    expect(html).toContain('<code>.git</code>')
  })

  it('对围栏代码块输出高亮容器，空文本直接返回空字符串', () => {
    expect(renderSafeMarkdown('')).toBe('')
    const html = renderSafeMarkdown('示例代码：\n\n```ts\nconst total = 59\n```')
    expect(html).toContain('<pre class="erj-md-pre">')
    expect(html).toContain('language-ts')
    expect(html).toContain('total')
  })
})
