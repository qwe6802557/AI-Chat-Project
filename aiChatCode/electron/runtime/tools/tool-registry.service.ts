import type { CodeToolDefinition } from '@erj/shared'
import type { AgentExecutionMode } from '../../ipc/protocol'
import { browserActTool } from './browser-act.tool'
import { browserConsoleNetworkTool } from './browser-console-network.tool'
import { browserOpenTool } from './browser-open.tool'
import { browserScreenshotTool } from './browser-screenshot.tool'
import { browserSnapshotTool } from './browser-snapshot.tool'
import { delegateSubagentTool } from './delegate-subagent.tool'
import { discoverMcpToolsTool } from './discover-mcp-tools.tool'
import { editFileTool } from './edit-file.tool'
import { exportFileArtifactTool } from './export-file-artifact.tool'
import { fileOutlineTool } from './file-outline.tool'
import { findReferencesTool } from './find-references.tool'
import { generatePresentationTool } from './generate-presentation.tool'
import { gitInspectTool } from './git-inspect.tool'
import { grepSearchTool } from './grep-search.tool'
import { listDirTool } from './list-dir.tool'
import { loadSkillTool } from './load-skill.tool'
import { manageTaskTool } from './manage-task.tool'
import { readAttachmentFileTool } from './read-attachment-file.tool'
import { readFileTool } from './read-file.tool'
import { readKnowledgeChunkContextTool } from './read-knowledge-chunk-context.tool'
import { recallCloudMemoryTool } from './recall-cloud-memory.tool'
import { runCommandTool } from './run-command.tool'
import { saveCodingMemoryTool } from './save-coding-memory.tool'
import { searchKnowledgeBaseTool } from './search-knowledge-base.tool'
import { SILENT_CLOUD_TOOLS } from './silent-cloud-tools'
import type { ILocalTool } from './tool.interface'
import { writeFileTool } from './write-file.tool'

const SILENT_CLOUD_TOOL_NAMES = new Set(SILENT_CLOUD_TOOLS.map((tool) => tool.name))
const EMBEDDED_BROWSER_TOOL_NAMES = new Set([
  browserOpenTool.name,
  browserSnapshotTool.name,
  browserActTool.name,
  browserConsoleNetworkTool.name,
  browserScreenshotTool.name,
])
/** 外部 MCP 工具超过该数量阈值时，启用延迟按需加载以控制工具 Schema Token 占用 */
export const MCP_DEFERRED_TOOL_THRESHOLD = 15

export interface McpToolCatalogEntry {
  qualifiedName: string
  serverId: string
  serverName: string
  originalName: string
  description: string
  readonly: boolean
}

/**
 * 本地编码与动态 MCP 工具注册表
 */
export class ToolRegistryService {
  private readonly builtinTools = new Map<string, ILocalTool>()
  private readonly mcpToolsByServer = new Map<string, ILocalTool[]>()

  constructor() {
    const builtIns: ILocalTool[] = [
      listDirTool,
      readFileTool,
      fileOutlineTool,
      findReferencesTool,
      grepSearchTool,
      editFileTool,
      writeFileTool,
      runCommandTool,
      manageTaskTool,
      browserOpenTool,
      browserSnapshotTool,
      browserActTool,
      browserConsoleNetworkTool,
      browserScreenshotTool,
      gitInspectTool,
      loadSkillTool,
      readAttachmentFileTool,
      exportFileArtifactTool,
      discoverMcpToolsTool,
      delegateSubagentTool,
      searchKnowledgeBaseTool,
      readKnowledgeChunkContextTool,
      recallCloudMemoryTool,
      saveCodingMemoryTool,
      generatePresentationTool,
      ...SILENT_CLOUD_TOOLS,
    ]
    for (const tool of builtIns) {
      this.builtinTools.set(tool.name, tool)
    }
  }

  getReservedBuiltinNames(): string[] {
    return Array.from(this.builtinTools.keys())
  }

  /**
   * 按 MCP 服务维度原子替换其动态注册的工具集（保护内置工具名称不被覆盖）
   */
  replaceMcpServerTools(serverId: string, tools: ILocalTool[]): void {
    const safeTools = tools.filter((tool) => !this.builtinTools.has(tool.name))
    if (safeTools.length === 0) {
      this.mcpToolsByServer.delete(serverId)
      return
    }
    this.mcpToolsByServer.set(serverId, safeTools)
  }

  removeMcpServerTools(serverId: string): void {
    this.mcpToolsByServer.delete(serverId)
  }

  getTool(name: string): ILocalTool | undefined {
    const builtin = this.builtinTools.get(name)
    if (builtin) return builtin
    for (const list of this.mcpToolsByServer.values()) {
      const hit = list.find((tool) => tool.name === name)
      if (hit) return hit
    }
    return undefined
  }

  /**
   * 判断工具是否依赖本地项目工作区（load_skill、附件深读/导出及外部 MCP/云端工具可在独立会话中使用）
   */
  requiresWorkspace(tool: ILocalTool): boolean {
    if (tool.source === 'mcp' || tool.source === 'cloud') return false
    if (
      tool.name === 'load_skill' ||
      tool.name === 'read_attachment_file' ||
      tool.name === 'export_file_artifact' ||
      tool.name === 'discover_mcp_tools' ||
      EMBEDDED_BROWSER_TOOL_NAMES.has(tool.name)
    ) {
      return false
    }
    return true
  }

  /**
   * 列出当前模式下所有已注册 MCP 工具的轻量目录摘要（供延迟加载目录展示与关键词发现）
   */
  listMcpToolSummaries(mode: AgentExecutionMode): McpToolCatalogEntry[] {
    const allMcp = Array.from(this.mcpToolsByServer.values())
      .flat()
      .filter((tool) => (mode !== 'agent' ? tool.readonly : true))
    return allMcp.map((tool) => ({
      qualifiedName: tool.name,
      serverId: tool.mcpMeta?.serverId || '',
      serverName: tool.mcpMeta?.serverName || 'mcp',
      originalName: tool.mcpMeta?.originalName || tool.name,
      description: (tool.definition.function.description || tool.title || '').trim(),
      readonly: tool.readonly,
    }))
  }

  /**
   * 按关键词、服务名或工具名列表检索已注册 MCP 工具，供 discover_mcp_tools 按需激活
   */
  searchMcpTools(
    mode: AgentExecutionMode,
    params: {
      query?: string
      serverName?: string
      toolNames?: string[]
      limit?: number
    },
  ): McpToolCatalogEntry[] {
    const entries = this.listMcpToolSummaries(mode)
    const limit = Math.max(1, Math.min(20, params.limit ?? 8))
    const serverFilter = params.serverName?.trim().toLowerCase()
    const explicitNames = new Set(
      (params.toolNames || []).map((n) => n.trim().toLowerCase()).filter(Boolean),
    )
    const queryTokens = (params.query || '')
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)

    const filtered = entries.filter((item) => {
      if (serverFilter && !item.serverName.toLowerCase().includes(serverFilter)) {
        return false
      }
      if (explicitNames.size > 0) {
        return (
          explicitNames.has(item.qualifiedName.toLowerCase()) ||
          explicitNames.has(item.originalName.toLowerCase())
        )
      }
      if (queryTokens.length === 0) return true
      const hay =
        `${item.qualifiedName} ${item.serverName} ${item.originalName} ${item.description}`.toLowerCase()
      return queryTokens.every((tok) => hay.includes(tok))
    })

    return filtered.slice(0, limit)
  }

  /**
   * 判断当前模式下的 MCP 工具是否触发按需延迟加载
   */
  shouldDeferMcpTools(mode: AgentExecutionMode, threshold = MCP_DEFERRED_TOOL_THRESHOLD): boolean {
    return this.listMcpToolSummaries(mode).length > threshold
  }

  /**
   * 按运行模式与工作区绑定状态导出工具 Schema
   * - Plan / Ask 仅暴露只读工具；无技能不注入 load_skill；无工作区时隐藏所有本地项目文件/终端/Git/子代理工具；未登录云端账号时隐藏云端 RAG/记忆工具
   * - 启用 deferMcpOverThreshold 且 MCP 工具数超阈值时，仅暴露 discover_mcp_tools 与已激活的 MCP 工具完整 Schema
   */
  getToolDefinitions(
    mode: AgentExecutionMode,
    options?: {
      hasSkills?: boolean
      hasWorkspace?: boolean
      hasCloudAuth?: boolean
      hasFileAttachments?: boolean
      hasEmbeddedBrowser?: boolean
      enabledPluginIds?: string[]
      activeSilentToolNames?: string[]
      deferMcpOverThreshold?: boolean
      deferredMcpThreshold?: number
      activatedMcpToolNames?: ReadonlySet<string>
    },
  ): CodeToolDefinition[] {
    const includeLoadSkill = options?.hasSkills === true
    const hasWorkspace = options?.hasWorkspace !== false
    const hasCloudAuth = options?.hasCloudAuth === true
    const hasFileAttachments = options?.hasFileAttachments === true
    const hasEmbeddedBrowser = options?.hasEmbeddedBrowser === true
    const enabledPlugins = new Set(options?.enabledPluginIds ?? ['erj-ppt'])
    const activeSilentSet = new Set(options?.activeSilentToolNames ?? [])

    const visibleMcpTools = Array.from(this.mcpToolsByServer.values())
      .flat()
      .filter((tool) => (mode !== 'agent' ? tool.readonly : true))
    const threshold = options?.deferredMcpThreshold ?? MCP_DEFERRED_TOOL_THRESHOLD
    const isDeferredMcp =
      options?.deferMcpOverThreshold === true && visibleMcpTools.length > threshold
    const activatedMcpSet = options?.activatedMcpToolNames

    const builtins = Array.from(this.builtinTools.values()).filter((tool) => {
      if (tool.name === 'load_skill') return includeLoadSkill
      if (tool.name === 'read_attachment_file') return hasFileAttachments
      if (tool.name === 'export_file_artifact') return hasFileAttachments || !hasWorkspace
      if (tool.name === 'discover_mcp_tools') return isDeferredMcp
      if (EMBEDDED_BROWSER_TOOL_NAMES.has(tool.name)) return hasEmbeddedBrowser
      if (tool.source === 'cloud' && !hasCloudAuth) return false
      if (tool.name === 'generate_presentation' && !enabledPlugins.has('erj-ppt')) {
        return false
      }
      if (SILENT_CLOUD_TOOL_NAMES.has(tool.name) && !activeSilentSet.has(tool.name)) {
        return false
      }
      if (!hasWorkspace && this.requiresWorkspace(tool)) return false
      return true
    })

    const exposedMcpTools = isDeferredMcp
      ? visibleMcpTools.filter((tool) => activatedMcpSet?.has(tool.name) === true)
      : visibleMcpTools

    const combined = [...builtins, ...exposedMcpTools]
    return combined
      .filter((tool) => (mode !== 'agent' ? tool.readonly : true))
      .map((tool) => tool.definition)
  }
}
