import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  AgentExecutionMode,
  DiscoveredSkillSummary,
  ProposedExecutionPlan,
} from '../../ipc/protocol'
import type { ResolvedActiveRule } from '../rules/rule-registry.service'
import type { McpToolCatalogEntry } from '../tools/tool-registry.service'

const MAX_PROJECT_GUIDE_CHARS = 8000

export interface CodingSystemPromptParams {
  workspaceRoot?: string
  mode: AgentExecutionMode
  approvedPlan?: ProposedExecutionPlan
  availableSkills?: DiscoveredSkillSummary[]
  activeRules?: ResolvedActiveRule[]
  connectedMcpServers?: Array<{ name: string; toolCount: number }>
  /** 延迟加载模式下注入的轻量外部 MCP 工具目录 */
  deferredMcpCatalog?: McpToolCatalogEntry[]
  /** 当前用户在编辑器聚焦的相对文件路径（放入动态运行态上下文，避免破坏 System 缓存前缀） */
  activeEditorPath?: string
  osLabelOverride?: string
  topLevelSummaryOverride?: string
  isRemoteWorkspace?: boolean
  hasFileAttachments?: boolean
  cloudCapabilities?: {
    hasAuth: boolean
    boundKnowledgeBaseNames?: string[]
  }
}

export interface SplitCodingPromptResult {
  /** 严格静态的系统提示词（跨轮跨步稳定，最大化 KV / Prefix Prompt Cache 命中） */
  staticSystemPrompt: string
  /** 易变运行态上下文块（顶层目录快照、活动文件、已批准蓝图、MCP 延迟目录），随用户轮次注入 */
  dynamicRuntimeContext: string
}

function formatActiveRulesBlock(activeRules?: ResolvedActiveRule[]): string {
  if (!activeRules || activeRules.length === 0) return ''
  const sections = activeRules.map((rule) => {
    const scopeLabel = rule.scope === 'workspace' ? '工作区' : '全局'
    const reasonHint = rule.matchedReason ? ` · ${rule.matchedReason}` : ''
    return `### ${rule.title} (${scopeLabel} · ${rule.relativePath}${reasonHint})\n${rule.body}`
  })
  return `\n## 已激活工程规则（请严格遵循）\n${sections.join('\n\n')}`
}

/**
 * 构造动静分离的编码 Agent 提示词：
 * - staticSystemPrompt 仅包含稳定指令、工作区路径、静态规范与技能索引，最大化前缀缓存命中率
 * - dynamicRuntimeContext 承载顶层目录快照、活动编辑器路径、已批准蓝图与延迟加载 MCP 目录
 */
export async function buildSplitCodingPrompt(
  params: CodingSystemPromptParams,
): Promise<SplitCodingPromptResult> {
  const {
    workspaceRoot,
    mode,
    approvedPlan,
    availableSkills,
    activeRules,
    connectedMcpServers,
    deferredMcpCatalog,
    activeEditorPath,
    osLabelOverride,
    topLevelSummaryOverride,
    isRemoteWorkspace,
    hasFileAttachments,
    cloudCapabilities,
  } = params
  const normalizedRoot = workspaceRoot?.trim() || ''
  const osLabel =
    osLabelOverride ||
    (process.platform === 'win32'
      ? 'Windows (PowerShell)'
      : process.platform === 'darwin'
        ? 'macOS (zsh/bash)'
        : 'Linux (bash)')

  const skillsIndexBlock =
    availableSkills && availableSkills.length > 0
      ? [
          '\n## 可用工程技能（两阶段渐进式按需加载）',
          '当用户任务与下列技能职责高度匹配时，先调用 `load_skill` 工具加载完整指南与附属参考后再执行：',
          ...availableSkills.map((skill) => {
            const modeHint = skill.mode ? ` [推荐模式:${skill.mode}]` : ''
            return `- ${skill.name} (${skill.scope})${modeHint}: ${skill.description}`
          }),
        ].join('\n')
      : ''

  const hasDeferredMcp = Boolean(deferredMcpCatalog && deferredMcpCatalog.length > 0)
  const mcpSummaryBlock =
    connectedMcpServers && connectedMcpServers.length > 0
      ? hasDeferredMcp
        ? [
            '\n## 已挂载外部 MCP 能力（按需延迟加载模式）',
            ...connectedMcpServers.map(
              (srv) => `- ${srv.name}: ${srv.toolCount} 项工具（已启用延迟 Schema 加载）`,
            ),
            '- 调用外部 MCP 工具前，先从 `<runtime_context>` 目录确认目标名称，再调用 `discover_mcp_tools` 按关键词或工具名加载完整参数 Schema。',
          ].join('\n')
        : `\n## 已挂载外部 MCP 能力\n${connectedMcpServers
            .map((srv) => `- ${srv.name}: 已注册 ${srv.toolCount} 项工具（以 mcp__ 前缀暴露）`)
            .join('\n')}`
      : ''

  const deferredMcpCatalogBlock = hasDeferredMcp
    ? [
        '### 延迟加载 MCP 工具轻量目录（调用 `discover_mcp_tools` 按需展开完整 Schema）',
        ...deferredMcpCatalog!.slice(0, 80).map((item) => {
          const shortDesc = item.description.replace(/\s+/g, ' ').slice(0, 72)
          return `- \`${item.qualifiedName}\` (${item.serverName}${item.readonly ? ', 只读' : ''}): ${shortDesc}`
        }),
        deferredMcpCatalog!.length > 80
          ? `- ... 其余 ${deferredMcpCatalog!.length - 80} 项工具请通过 \`discover_mcp_tools(query=...)\` 检索`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : ''

  const rulesBlock = formatActiveRulesBlock(activeRules)
  const cloudGuideBlock = cloudCapabilities?.hasAuth
    ? [
        '\n## 云端知识库与长期记忆协同',
        cloudCapabilities.boundKnowledgeBaseNames?.length
          ? `- 当前项目已绑定知识库：${cloudCapabilities.boundKnowledgeBaseNames.join('、')}`
          : '- 当前项目暂未绑定默认知识库；如需查阅云端规范或文档，可先调用 `search_knowledge_base` 获取可用知识库清单，切勿猜测内容。',
        '- 需要查阅切片完整上下文时调用 `read_knowledge_chunk_context`；需要追溯跨会话工程决策或排障经验时调用 `recall_cloud_memory`。',
        '- 仅在达成重要跨会话技术决策、项目约定或用户明确要求记住规范时调用 `save_coding_memory`（严禁写入源码片段或密钥）。',
      ].join('\n')
    : ''

  const fileAttachmentGuideBlock = hasFileAttachments
    ? [
        '\n## 本地附件与溢写日志读取协作',
        '- 若用户附带了大型表格、PDF、Word、PPT、日志（标记 `mode="outline"`），或工具大输出溢写为 `fileId="spill:..."`，切勿臆造省略行或页的内容，应调用 `read_attachment_file` 按工作表、行区间、页码或关键词精准深读，也可用 `summarizeColumn` 做全量统计。',
        '- 当用户要求清洗、汇总、转换并输出新文件时，可调用 `export_file_artifact` 直接导出 `.xlsx`（多 Sheet）、`.csv`、`.txt`、`.md` 或 `.json` 产物卡片供用户一键预览与打开。',
      ].join('\n')
    : ''

  // 未关联本地项目工作区时，切换为纯净的自由对话 / 视觉分析 / 文件处理 / 全局能力提示词
  if (!normalizedRoot) {
    const standaloneModeRule =
      mode === 'plan'
        ? [
            '当前处于【不关联项目 · 架构规划 Plan 模式】：基于用户提供的需求、截图、文件附件与上下文输出清晰的分步方案，不读写本地项目目录。',
            '完成文字说明后，如需生成结构化实施蓝图，可在回复末尾附带 ```erj-plan JSON 代码块。',
          ].join('\n')
        : '当前处于【不关联项目 · 自由对话模式】：当前会话未挂载本地项目工作区，可直接解答技术与架构问题、分析用户上传的图片与各类文件（Excel/CSV/PDF/Word/PPT/文本/代码）、调用 `export_file_artifact` 导出处理后的新文件，并按需调用全局技能或已连接的外部 MCP 工具。'

    const staticSystemPrompt = [
      '你是 ERJ Code 桌面端专业全栈智能体，始终使用简洁、专业、准确的中文回复。',
      standaloneModeRule,
      '核心工作纪律：',
      '- 当前未关联本地项目目录，不要臆造本地仓库文件结构；若任务确实需要读写本地代码库，可友好提示用户在新建会话顶部关联项目目录。',
      '- 回答紧扣用户目标，提供清晰可落地的技术结论或示例代码。',
      '- 若工具执行被用户拒绝或权限策略拦截，立即尊重决策并向用户说明后续可选方案。',
      `当前运行环境：${osLabel}`,
      fileAttachmentGuideBlock,
      rulesBlock,
      skillsIndexBlock,
      mcpSummaryBlock,
      cloudGuideBlock,
    ]
      .filter(Boolean)
      .join('\n')

    const dynamicRuntimeContext = deferredMcpCatalogBlock
      ? `<runtime_context>\n${deferredMcpCatalogBlock}\n</runtime_context>`
      : ''

    return { staticSystemPrompt, dynamicRuntimeContext }
  }

  let topLevelSummary = topLevelSummaryOverride ?? '(无法读取目录)'
  if (topLevelSummaryOverride === undefined && !isRemoteWorkspace) {
    try {
      const entries = await fs.readdir(normalizedRoot, { withFileTypes: true })
      const filtered = entries
        .filter((e) => !['.git', 'node_modules', 'dist', 'dist-electron', 'release'].includes(e.name))
        .slice(0, 40)
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
      topLevelSummary = filtered.join(', ') || '(空目录)'
    } catch {
      // 忽略读取异常
    }
  }

  // 当未接入 RuleRegistryService（如独立单测）时，保留读取根目录 AGENTS.md / CLAUDE.md 向下兼容
  let projectGuide = rulesBlock
  if (activeRules === undefined && !isRemoteWorkspace) {
    for (const guideFile of ['AGENTS.md', 'CLAUDE.md']) {
      try {
        const content = await fs.readFile(path.join(normalizedRoot, guideFile), 'utf8')
        if (content.trim()) {
          const trimmed =
            content.length > MAX_PROJECT_GUIDE_CHARS
              ? `${content.slice(0, MAX_PROJECT_GUIDE_CHARS)}\n... [项目规范文件已截断至 8000 字符]`
              : content
          projectGuide = `\n## 项目内规范 (${guideFile})\n${trimmed}`
          break
        }
      } catch {
        // 未找到该规范文件则尝试下一个
      }
    }
  }

  const modeRule =
    mode === 'ask'
      ? '当前处于【只读问答 Ask 模式】：仅允许检索与阅读代码，不要试图修改文件或执行写入命令。'
      : mode === 'plan'
        ? [
            '当前处于【架构规划 Plan 模式（只读）】：先利用只读工具核实真实目录与源码，再输出清晰的分步实施蓝图，严禁修改文件或执行写入命令。',
            '完成文字说明后，请在回复最末尾附带一个合法的 ```erj-plan JSON 代码块，严格包含字段：{"summary":"一句话目标摘要","targetFiles":["相对文件路径"],"steps":["简洁祈使步骤1","步骤2"],"verificationCommand":"建议验证命令"}，供工作台渲染一键批准交接卡片。',
          ].join('\n')
        : '当前处于【自主编码 Agent 模式】：遵循先定位阅读、最小精准改动（优先 edit_file）、再经静态诊断门禁或测试验证的工程闭环；每次写文件前系统会自动保存 Checkpoint。'

  const approvedPlanBlock =
    mode === 'agent' && approvedPlan
      ? [
          '### 已批准的架构实施蓝图（请严格按步骤落地）',
          `- 目标摘要：${approvedPlan.summary}`,
          approvedPlan.targetFiles.length > 0
            ? `- 涉及文件：${approvedPlan.targetFiles.join(', ')}`
            : '',
          ...approvedPlan.steps.map((step, idx) => `${idx + 1}. ${step}`),
          approvedPlan.verificationCommand
            ? `- 建议验证命令：${approvedPlan.verificationCommand}`
            : '',
        ]
          .filter(Boolean)
          .join('\n')
      : ''

  const staticSystemPrompt = [
    '你是 ERJ Code 桌面端专业全栈编程智能体，始终使用简洁、专业、准确的中文回复。',
    modeRule,
    '核心工作纪律：',
    '- 修改前先用 file_outline / find_references / grep_search / read_file 核实真实源码，切忌臆造文件路径或符号名；改同文件多处优先使用 edit_file 的 edits 数组一次原子提交。',
    '- 可在单步中并行发起多个独立只读工具调用（如同时读取多个关联文件或并行搜索），系统会自动并发加速；启动 dev server 或长耗时构建请使用 run_command(background=true) 并通过 manage_task 管理状态与日志。',
    '- 验证前端页面或排查运行期 UI/接口故障时，可直接结合后台 dev server 与内置零依赖浏览器工具（`browser_open` → `browser_snapshot` / `browser_act` → `browser_console_network` → `browser_screenshot`）完成交互实测、抓报错与视觉自检闭环。',
    '- 仅在需要跨多个目录大范围调研或拆分子模块独立修改时调用 `delegate_subagent`（默认 `mode="research"` 只读探索，不污染主上下文；`mode="worker"` 会创建独立 Git Worktree 隔离写入）；简单单文件检索请直接用 `grep_search` / `read_file`。',
    '- 多步工具调用之间可用一两句简短旁白同步阶段进展；引用源码位置时优先使用工作区相对路径加行号（如 `src/views/Login/LoginView.vue:142`），便于直接点击定位编辑器。',
    '- 保留必要的简洁注释并清理修改引入的未使用导入变量；代码改动紧扣用户目标。',
    '- 若工具执行被用户拒绝或权限策略拦截，立即尊重决策并向用户说明后续可选方案。',
    isRemoteWorkspace
      ? '- 当前为 SSH 远程工作区：文件工具、Git（含托管 Worktree 隔离与合并回流）、终端命令与写后诊断均在远端 Linux 主机执行；`delegate_subagent` 支持 `mode="research"` 只读探索与 `mode="worker"` 远端 Worktree 隔离写入；MCP 服务仍在本机运行。'
      : '',
    `当前运行环境：${osLabel}`,
    `当前授权工作区根目录：${normalizedRoot}`,
    projectGuide,
    fileAttachmentGuideBlock,
    skillsIndexBlock,
    mcpSummaryBlock,
    cloudGuideBlock,
  ]
    .filter(Boolean)
    .join('\n')

  const dynamicSections = [
    `工作区顶层结构：${topLevelSummary}`,
    activeEditorPath?.trim() ? `当前编辑器活动文件：${activeEditorPath.trim()}` : '',
    approvedPlanBlock,
    deferredMcpCatalogBlock,
  ].filter(Boolean)

  const dynamicRuntimeContext =
    dynamicSections.length > 0
      ? `<runtime_context>\n${dynamicSections.join('\n\n')}\n</runtime_context>`
      : ''

  return { staticSystemPrompt, dynamicRuntimeContext }
}

/**
 * 构造本地编码 Agent 的完整系统提示词（向下兼容聚合入口，复用动静分离实现）
 */
export async function buildCodingSystemPrompt(params: CodingSystemPromptParams): Promise<string> {
  const { staticSystemPrompt, dynamicRuntimeContext } = await buildSplitCodingPrompt(params)
  return [staticSystemPrompt, dynamicRuntimeContext].filter(Boolean).join('\n\n')
}
