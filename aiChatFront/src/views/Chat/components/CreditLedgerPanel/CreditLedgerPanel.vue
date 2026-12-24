<template>
  <section :class="['credit-ledger-panel', { 'is-swiss-variant': variant === 'swiss' }]">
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
          <div class="summary-cell-wrap">
            <span class="summary-biz-icon" aria-hidden="true">
              <component :is="resolveLedgerBizIcon(record)" :size="15" :stroke-width="1.5" />
            </span>
            <div class="summary-cell">
              <span class="summary-title">{{ record.title }}</span>
              <span v-if="record.description" class="summary-desc mono-tag-subtle">{{ record.description }}</span>
            </div>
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
import { useCreditLedgerPanel, type CreditLedgerPanelProps } from './CreditLedgerPanel'

defineOptions({
  name: 'CreditLedgerPanel',
})

const props = withDefaults(defineProps<CreditLedgerPanelProps>(), {
  variant: 'default',
})

const emit = defineEmits<{
  'page-change': [page: number]
}>()

const {
  filterType,
  filteredItems,
  paginationConfig,
  columns,
  resolveLedgerBizIcon,
  getLedgerTypeMeta,
  formatLedgerTime,
  formatLedgerAmount,
  getAmountClass,
  handleTableChange,
} = useCreditLedgerPanel(props, emit)
</script>

<style scoped lang="scss" src="./CreditLedgerPanel.scss"></style>
