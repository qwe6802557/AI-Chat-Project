import { describe, expect, it } from 'vitest'
import { parseFileReference } from '../file-link'
import { renderSafeMarkdown, splitMarkdownBlocks } from '../markdown'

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

  it('对围栏代码块输出语言头栏、一键复制按钮与高亮容器，空文本直接返回空字符串', () => {
    expect(renderSafeMarkdown('')).toBe('')
    const html = renderSafeMarkdown('示例代码：\n\n```ts\nconst total = 59\n```')
    expect(html).toContain('<div class="erj-md-code-block">')
    expect(html).toContain('<span class="erj-code-lang">ts</span>')
    expect(html).toContain('class="erj-code-copy-btn"')
    expect(html).toContain('<pre class="erj-md-pre">')
    expect(html).toContain('language-ts')
    expect(html).toContain('total')
  })

  it('将行内文件路径与 Markdown 本地文件链接渲染为带定位属性的点击锚点，且过滤非文件代码标识符', () => {
    expect(parseFileReference('aiChatCode/src/views/Login/LoginView.vue:142')).toEqual({
      path: 'aiChatCode/src/views/Login/LoginView.vue',
      line: 142,
      endLine: undefined,
      column: undefined,
    })
    expect(
      parseFileReference('file:///d:/webstormProjects/aiChatProjects/aiChatCode/src/stores/auth.ts#L18-L25'),
    ).toEqual({
      path: 'd:/webstormProjects/aiChatProjects/aiChatCode/src/stores/auth.ts',
      line: 18,
      endLine: 25,
      column: undefined,
    })
    expect(parseFileReference('errorMsg.value')).toBeNull()
    expect(parseFileReference('@erj/shared')).toBeNull()
    expect(parseFileReference('https://example.com/a.ts')).toBeNull()
    expect(parseFileReference('.git')).toBeNull()

    const md = [
      '请检查 `aiChatCode/src/views/Login/LoginView.vue:142-150` 与',
      '[auth.ts](aiChatCode/src/stores/auth.ts#L28)，同时排查 `errorMsg.value`。',
    ].join(' ')
    const html = renderSafeMarkdown(md)
    expect(html).toContain('class="erj-file-ref"')
    expect(html).toContain('data-erj-file-path="aiChatCode/src/views/Login/LoginView.vue"')
    expect(html).toContain('data-erj-file-line="142"')
    expect(html).toContain('data-erj-file-end-line="150"')
    expect(html).toContain('class="erj-file-link"')
    expect(html).toContain('data-erj-file-path="aiChatCode/src/stores/auth.ts"')
    expect(html).toContain('data-erj-file-line="28"')
    expect(html).toContain('<code>errorMsg.value</code>')
  })

  it('splitMarkdownBlocks 按顶级空行切分且绝不劈断含空行的围栏代码块', () => {
    const md = [
      '第一段说明文字',
      '',
      '```ts',
      'const a = 1',
      '',
      'const b = 2',
      '```',
      '',
      '第二段结论',
    ].join('\n')

    const blocks = splitMarkdownBlocks(md)
    expect(blocks).toEqual([
      '第一段说明文字',
      '```ts\nconst a = 1\n\nconst b = 2\n```',
      '第二段结论',
    ])

    // 单块段落与代码块经净化后仍保留完整外层根标签，确保事件代理与流式块级渲染正常
    expect(renderSafeMarkdown('单段测试')).toContain('<p>单段测试</p>')
    expect(renderSafeMarkdown('```ts\nconst x = 1\n```')).toContain('<div class="erj-md-code-block">')
  })
})
