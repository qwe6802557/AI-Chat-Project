import type { SharedApiKeySummary } from '@erj/shared'

/** ApiKeyManagerPanel 组件输入属性 */
export interface ApiKeyManagerPanelProps {
  visible?: boolean
}

/** 密钥有效期快捷预设枚举 */
export type ExpiryPreset = 'never' | '30d' | '90d' | '365d'

/** 多语言 SDK 示例 Tab 枚举 */
export type SnippetTabKey = 'curl' | 'python' | 'node' | 'cursor'

/** 新建 / 编辑 API 密钥表单状态 */
export interface ApiKeyFormState {
  name: string
  expiryPreset: ExpiryPreset
  rpmLimit: number
  creditLimitStr: string
  allowedModels: string[]
}

export const EXPIRY_PRESETS: Array<{ key: ExpiryPreset; label: string }> = [
  { key: 'never', label: '长期有效' },
  { key: '30d', label: '30 天' },
  { key: '90d', label: '90 天' },
  { key: '365d', label: '1 年' },
]

export const SNIPPET_TABS: Array<{ key: SnippetTabKey; label: string }> = [
  { key: 'curl', label: 'cURL' },
  { key: 'python', label: 'Python SDK' },
  { key: 'node', label: 'Node / TS' },
  { key: 'cursor', label: 'Cursor / ERJ BYOK' },
]

/** 根据所选预设生成对应语言/工具的 OpenAI 兼容接入代码 */
export function buildSnippetCode(
  tab: SnippetTabKey,
  base: string,
  apiKey: string,
): string {
  if (tab === 'python') {
    return `from openai import OpenAI\n\nclient = OpenAI(\n    base_url="${base}",\n    api_key="${apiKey}",\n)\n\nresp = client.chat.completions.create(\n    model="glm-4-flash",\n    messages=[{"role": "user", "content": "你好，请介绍一下你自己"}],\n)\nprint(resp.choices[0].message.content)`
  }
  if (tab === 'node') {
    return `import OpenAI from 'openai';\n\nconst client = new OpenAI({\n  baseURL: '${base}',\n  apiKey: '${apiKey}',\n});\n\nconst res = await client.chat.completions.create({\n  model: 'glm-4-flash',\n  messages: [{ role: 'user', content: '你好' }],\n});\nconsole.log(res.choices[0]?.message?.content);`
  }
  if (tab === 'cursor') {
    return `Base URL: ${base}\nAPI Key:  ${apiKey}\n推荐模型: z-ai/glm-5.4 或 deepseek-reasoner\n额度查询: GET ${base}/usage (Authorization: Bearer ${apiKey})`
  }
  return `curl ${base}/chat/completions \\\n  -H "Authorization: Bearer ${apiKey}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"glm-4-flash","messages":[{"role":"user","content":"你好"}]}'`
}

/** 将有效期预设换算为 ISO 过期时间字符串 */
export function resolveExpiresIso(preset: ExpiryPreset): string | null {
  if (preset === 'never') return null
  const days = preset === '30d' ? 30 : preset === '90d' ? 90 : 365
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
}

export function isApiKeyExpired(item: SharedApiKeySummary): boolean {
  return Boolean(item.expiresAt && new Date(item.expiresAt).getTime() <= Date.now())
}

export function resolveStatusClass(item: SharedApiKeySummary): string {
  if (item.revokedAt) return 'is-revoked'
  if (isApiKeyExpired(item) || !item.isActive) return 'is-paused'
  if (item.creditLimit !== null && item.creditsUsed >= item.creditLimit) return 'is-paused'
  return 'is-live'
}

export function resolveStatusLabel(item: SharedApiKeySummary): string {
  if (item.revokedAt) return '已吊销'
  if (isApiKeyExpired(item)) return '已过期'
  if (!item.isActive) return '已停用'
  if (item.creditLimit !== null && item.creditsUsed >= item.creditLimit) return '额度已满'
  return '启用中'
}

export function formatApiKeyDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('zh-CN')
  } catch {
    return iso
  }
}

export function formatApiKeyDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}
