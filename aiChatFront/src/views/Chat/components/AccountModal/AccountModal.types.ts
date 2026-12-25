import { ROLE_DISPLAY_MAP } from '@/types/user'

/** 个人账户中心 Tab 键枚举 */
export type AccountTabKey =
  | 'overview'
  | 'ledger'
  | 'api-keys'
  | 'cloud-notes'
  | 'profile'

/** AccountModal 组件输入属性 */
export interface AccountModalProps {
  open?: boolean
  inline?: boolean
  layoutMode?: 'modal' | 'page'
  initialTab?: AccountTabKey
}

/** 弹窗分段导航选项 */
export const ACCOUNT_TAB_OPTIONS = [
  { label: '用量与概览', value: 'overview' },
  { label: '积分流水', value: 'ledger' },
  { label: 'API 密钥', value: 'api-keys' },
  { label: '云笔记联动', value: 'cloud-notes' },
  { label: '账号资料与安全', value: 'profile' },
]

/** 格式化累计 Token 数 */
export const formatToken = (value: number): string => {
  if (value >= 10000) {
    return `${(value / 1000).toFixed(1)}k`
  }
  return value.toLocaleString()
}

/** 格式化积分流水时间 */
export const formatLedgerTime = (value: string): string => {
  if (!value) {
    return '未知时间'
  }
  try {
    return new Date(value).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return value
  }
}

/** 格式化积分流水增减数值 */
export const formatLedgerAmount = (amount: number): string => {
  if (amount > 0) return `+${amount.toLocaleString()}`
  if (amount < 0) return amount.toLocaleString()
  return '0'
}

/** 解析积分流水金额颜色语义 */
export const getLedgerAmountClass = (amount: number): string => {
  if (amount > 0) return 'positive'
  if (amount < 0) return 'negative'
  return 'neutral'
}

/** 映射账户角色展示名称 */
export const getRoleDisplayName = (role: string): string => {
  return ROLE_DISPLAY_MAP[role] || '普通用户'
}
