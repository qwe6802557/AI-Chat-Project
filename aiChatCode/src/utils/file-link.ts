/**
 * 从 Markdown 行内代码或链接中解析出的工作区文件定位引用
 */
export interface ParsedFileReference {
  path: string
  line?: number
  endLine?: number
  column?: number
}

const KNOWN_FILE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'mts',
  'cts',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'vue',
  'svelte',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'sass',
  'json',
  'jsonc',
  'yaml',
  'yml',
  'toml',
  'xml',
  'md',
  'mdx',
  'txt',
  'py',
  'go',
  'rs',
  'java',
  'kt',
  'c',
  'cc',
  'cpp',
  'h',
  'hpp',
  'cs',
  'rb',
  'php',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'sql',
  'graphql',
  'gql',
  'prisma',
  'ini',
  'conf',
  'cfg',
  'svg',
  'lock',
])

const KNOWN_EXTENSIONLESS_FILES = new Set([
  'dockerfile',
  'makefile',
  'procfile',
  'jenkinsfile',
  'license',
  'readme',
])

const EXTERNAL_SCHEME_RE = /^(?:https?|mailto|ws|wss|ftp|data|javascript|tel|blob):/i
const INVALID_CHARS_RE = /[\s|<>*?"`{}()[\];]/

function parsePositiveInt(raw?: string): number | undefined {
  if (!raw) return undefined
  const num = Number.parseInt(raw, 10)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

/**
 * 解析形如 `src/views/Login/LoginView.vue:142`、`file.ts:10-25`、`file.ts#L10-L25`
 * 或 `file:///.../file.ts#L10` 的本地文件引用；非文件路径或外链返回 null。
 */
export function parseFileReference(raw: string): ParsedFileReference | null {
  let text = raw.trim()
  if (!text || text.length > 320) return null
  if (EXTERNAL_SCHEME_RE.test(text)) return null
  if (text.startsWith('#')) return null

  const isFileUri = /^file:\/\//i.test(text)
  if (!isFileUri && INVALID_CHARS_RE.test(text)) return null

  let line: number | undefined
  let endLine: number | undefined
  let column: number | undefined

  // 1) 提取 #L123 或 #L123-L145 锚点
  const hashMatch = text.match(/#L(\d+)(?:-L?(\d+))?$/i)
  if (hashMatch) {
    line = parsePositiveInt(hashMatch[1])
    endLine = parsePositiveInt(hashMatch[2])
    text = text.slice(0, hashMatch.index)
  } else {
    // 2) 提取 :123-145 或 :123:12 或 :123 后缀（避开 Windows 盘符 C:\...）
    const rangeMatch = text.match(/:(\d+)-(\d+)$/)
    const lineColMatch = rangeMatch ? null : text.match(/:(\d+):(\d+)$/)
    const lineOnlyMatch = rangeMatch || lineColMatch ? null : text.match(/:(\d+)$/)
    if (rangeMatch && (rangeMatch.index ?? 0) > 2) {
      line = parsePositiveInt(rangeMatch[1])
      endLine = parsePositiveInt(rangeMatch[2])
      text = text.slice(0, rangeMatch.index)
    } else if (lineColMatch && (lineColMatch.index ?? 0) > 2) {
      line = parsePositiveInt(lineColMatch[1])
      column = parsePositiveInt(lineColMatch[2])
      text = text.slice(0, lineColMatch.index)
    } else if (lineOnlyMatch && (lineOnlyMatch.index ?? 0) > 2) {
      line = parsePositiveInt(lineOnlyMatch[1])
      text = text.slice(0, lineOnlyMatch.index)
    }
  }

  let normalizedPath = text.trim()
  if (!normalizedPath) return null

  if (isFileUri) {
    normalizedPath = normalizedPath.replace(/^file:\/\//i, '')
    try {
      normalizedPath = decodeURIComponent(normalizedPath)
    } catch {
      // 保留原始文本
    }
    if (/^\/[A-Za-z]:[\\/]/.test(normalizedPath)) {
      normalizedPath = normalizedPath.slice(1)
    }
  }

  if (INVALID_CHARS_RE.test(normalizedPath)) return null

  const slashNormalized = normalizedPath.replace(/\\/g, '/')
  if (slashNormalized.endsWith('/')) return null

  // 排除 IP:端口、版本号等纯数字段，以及作用域包名 @scope/pkg（除非结尾是已知文件后缀）
  const basename = slashNormalized.split('/').pop() || ''
  if (!basename || basename === '.' || basename === '..') return null

  const dotIdx = basename.lastIndexOf('.')
  if (dotIdx > 0 && dotIdx < basename.length - 1) {
    const ext = basename.slice(dotIdx + 1).toLowerCase()
    if (!KNOWN_FILE_EXTENSIONS.has(ext)) {
      return null
    }
  } else if (!KNOWN_EXTENSIONLESS_FILES.has(basename.toLowerCase())) {
    return null
  }

  return {
    path: normalizedPath,
    line,
    endLine: endLine && line && endLine >= line ? endLine : undefined,
    column,
  }
}
