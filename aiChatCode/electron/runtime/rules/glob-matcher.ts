/**
 * 零第三方依赖 POSIX Glob 匹配引擎
 * - 统一归一化 Windows 反斜杠与前导 ./
 * - 支持 *（单段通配）、**（跨目录通配）、?（单字符）与单层 {a,b,c} 花括号展开
 */

export function normalizePosixPath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
}

function escapeRegExpChar(ch: string): string {
  return ch.replace(/[.+^$|()[\]\\]/g, '\\$&')
}

/**
 * 将单条简单花括号模式（如 "**\/*.{ts,tsx,vue}"）展开为标准子模式数组
 */
function expandBraces(pattern: string): string[] {
  const openIdx = pattern.indexOf('{')
  if (openIdx === -1) return [pattern]
  const closeIdx = pattern.indexOf('}', openIdx + 1)
  if (closeIdx === -1) return [pattern]

  const prefix = pattern.slice(0, openIdx)
  const suffix = pattern.slice(closeIdx + 1)
  const options = pattern
    .slice(openIdx + 1, closeIdx)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

  if (options.length === 0) return [pattern]

  const expanded: string[] = []
  for (const opt of options.slice(0, 16)) {
    for (const sub of expandBraces(`${prefix}${opt}${suffix}`)) {
      expanded.push(sub)
      if (expanded.length >= 32) return expanded
    }
  }
  return expanded
}

function compileSingleGlob(rawPattern: string): RegExp {
  const pattern = normalizePosixPath(rawPattern)
  let regexStr = '^'
  let i = 0

  while (i < pattern.length) {
    const ch = pattern[i]
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        // "**/foo" 同时匹配根级 "foo" 与嵌套 "a/b/foo"
        if (pattern[i + 2] === '/') {
          regexStr += '(?:.*/)?'
          i += 3
          continue
        }
        regexStr += '.*'
        i += 2
        continue
      }
      regexStr += '[^/]*'
      i += 1
      continue
    }
    if (ch === '?') {
      regexStr += '[^/]'
      i += 1
      continue
    }
    regexStr += escapeRegExpChar(ch)
    i += 1
  }

  regexStr += '$'
  return new RegExp(regexStr, 'i')
}

/**
 * 判断相对路径是否命中单条 Glob 模式
 */
export function matchGlob(relativePath: string, rawPattern: string): boolean {
  const cleanPath = normalizePosixPath(relativePath)
  const cleanPattern = normalizePosixPath(rawPattern)
  if (!cleanPath || !cleanPattern) return false

  const variants = expandBraces(cleanPattern)
  for (const variant of variants) {
    if (compileSingleGlob(variant).test(cleanPath)) {
      return true
    }
  }
  return false
}

/**
 * 判断相对路径是否命中任意一条 Glob 模式（支持 ! 前缀排除规则）
 */
export function matchAnyGlob(relativePath: string, patterns: string[]): boolean {
  const cleanPath = normalizePosixPath(relativePath)
  if (!cleanPath || patterns.length === 0) return false

  const positives: string[] = []
  const negatives: string[] = []
  for (const raw of patterns) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('!')) {
      const inner = trimmed.slice(1).trim()
      if (inner) negatives.push(inner)
    } else {
      positives.push(trimmed)
    }
  }

  if (positives.length === 0) return false
  const hitPositive = positives.some((pat) => matchGlob(cleanPath, pat))
  if (!hitPositive) return false
  return !negatives.some((pat) => matchGlob(cleanPath, pat))
}
