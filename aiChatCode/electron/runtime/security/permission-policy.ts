import type {
  ExecutionPermissionMode,
  PermissionDecision,
  ToolRiskLevel,
} from '../../ipc/protocol'
import {
  isLoopbackBrowserUrl,
  parseAllowedBrowserUrl,
} from '../browser/browser-bridge.types'
import type { BridgedMcpToolMeta } from '../tools/tool.interface'
import {
  findMatchingPersistedRule,
  hasShellChaining,
  type PersistedPermissionRulesFile,
} from './permission-rules.store'

export interface PermissionEvaluation {
  level: ToolRiskLevel
  decision: PermissionDecision
  reason: string
}

export interface PolicyOptions {
  permissionMode?: ExecutionPermissionMode
  requireEditApproval?: boolean
  trustReadonlyCommands?: boolean
  trustedMcpServerIds?: string[]
  /** 当前会话内置受控浏览器所在页面 URL（用于 browser_act 判定本机回环 vs 公网外站） */
  activeBrowserUrl?: string
  /** 当前项目加载的持久化细粒度权限规则 (.erj/permissions.local.json) */
  persistedRules?: PersistedPermissionRulesFile
  /** 是否开启工具输出 Secret 自动脱敏（默认 true） */
  secretRedactionEnabled?: boolean
}

export interface ToolPolicyMetadata {
  source?: 'builtin' | 'mcp' | 'skill' | 'subagent' | 'cloud'
  mcpMeta?: BridgedMcpToolMeta
}

const READONLY_TOOLS = new Set([
  'list_dir',
  'read_file',
  'file_outline',
  'find_references',
  'read_attachment_file',
  'grep_search',
  'git_inspect',
  'load_skill',
  'discover_mcp_tools',
  'browser_snapshot',
  'browser_console_network',
  'browser_screenshot',
  'search_knowledge_base',
  'read_knowledge_chunk_context',
  'recall_cloud_memory',
  'web_search_v2',
  'url_fetcher',
  'weather',
  'clock_calendar',
  'calculator',
])

const EDIT_TOOLS = new Set(['edit_file', 'write_file'])

/**
 * 不可逆破坏性命令黑名单（策略层直接 Deny，不予执行）
 */
const CRITICAL_COMMAND_PATTERNS: RegExp[] = [
  /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\s+(\/|~|\$HOME|c:\\)/i,
  /\b(format|mkfs|fdisk|diskpart)\b/i,
  /\bdel\s+\/[sfq]+\s+[a-z]:\\/i,
  /\bremove-item\b.*-recurse.*-force.*(\\|c:|\/)/i,
  /\b(curl|wget)\b[^|]*\|\s*(sh|bash|powershell|pwsh)/i,
  /\breg\s+delete\b/i,
  /\bshutdown\b|\breboot\b/i,
]

/**
 * 可在用户勾选「本会话信任只读测试/检查」后自动放行的只读验证命令前缀
 */
const SAFE_READONLY_COMMAND_PREFIXES: RegExp[] = [
  /^git\s+(status|diff|log|branch|show)\b/i,
  /^npm\s+(--prefix\s+\S+\s+)?(test|run\s+(test|type-check|lint|build))\b/i,
  /^npx\s+(vitest|jest|tsc|vue-tsc|eslint)\b/i,
  /^pytest\b/i,
  /^flutter\s+(analyze|test)\b/i,
  /^(dir|ls|pwd|tree|get-childitem|gci)\b/i,
]

/**
 * 本地工具三级权限判定引擎（Auto / Ask / Deny）
 */
export class PermissionPolicyEngine {
  evaluate(
    toolName: string,
    args: Record<string, unknown>,
    options: PolicyOptions = {},
    toolMeta?: ToolPolicyMetadata,
  ): PermissionEvaluation {
    // 1. 不可绕过硬黑名单（优先级最高，不受任何持久化 allow 或 turbo 影响）
    if (toolName === 'run_command') {
      const command = String(args.command || '').trim()
      if (!command) {
        return {
          level: 'high',
          decision: 'deny',
          reason: '空命令已被策略拦截',
        }
      }
      for (const pattern of CRITICAL_COMMAND_PATTERNS) {
        if (pattern.test(command)) {
          return {
            level: 'critical',
            decision: 'deny',
            reason: `检测到高危破坏性系统命令特征，策略已强制拒绝执行`,
          }
        }
      }
    }

    if (toolName === 'browser_open') {
      const action = typeof args.action === 'string' ? args.action.trim() : 'goto'
      if (action !== 'close' && action !== 'reload' && action !== 'back') {
        const rawUrl = typeof args.url === 'string' ? args.url.trim() : ''
        if (!parseAllowedBrowserUrl(rawUrl)) {
          return {
            level: 'critical',
            decision: 'deny',
            reason: '内置浏览器仅允许访问 http:// 或 https:// 地址，已拦截非法或高危协议',
          }
        }
      }
    }

    // 2. 项目级持久化显式拒绝规则（压制一切 allow 与 turbo 模式）
    const ruleMeta = {
      source: toolMeta?.source,
      mcpMeta: toolMeta?.mcpMeta,
      activeBrowserUrl: options.activeBrowserUrl,
    }
    const matchedDeny = findMatchingPersistedRule(
      options.persistedRules?.deny,
      toolName,
      args,
      ruleMeta,
    )
    if (matchedDeny) {
      return {
        level: 'high',
        decision: 'deny',
        reason: `命中项目持久化拒绝规则 (${matchedDeny})`,
      }
    }

    // 3. 项目级持久化显式允许规则（对 run_command 严格拦截命令拼接绕过）
    const canCheckPersistedAllow =
      toolName !== 'run_command' || !hasShellChaining(String(args.command || ''))
    if (canCheckPersistedAllow) {
      const matchedAllow = findMatchingPersistedRule(
        options.persistedRules?.allow,
        toolName,
        args,
        ruleMeta,
      )
      if (matchedAllow) {
        return {
          level: 'low',
          decision: 'auto',
          reason: `命中项目持久化允许规则 (${matchedAllow})`,
        }
      }
    }

    if (READONLY_TOOLS.has(toolName)) {
      return {
        level: 'low',
        decision: 'auto',
        reason: '工作区内只读检索工具，默认自动放行',
      }
    }

    const mode = options.permissionMode

    if (toolName === 'manage_task') {
      const action = typeof args.action === 'string' ? args.action.trim() : ''
      if (action === 'list' || action === 'status') {
        return {
          level: 'low',
          decision: 'auto',
          reason: '查询本会话后台任务状态与增量日志，默认自动放行',
        }
      }
      if (mode === 'strict') {
        return {
          level: 'medium',
          decision: 'ask',
          reason: `严格确认模式下，向后台进程执行 ${action || '控制'} 操作需人工确认`,
        }
      }
      return {
        level: 'low',
        decision: 'auto',
        reason: `受控操作本会话自启后台任务 (${action || 'control'})`,
      }
    }

    if (toolName === 'browser_open') {
      const action = typeof args.action === 'string' ? args.action.trim() : 'goto'
      if (action === 'close') {
        return {
          level: 'low',
          decision: 'auto',
          reason: '关闭本会话内置调试浏览器窗口，默认自动放行',
        }
      }
      if (action === 'reload' || action === 'back') {
        const currentUrl = options.activeBrowserUrl || ''
        if (!currentUrl || isLoopbackBrowserUrl(currentUrl)) {
          if (mode === 'strict') {
            return {
              level: 'medium',
              decision: 'ask',
              reason: `严格确认模式下，浏览器 ${action} 导航需人工确认`,
            }
          }
          return {
            level: 'low',
            decision: 'auto',
            reason: `本机回环调试页面执行 ${action}，自动放行`,
          }
        }
        return mode === 'turbo'
          ? {
              level: 'medium',
              decision: 'auto',
              reason: '完全访问模式已自动放行外站浏览器导航',
            }
          : {
              level: 'medium',
              decision: 'ask',
              reason: `对外部站点执行浏览器 ${action} 导航需人工确认`,
            }
      }

      const rawUrl = typeof args.url === 'string' ? args.url.trim() : ''
      const parsed = parseAllowedBrowserUrl(rawUrl)
      if (!parsed) {
        return {
          level: 'critical',
          decision: 'deny',
          reason: '内置浏览器仅允许访问 http:// 或 https:// 地址，已拦截非法或高危协议',
        }
      }

      if (isLoopbackBrowserUrl(rawUrl)) {
        if (mode === 'strict') {
          return {
            level: 'low',
            decision: 'ask',
            reason: `严格确认模式下，访问本机调试地址 ${parsed.origin} 需人工确认`,
          }
        }
        return {
          level: 'low',
          decision: 'auto',
          reason: `访问本机回环开发服务 (${parsed.origin})，自动放行前端自检闭环`,
        }
      }

      if (mode === 'turbo') {
        return {
          level: 'medium',
          decision: 'auto',
          reason: `完全访问模式已自动放行外部站点访问 (${parsed.origin})`,
        }
      }
      return {
        level: 'medium',
        decision: 'ask',
        reason: `内置浏览器将访问外部公网站点 (${parsed.origin})，需人工确认放行`,
      }
    }

    if (toolName === 'browser_act') {
      const action = typeof args.action === 'string' ? args.action.trim() : 'act'
      const currentUrl = options.activeBrowserUrl || ''
      const isLocal = !currentUrl || isLoopbackBrowserUrl(currentUrl)
      if (isLocal) {
        if (mode === 'strict') {
          return {
            level: 'medium',
            decision: 'ask',
            reason: `严格确认模式下，对本机页面执行 ${action} 交互需人工确认`,
          }
        }
        return {
          level: 'low',
          decision: 'auto',
          reason: `对本机回环页面执行交互 (${action})，自动放行前端自检`,
        }
      }
      if (mode === 'turbo') {
        return {
          level: 'medium',
          decision: 'auto',
          reason: `完全访问模式已自动放行外站页面交互 (${action})`,
        }
      }
      return {
        level: 'medium',
        decision: 'ask',
        reason: `对外部公网页面执行 ${action} 交互操作需人工审批放行`,
      }
    }

    if (toolName === 'save_coding_memory') {
      if (mode === 'turbo') {
        return {
          level: 'low',
          decision: 'auto',
          reason: '完全访问模式已自动放行云端工程记忆沉淀',
        }
      }
      return {
        level: 'low',
        decision: 'ask',
        reason: '向云端长期记忆库写入工程决策，请确认同步内容不含敏感信息',
      }
    }

    if (toolName === 'generate_presentation') {
      if (mode === 'turbo') {
        return {
          level: 'medium',
          decision: 'auto',
          reason: '完全访问模式已自动放行云端 PPT 引擎生成（单次 30 积分，失败全额退还）',
        }
      }
      return {
        level: 'medium',
        decision: 'ask',
        reason: '将调用云端 ERJ PPT 引擎渲染演示文稿（单次消耗 30 积分，失败全额退还）',
      }
    }

    if (toolName === 'code_interpreter') {
      if (mode === 'turbo') {
        return {
          level: 'medium',
          decision: 'auto',
          reason: '完全访问模式已自动放行云端沙箱代码解释器',
        }
      }
      return {
        level: 'high',
        decision: 'ask',
        reason: '将在云端受限沙箱执行 Python / JavaScript 代码，需人工确认',
      }
    }

    if (toolName === 'delegate_subagent') {
      const subMode = args.mode === 'worker' ? 'worker' : 'research'
      if (subMode === 'research') {
        return {
          level: 'low',
          decision: 'auto',
          reason: '只读探索子代理仅可调用只读检索工具，自动放行',
        }
      }
      if (mode === 'strict' || options.requireEditApproval) {
        return {
          level: 'medium',
          decision: 'ask',
          reason: '隔离写子代理将在独立 Git Worktree 中创建分支并修改代码，需确认授权',
        }
      }
      return {
        level: 'medium',
        decision: 'auto',
        reason: '隔离写子代理运行于独立 Git Worktree，不污染主仓工作区，已自动放行',
      }
    }

    if (toolMeta?.source === 'mcp' && toolMeta.mcpMeta) {
      const {
        serverId,
        serverName,
        originalName,
        readOnlyHint,
        destructiveHint,
        autoApproveReadOnly,
      } = toolMeta.mcpMeta

      if (mode === 'turbo') {
        return {
          level: 'medium',
          decision: 'auto',
          reason: `完全访问模式已自动放行 MCP 工具 "${serverName}/${originalName}"`,
        }
      }

      const isTrustedInSession =
        options.trustedMcpServerIds?.includes(serverId) === true

      if (
        mode !== 'strict' &&
        readOnlyHint &&
        !destructiveHint &&
        (autoApproveReadOnly || isTrustedInSession)
      ) {
        return {
          level: 'low',
          decision: 'auto',
          reason: `已信任 MCP 服务 "${serverName}" 的只读工具 (${originalName})`,
        }
      }

      if (readOnlyHint && !destructiveHint) {
        return {
          level: 'medium',
          decision: 'ask',
          reason: `外部 MCP 工具 "${serverName}/${originalName}" 声明为只读，但默认仍需人工确认`,
        }
      }

      return {
        level: 'high',
        decision: 'ask',
        reason: `外部 MCP 工具 "${serverName}/${originalName}" 可能产生写入或外部副作用，需人工审批放行`,
      }
    }

    if (toolName === 'export_file_artifact') {
      const writesWorkspace =
        typeof args.workspaceRelativePath === 'string' &&
        args.workspaceRelativePath.trim().length > 0
      if (mode === 'turbo') {
        return {
          level: 'low',
          decision: 'auto',
          reason: '完全访问模式已自动放行文件产物导出',
        }
      }
      if (mode === 'strict' || (writesWorkspace && options.requireEditApproval)) {
        return {
          level: 'medium',
          decision: 'ask',
          reason: writesWorkspace
            ? '将向工作区写入导出的文件产物，请确认授权'
            : '当前处于严格确认模式，生成文件产物需人工确认',
        }
      }
      return {
        level: 'low',
        decision: 'auto',
        reason: writesWorkspace
          ? '向工作区导出文件产物并记录 Checkpoint 快照'
          : '文件产物写入当前会话隔离目录，不影响本地项目文件',
      }
    }

    if (EDIT_TOOLS.has(toolName)) {
      if (mode === 'turbo') {
        return {
          level: 'medium',
          decision: 'auto',
          reason: '完全访问模式自动执行文件修改并留存 Checkpoint 快照',
        }
      }
      if (mode === 'strict' || options.requireEditApproval) {
        return {
          level: 'medium',
          decision: 'ask',
          reason: '已启用文件修改人工确认，写入前需授权并记录 Checkpoint',
        }
      }
      return {
        level: 'medium',
        decision: 'auto',
        reason: '工作区内文件修改自动记录 Checkpoint 快照，支持随时一键回滚',
      }
    }

    if (toolName === 'run_command') {
      const command = String(args.command || '').trim()
      if (!command) {
        return {
          level: 'high',
          decision: 'deny',
          reason: '空命令已被策略拦截',
        }
      }

      for (const pattern of CRITICAL_COMMAND_PATTERNS) {
        if (pattern.test(command)) {
          return {
            level: 'critical',
            decision: 'deny',
            reason: `检测到高危破坏性系统命令特征，策略已强制拒绝执行`,
          }
        }
      }

      if (mode === 'turbo') {
        return {
          level: 'medium',
          decision: 'auto',
          reason: '完全访问模式已自动放行终端命令执行',
        }
      }

      if (mode === 'strict') {
        return {
          level: 'high',
          decision: 'ask',
          reason: '当前处于严格确认模式，所有终端命令执行均需人工审批',
        }
      }

      // 含有管道链、重定向、分号、换行或命令拼接时一律强制审批
      const commandHasChaining = hasShellChaining(command)
      const isSafeReadonlyCheck =
        !commandHasChaining &&
        SAFE_READONLY_COMMAND_PREFIXES.some((re) => re.test(command))

      if (isSafeReadonlyCheck && options.trustReadonlyCommands) {
        return {
          level: 'medium',
          decision: 'auto',
          reason: '已命中本会话信任的只读测试/构建检查命令',
        }
      }

      return {
        level: isSafeReadonlyCheck ? 'medium' : 'high',
        decision: 'ask',
        reason: isSafeReadonlyCheck
          ? '终端检查/测试命令执行需用户确认（可勾选本会话信任此类命令）'
          : '该终端命令可能修改本地文件、安装依赖或访问网络，需人工审批放行',
      }
    }

    if (mode === 'turbo') {
      return {
        level: 'medium',
        decision: 'auto',
        reason: `完全访问模式已自动放行工具 (${toolName})`,
      }
    }

    return {
      level: 'high',
      decision: 'ask',
      reason: `未分类本地工具 (${toolName}) 默认需人工审批`,
    }
  }
}
