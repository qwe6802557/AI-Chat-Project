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
import { ArrowRightOutlined, CheckOutlined, CopyOutlined } from '@ant-design/icons-vue'
import ArchitecturalDrawerHeader from '@/components/common/ArchitecturalDrawerHeader.vue'
import type { BackendAiModel } from '@/interface/model'
import { useModelDetailDrawer, type ModelDetailDrawerProps } from './ModelDetailDrawer'

defineOptions({
  name: 'ModelDetailDrawer',
})

const props = defineProps<ModelDetailDrawerProps>()

const emit = defineEmits<{
  close: []
  toggle: [model: BackendAiModel, nextEnabled: boolean]
  use: [model: BackendAiModel]
  'toggle-compare': [model: BackendAiModel]
}>()

const {
  codeLang,
  snippetCopied,
  codeTabs,
  drawerWidth,
  shortName,
  vendorName,
  isFree,
  pricingRuleSummary,
  capabilityTags,
  routeMeta,
  codeSnippet,
  handleToggle,
  handleCopySnippet,
  formatTokenLength,
  formatCreditBadge,
} = useModelDetailDrawer(props, emit)
</script>

<style scoped lang="scss" src="./ModelDetailDrawer.scss"></style>
