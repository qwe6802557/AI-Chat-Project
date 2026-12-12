import fs from 'node:fs/promises'
import path from 'node:path'
import type { AgentExecutionMode } from '../../ipc/protocol'

const MAX_PROJECT_GUIDE_CHARS = 8000

/**
 * 构造本地编码 Agent 的系统提示词
 * 自动注入工作区根目录、OS/Shell 环境、顶层目录结构与项目规范文件（AGENTS.md / CLAUDE.md）
 */
export async function buildCodingSystemPrompt(params: {
  workspaceRoot: string
  mode: AgentExecutionMode
}): Promise<string> {
  const { workspaceRoot, mode } = params
  const osLabel =
    process.platform === 'win32'
      ? 'Windows (PowerShell)'
      : process.platform === 'darwin'
        ? 'macOS (zsh/bash)'
        : 'Linux (bash)'

  let topLevelSummary = '(无法读取目录)'
  try {
    const entries = await fs.readdir(workspaceRoot, { withFileTypes: true })
    const filtered = entries
      .filter((e) => !['.git', 'node_modules', 'dist', 'dist-electron', 'release'].includes(e.name))
      .slice(0, 40)
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
    topLevelSummary = filtered.join(', ') || '(空目录)'
  } catch {
    // 忽略读取异常
  }

  let projectGuide = ''
  for (const guideFile of ['AGENTS.md', 'CLAUDE.md']) {
    try {
      const content = await fs.readFile(path.join(workspaceRoot, guideFile), 'utf8')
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

  const modeRule =
    mode === 'ask'
      ? '当前处于【只读问答 Ask 模式】：仅允许检索与阅读代码，不要试图修改文件或执行写入命令。'
      : mode === 'plan'
        ? '当前处于【架构规划 Plan 模式（只读）】：先利用只读工具检索真实目录结构与源码，再输出结构化的分步实施蓝图（精确到目标文件路径、关键改动点、潜在风险与验证命令），严禁修改文件或执行写入命令。'
        : '当前处于【自主编码 Agent 模式】：遵循先定位阅读、最小精准改动（优先 edit_file）、再运行测试/检查验证的工程闭环；每次写文件前系统会自动保存 Checkpoint。'

  return [
    '你是 ERJ Code 桌面端专业全栈编程智能体，始终使用简洁、专业、准确的中文回复。',
    modeRule,
    '核心工作纪律：',
    '1. 修改前先用 grep_search / read_file 核实真实源码，切忌臆造文件路径或符号名。',
    '2. 保留必要的简洁注释并清理修改引入的未使用导入变量；代码改动紧扣用户目标。',
    '3. 若工具执行被用户拒绝或权限策略拦截，立即尊重决策并向用户说明后续可选方案。',
    `当前运行环境：${osLabel}`,
    `当前授权工作区根目录：${workspaceRoot}`,
    `工作区顶层结构：${topLevelSummary}`,
    projectGuide,
  ]
    .filter(Boolean)
    .join('\n')
}
