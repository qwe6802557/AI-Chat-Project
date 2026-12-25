import type { McpTransportType } from '../../../../../../electron/ipc/protocol'

/** 囧人云笔记官方第一方 MCP Server 预设配置 */
export interface CloudNotesMcpPreset {
  name: string
  transport: McpTransportType
  url: string
  authHeaderKey: string
  authHeaderTemplate: string
  autoApproveReadOnly: boolean
  timeoutMs: number
}

export const CLOUD_NOTES_MCP_PRESET: CloudNotesMcpPreset = {
  name: 'cloud-notes',
  transport: 'streamable-http',
  url: 'https://notes.yanggenbwebsite.site/api/mcp',
  authHeaderKey: 'Authorization',
  authHeaderTemplate: 'Bearer ',
  autoApproveReadOnly: true,
  timeoutMs: 30_000,
}
