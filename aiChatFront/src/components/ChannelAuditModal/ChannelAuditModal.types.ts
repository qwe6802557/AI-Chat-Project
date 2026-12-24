import type { ChannelInfo } from '@/api/channel'

/** ChannelAuditModal 组件入参 */
export interface ChannelAuditModalProps {
  open: boolean
  instance: ChannelInfo
}

/** 弹窗向父组件回调 */
export interface ChannelAuditModalCallbacks {
  onUpdateOpen: (val: boolean) => void
}

const CHANNEL_TYPE_LABELS: Record<string, string> = {
  weixin: '微信通道',
  qq: 'QQ 机器人',
  feishu: '飞书机器人',
  dingtalk: '钉钉机器人',
  wecom_bot: '企微机器人',
}

/** 格式化外部渠道类型展示名 */
export function formatChannelTypeName(type: string): string {
  return CHANNEL_TYPE_LABELS[type] || type
}

/** 截断展示过长的外部联系人 OpenID */
export function formatOpenId(id: string): string {
  if (!id) return ''
  if (id.length <= 12) return id
  return `${id.slice(0, 6)}...${id.slice(-4)}`
}

/** 格式化会话列表相对时间（当日 HH:mm，跨日 MM-DD HH:mm） */
export function formatRelativeTime(timeStr?: string): string {
  if (!timeStr) return ''
  const date = new Date(timeStr)
  if (Number.isNaN(date.getTime())) return timeStr
  const now = new Date()
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()

  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')

  if (isToday) {
    return `${hours}:${minutes}`
  }
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${month}-${day} ${hours}:${minutes}`
}

/** 格式化单条审计消息时分秒 */
export function formatMessageTime(timeStr?: string): string {
  if (!timeStr) return ''
  const date = new Date(timeStr)
  if (Number.isNaN(date.getTime())) return timeStr
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const seconds = String(date.getSeconds()).padStart(2, '0')
  return `${hours}:${minutes}:${seconds}`
}

/** 格式化 ReAct 工具调用 JSON 入参 */
export function formatJsonArgs(args: unknown): string {
  if (!args) return '{}'
  try {
    return typeof args === 'string' ? args : JSON.stringify(args, null, 2)
  } catch {
    return String(args)
  }
}

/** 安全提取错误文案 */
export function getAuditErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}
