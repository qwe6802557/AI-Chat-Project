import type { RuleSaveInput, RuleTriggerMode } from '../../ipc/protocol'

export interface ParsedRuleDocument {
  title: string
  description: string
  trigger: RuleTriggerMode
  globs: string[]
  enabledByDefault: boolean
  body: string
}

export type RuleParseResult =
  | { ok: true; data: ParsedRuleDocument }
  | { ok: false; reason: string }

const ALLOWED_TRIGGERS = new Set<RuleTriggerMode>(['always_on', 'glob', 'manual'])

function unquoteScalar(raw: string): string {
  const trimmed = raw.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function extractFallbackTitle(body: string, fallbackName: string): string {
  const headingMatch = body.match(/^\s*#\s+(.+)$/m)
  if (headingMatch?.[1]?.trim()) {
    return headingMatch[1].trim().slice(0, 80)
  }
  return fallbackName.replace(/\.md$/i, '')
}

function extractFallbackDescription(body: string): string {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('```') && !l.startsWith('---'))
  return (lines[0] || '自定义工程规范规则').replace(/^[-*>\s]+/, '').slice(0, 140)
}

/**
 * 解析作用域规则 Markdown 文件
 * - 含 YAML Frontmatter 时严格校验 trigger 与 globs 合法性，错误显式上报诊断
 * - 无 Frontmatter 的纯 Markdown 文件（如 AGENTS.md / CLAUDE.md）自动按 always_on 兼容纳管
 */
export function parseRuleMarkdown(
  rawContent: string,
  fallbackFileName: string,
): RuleParseResult {
  const normalized = rawContent.replace(/^\uFEFF/, '')
  const hasOpeningFence = /^---\r?\n/.test(normalized)

  if (!hasOpeningFence) {
    const body = normalized.trim()
    if (!body) {
      return { ok: false, reason: '规则正文为空，已忽略加载' }
    }
    return {
      ok: true,
      data: {
        title: extractFallbackTitle(body, fallbackFileName),
        description: extractFallbackDescription(body),
        trigger: 'always_on',
        globs: [],
        enabledByDefault: true,
        body,
      },
    }
  }

  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/)
  if (!match) {
    return {
      ok: false,
      reason: 'YAML Frontmatter 缺少闭合的 --- 分隔行',
    }
  }

  const frontmatterRaw = match[1] || ''
  const body = (match[2] || '').trim()
  const lines = frontmatterRaw.split(/\r?\n/)
  const fields: Record<string, string | string[]> = {}

  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (!line.trim() || /^\s*#/.test(line)) {
      i += 1
      continue
    }

    const kvMatch = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/)
    if (!kvMatch) {
      return {
        ok: false,
        reason: `Frontmatter 第 ${i + 1} 行语法无效: ${line.trim().slice(0, 60)}`,
      }
    }

    const key = kvMatch[1]
    const rest = (kvMatch[2] || '').trim()

    if (rest === '') {
      const listItems: string[] = []
      let j = i + 1
      while (j < lines.length) {
        const nextLine = lines[j] ?? ''
        const itemMatch = nextLine.match(/^\s+-\s+(.+)$/)
        if (itemMatch) {
          listItems.push(unquoteScalar(itemMatch[1]))
          j += 1
          continue
        }
        if (!nextLine.trim()) {
          j += 1
          continue
        }
        break
      }
      fields[key] = listItems.length > 0 ? listItems : ''
      i = listItems.length > 0 ? j : i + 1
      continue
    }

    if (rest.startsWith('[') && rest.endsWith(']')) {
      const inner = rest.slice(1, -1).trim()
      fields[key] = inner
        ? inner
            .split(',')
            .map((part) => unquoteScalar(part))
            .filter(Boolean)
        : []
      i += 1
      continue
    }

    fields[key] = unquoteScalar(rest)
    i += 1
  }

  // 解析 trigger（兼容 always_on / always / glob / manual）
  const rawTrigger =
    typeof fields.trigger === 'string' && fields.trigger.trim()
      ? fields.trigger.trim().toLowerCase()
      : fields.globs
        ? 'glob'
        : 'always_on'

  const normalizedTrigger = (
    rawTrigger === 'always' ? 'always_on' : rawTrigger
  ) as RuleTriggerMode
  if (!ALLOWED_TRIGGERS.has(normalizedTrigger)) {
    return {
      ok: false,
      reason: `Frontmatter trigger "${rawTrigger}" 无效（仅支持 always_on / glob / manual）`,
    }
  }

  let globs: string[] = []
  if (Array.isArray(fields.globs)) {
    globs = fields.globs.map((g) => g.trim()).filter(Boolean)
  } else if (typeof fields.globs === 'string' && fields.globs.trim()) {
    globs = fields.globs
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean)
  }

  if (normalizedTrigger === 'glob' && globs.length === 0) {
    return {
      ok: false,
      reason: 'trigger 为 glob 时必须配置至少一条 globs 路径匹配规则',
    }
  }

  let enabledByDefault = true
  if (typeof fields.enabled === 'string' && fields.enabled.trim()) {
    enabledByDefault = fields.enabled.trim().toLowerCase() !== 'false'
  }

  const title =
    (typeof fields.title === 'string' && fields.title.trim()) ||
    (typeof fields.name === 'string' && fields.name.trim()) ||
    extractFallbackTitle(body, fallbackFileName)

  const description =
    (typeof fields.description === 'string' && fields.description.trim()) ||
    extractFallbackDescription(body)

  if (!body) {
    return { ok: false, reason: '规则正文内容不能为空' }
  }

  return {
    ok: true,
    data: {
      title,
      description,
      trigger: normalizedTrigger,
      globs: normalizedTrigger === 'glob' ? globs : [],
      enabledByDefault,
      body,
    },
  }
}

function escapeYamlScalar(value: string): string {
  const clean = value.replace(/\r?\n/g, ' ').trim()
  if (/[:#[\]{},&*?|>!'"%@`]/.test(clean) || /^\s|\s$/.test(clean)) {
    return `"${clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  }
  return clean
}

/**
 * 将可视化编辑表单序列化为规范 YAML Frontmatter + Markdown 正文
 */
export function serializeRuleMarkdown(input: RuleSaveInput): string {
  const headerLines = [
    '---',
    `title: ${escapeYamlScalar(input.title)}`,
    `description: ${escapeYamlScalar(input.description || input.title)}`,
    `trigger: ${input.trigger}`,
  ]
  if (input.trigger === 'glob') {
    const cleanGlobs = (input.globs || []).map((g) => g.trim()).filter(Boolean)
    headerLines.push('globs:')
    for (const pattern of cleanGlobs) {
      headerLines.push(`  - ${escapeYamlScalar(pattern)}`)
    }
  }
  headerLines.push('---', '', input.body.trim(), '')
  return headerLines.join('\n')
}
