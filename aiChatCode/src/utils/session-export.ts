import type { LocalSessionDetail } from '../../electron/ipc/protocol'

/**
 * 净化会话导出默认文件名，去除 Windows / POSIX 非法路径字符
 */
export function buildSafeMarkdownFilename(title: string): string {
  const cleaned = title
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64)
  return `${cleaned || 'erj-code-session'}.md`
}

/**
 * 将完整会话记录序列化为结构化 Markdown 文档（供剪贴板复制与文件导出共用）
 */
export function formatSessionAsMarkdown(detail: LocalSessionDetail): string {
  const lines: string[] = []
  lines.push(`# ${detail.title || '未命名会话'}`)
  lines.push('')
  lines.push(`- **会话 ID**: \`${detail.id}\``)
  lines.push(`- **工作区**: ${detail.workspaceRoot ? `\`${detail.workspaceRoot}\`` : '自由对话（未关联项目）'}`)
  lines.push(`- **最后更新**: ${new Date(detail.updatedAt).toLocaleString('zh-CN', { hour12: false })}`)
  lines.push('')
  lines.push('---')
  lines.push('')

  for (const msg of detail.messages) {
    const timeLabel = new Date(msg.timestamp).toLocaleTimeString('zh-CN', { hour12: false })
    if (msg.role === 'user') {
      lines.push(`## 用户 · ${timeLabel}`)
      lines.push('')
      if (msg.images && msg.images.length > 0) {
        lines.push(`> 附带图片: ${msg.images.map((img) => img.name || img.attachmentFileName).join(', ')}`)
        lines.push('')
      }
      if (msg.files && msg.files.length > 0) {
        lines.push(
          `> 附带文件: ${msg.files.map((f) => `${f.name} (${f.summaryLabel})`).join(', ')}`,
        )
        lines.push('')
      }
      if (msg.content.trim()) {
        lines.push(msg.content.trim())
        lines.push('')
      }
      continue
    }

    lines.push(`## ERJ Code · ${timeLabel}`)
    lines.push('')

    const hasReasoningTimeline = Boolean(
      msg.segments?.some((seg) => seg.kind === 'reasoning'),
    )

    if (hasReasoningTimeline && msg.segments) {
      const stepMap = new Map((msg.toolSteps || []).map((step) => [step.id, step]))
      for (const seg of msg.segments) {
        if (seg.kind === 'reasoning' && seg.content.trim()) {
          lines.push('<details>')
          lines.push('<summary>思考过程</summary>')
          lines.push('')
          lines.push(seg.content.trim())
          lines.push('')
          lines.push('</details>')
          lines.push('')
        } else if (seg.kind === 'tools') {
          const steps = seg.stepIds
            .map((id) => stepMap.get(id))
            .filter((s): s is NonNullable<typeof s> => Boolean(s))
          if (steps.length > 0) {
            lines.push('### 执行轨迹')
            lines.push('')
            for (const step of steps) {
              const summaryPart = step.summary ? ` — \`${step.summary}\`` : ''
              const durationPart =
                step.durationMs !== undefined ? ` (${step.durationMs}ms)` : ''
              lines.push(
                `- **${step.title}**${summaryPart}${durationPart} [${step.status}]`,
              )
            }
            lines.push('')
          }
        } else if (seg.kind === 'text' && seg.content.trim()) {
          lines.push(seg.content.trim())
          lines.push('')
        }
      }
    } else {
      if (msg.reasoning?.trim()) {
        lines.push('<details>')
        lines.push('<summary>思考过程</summary>')
        lines.push('')
        lines.push(msg.reasoning.trim())
        lines.push('')
        lines.push('</details>')
        lines.push('')
      }

      if (msg.toolSteps && msg.toolSteps.length > 0) {
        lines.push('### 执行轨迹')
        lines.push('')
        for (const step of msg.toolSteps) {
          const summaryPart = step.summary ? ` — \`${step.summary}\`` : ''
          const durationPart = step.durationMs !== undefined ? ` (${step.durationMs}ms)` : ''
          lines.push(`- **${step.title}**${summaryPart}${durationPart} [${step.status}]`)
        }
        lines.push('')
      }

      if (msg.content.trim()) {
        lines.push(msg.content.trim())
        lines.push('')
      }
    }

    if (msg.artifacts && msg.artifacts.length > 0) {
      lines.push('### 生成的文件产物')
      lines.push('')
      for (const art of msg.artifacts) {
        const loc = art.relativePath ? ` · \`${art.relativePath}\`` : ''
        lines.push(`- **${art.name}** (${art.summaryLabel}${loc})`)
      }
      lines.push('')
    }

    if (msg.error?.trim()) {
      lines.push(`> 错误: ${msg.error.trim()}`)
      lines.push('')
    }
  }

  return `${lines.join('\n').trim()}\n`
}
