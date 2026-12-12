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
    <div v-if="model" class="detail-drawer-shell">
      <ArchitecturalDrawerHeader
        :badge="vendorName"
        :meta-tag="routeMeta.categoryLabel"
        :title="shortName"
        :subtitle="model.modelId"
        @close="emit('close')"
      />

      <div class="detail-drawer-body">
        <!-- 1. 个人工作台启用控制栏 -->
        <section class="personal-control-bar">
          <div class="control-copy">
            <div class="control-title-row">
              <span class="control-title">
                {{ enabled ? '已加入我的工作台' : '尚未加入我的工作台' }}
              </span>
              <span v-if="orderIndex > 0" class="control-order-pill">
                对话列表第 #{{ orderIndex }} 位
              </span>
            </div>
            <p class="control-hint">
              {{
                (model.category || 'chat') === 'chat'
                  ? '开启后将显示在对话页顶部模型选择器中；关闭仅从你的对话列表隐藏，不影响广场浏览。'
                  : '开启后可在对应创作工坊的模型下拉框中选择使用。'
              }}
            </p>
          </div>

          <a-switch
            :checked="enabled"
            :loading="toggling"
            @change="handleToggle"
          />
        </section>

        <!-- 2. 核心工程指标 2x2 网格 -->
        <section class="detail-section">
          <h3 class="detail-section-title">核心参数与计费透明度</h3>
          <div class="telemetry-grid">
            <div class="telemetry-cell">
              <span class="cell-label">上下文窗口</span>
              <strong class="cell-value">
                {{ (model.category || 'chat') === 'chat' ? formatTokenLength(model.contextLength) : '多模态专用' }}
              </strong>
            </div>
            <div class="telemetry-cell">
              <span class="cell-label">最大输出上限</span>
              <strong class="cell-value">
                {{ (model.category || 'chat') === 'chat' ? formatTokenLength(model.maxOutput) : '按任务规格' }}
              </strong>
            </div>
            <div class="telemetry-cell">
              <span class="cell-label">透明积分消耗</span>
              <strong :class="['cell-value', { 'is-mint': isFree }]">
                {{ formatCreditBadge(model.creditCost, model.billingMode, model.plazaMeta) }}
              </strong>
            </div>
            <div class="telemetry-cell">
              <span class="cell-label">接入渠道与协议</span>
              <strong class="cell-value">
                {{ model.provider?.name || 'ERJ Gateway' }}
              </strong>
            </div>
          </div>
          <p v-if="pricingRuleSummary" class="recommended-callout" style="margin-top: 12px">
            <strong>阶梯按量说明：</strong>{{ pricingRuleSummary }}
          </p>
        </section>

        <!-- 3. 能力矩阵与模型简介 -->
        <section class="detail-section">
          <h3 class="detail-section-title">能力与推荐场景</h3>
          <p class="detail-description">
            {{ model.description || '已接入 ERJ Chat 统一 OpenAI 兼容网关，支持流式响应与稳定高并发调度。' }}
          </p>
          <p v-if="model.plazaMeta?.recommendedFor" class="recommended-callout">
            <strong>适用建议：</strong>{{ model.plazaMeta.recommendedFor }}
          </p>

          <div class="detail-tags">
            <span v-for="tag in capabilityTags" :key="tag" class="detail-tag-chip">
              {{ tag }}
            </span>
          </div>
        </section>

        <!-- 4. 浅色建筑风格 API 快速接入代码槽 -->
        <section v-if="(model.category || 'chat') === 'chat'" class="detail-section">
          <div class="code-section-header">
            <h3 class="detail-section-title">OpenAI 兼容接入示例</h3>
            <div class="code-lang-tabs">
              <button
                v-for="tab in codeTabs"
                :key="tab.key"
                type="button"
                :class="['lang-tab-btn', { active: codeLang === tab.key }]"
                @click="codeLang = tab.key"
              >
                {{ tab.label }}
              </button>
            </div>
          </div>

          <div class="light-code-well">
            <div class="code-well-bar">
              <code class="code-endpoint">POST /v1/chat/completions</code>
              <button type="button" class="code-copy-btn" @click="handleCopySnippet">
                <CheckOutlined v-if="snippetCopied" />
                <CopyOutlined v-else />
                <span>{{ snippetCopied ? '已复制' : '复制代码' }}</span>
              </button>
            </div>
            <pre class="code-pre"><code>{{ codeSnippet }}</code></pre>
          </div>
        </section>
      </div>

      <footer class="detail-drawer-footer">
        <button
          type="button"
          class="footer-compare-btn"
          :disabled="!compared && compareFull"
          @click="emit('toggle-compare', model)"
        >
          {{ compared ? '已加入横评对比' : '加入横评对比' }}
        </button>
        <button
          type="button"
          class="footer-primary-btn"
          @click="emit('use', model)"
        >
          <span>{{ enabled ? `立即使用 ${shortName}` : `开启并使用 ${shortName}` }}</span>
          <ArrowRightOutlined />
        </button>
      </footer>
    </div>
  </a-drawer>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { ArrowRightOutlined, CheckOutlined, CopyOutlined } from '@ant-design/icons-vue'
import type { BackendAiModel } from '@/interface/model'
import ArchitecturalDrawerHeader from '@/components/common/ArchitecturalDrawerHeader.vue'
import {
  buildOpenAiCodeSnippet,
  formatCreditBadge,
  formatPricingRuleSummary,
  formatTokenLength,
  resolveCapabilityTags,
  resolveDisplayShortName,
  resolveDisplayVendor,
  resolveModelRouteMeta,
} from '../utils/modelPlazaFilter'

defineOptions({
  name: 'ModelDetailDrawer',
})

const props = defineProps<{
  open: boolean
  model: BackendAiModel | null
  enabled: boolean
  orderIndex: number
  compared: boolean
  compareFull: boolean
  toggling?: boolean
}>()

const emit = defineEmits<{
  close: []
  toggle: [model: BackendAiModel, nextEnabled: boolean]
  use: [model: BackendAiModel]
  'toggle-compare': [model: BackendAiModel]
}>()

const codeLang = ref<'curl' | 'python' | 'node'>('curl')
const snippetCopied = ref(false)

const codeTabs: Array<{ key: 'curl' | 'python' | 'node'; label: string }> = [
  { key: 'curl', label: 'cURL' },
  { key: 'python', label: 'Python' },
  { key: 'node', label: 'Node' },
]

const drawerWidth = computed(() => {
  if (typeof window !== 'undefined' && window.innerWidth < 640) {
    return '100%'
  }
  return 460
})

const shortName = computed(() => (props.model ? resolveDisplayShortName(props.model) : ''))
const vendorName = computed(() => (props.model ? resolveDisplayVendor(props.model) : ''))
const isFree = computed(() => Number(props.model?.creditCost ?? 10) === 0)
const pricingRuleSummary = computed(() =>
  props.model ? formatPricingRuleSummary(props.model) : null,
)
const capabilityTags = computed(() => (props.model ? resolveCapabilityTags(props.model) : []))
const routeMeta = computed(() =>
  props.model
    ? resolveModelRouteMeta(props.model, props.enabled)
    : { path: '/chat', primaryLabel: '立即对话', categoryLabel: '文本对话' },
)
const codeSnippet = computed(() =>
  props.model ? buildOpenAiCodeSnippet(props.model, codeLang.value) : '',
)

const handleToggle = (checked: boolean | string | number) => {
  if (props.model) {
    emit('toggle', props.model, Boolean(checked))
  }
}

const handleCopySnippet = async () => {
  if (!codeSnippet.value) return
  try {
    await navigator.clipboard.writeText(codeSnippet.value)
    snippetCopied.value = true
    message.success('接入示例代码已复制')
    window.setTimeout(() => {
      snippetCopied.value = false
    }, 1500)
  } catch {
    message.warning('当前环境不支持自动复制')
  }
}
</script>

<style scoped lang="scss">
.detail-drawer-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--erj-surface);
}

.detail-drawer-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.personal-control-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 16px;
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-md);
}

.control-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.control-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.control-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.control-order-pill {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--erj-accent);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  padding: 1px 7px;
  border-radius: 999px;
}

.control-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--erj-ink-muted);
}

.detail-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.detail-section-title {
  margin: 0;
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--erj-ink-subtle);
}

.telemetry-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.telemetry-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px;
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-md);
}

.cell-label {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.cell-value {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 14px;
  font-weight: 700;
  color: var(--erj-ink-primary);

  &.is-mint {
    color: var(--erj-mint-ink);
  }
}

.detail-description {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--erj-ink-secondary);
}

.recommended-callout {
  margin: 0;
  padding: 10px 12px;
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  border-radius: var(--erj-radius-md);
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--erj-ink-secondary);

  strong {
    color: var(--erj-accent);
  }
}

.detail-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.detail-tag-chip {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  padding: 2px 9px;
  border-radius: 6px;
}

.code-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.code-lang-tabs {
  display: inline-flex;
  padding: 2px;
  gap: 2px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  border-radius: 7px;
}

.lang-tab-btn {
  border: none;
  background: transparent;
  padding: 3px 9px;
  border-radius: 5px;
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-muted);
  cursor: pointer;

  &.active {
    background: var(--erj-surface);
    color: var(--erj-ink-primary);
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
  }
}

.light-code-well {
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-md);
  overflow: hidden;
}

.code-well-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: var(--erj-surface-subtle);
  border-bottom: 1px solid var(--erj-border);
}

.code-endpoint {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.code-copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 5px;
  cursor: pointer;

  &:hover {
    border-color: var(--erj-accent);
    color: var(--erj-accent);
  }
}

.code-pre {
  margin: 0;
  padding: 12px 14px;
  overflow-x: auto;
  font-family: var(--erj-font-mono);
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--erj-ink-secondary);
}

.detail-drawer-footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 20px;
  border-top: 1px solid var(--erj-border);
  background: var(--erj-surface);
}

.footer-compare-btn {
  height: 36px;
  padding: 0 14px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: var(--erj-border-strong);
    color: var(--erj-ink-primary);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.footer-primary-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 36px;
  padding: 0 16px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-accent);
  background: var(--erj-accent);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;

  &:hover {
    background: var(--erj-accent-hover);
    border-color: var(--erj-accent-hover);
  }
}
</style>
