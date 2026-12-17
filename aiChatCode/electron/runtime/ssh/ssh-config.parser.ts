import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { isValidSshHostId } from '../../ipc/workspace-uri'
import { expandLocalHome } from './ssh-utils'

export interface ParsedSshConfigHost {
  alias: string
  hostName: string
  port: number
  user: string
  identityFile?: string
  proxyJump?: string
}

const MAX_INCLUDE_DEPTH = 3

function stripInlineComment(line: string): string {
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (ch === '"') {
      inQuotes = !inQuotes
    } else if (ch === '#' && !inQuotes) {
      return line.slice(0, i)
    }
  }
  return line
}

function unquoteValue(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function splitConfigTokens(raw: string): string[] {
  const tokens: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (ch === '"') {
      inQuotes = !inQuotes
      continue
    }
    if (!inQuotes && /\s/.test(ch)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }
  if (current) tokens.push(current)
  return tokens
}

function hasWildcard(pattern: string): boolean {
  return pattern.includes('*') || pattern.includes('?') || pattern.startsWith('!')
}

/**
 * 只读解析 OpenSSH 配置文件（支持 Host 别名与安全深度 Include，跳过通配符段）
 */
export async function parseSshConfigFile(
  configPath: string,
  options?: { baseDir?: string; depth?: number; visited?: Set<string> },
): Promise<ParsedSshConfigHost[]> {
  const depth = options?.depth ?? 0
  if (depth > MAX_INCLUDE_DEPTH) return []
  const visited = options?.visited ?? new Set<string>()

  const resolvedPath = path.resolve(expandLocalHome(configPath))
  if (visited.has(resolvedPath.toLowerCase())) return []
  visited.add(resolvedPath.toLowerCase())

  let raw: string
  try {
    raw = await fs.readFile(resolvedPath, 'utf8')
  } catch {
    return []
  }

  const baseDir = options?.baseDir ?? path.dirname(resolvedPath)
  const hostsByAlias = new Map<string, ParsedSshConfigHost>()
  const globalDefaults: Partial<ParsedSshConfigHost> = {}
  let currentTargets: ParsedSshConfigHost[] = []
  let inWildcardOnly = false
  let inMatchBlock = false

  const lines = raw.split(/\r?\n/)
  for (const rawLine of lines) {
    const cleaned = stripInlineComment(rawLine).trim()
    if (!cleaned) continue

    const eqIdx = cleaned.search(/[\s=]/)
    if (eqIdx <= 0) continue
    const keyword = cleaned.slice(0, eqIdx).toLowerCase()
    const rest = cleaned.slice(eqIdx + 1).replace(/^\s*=\s*/, '').trim()
    if (!rest) continue

    if (keyword === 'include' && !inMatchBlock) {
      const patterns = splitConfigTokens(rest)
      for (const pat of patterns) {
        const expanded = expandLocalHome(pat)
        const target = path.isAbsolute(expanded) ? expanded : path.resolve(baseDir, expanded)
        if (target.includes('*') || target.includes('?')) {
          const dir = path.dirname(target)
          const fileGlob = path.basename(target)
          const globRe = new RegExp(
            `^${fileGlob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`,
            'i',
          )
          const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
          for (const entry of entries) {
            if (!entry.isFile() || !globRe.test(entry.name)) continue
            const subHosts = await parseSshConfigFile(path.join(dir, entry.name), {
              baseDir,
              depth: depth + 1,
              visited,
            })
            for (const h of subHosts) {
              if (!hostsByAlias.has(h.alias)) hostsByAlias.set(h.alias, h)
            }
          }
        } else {
          const subHosts = await parseSshConfigFile(target, {
            baseDir,
            depth: depth + 1,
            visited,
          })
          for (const h of subHosts) {
            if (!hostsByAlias.has(h.alias)) hostsByAlias.set(h.alias, h)
          }
        }
      }
      continue
    }

    if (keyword === 'match') {
      inMatchBlock = true
      currentTargets = []
      inWildcardOnly = false
      continue
    }

    if (keyword === 'host') {
      inMatchBlock = false
      const patterns = splitConfigTokens(rest)
      currentTargets = []
      const hasStarAll = patterns.includes('*')
      for (const pat of patterns) {
        if (hasWildcard(pat) || !isValidSshHostId(pat)) continue
        let existing = hostsByAlias.get(pat)
        if (!existing) {
          existing = {
            alias: pat,
            hostName: pat,
            port: 22,
            user: '',
          }
          hostsByAlias.set(pat, existing)
        }
        currentTargets.push(existing)
      }
      inWildcardOnly = currentTargets.length === 0 && hasStarAll
      continue
    }

    if (inMatchBlock) continue

    const value = unquoteValue(rest)
    const applyField = (target: Partial<ParsedSshConfigHost>) => {
      if (keyword === 'hostname' && !target.hostName) {
        target.hostName = value
      } else if (keyword === 'hostname' && 'alias' in target && target.hostName === target.alias) {
        target.hostName = value
      } else if (keyword === 'user' && !target.user) {
        target.user = value
      } else if (keyword === 'port' && (!target.port || target.port === 22)) {
        const parsedPort = Number.parseInt(value, 10)
        if (Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) {
          target.port = parsedPort
        }
      } else if (keyword === 'identityfile' && !target.identityFile) {
        target.identityFile = value
      } else if (keyword === 'proxyjump' && !target.proxyJump && value.toLowerCase() !== 'none') {
        target.proxyJump = value
      }
    }

    if (inWildcardOnly) {
      applyField(globalDefaults)
    } else {
      for (const target of currentTargets) {
        applyField(target)
      }
    }
  }

  const fallbackUser = os.userInfo().username || 'root'
  for (const host of hostsByAlias.values()) {
    if (!host.user) host.user = globalDefaults.user || fallbackUser
    if (!host.identityFile && globalDefaults.identityFile) {
      host.identityFile = globalDefaults.identityFile
    }
    if (!host.proxyJump && globalDefaults.proxyJump) {
      host.proxyJump = globalDefaults.proxyJump
    }
  }

  return Array.from(hostsByAlias.values())
}
