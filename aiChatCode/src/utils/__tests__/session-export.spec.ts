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

  it('含多轮 reasoning 分段时按时间线交错导出思考与工具轨迹', () => {
    const detail: LocalSessionDetail = {
      id: 'sess-exp-2',
      title: '多轮推理导出',
      workspaceRoot: '',
      updatedAt: new Date('2026-12-22T13:45:00+08:00').getTime(),
      messageCount: 1,
      messages: [
        {
          id: 'a2',
          turnId: 't2',
          role: 'assistant',
          reasoning: '第一轮思考\n\n第二轮思考',
          content: '最终结论',
          timestamp: new Date('2026-12-22T13:45:00+08:00').getTime(),
          status: 'done',
          toolSteps: [
            { id: 'c1', name: 'search_memory', title: 'search_memory', status: 'success', args: {} },
          ],
          segments: [
            { id: 'seg_reason_1', kind: 'reasoning', content: '第一轮思考', status: 'done' },
            { id: 'seg_tools_2', kind: 'tools', stepIds: ['c1'] },
            { id: 'seg_reason_3', kind: 'reasoning', content: '第二轮思考', status: 'done' },
            { id: 'seg_txt_4', kind: 'text', content: '最终结论' },
          ],
        },
      ],
    }

    const md = formatSessionAsMarkdown(detail)
    const idxR1 = md.indexOf('第一轮思考')
    const idxTool = md.indexOf('search_memory')
    const idxR2 = md.indexOf('第二轮思考')
    const idxAns = md.indexOf('最终结论')
    expect(idxR1).toBeGreaterThan(-1)
    expect(idxTool).toBeGreaterThan(idxR1)
    expect(idxR2).toBeGreaterThan(idxTool)
    expect(idxAns).toBeGreaterThan(idxR2)
  })
})
