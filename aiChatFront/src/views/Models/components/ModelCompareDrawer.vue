<template>
  <a-drawer
    :open="open"
    placement="right"
    :width="drawerWidth"
    :closable="false"
    :header-style="{ display: 'none' }"
    :body-style="{ padding: '0', display: 'flex', flexDirection: 'column', height: '100%' }"
    @close="emit('close')"
  >
    <div class="compare-drawer-shell">
      <ArchitecturalDrawerHeader
        badge="MODEL COMPARE"
        :meta-tag="`${models.length} 款横评`"
        title="多模型工程参数横向对比"
        subtitle="自动高亮最长上下文、最大输出与最低积分消耗，支持一键开启并进入对话"
        @close="emit('close')"
      />

      <div class="compare-body">
        <div v-if="models.length < 2" class="compare-empty">
          请至少选择 2 款模型进行横向对比。
        </div>

        <div v-else class="compare-table-scroll">
          <table class="compare-table">
            <thead>
              <tr>
                <th class="metric-col">对比维度</th>
                <th v-for="model in models" :key="model.modelId" class="model-col">
                  <div class="compare-model-head">
                    <div class="head-top-row">
                      <span class="head-short-name">{{ resolveDisplayShortName(model) }}</span>
                      <button
                        type="button"
                        class="head-remove-btn"
                        aria-label="移出对比"
                        @click="emit('remove', model.modelId)"
                      >
                        <CloseOutlined />
                      </button>
                    </div>
                    <code class="head-model-id">{{ model.modelId }}</code>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="metric-label">个人启用状态</td>
                <td v-for="model in models" :key="`${model.modelId}-enabled`">
                  <div class="compare-switch-cell">
                    <a-switch
                      size="small"
                      :checked="isModelEnabled(model)"
                      @change="(checked: boolean | string | number) => emit('toggle', model, Boolean(checked))"
                    />
                    <span :class="['state-txt', { on: isModelEnabled(model) }]">
                      {{ isModelEnabled(model) ? '已开启' : '未开启' }}
                    </span>
                  </div>
                </td>
              </tr>

              <tr>
                <td class="metric-label">原厂品牌</td>
                <td v-for="model in models" :key="`${model.modelId}-vendor`">
                  {{ resolveDisplayVendor(model) }}
                </td>
              </tr>

              <tr>
                <td class="metric-label">上下文窗口</td>
                <td
                  v-for="model in models"
                  :key="`${model.modelId}-ctx`"
                  :class="['mono-cell', { 'is-best': maxContext > 0 && Number(model.contextLength ?? 0) === maxContext }]"
                >
                  {{ formatTokenLength(model.contextLength) }}
                </td>
              </tr>

              <tr>
                <td class="metric-label">最大输出</td>
                <td
                  v-for="model in models"
                  :key="`${model.modelId}-maxout`"
                  :class="['mono-cell', { 'is-best': maxOutput > 0 && Number(model.maxOutput ?? 0) === maxOutput }]"
                >
                  {{ formatTokenLength(model.maxOutput) }}
                </td>
              </tr>

              <tr>
                <td class="metric-label">单次积分</td>
                <td
                  v-for="model in models"
                  :key="`${model.modelId}-credit`"
                  :class="['mono-cell', { 'is-best': Number(model.creditCost ?? 10) === minCredit }]"
                >
                  {{ formatCreditBadge(model.creditCost, model.billingMode, model.plazaMeta) }}
                </td>
              </tr>

              <tr>
                <td class="metric-label">深度思考</td>
                <td v-for="model in models" :key="`${model.modelId}-reason`">
                  <span :class="['cap-indicator', { yes: model.supportsReasoning }]">
                    {{ model.supportsReasoning ? '支持' : '不支持' }}
                  </span>
                </td>
              </tr>

              <tr>
                <td class="metric-label">视觉理解</td>
                <td v-for="model in models" :key="`${model.modelId}-vision`">
                  <span :class="['cap-indicator', { yes: model.supportsVision }]">
                    {{ model.supportsVision ? '支持' : '不支持' }}
                  </span>
                </td>
              </tr>

              <tr>
                <td class="metric-label">输入模态</td>
                <td v-for="model in models" :key="`${model.modelId}-modalities`">
                  <span class="cap-indicator yes">
                    {{ formatInputModalities(model) }}
                  </span>
                </td>
              </tr>

              <tr>
                <td class="metric-label">工具调用</td>
                <td v-for="model in models" :key="`${model.modelId}-tools`">
                  <span :class="['cap-indicator', { yes: model.plazaMeta?.supportsToolCalling }]">
                    {{ model.plazaMeta?.supportsToolCalling ? '支持' : '标准文本' }}
                  </span>
                </td>
              </tr>

              <tr>
                <td class="metric-label">核心标签</td>
                <td v-for="model in models" :key="`${model.modelId}-tags`">
                  <div class="compare-tags">
                    <span
                      v-for="tag in resolveCapabilityTags(model).slice(0, 4)"
                      :key="tag"
                      class="compare-tag-pill"
                    >
                      {{ tag }}
                    </span>
                  </div>
                </td>
              </tr>

              <tr>
                <td class="metric-label">快捷使用</td>
                <td v-for="model in models" :key="`${model.modelId}-cta`">
                  <button
                    type="button"
                    class="compare-use-btn"
                    @click="emit('use', model)"
                  >
                    {{ resolveModelRouteMeta(model, isModelEnabled(model)).primaryLabel }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </a-drawer>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { CloseOutlined } from '@ant-design/icons-vue'
import type { BackendAiModel } from '@/interface/model'
import ArchitecturalDrawerHeader from '@/components/common/ArchitecturalDrawerHeader.vue'
import {
  formatCreditBadge,
  formatInputModalities,
  formatTokenLength,
  resolveCapabilityTags,
  resolveDisplayShortName,
  resolveDisplayVendor,
  resolveModelRouteMeta,
} from '../utils/modelPlazaFilter'

defineOptions({
  name: 'ModelCompareDrawer',
})

const props = defineProps<{
  open: boolean
  models: BackendAiModel[]
  isModelEnabled: (model: Pick<BackendAiModel, 'modelId' | 'category'>) => boolean
}>()

const emit = defineEmits<{
  close: []
  remove: [modelId: string]
  toggle: [model: BackendAiModel, nextEnabled: boolean]
  use: [model: BackendAiModel]
}>()

const drawerWidth = computed(() => {
  if (typeof window !== 'undefined' && window.innerWidth < 860) {
    return '100%'
  }
  return 820
})

const maxContext = computed(() =>
  Math.max(0, ...props.models.map((m) => Number(m.contextLength ?? 0))),
)
const maxOutput = computed(() =>
  Math.max(0, ...props.models.map((m) => Number(m.maxOutput ?? 0))),
)
const minCredit = computed(() =>
  props.models.length > 0
    ? Math.min(...props.models.map((m) => Number(m.creditCost ?? 10)))
    : 0,
)
</script>

<style scoped lang="scss">
.compare-drawer-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--erj-surface);
}

.compare-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 18px 20px 24px;
}

.compare-empty {
  padding: 40px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--erj-ink-muted);
}

.compare-table-scroll {
  overflow-x: auto;
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-md);
}

.compare-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;

  th,
  td {
    padding: 11px 14px;
    border-bottom: 1px solid var(--erj-border);
    border-right: 1px solid var(--erj-border);
    text-align: left;
    vertical-align: top;

    &:last-child {
      border-right: none;
    }
  }

  tbody tr:last-child td {
    border-bottom: none;
  }

  th {
    background: var(--erj-canvas);
  }
}

.metric-col {
  width: 124px;
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-weight: 700;
  color: var(--erj-ink-muted);
}

.metric-label {
  background: var(--erj-canvas);
  font-weight: 600;
  color: var(--erj-ink-secondary);
  white-space: nowrap;
}

.compare-model-head {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 170px;
}

.head-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.head-short-name {
  font-family: var(--erj-font-display);
  font-size: 14px;
  font-weight: 700;
  color: var(--erj-ink-primary);
}

.head-remove-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-muted);
  font-size: 10px;
  cursor: pointer;

  &:hover {
    color: var(--erj-coral);
    border-color: #fecaca;
  }
}

.head-model-id {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
  word-break: break-all;
}

.compare-switch-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.state-txt {
  font-size: 12px;
  color: var(--erj-ink-muted);

  &.on {
    color: var(--erj-accent);
    font-weight: 600;
  }
}

.mono-cell {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-primary);

  &.is-best {
    background: var(--erj-mint-soft);
    color: var(--erj-mint-ink);
    font-weight: 700;
  }
}

.cap-indicator {
  font-size: 12px;
  color: var(--erj-ink-subtle);

  &.yes {
    color: var(--erj-mint-ink);
    font-weight: 600;
  }
}

.compare-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.compare-tag-pill {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
}

.compare-use-btn {
  height: 30px;
  padding: 0 12px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-accent);
  background: var(--erj-accent);
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;

  &:hover {
    background: var(--erj-accent-hover);
  }
}
</style>
