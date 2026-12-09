<template>
  <article
    :class="['plaza-card', { 'is-enabled': enabled, 'is-disabled': !enabled, 'is-compared': compared }]"
    :data-model-card-id="model.modelId"
    @click="emit('inspect', model)"
  >
    <!-- 顶栏：原厂徽标 + 简名 + 个人启用开关 -->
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
          <div class="title-line">
            <h3 class="model-short-name" :title="shortName">{{ shortName }}</h3>
            <span v-if="orderIndex > 0" class="order-badge" title="对话选择器展示顺序">
              #{{ orderIndex }}
            </span>
            <span v-if="isFree" class="badge-pill is-free">免费</span>
            <span
              v-else-if="primaryBadge"
              class="badge-pill is-curated"
            >
              {{ primaryBadge }}
            </span>
          </div>

          <div class="id-copy-line" @click.stop>
            <code class="model-id-code" :title="model.modelId">{{ model.modelId }}</code>
            <button
              type="button"
              class="copy-id-btn"
              :aria-label="`复制模型 ID ${model.modelId}`"
              @click="handleCopyId"
            >
              <CheckOutlined v-if="copied" class="copied-icon" />
              <CopyOutlined v-else />
            </button>
          </div>
        </div>
      </div>

      <div class="card-toggle-wrap" @click.stop>
        <span :class="['toggle-state-label', { 'is-on': enabled }]">
          {{ enabled ? ((model.category || 'chat') === 'chat' ? '已加入对话' : '已开启') : '未加入' }}
        </span>
        <a-switch
          size="small"
          :checked="enabled"
          :loading="toggling"
          :aria-label="`切换启用 ${shortName}`"
          @change="handleToggle"
        />
      </div>
    </div>

    <!-- 简介 -->
    <p class="card-desc">
      {{ model.description || model.plazaMeta?.recommendedFor || '支持 OpenAI 兼容协议与流式低延迟推理。' }}
    </p>

    <!-- 能力标签行 -->
    <div class="card-tags-row">
      <span class="tag-chip is-vendor">{{ vendorName }}</span>
      <span v-for="tag in visibleTags" :key="tag" class="tag-chip">
        {{ tag }}
      </span>
    </div>

    <!-- 工程指标 + 操作底栏 -->
    <div class="card-footer">
      <div class="telemetry-meta">
        <span v-if="(model.category || 'chat') === 'chat'" class="meta-item">
          {{ formatTokenLength(model.contextLength) }} 上下文
        </span>
        <span v-else class="meta-item">{{ routeMeta.categoryLabel }}</span>
        <span class="meta-divider">·</span>
        <span :class="['meta-item', { 'is-free-text': isFree }]">
          {{ isFree ? '0 积分' : `${model.creditCost ?? 10} 积分` }}
        </span>
      </div>

      <div class="footer-actions" @click.stop>
        <label class="compare-check">
          <input
            type="checkbox"
            :checked="compared"
            :disabled="!compared && compareFull"
            @change="emit('toggle-compare', model)"
          />
          <span>对比</span>
        </label>

        <button
          type="button"
          :class="['cta-btn', { 'is-enable-action': !enabled }]"
          @click="emit('use', model)"
        >
          <span>{{ routeMeta.primaryLabel }}</span>
          <ArrowRightOutlined />
        </button>
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { ArrowRightOutlined, CheckOutlined, CopyOutlined } from '@ant-design/icons-vue'
import type { BackendAiModel } from '@/interface/model'
import {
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
const primaryBadge = computed(() =>
  (props.model.plazaMeta?.badges || []).find((b) => !b.includes('免费')) || '',
)
const visibleTags = computed(() => resolveCapabilityTags(props.model).slice(0, 3))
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
  gap: 12px;
  padding: 18px 20px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 14px;
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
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
  border-radius: var(--erj-radius-md);
  border: 1px solid transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: -0.02em;
  flex-shrink: 0;
}

.title-block {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.model-short-name {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.015em;
  line-height: 1.25;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.order-badge {
  font-family: var(--erj-font-mono);
  font-size: 10px;
  font-weight: 700;
  color: var(--erj-accent);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  padding: 0 5px;
  border-radius: 4px;
  line-height: 16px;
}

.badge-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 0 6px;
  border-radius: 4px;
  line-height: 16px;

  &.is-free {
    color: var(--erj-mint-ink);
    background: var(--erj-mint-soft);
    border: 1px solid #a7f3d0;
  }

  &.is-curated {
    color: var(--erj-accent);
    background: var(--erj-accent-soft);
    border: 1px solid var(--erj-accent-border);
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

.card-toggle-wrap {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex-shrink: 0;
}

.toggle-state-label {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--erj-ink-subtle);
  white-space: nowrap;

  &.is-on {
    color: var(--erj-accent);
    font-weight: 600;
  }
}

.card-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--erj-ink-muted);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 37px;
}

.card-tags-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.tag-chip {
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  padding: 1px 7px;
  border-radius: 5px;
  line-height: 18px;

  &.is-vendor {
    color: var(--erj-ink-secondary);
    background: var(--erj-surface-subtle);
  }
}

.card-footer {
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--erj-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.telemetry-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  min-width: 0;
  white-space: nowrap;
}

.meta-divider {
  color: var(--erj-border-strong);
}

.is-free-text {
  color: var(--erj-mint-ink);
  font-weight: 600;
}

.footer-actions {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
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
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-accent);
  background: var(--erj-accent);
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--erj-shadow-subtle);
  transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;

  &:hover {
    background: var(--erj-accent-hover);
    border-color: var(--erj-accent-hover);
    box-shadow: var(--erj-shadow-cta);
  }

  &.is-enable-action {
    border-color: var(--erj-border-strong);
    background: var(--erj-surface);
    color: var(--erj-ink-primary);
    box-shadow: none;

    &:hover {
      border-color: var(--erj-accent);
      color: var(--erj-accent);
      background: var(--erj-accent-soft);
      box-shadow: none;
    }
  }
}
</style>
