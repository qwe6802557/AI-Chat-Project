import { describe, expect, it } from 'vitest'
import type { LocalSessionDetail } from '../../../electron/ipc/protocol'
import { buildSafeMarkdownFilename, formatSessionAsMarkdown } from '../session-export'

describe('session-export', () => {
  it('净化非法路径字符并生成 .md 默认导出文件名', () => {
    expect(buildSafeMarkdownFilename('排查: Vue2/Vite *异常*?')).toBe('排查 Vue2 Vite 异常.md')
    expect(buildSafeMarkdownFilename('   ')).toBe('erj-code-session.md')
  })

  it('将完整会话含思考过程、工具轨迹与正文序列化为标准 Markdown', () => {
    const detail: LocalSessionDetail = {
      id: 'sess-exp-1',
      title: 'STW-WEB 联调记录',
      workspaceRoot: 'D:/newProject/stw-s2-web',
      updatedAt: new Date('2026-12-21T10:00:00+08:00').getTime(),
      messageCount: 2,
      messages: [
        {
          id: 'u1',
          turnId: 't1',
          role: 'user',
          content: '请帮我排查登录页表单问题',
          timestamp: new Date('2026-12-21T09:58:00+08:00').getTime(),
          status: 'done',
        },
        {
          id: 'a1',
          turnId: 't1',
          role: 'assistant',
          reasoning: '先读取登录组件源码定位校验逻辑',
          content: '已定位并修复重复提交问题。',
          timestamp: new Date('2026-12-21T09:59:00+08:00').getTime(),
          status: 'done',
          toolSteps: [
            {
              id: 'st-1',
              name: 'read_file',
              title: '读取文件',
              summary: 'src/views/Login.vue',
              status: 'success',
              durationMs: 18,
              args: {},
            },
          ],
        },
      ],
    }

    const md = formatSessionAsMarkdown(detail)
    expect(md).toContain('# STW-WEB 联调记录')
    expect(md).toContain('`sess-exp-1`')
    expect(md).toContain('<summary>思考过程</summary>')
    expect(md).toContain('先读取登录组件源码定位校验逻辑')
    expect(md).toContain('### 执行轨迹')
    expect(md).toContain('src/views/Login.vue')
    expect(md).toContain('已定位并修复重复提交问题。')
  })
})
