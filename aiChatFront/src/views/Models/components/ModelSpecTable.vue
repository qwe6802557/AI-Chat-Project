<template>
  <section class="spec-table-wrap">
    <div v-if="orderMode" class="order-banner">
      <div class="order-banner-text">
        <strong>对话选择器展示顺序预览</strong>
        <span>点击“置顶 / 上移 / 下移”可实时调整对话页下拉框的模型排列顺序，对话列表将直接显示下方简洁短名。</span>
      </div>
      <button
        type="button"
        class="order-reset-btn"
        :disabled="saving"
        @click="emit('reset-default')"
      >
        恢复默认 6 款顺序
      </button>
    </div>

    <div class="table-scroll">
      <table class="spec-table">
        <thead>
          <tr>
            <th v-if="orderMode" class="col-rank">序号</th>
            <th class="col-model">模型简名 / 标识</th>
            <th class="col-vendor">原厂</th>
            <th class="col-category">模态</th>
            <th class="col-num">上下文</th>
            <th class="col-num">单次积分</th>
            <th class="col-switch">个人开关</th>
            <th v-if="orderMode" class="col-order">排序控制</th>
            <th class="col-action">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="model in models"
            :key="model.modelId"
            :class="{ 'row-muted': !isModelEnabled(model) }"
            @click="emit('inspect', model)"
          >
            <td v-if="orderMode" class="col-rank">
              <span v-if="getOrderIndex(model.modelId) > 0" class="rank-pill">
                #{{ getOrderIndex(model.modelId) }}
              </span>
              <span v-else class="rank-dash">—</span>
            </td>

            <td class="col-model">
              <div class="cell-model-main">
                <span class="cell-short-name">{{ resolveDisplayShortName(model) }}</span>
                <div class="cell-sub-row">
                  <code class="cell-model-id">{{ model.modelId }}</code>
                  <span
                    v-for="tag in resolveCapabilityTags(model).slice(0, 2)"
                    :key="tag"
                    class="cell-mini-tag"
                  >
                    {{ tag }}
                  </span>
                </div>
              </div>
            </td>

            <td class="col-vendor">{{ resolveDisplayVendor(model) }}</td>
            <td class="col-category">{{ resolveModelRouteMeta(model, isModelEnabled(model)).categoryLabel }}</td>
            <td class="col-num">
              {{ (model.category || 'chat') === 'chat' ? formatTokenLength(model.contextLength) : '—' }}
            </td>
            <td class="col-num">
              <span :class="['credit-num', { 'is-free': Number(model.creditCost ?? 10) === 0 }]">
                {{ formatCompactCreditTag(model.creditCost, model.billingMode, model.plazaMeta) }}
              </span>
            </td>

            <td class="col-switch" @click.stop>
              <a-switch
                size="small"
                :checked="isModelEnabled(model)"
                :loading="togglingModelId === model.modelId"
                @change="(checked: boolean | string | number) => emit('toggle', model, Boolean(checked))"
              />
            </td>

            <td v-if="orderMode" class="col-order" @click.stop>
              <div
                v-if="(model.category || 'chat') === 'chat' && getOrderIndex(model.modelId) > 0"
                class="order-btn-group"
              >
                <button
                  type="button"
                  class="order-mini-btn"
                  :disabled="getOrderIndex(model.modelId) <= 1 || saving"
                  title="置顶到第一位"
                  @click="emit('move-order', model.modelId, 'top')"
                >
                  <VerticalAlignTopOutlined />
                </button>
                <button
                  type="button"
                  class="order-mini-btn"
                  :disabled="getOrderIndex(model.modelId) <= 1 || saving"
                  title="上移一位"
                  @click="emit('move-order', model.modelId, 'up')"
                >
                  <ArrowUpOutlined />
                </button>
                <button
                  type="button"
                  class="order-mini-btn"
                  :disabled="getOrderIndex(model.modelId) >= enabledChatCount || saving"
                  title="下移一位"
                  @click="emit('move-order', model.modelId, 'down')"
                >
                  <ArrowDownOutlined />
                </button>
              </div>
              <span v-else class="rank-dash">非对话工坊</span>
            </td>

            <td class="col-action" @click.stop>
              <div class="table-action-group">
                <label class="table-compare-box" title="加入对比">
                  <input
                    type="checkbox"
                    :checked="comparedIds.includes(model.modelId)"
                    :disabled="!comparedIds.includes(model.modelId) && comparedIds.length >= 3"
                    @change="emit('toggle-compare', model)"
                  />
                </label>
                <button
                  type="button"
                  class="table-use-btn"
                  @click="emit('use', model)"
                >
                  {{ resolveModelRouteMeta(model, isModelEnabled(model)).primaryLabel }}
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  VerticalAlignTopOutlined,
} from '@ant-design/icons-vue'
import type { BackendAiModel } from '@/interface/model'
import {
  formatCompactCreditTag,
  formatTokenLength,
  resolveCapabilityTags,
  resolveDisplayShortName,
  resolveDisplayVendor,
  resolveModelRouteMeta,
} from '../utils/modelPlazaFilter'

defineOptions({
  name: 'ModelSpecTable',
})

defineProps<{
  models: BackendAiModel[]
  orderMode: boolean
  enabledChatCount: number
  comparedIds: string[]
  togglingModelId: string | null
  saving?: boolean
  isModelEnabled: (model: Pick<BackendAiModel, 'modelId' | 'category'>) => boolean
  getOrderIndex: (modelId: string) => number
}>()

const emit = defineEmits<{
  toggle: [model: BackendAiModel, nextEnabled: boolean]
  use: [model: BackendAiModel]
  inspect: [model: BackendAiModel]
  'toggle-compare': [model: BackendAiModel]
  'move-order': [modelId: string, direction: 'top' | 'up' | 'down']
  'reset-default': []
}>()
</script>

<style scoped lang="scss">
.spec-table-wrap {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-lg);
  overflow: hidden;
}

.order-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  background: var(--erj-accent-soft);
  border-bottom: 1px solid var(--erj-accent-border);
  flex-wrap: wrap;
}

.order-banner-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  color: var(--erj-ink-secondary);

  strong {
    font-size: 13px;
    color: var(--erj-ink-primary);
  }
}

.order-reset-btn {
  height: 30px;
  padding: 0 12px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-accent-border);
  background: var(--erj-surface);
  color: var(--erj-accent);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.table-scroll {
  width: 100%;
  overflow-x: auto;
}

.spec-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;

  th {
    text-align: left;
    padding: 10px 14px;
    font-family: var(--erj-font-mono);
    font-size: 11px;
    font-weight: 600;
    color: var(--erj-ink-muted);
    background: var(--erj-canvas);
    border-bottom: 1px solid var(--erj-border);
    white-space: nowrap;
  }

  td {
    padding: 11px 14px;
    border-bottom: 1px solid var(--erj-border);
    color: var(--erj-ink-secondary);
    vertical-align: middle;
  }

  tbody tr {
    cursor: pointer;
    transition: background-color 0.14s ease;

    &:hover {
      background: #f8fafc;
    }

    &:last-child td {
      border-bottom: none;
    }

    &.row-muted {
      background: #fafbfd;
    }
  }
}

.col-rank {
  width: 64px;
}

.rank-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 20px;
  padding: 0 6px;
  border-radius: 4px;
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-weight: 700;
  color: var(--erj-accent);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
}

.rank-dash {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.cell-model-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 210px;
}

.cell-short-name {
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.cell-sub-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.cell-model-id {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.cell-mini-tag {
  font-size: 10px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
  line-height: 16px;
}

.col-num {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.credit-num.is-free {
  color: var(--erj-mint-ink);
  font-weight: 600;
}

.order-btn-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.order-mini-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 5px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 11px;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent);
    color: var(--erj-accent);
  }

  &:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
}

.table-action-group {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}

.table-compare-box {
  display: inline-flex;
  align-items: center;
  cursor: pointer;

  input {
    width: 14px;
    height: 14px;
    accent-color: var(--erj-accent);
    cursor: pointer;
  }
}

.table-use-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;

  &:hover {
    border-color: var(--erj-accent);
    color: var(--erj-accent);
    background: var(--erj-accent-soft);
  }
}
</style>
