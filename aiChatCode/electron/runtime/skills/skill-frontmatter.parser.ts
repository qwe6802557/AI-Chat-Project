import type { AgentExecutionMode } from '../../ipc/protocol'

export interface ParsedSkillFrontmatter {
  name: string
  description: string
  mode?: AgentExecutionMode
  tags?: string[]
  body: string
}

export type SkillFrontmatterResult =
  | { ok: true; data: ParsedSkillFrontmatter }
  | { ok: false; reason: string }

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/
const ALLOWED_MODES = new Set<AgentExecutionMode>(['agent', 'plan', 'ask'])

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

/**
 * 零依赖严格解析 SKILL.md 的 YAML Frontmatter 区块与正文
 * 缺少必填字段或语法破损时显式返回诊断原因，不做静默补全
 */
export function parseSkillMarkdown(rawContent: string): SkillFrontmatterResult {
  const normalized = rawContent.replace(/^\uFEFF/, '')
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/)
  if (!match) {
    return {
      ok: false,
      reason: '缺少合法的 YAML Frontmatter 头部（须以 --- 开头与闭合）',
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

    if (rest === '>' || rest === '>-' || rest === '|' || rest === '|-') {
      const folded = rest.startsWith('>')
      const blockLines: string[] = []
      i += 1
      while (i < lines.length) {
        const nextLine = lines[i] ?? ''
        if (!nextLine.trim()) {
          blockLines.push('')
          i += 1
          continue
        }
        if (/^\s+/.test(nextLine)) {
          blockLines.push(nextLine.trim())
          i += 1
          continue
        }
        break
      }
      fields[key] = (folded ? blockLines.join(' ') : blockLines.join('\n')).trim()
      continue
    }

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
      if (listItems.length > 0) {
        fields[key] = listItems
        i = j
        continue
      }
      fields[key] = ''
      i += 1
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

  const rawName = typeof fields.name === 'string' ? fields.name.trim() : ''
  if (!rawName) {
    return { ok: false, reason: 'Frontmatter 缺少必填字段 name' }
  }
  if (!SKILL_NAME_RE.test(rawName)) {
    return {
      ok: false,
      reason: `技能名称 "${rawName}" 不符合规范（仅允许小写字母、数字、-、_，且以字母或数字开头）`,
    }
  }

  const rawDesc =
    typeof fields.description === 'string' ? fields.description.trim() : ''
  if (!rawDesc) {
    return { ok: false, reason: 'Frontmatter 缺少必填字段 description' }
  }

  let mode: AgentExecutionMode | undefined
  if (typeof fields.mode === 'string' && fields.mode.trim()) {
    const candidate = fields.mode.trim().toLowerCase() as AgentExecutionMode
    if (!ALLOWED_MODES.has(candidate)) {
      return {
        ok: false,
        reason: `Frontmatter mode "${fields.mode}" 无效（仅支持 agent / plan / ask）`,
      }
    }
    mode = candidate
  }

  const tags = Array.isArray(fields.tags)
    ? fields.tags.map((t) => t.trim()).filter(Boolean)
    : undefined

  return {
    ok: true,
    data: {
      name: rawName,
      description: rawDesc,
      mode,
      tags: tags && tags.length > 0 ? tags : undefined,
      body,
    },
  }
}
