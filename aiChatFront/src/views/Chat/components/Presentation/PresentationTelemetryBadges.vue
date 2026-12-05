<template>
  <div class="telemetry-row">
    <span v-if="item.slideCount" class="mono-item">{{ item.slideCount }} 页</span>
    <span v-if="item.themeLabel" class="theme-chip">
      <i
        v-if="item.accentColor"
        class="theme-dot"
        :style="{ backgroundColor: item.accentColor }"
      />
      <span>{{ item.themeLabel }}</span>
    </span>
    <span v-if="item.visualCount && item.visualCount > 0" class="visual-chip">
      含 {{ item.visualCount }} 张定制配图
    </span>
    <span
      v-if="item.infographicCount && item.infographicCount > 0"
      class="infographic-chip"
      data-testid="infographic-count-chip"
    >
      含 {{ item.infographicCount }} 页矢量信息图
    </span>
    <span v-if="item.hasBrandLogo || item.brandName" class="brand-chip">
      {{ item.brandName ? `品牌 · ${item.brandName}` : '已印制品牌 Logo' }}
    </span>
    <span v-if="item.sizeBytes" class="mono-item">{{ formatFileSize(item.sizeBytes) }}</span>
    <span v-if="item.creditsCharged && item.creditsCharged > 0" class="credit-chip">
      消耗 {{ item.creditsCharged }} 积分
    </span>
    <span v-else-if="item.creditsCharged === 0" class="free-retheme-chip">
      {{ item.freeActionLabel || '免费换肤 · 0 积分' }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { formatFileSize } from '@/hooks/useFileUpload'
import type { PresentationDeliveryItem } from '../../utils/presentationPayload'

defineOptions({
  name: 'PresentationTelemetryBadges',
})

defineProps<{
  item: PresentationDeliveryItem
}>()
</script>

<style scoped lang="scss">
.telemetry-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.mono-item {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
}

.theme-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--erj-ink-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}

.theme-dot {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  display: inline-block;
  flex-shrink: 0;
}

.visual-chip {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  background: var(--erj-accent-soft, #eff6ff);
  border: 1px solid var(--erj-accent-border, #bfdbfe);
  border-radius: 5px;
  padding: 0 6px;
  white-space: nowrap;
  flex-shrink: 0;
}

.infographic-chip {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  background: var(--erj-surface, #ffffff);
  border: 1px solid var(--erj-border-strong, #cbd5e1);
  border-radius: 5px;
  padding: 0 6px;
  white-space: nowrap;
  flex-shrink: 0;
}

.brand-chip {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #cbd5e1);
  border-radius: 5px;
  padding: 0 6px;
  white-space: nowrap;
  flex-shrink: 0;
}

.credit-chip {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  color: var(--erj-ink-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}

.free-retheme-chip {
  font-size: 11px;
  font-weight: 600;
  color: #047857;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  border-radius: 5px;
  padding: 0 6px;
  white-space: nowrap;
}
</style>
