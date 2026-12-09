<template>
  <section class="credit-ledger-panel">
    <div class="ledger-toolbar">
      <div class="filter-group">
        <a-radio-group v-model:value="filterType" button-style="solid" size="small">
          <a-radio-button value="all">全部记录</a-radio-button>
          <a-radio-button value="expense">扣费支出</a-radio-button>
          <a-radio-button value="income">赠送与返还</a-radio-button>
        </a-radio-group>
      </div>

      <div class="action-group">
        <span class="total-badge">共 {{ total }} 条流水</span>
      </div>
    </div>

    <a-table
      :data-source="filteredItems"
      :columns="columns"
      :loading="loading"
      row-key="id"
      size="small"
      :pagination="paginationConfig"
      :locale="{ emptyText: filterType === 'all' ? '暂无积分流水' : '当前页暂无匹配流水' }"
      @change="handleTableChange"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'createdAt'">
          <span class="mono-text time-text">{{ formatLedgerTime(record.createdAt) }}</span>
        </template>

        <template v-else-if="column.key === 'type'">
          <span :class="['ledger-type-pill', `tone-${getLedgerTypeMeta(record.type).tone}`]">
            {{ getLedgerTypeMeta(record.type).label }}
          </span>
        </template>

        <template v-else-if="column.key === 'title'">
          <div class="summary-cell">
            <span class="summary-title">{{ record.title }}</span>
            <span v-if="record.description" class="summary-desc">{{ record.description }}</span>
          </div>
        </template>

        <template v-else-if="column.key === 'amount'">
          <span :class="['mono-text', 'amount-text', getAmountClass(record.amount)]">
            {{ formatLedgerAmount(record.amount) }}
          </span>
        </template>

        <template v-else-if="column.key === 'balanceAfter'">
          <span class="mono-text balance-text">
            {{ record.balanceAfter.toLocaleString() }}
          </span>
        </template>
      </template>
    </a-table>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import type { TablePaginationConfig } from 'ant-design-vue'
import type { RecentCreditLedgerItem } from '@/types/user'

defineOptions({
  name: 'CreditLedgerPanel',
})

const props = defineProps<{
  items: RecentCreditLedgerItem[]
  loading: boolean
  total: number
  page: number
  pageSize: number
}>()

const emit = defineEmits<{
  'page-change': [page: number]
}>()

type LedgerFilterType = 'all' | 'expense' | 'income'
const filterType = ref<LedgerFilterType>('all')

const filteredItems = computed(() => {
  if (filterType.value === 'expense') {
    return props.items.filter((item) => item.amount < 0 || item.type === 'capture' || item.type === 'reserve')
  }
  if (filterType.value === 'income') {
    return props.items.filter((item) => item.amount > 0 || item.type === 'grant' || item.type === 'refund' || item.type === 'release')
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

const columns = [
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

const LEDGER_TYPE_META: Record<string, { label: string; tone: 'mint' | 'accent' | 'amber' | 'slate' }> = {
  grant: { label: '系统赠送', tone: 'mint' },
  capture: { label: '消费结算', tone: 'accent' },
  reserve: { label: '请求预占', tone: 'amber' },
  release: { label: '预占释放', tone: 'slate' },
  refund: { label: '退款返还', tone: 'mint' },
  adjust: { label: '余额调整', tone: 'slate' },
}

const getLedgerTypeMeta = (type: string) => {
  return LEDGER_TYPE_META[type] || { label: type || '其他', tone: 'slate' as const }
}

const formatLedgerTime = (value: string): string => {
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

const formatLedgerAmount = (amount: number): string => {
  if (amount > 0) return `+${amount.toLocaleString()}`
  if (amount < 0) return amount.toLocaleString()
  return '0'
}

const getAmountClass = (amount: number): string => {
  if (amount > 0) return 'positive'
  if (amount < 0) return 'negative'
  return 'neutral'
}

const handleTableChange = (pagination: TablePaginationConfig) => {
  if (pagination.current && pagination.current !== props.page) {
    emit('page-change', pagination.current)
  }
}
</script>

<style scoped lang="scss">
.credit-ledger-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-family: var(--erj-font-body);
}

.ledger-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.filter-group {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.action-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

.total-badge {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.mono-text {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.time-text {
  font-size: 12px;
  color: var(--erj-ink-secondary);
}

.ledger-type-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: var(--erj-radius-full);
  font-size: 11px;
  font-weight: 500;
  border: 1px solid var(--erj-border);

  &.tone-mint {
    background: var(--erj-mint-soft);
    color: var(--erj-mint-ink);
    border-color: #a7f3d0;
  }

  &.tone-accent {
    background: var(--erj-accent-soft);
    color: var(--erj-accent-hover);
    border-color: var(--erj-accent-border);
  }

  &.tone-amber {
    background: var(--erj-amber-soft);
    color: #92400e;
    border-color: #fde68a;
  }

  &.tone-slate {
    background: var(--erj-surface-subtle);
    color: var(--erj-ink-secondary);
    border-color: var(--erj-border);
  }
}

.summary-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.summary-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.summary-desc {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.amount-text {
  font-size: 13px;
  font-weight: 600;

  &.positive {
    color: var(--erj-mint);
  }

  &.negative {
    color: var(--erj-ink-primary);
  }

  &.neutral {
    color: var(--erj-ink-muted);
  }
}

.balance-text {
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
}

.credit-ledger-panel {
  :deep(.ant-table-thead > tr > th) {
    background: var(--erj-surface-code);
    color: var(--erj-ink-secondary);
    font-size: 12px;
    font-weight: 600;
    border-bottom: 1px solid var(--erj-border);
  }

  :deep(.ant-table-tbody > tr > td) {
    border-bottom: 1px solid #f1f5f9;
  }

  :deep(.ant-table-pagination.ant-pagination) {
    margin: 12px 0 0;
    align-items: center;
  }

  :deep(.ant-pagination-jump-next .ant-pagination-item-link),
  :deep(.ant-pagination-jump-prev .ant-pagination-item-link) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
  }

  :deep(.ant-pagination-jump-next .ant-pagination-item-container),
  :deep(.ant-pagination-jump-prev .ant-pagination-item-container) {
    position: relative;
    width: 24px;
    height: 24px;
  }

  :deep(.ant-pagination-jump-next .ant-pagination-item-ellipsis),
  :deep(.ant-pagination-jump-prev .ant-pagination-item-ellipsis) {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
  }
}
</style>
