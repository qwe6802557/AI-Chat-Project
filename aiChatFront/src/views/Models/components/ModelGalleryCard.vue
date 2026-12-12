<template>
  <article
    :class="['plaza-card', { 'is-enabled': enabled, 'is-disabled': !enabled, 'is-compared': compared }]"
    :data-model-card-id="model.modelId"
    :title="model.description || model.plazaMeta?.recommendedFor || model.modelId"
    @click="emit('inspect', model)"
  >
    <!-- 顶栏：原厂徽标 + 名称/ID + 右侧序号与钴蓝开关 -->
    <div class="card-header">
      <div class="card-identity">
        <div
          class="vendor-monogram"
          :style="{
            backgroundColor: vendorVisual.bg,
            color: vendorVisual.color,
            borderColor: vendorVisual.border,
          }"
          :title="vendorName"
        >
          {{ vendorVisual.monogram }}
        </div>

        <div class="title-block">
          <h3 class="model-short-name" :title="shortName">{{ shortName }}</h3>
          <div class="id-copy-line" @click.stop>
            <code class="model-id-code" :title="model.modelId">{{ model.modelId }}</code>
            <button
              type="button"
              class="copy-id-btn"
              :aria-label="`复制模型 ID ${model.modelId}`"
              @click="handleCopyId"
            >
              <Check v-if="copied" class="copied-icon" :size="12" :stroke-width="2" />
              <Copy v-else :size="12" :stroke-width="1.65" />
            </button>
          </div>
        </div>
      </div>

      <div class="card-toggle-inline" :title="orderIndex > 0 ? `对话列表第 #${orderIndex} 位` : undefined" @click.stop>
        <a-switch
          :checked="enabled"
          :loading="toggling"
          class="plaza-enable-switch"
          :aria-label="`切换启用 ${shortName}`"
          @change="handleToggle"
        />
      </div>
    </div>

    <!-- 积分、上下文与能力微胶囊行 -->
    <div class="card-tags-row">
      <span :class="['tag-chip', isFree ? 'is-free-badge' : 'is-neutral-badge']">
        {{ formatCompactCreditTag(model.creditCost, model.billingMode, model.plazaMeta, '0 积分免费') }}
      </span>
      <span class="tag-chip is-neutral-badge">
        {{ (model.category || 'chat') === 'chat' ? formatTokenLength(model.contextLength) : routeMeta.categoryLabel }}
      </span>
      <span v-for="tag in visibleTags" :key="tag" class="tag-chip is-neutral-badge">
        {{ tag }}
      </span>
    </div>

    <!-- 极简底栏：左对比、右主入口 -->
    <div class="card-footer" @click.stop>
      <label class="compare-check">
        <input
          type="checkbox"
          :checked="compared"
          :disabled="!compared && compareFull"
          @change="emit('toggle-compare', model)"
        />
        <span>加入对比</span>
      </label>

      <button
        type="button"
        :class="['cta-btn', { 'is-enable-action': !enabled }]"
        @click="emit('use', model)"
      >
        <span>{{ routeMeta.primaryLabel }}</span>
        <ArrowRight :size="13" :stroke-width="1.8" />
      </button>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { ArrowRight, Check, Copy } from 'lucide-vue-next'
import type { BackendAiModel } from '@/interface/model'
import {
  formatCompactCreditTag,
  formatTokenLength,
  resolveCapabilityTags,
  resolveDisplayShortName,
  resolveDisplayVendor,
  resolveModelRouteMeta,
  resolveVendorVisual,
} from '../utils/modelPlazaFilter'

defineOptions({
  name: 'ModelGalleryCard',
})

const props = defineProps<{
  model: BackendAiModel
  enabled: boolean
  orderIndex: number
  compared: boolean
  compareFull: boolean
  toggling?: boolean
}>()

const emit = defineEmits<{
  toggle: [model: BackendAiModel, nextEnabled: boolean]
  use: [model: BackendAiModel]
  inspect: [model: BackendAiModel]
  'toggle-compare': [model: BackendAiModel]
}>()

const copied = ref(false)

const shortName = computed(() => resolveDisplayShortName(props.model))
const vendorName = computed(() => resolveDisplayVendor(props.model))
const vendorVisual = computed(() => resolveVendorVisual(vendorName.value))
const isFree = computed(() => Number(props.model.creditCost ?? 10) === 0)
const visibleTags = computed(() => resolveCapabilityTags(props.model).slice(0, 1))
const routeMeta = computed(() => resolveModelRouteMeta(props.model, props.enabled))

const handleToggle = (checked: boolean | string | number) => {
  emit('toggle', props.model, Boolean(checked))
}

const handleCopyId = async () => {
  try {
    await navigator.clipboard.writeText(props.model.modelId)
    copied.value = true
    message.success(`已复制 ${props.model.modelId}`)
    window.setTimeout(() => {
      copied.value = false
    }, 1500)
  } catch {
    message.warning('当前环境不支持自动复制，请手动选择复制')
  }
}
</script>

<style scoped lang="scss">
.plaza-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 142px;
  padding: 14px 16px 12px;
  box-sizing: border-box;
  background: #ffffff;
  border: 1px solid #dfe1e3;
  border-radius: 12px;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.025);
  cursor: pointer;
  transition:
    border-color 0.2s var(--erj-ease-spring),
    box-shadow 0.2s var(--erj-ease-spring),
    transform 0.2s var(--erj-ease-spring),
    background-color 0.2s ease;

  &:hover {
    border-color: var(--erj-accent);
    box-shadow: var(--erj-shadow-card-hover), var(--erj-highlight-inset);
    transform: translateY(-2px);
  }

  &.is-disabled {
    background: #fafbfd;
    border-color: #e4ebf3;
    box-shadow: var(--erj-shadow-subtle);

    .model-short-name {
      color: var(--erj-ink-secondary);
    }

    &:hover {
      background: var(--erj-surface);
      border-color: var(--erj-border-strong);
      box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
    }
  }

  &.is-compared {
    border-color: var(--erj-accent);
    box-shadow: 0 0 0 2px var(--erj-accent-border), var(--erj-shadow-card);
  }
}

.card-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.card-identity {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.vendor-monogram {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  border: 1px solid transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: var(--erj-font-mono);
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: -0.02em;
  flex-shrink: 0;
}

.title-block {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.model-short-name {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: -0.015em;
  line-height: 1.25;
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.card-toggle-inline {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  padding-top: 2px;
}

.plaza-enable-switch {
  min-width: 34px;
  height: 20px;
  line-height: 20px;

  :deep(.ant-switch-handle) {
    width: 16px;
    height: 16px;
    top: 2px;
    inset-inline-start: 2px;
  }

  &.ant-switch-checked {
    background: #2563eb;

    :deep(.ant-switch-handle) {
      inset-inline-start: calc(100% - 18px);
    }
  }
}

.id-copy-line {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
}

.model-id-code {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.copy-id-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: none;
  background: transparent;
  color: var(--erj-ink-subtle);
  border-radius: 4px;
  cursor: pointer;
  flex-shrink: 0;

  &:hover {
    color: var(--erj-accent);
    background: var(--erj-surface-subtle);
  }

  .copied-icon {
    color: var(--erj-mint);
  }
}

.card-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-height: 19px;
}

.card-tags-row {
  display: flex;
  flex-wrap: nowrap;
  gap: 6px;
  overflow: hidden;
}

.tag-chip {
  font-size: 11px;
  font-weight: 500;
  color: #475569;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  padding: 0 8px;
  border-radius: var(--erj-radius-full);
  height: 22px;
  line-height: 20px;
  box-sizing: border-box;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;

  &.is-free-badge {
    color: #1a6048;
    background: #ebf7f3;
    border-color: rgba(167, 243, 208, 0.85);
    font-weight: 600;
  }

  &.is-neutral-badge {
    color: #475569;
    background: #f8fafc;
    border-color: #e2e8f0;
  }
}

.card-footer {
  margin-top: auto;
  padding-top: 9px;
  border-top: 1px solid #eef2f6;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.compare-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  cursor: pointer;
  user-select: none;

  input {
    width: 13px;
    height: 13px;
    accent-color: var(--erj-accent);
    cursor: pointer;
  }
}

.cta-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-accent);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;

  &:hover {
    background: var(--erj-accent-soft);
    border-color: var(--erj-accent-border);
    color: var(--erj-accent-hover);
  }

  &.is-enable-action {
    color: var(--erj-ink-muted);

    &:hover {
      color: var(--erj-accent);
      background: var(--erj-accent-soft);
      border-color: var(--erj-accent-border);
    }
  }
}
</style>
