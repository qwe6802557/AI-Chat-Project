/**
 * 工具输出与运行日志高置信度 Secret 自动脱敏引擎（零外部依赖）
 * - 在流式命令输出、步骤预览、溢写落盘、送入 LLM 上下文及内置浏览器日志 5 处出口统一打码
 * - 保留语义前缀（如 Bearer / postgres://user:...）以便排障，同时过滤常见占位符降低误报
 */

export interface SecretRedactionResult {
  text: string
  redactedCount: number
  categories: string[]
}

const PLACEHOLDER_RE =
  /^(?:\[REDACTED:|your(?:[_-](?:api|secret|key|token|pass)|\b)|my[_-](?:api|secret|key|token|pass)|sample[_-]?|dummy|example|placeholder|changeme|replace[_-]?me|redacted|xxx+|0000+|12345678|null$|undefined$|true$|false$)/i

function isLikelyPlaceholder(value: string): boolean {
  const clean = value.trim()
  if (!clean) return true
  if (PLACEHOLDER_RE.test(clean)) return true
  if (clean.includes('${') || clean.includes('{{') || (clean.startsWith('<') && clean.endsWith('>'))) {
    return true
  }
  // 同一字符反复填充（如 aaaaaaaaaaaa）视为非真实密钥
  if (/^(.)\1{7,}$/.test(clean)) return true
  return false
}

interface WholeMatchRule {
  category: string
  regex: RegExp
  replacement: string
}

const WHOLE_MATCH_RULES: WholeMatchRule[] = [
  {
    category: 'PRIVATE_KEY',
    regex:
      /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----[\s\S]+?-----END [A-Z ]*PRIVATE KEY-----/g,
    replacement: '[REDACTED:PRIVATE_KEY]',
  },
  {
    category: 'ANTHROPIC_KEY',
    regex: /\bsk-ant-api\d{2}-[A-Za-z0-9_-]{20,}\b/g,
    replacement: '[REDACTED:ANTHROPIC_KEY]',
  },
  {
    category: 'API_KEY',
    regex: /\bsk-(?:proj-|svcacct-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
    replacement: '[REDACTED:API_KEY]',
  },
  {
    category: 'GITHUB_TOKEN',
    regex: /\b(?:gh[pousr]_[A-Za-z0-9_]{24,}|github_pat_[A-Za-z0-9_]{30,})\b/g,
    replacement: '[REDACTED:GITHUB_TOKEN]',
  },
  {
    category: 'GITLAB_TOKEN',
    regex: /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
    replacement: '[REDACTED:GITLAB_TOKEN]',
  },
  {
    category: 'SLACK_TOKEN',
    regex: /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/g,
    replacement: '[REDACTED:SLACK_TOKEN]',
  },
  {
    category: 'NPM_TOKEN',
    regex: /\bnpm_[A-Za-z0-9]{24,}\b/g,
    replacement: '[REDACTED:NPM_TOKEN]',
  },
  {
    category: 'AWS_ACCESS_KEY',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replacement: '[REDACTED:AWS_ACCESS_KEY]',
  },
  {
    category: 'GOOGLE_API_KEY',
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    replacement: '[REDACTED:GOOGLE_API_KEY]',
  },
  {
    category: 'JWT',
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}\b/g,
    replacement: '[REDACTED:JWT]',
  },
]

const BEARER_TOKEN_RE = /(\bBearer\s+)([A-Za-z0-9\-._~+/]{20,}=*)/gi
const DB_URI_PASSWORD_RE =
  /((?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^:\s/@"']{1,64}:)([^@\s/"']{4,})(@)/gi
const ENV_SECRET_ASSIGN_RE =
  /(\b[A-Z0-9_]*(?:API_KEY|SECRET_KEY|ACCESS_TOKEN|PRIVATE_KEY|JWT_SECRET|DB_PASSWORD|DATABASE_PASSWORD|REDIS_PASSWORD|AUTH_TOKEN|CLIENT_SECRET)\b\s*[:=]\s*["']?)([^\s"'`,;]{8,})(["']?)/g

/**
 * 扫描并自动脱敏文本中的高置信度密钥、令牌、私钥块与连接串密码
 */
export function redactSecrets(
  input: string,
  options?: { enabled?: boolean },
): SecretRedactionResult {
  if (!input || options?.enabled === false) {
    return { text: input, redactedCount: 0, categories: [] }
  }

  let text = input
  let redactedCount = 0
  const hitCategories = new Set<string>()

  const markHit = (category: string) => {
    redactedCount += 1
    hitCategories.add(category)
  }

  // 1. 优先替换 Bearer 头部与多行私钥/固定前缀密钥
  text = text.replace(BEARER_TOKEN_RE, (full, prefix: string, secret: string) => {
    if (isLikelyPlaceholder(secret)) return full
    markHit('BEARER_TOKEN')
    return `${prefix}[REDACTED:BEARER_TOKEN]`
  })

  for (const rule of WHOLE_MATCH_RULES) {
    text = text.replace(rule.regex, (matched) => {
      if (rule.category !== 'PRIVATE_KEY' && isLikelyPlaceholder(matched)) {
        return matched
      }
      markHit(rule.category)
      return rule.replacement
    })
  }

  // 2. 数据库与消息队列连接串内联密码
  text = text.replace(
    DB_URI_PASSWORD_RE,
    (full, prefix: string, password: string, suffix: string) => {
      if (isLikelyPlaceholder(password)) return full
      markHit('DB_PASSWORD')
      return `${prefix}[REDACTED:DB_PASSWORD]${suffix}`
    },
  )

  // 3. 环境变量键值打印脱敏（如 env / Get-ChildItem Env: 误输出）
  text = text.replace(
    ENV_SECRET_ASSIGN_RE,
    (full, prefix: string, value: string, quoteSuffix: string) => {
      if (isLikelyPlaceholder(value) || value.startsWith('process.env')) {
        return full
      }
      markHit('ENV_SECRET')
      return `${prefix}[REDACTED:ENV_SECRET]${quoteSuffix}`
    },
  )

  return {
    text,
    redactedCount,
    categories: Array.from(hitCategories),
  }
}
