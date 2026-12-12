import type { CodeToolDefinition } from '@erj/shared'
import type { AgentExecutionMode } from '../../ipc/protocol'
import { editFileTool } from './edit-file.tool'
import { gitInspectTool } from './git-inspect.tool'
import { grepSearchTool } from './grep-search.tool'
import { listDirTool } from './list-dir.tool'
import { readFileTool } from './read-file.tool'
import { runCommandTool } from './run-command.tool'
import type { ILocalTool } from './tool.interface'
import { writeFileTool } from './write-file.tool'

/**
 * 本地编码工具注册表
 */
export class ToolRegistryService {
  private readonly tools = new Map<string, ILocalTool>()

  constructor() {
    const builtIns: ILocalTool[] = [
      listDirTool,
      readFileTool,
      grepSearchTool,
      editFileTool,
      writeFileTool,
      runCommandTool,
      gitInspectTool,
    ]
    for (const tool of builtIns) {
      this.tools.set(tool.name, tool)
    }
  }

  getTool(name: string): ILocalTool | undefined {
    return this.tools.get(name)
  }

  /**
   * 按运行模式导出工具 Schema（Plan / Ask 模式仅暴露只读检索工具，Agent 模式暴露全部 7 个工具）
   */
  getToolDefinitions(mode: AgentExecutionMode): CodeToolDefinition[] {
    const list = Array.from(this.tools.values())
    return list
      .filter((tool) => (mode !== 'agent' ? tool.readonly : true))
      .map((tool) => tool.definition)
  }
}
