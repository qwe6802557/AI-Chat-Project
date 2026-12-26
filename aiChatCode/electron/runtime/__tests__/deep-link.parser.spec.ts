// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  findErjCodeDeepLinkInArgv,
  parseErjCodeDeepLink,
} from '../../deep-link.parser'
import {
  buildCloudNotesDeepLinkPrompt,
  findCloudNotesMcpServer,
} from '../../../src/views/Workbench/composables/useCloudNotesDeepLink'
import type { McpServerRuntimeState } from '../../ipc/protocol'

describe('erjcode:// Deep Link 解析器与云笔记任务提示词构建', () => {
  const validNoteId = '6aa7a4916dabf8ff7ce16740'

  it('应正确解析标准 erjcode://task 协议参数并清理控制字符', () => {
    const raw = `erjcode://task?noteId=${validNoteId}&title=${encodeURIComponent('阶段三\n需求文档')}&notebook=${encodeURIComponent('工程架构')}&endpoint=${encodeURIComponent('https://notes.yanggenbwebsite.site/api/mcp')}`
    const parsed = parseErjCodeDeepLink(raw, 1700000000000)
    expect(parsed).toEqual({
      action: 'task',
      rawUrl: raw,
      noteId: validNoteId,
      title: '阶段三 需求文档',
      notebook: '工程架构',
      endpoint: 'https://notes.yanggenbwebsite.site/api/mcp',
      receivedAt: 1700000000000,
    })
  })

  it('应支持 erjcode://open 快捷拉起，并从 Windows 带引号 argv 中提取', () => {
    const argv = ['C:\\Program Files\\ERJ Code\\ERJ Code.exe', '"erjcode://open"']
    const parsed = findErjCodeDeepLinkInArgv(argv, 1700000000001)
    expect(parsed).toEqual({
      action: 'open',
      rawUrl: 'erjcode://open',
      receivedAt: 1700000000001,
    })
  })

  it('应拒绝非法 noteId、非 erjcode 协议、未知动作与非法 endpoint 协议', () => {
    expect(parseErjCodeDeepLink('https://notes.yanggenbwebsite.site/')).toBeNull()
    expect(parseErjCodeDeepLink('erjcode://task?noteId=not-a-hex-id')).toBeNull()
    expect(parseErjCodeDeepLink('erjcode://task?noteId=../../../etc/passwd')).toBeNull()
    expect(parseErjCodeDeepLink('erjcode://exec?cmd=calc')).toBeNull()

    const withBadEndpoint = parseErjCodeDeepLink(
      `erjcode://task?noteId=${validNoteId}&endpoint=javascript:alert(1)`,
    )
    expect(withBadEndpoint?.noteId).toBe(validNoteId)
    expect(withBadEndpoint?.endpoint).toBeUndefined()
  })

  it('应从 MCP 列表优先匹配已连接的云笔记 MCP Server，并按是否读取正文构建提示词', () => {
    const servers: McpServerRuntimeState[] = [
      {
        config: {
          id: 'srv-1',
          name: 'cloud-notes',
          transport: 'streamable-http',
          url: 'https://notes.yanggenbwebsite.site/api/mcp',
          enabled: true,
        },
        status: 'connected',
        tools: [],
        resources: [],
        resourceTemplates: [
          {
            serverId: 'srv-1',
            serverName: 'cloud-notes',
            uriTemplate: 'cloudnotes://note/{noteId}',
            name: '单篇笔记',
          },
        ],
        prompts: [],
        stderrTail: [],
      },
    ]

    const matched = findCloudNotesMcpServer(servers, 'https://notes.yanggenbwebsite.site/api/mcp')
    expect(matched?.config.id).toBe('srv-1')

    const payload = parseErjCodeDeepLink(
      `erjcode://task?noteId=${validNoteId}&title=${encodeURIComponent('全栈设计方案')}`,
    )!
    const withBody = buildCloudNotesDeepLinkPrompt(payload, '# 全栈设计方案\n\n- 模块 A')
    expect(withBody).toContain('全栈设计方案')
    expect(withBody).toContain('# 全栈设计方案')

    const fallback = buildCloudNotesDeepLinkPrompt(payload)
    expect(fallback).toContain(`get_note_with_graph(noteId="${validNoteId}")`)
  })
})
