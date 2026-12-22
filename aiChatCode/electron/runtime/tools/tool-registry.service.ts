import type { CodeToolDefinition } from '@erj/shared'
import type { AgentExecutionMode } from '../../ipc/protocol'
import { delegateSubagentTool } from './delegate-subagent.tool'
import { editFileTool } from './edit-file.tool'
import { exportFileArtifactTool } from './export-file-artifact.tool'
import { generatePresentationTool } from './generate-presentation.tool'
import { gitInspectTool } from './git-inspect.tool'
import { grepSearchTool } from './grep-search.tool'
import { listDirTool } from './list-dir.tool'
import { loadSkillTool } from './load-skill.tool'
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
      grepSearchTool,
      editFileTool,
      writeFileTool,
      runCommandTool,
      gitInspectTool,
      loadSkillTool,
      readAttachmentFileTool,
      exportFileArtifactTool,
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
      tool.name === 'export_file_artifact'
    ) {
      return false
    }
    return true
  }

  /**
   * 按运行模式与工作区绑定状态导出工具 Schema
   * - Plan / Ask 仅暴露只读工具；无技能不注入 load_skill；无工作区时隐藏所有本地项目文件/终端/Git/子代理工具；未登录云端账号时隐藏云端 RAG/记忆工具
   */
  getToolDefinitions(
    mode: AgentExecutionMode,
    options?: {
      hasSkills?: boolean
      hasWorkspace?: boolean
      hasCloudAuth?: boolean
      hasFileAttachments?: boolean
      enabledPluginIds?: string[]
      activeSilentToolNames?: string[]
    },
  ): CodeToolDefinition[] {
    const includeLoadSkill = options?.hasSkills === true
    const hasWorkspace = options?.hasWorkspace !== false
    const hasCloudAuth = options?.hasCloudAuth === true
    const hasFileAttachments = options?.hasFileAttachments === true
    const enabledPlugins = new Set(options?.enabledPluginIds ?? ['erj-ppt'])
    const activeSilentSet = new Set(options?.activeSilentToolNames ?? [])
    const builtins = Array.from(this.builtinTools.values()).filter((tool) => {
      if (tool.name === 'load_skill') return includeLoadSkill
      if (tool.name === 'read_attachment_file') return hasFileAttachments
      if (tool.name === 'export_file_artifact') return hasFileAttachments || !hasWorkspace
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
    const mcpTools = Array.from(this.mcpToolsByServer.values()).flat()
    const combined = [...builtins, ...mcpTools]
    return combined
      .filter((tool) => (mode !== 'agent' ? tool.readonly : true))
      .map((tool) => tool.definition)
  }
}
