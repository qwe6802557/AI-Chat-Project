<template>
  <article
    :class="['tool-card', 'is-pending-approval', `risk-surface-${riskLevel}`, { 'is-expanded': expanded }]"
    :data-approval-id="tool.approvalId || tool.id"
    :data-risk-level="riskLevel"
  >
    <div class="tool-card-header" role="button" tabindex="0" @click="toggleExpanded" @keydown.enter.prevent="toggleExpanded">
      <div class="header-left">
        <span class="tool-icon-badge">
          <component :is="toolIcon" class="tool-icon" />
        </span>
        <span class="tool-name">{{ toolTitle }}</span>
        <span class="status-badge badge-approval">
          <SafetyCertificateOutlined class="status-icon" />
          <span>待审批确认</span>
        </span>
        <span :class="['risk-level-tag', `risk-${riskLevel}`]">
          {{ riskLevel.toUpperCase() }} RISK
        </span>
      </div>

      <div class="header-right">
        <span v-if="shortApprovalRef" class="approval-ref-code" :title="tool.approvalId">
          #{{ shortApprovalRef }}
        </span>
        <DownOutlined :class="['expand-icon', { rotated: expanded }]" />
      </div>
    </div>

    <transition name="expand">
      <div v-if="expanded" class="tool-card-body">
        <div class="approval-panel">
          <!-- 风险说明导语块（浅色画廊高可读语义卡，彻底移除暗黑底拼接） -->
          <div :class="['approval-info', `risk-callout-${riskLevel}`]">
            <div class="approval-meta">
              <SafetyCertificateOutlined class="approval-icon" />
              <span class="approval-title">高危操作授权确认</span>
              <span class="approval-policy-pill">HITL 安全拦截</span>
            </div>
            <p class="approval-desc">
              {{
                tool.riskReason ||
                '检测到该工具调用可能涉及底层命令执行或系统资源访问，需操作者核准后方可执行。'
              }}
            </p>
          </div>

          <!-- 待执行参数 / 源码审查井（浅灰建筑画廊 #F8FAFC 代码井） -->
          <div v-if="hasArgs" class="section-block approval-args-block">
            <div class="section-title">待执行参数审查</div>
            <template v-if="codeArgPreview">
              <div class="code-arg-card">
                <div class="code-arg-header">
                  <span class="code-arg-lang">{{ codeArgPreview.language }}</span>
                  <button
                    type="button"
                    class="code-copy-btn"
                    @click.stop="emit('copy-code', codeArgPreview.code)"
                  >
                    <CheckOutlined v-if="copied" />
                    <CopyOutlined v-else />
                    <span>{{ copied ? '已复制' : '复制代码' }}</span>
                  </button>
                </div>
                <pre class="code-block code-arg-pre"><code>{{ codeArgPreview.code }}</code></pre>
              </div>
              <pre
                v-if="codeArgPreview.extraArgs"
                class="code-block extra-args-block"
              ><code>{{ formatJson(codeArgPreview.extraArgs) }}</code></pre>
            </template>
            <pre v-else class="code-block"><code>{{ formatJson(rawArgs) }}</code></pre>
          </div>

          <!-- 底部裁决动作区 -->
          <div class="approval-actions">
            <div class="action-buttons-group">
              <button
                type="button"
                class="stitch-btn stitch-btn-approve"
                :disabled="Boolean(decidingAction)"
                @click.stop="emit('decide', 'approved')"
              >
                <LoadingOutlined v-if="decidingAction === 'approved'" spin />
                <CheckOutlined v-else />
                <span>放行执行</span>
              </button>
              <button
                type="button"
                class="stitch-btn stitch-btn-reject"
                :disabled="Boolean(decidingAction)"
                @click.stop="emit('decide', 'rejected')"
              >
                <LoadingOutlined v-if="decidingAction === 'rejected'" spin />
                <CloseOutlined v-else />
                <span>终止调用</span>
              </button>
            </div>
            <span class="approval-audit-note">裁决即时生效 · 全链路写入 Trace</span>
          </div>
        </div>
      </div>
    </transition>
  </article>
</template>

<script setup lang="ts">
import {
  CheckOutlined,
  CloseOutlined,
  CopyOutlined,
  DownOutlined,
  LoadingOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons-vue'
import { useToolApprovalCard, type ToolApprovalCardProps } from './ToolApprovalCard'

defineOptions({
  name: 'ToolApprovalCard',
})

const props = withDefaults(defineProps<ToolApprovalCardProps>(), {
  codeArgPreview: null,
  hasArgs: false,
  copied: false,
  decidingAction: null,
})

const emit = defineEmits<{
  decide: [decision: 'approved' | 'rejected']
  'copy-code': [code: string]
}>()

const { expanded, toggleExpanded, riskLevel, shortApprovalRef, formatJson } =
  useToolApprovalCard(props)
</script>

<style scoped lang="scss" src="./ToolApprovalCard.scss"></style>
