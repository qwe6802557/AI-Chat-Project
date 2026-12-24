import { computed, ref, type Component } from 'vue'
import { Image as ImageIcon, MessageSquare, Mic, Sparkles, Video } from 'lucide-vue-next'
import type { TablePaginationConfig } from 'ant-design-vue'
import type { RecentCreditLedgerItem } from '@/types/user'

/** 积分流水筛选类型 */
export type LedgerFilterType = 'all' | 'expense' | 'income'

/** 积分流水表格面板 Props */
export interface CreditLedgerPanelProps {
  items: RecentCreditLedgerItem[]
  loading: boolean
  total: number
  page: number
  pageSize: number
  variant?: 'default' | 'swiss'
}

/** 积分流水表格面板事件发射器 */
export interface CreditLedgerPanelEmit {
  (e: 'page-change', page: number): void
}

const LEDGER_COLUMNS = [
  {
    title: '时间',
    key: 'createdAt',
    dataIndex: 'createdAt',
    width: 156,
  },
  {
    title: '类型',
    key: 'type',
    dataIndex: 'type',
    width: 96,
  },
  {
    title: '变更摘要',
    key: 'title',
    dataIndex: 'title',
  },
  {
    title: '变动积分',
    key: 'amount',
    dataIndex: 'amount',
    align: 'right' as const,
    width: 112,
  },
  {
    title: '变动后余额',
    key: 'balanceAfter',
    dataIndex: 'balanceAfter',
    align: 'right' as const,
    width: 132,
  },
]

const LEDGER_TYPE_META: Record<
  string,
  { label: string; tone: 'mint' | 'accent' | 'amber' | 'slate' }
> = {
  grant: { label: '系统赠送', tone: 'mint' },
  capture: { label: '消费结算', tone: 'accent' },
  reserve: { label: '请求预占', tone: 'amber' },
  release: { label: '预占释放', tone: 'slate' },
  refund: { label: '退款返还', tone: 'mint' },
  adjust: { label: '余额调整', tone: 'slate' },
}

/** 根据流水摘要推导对应模态图标 */
export function resolveLedgerBizIcon(record: RecentCreditLedgerItem): Component {
  const combined = `${record.title || ''} ${record.description || ''}`.toLowerCase()
  if (combined.includes('图') || combined.includes('image') || combined.includes('画')) {
    return ImageIcon
  }
  if (combined.includes('视频') || combined.includes('video')) {
    return Video
  }
  if (
    combined.includes('语音') ||
    combined.includes('tts') ||
    combined.includes('stt') ||
    combined.includes('voice')
  ) {
    return Mic
  }
  if (record.type === 'grant' || record.type === 'refund' || record.amount > 0) {
    return Sparkles
  }
  return MessageSquare
}

export function getLedgerTypeMeta(type: string) {
  return LEDGER_TYPE_META[type] || { label: type || '其他', tone: 'slate' as const }
}

export function formatLedgerTime(value: string): string {
  if (!value) return '未知时间'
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

export function formatLedgerAmount(amount: number): string {
  if (amount > 0) return `+${amount.toLocaleString()}`
  if (amount < 0) return amount.toLocaleString()
  return '0'
}

export function getLedgerAmountClass(amount: number): string {
  if (amount > 0) return 'positive'
  if (amount < 0) return 'negative'
  return 'neutral'
}

/** 积分流水筛选、分页与格式化逻辑 */
export function useCreditLedgerPanel(
  props: CreditLedgerPanelProps,
  emit: CreditLedgerPanelEmit,
) {
  const filterType = ref<LedgerFilterType>('all')

  const filteredItems = computed(() => {
    if (filterType.value === 'expense') {
      return props.items.filter(
        (item) => item.amount < 0 || item.type === 'capture' || item.type === 'reserve',
      )
    }
    if (filterType.value === 'income') {
      return props.items.filter(
        (item) =>
          item.amount > 0 ||
          item.type === 'grant' ||
          item.type === 'refund' ||
          item.type === 'release',
      )
    }
    return props.items
  })

  const paginationConfig = computed<TablePaginationConfig>(() => ({
    current: props.page,
    pageSize: props.pageSize,
    total: props.total,
    size: 'small',
    showSizeChanger: false,
    hideOnSinglePage: props.total <= props.pageSize,
    showTotal: (t: number) => `共 ${t} 条流水`,
  }))

  const handleTableChange = (pagination: TablePaginationConfig) => {
    if (pagination.current && pagination.current !== props.page) {
      emit('page-change', pagination.current)
    }
  }

  return {
    filterType,
    filteredItems,
    paginationConfig,
    columns: LEDGER_COLUMNS,
    resolveLedgerBizIcon,
    getLedgerTypeMeta,
    formatLedgerTime,
    formatLedgerAmount,
    getAmountClass: getLedgerAmountClass,
    handleTableChange,
  }
}
