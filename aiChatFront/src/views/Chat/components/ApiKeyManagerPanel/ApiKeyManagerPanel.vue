<template>
  <div class="api-key-panel">
    <section class="gateway-overview-bar">
      <div class="endpoint-box">
        <span class="endpoint-label">OpenAI 兼容接入端点</span>
        <div class="endpoint-value-row">
          <code class="endpoint-url mono-num">{{ gatewayBaseUrl }}</code>
          <button type="button" class="mini-ghost-btn" @click="copyText(gatewayBaseUrl, '接入基地址')">
            <Copy :size="12" :stroke-width="1.6" />
            <span>复制</span>
          </button>
          <button type="button" class="mini-ghost-btn" @click="showSnippetDrawer = !showSnippetDrawer">
            <Terminal :size="12" :stroke-width="1.6" />
            <span>{{ showSnippetDrawer ? '收起示例' : '接入示例' }}</span>
          </button>
        </div>
      </div>

      <div class="metrics-strip">
        <div class="metric-cell">
          <span class="metric-label">活跃密钥</span>
          <strong class="metric-value mono-num">{{ activeKeyCount }}</strong>
        </div>
        <div class="metric-cell">
          <span class="metric-label">累计调用</span>
          <strong class="metric-value mono-num">{{ totalRequests.toLocaleString() }}</strong>
        </div>
        <div class="metric-cell">
          <span class="metric-label">网关消耗</span>
          <strong class="metric-value mono-num">{{ totalCreditsUsed.toLocaleString() }} 积分</strong>
        </div>
        <button type="button" class="create-primary-btn" @click="openCreateModal">
          <Plus :size="13.5" :stroke-width="1.9" />
          <span>新建密钥</span>
        </button>
      </div>
    </section>

    <section v-if="showSnippetDrawer" class="snippet-card" aria-label="多语言 SDK 接入示例">
      <div class="snippet-head">
        <div class="snippet-tabs" role="tablist">
          <button
            v-for="tab in snippetTabs"
            :key="tab.key"
            type="button"
            :class="['snippet-tab', { active: activeSnippetTab === tab.key }]"
            @click="activeSnippetTab = tab.key"
          >
            {{ tab.label }}
          </button>
        </div>
        <button type="button" class="mini-ghost-btn" @click="copyText(activeSnippetCode, '代码示例')">
          <Copy :size="12" :stroke-width="1.6" />
          <span>复制代码</span>
        </button>
      </div>
      <pre class="snippet-pre mono-num">{{ activeSnippetCode }}</pre>
    </section>

    <section v-if="createdPlainResult" class="reveal-secret-card" aria-label="新密钥只显一次凭证">
      <div class="reveal-head">
        <div class="reveal-title-group">
          <ShieldCheck :size="15" :stroke-width="1.8" class="reveal-icon" />
          <strong>密钥「{{ createdPlainResult.key.name }}」已签发</strong>
          <span class="reveal-warn-pill">仅展示这一次明文，关闭后无法再次找回</span>
        </div>
        <button type="button" class="mini-ghost-btn" @click="createdPlainResult = null">
          已妥善保存，关闭
        </button>
      </div>

      <div class="reveal-key-row">
        <code class="reveal-key-code mono-num">{{ createdPlainResult.plainKey }}</code>
        <button
          type="button"
          class="copy-secret-btn"
          @click="copyText(createdPlainResult.plainKey, 'API 密钥明文')"
        >
          <Copy :size="12.5" :stroke-width="1.7" />
          <span>复制密钥</span>
        </button>
      </div>
    </section>

    <div v-if="loading && keys.length === 0" class="skeleton-stack" aria-busy="true">
      <div class="skeleton-row" />
      <div class="skeleton-row" />
    </div>

    <div v-else-if="keys.length === 0" class="empty-keys-card">
      <KeyRound :size="20" :stroke-width="1.5" class="empty-icon" />
      <div class="empty-title">暂无个人 API Key</div>
      <div class="empty-desc">
        创建个人 <code>sk-erj-*</code> 密钥后，可将统一模型路由与账户积分能力接入 Cursor、ERJ Code BYOK 或 OpenAI SDK。
      </div>
      <button type="button" class="create-primary-btn" @click="openCreateModal">
        <Plus :size="13.5" :stroke-width="1.9" />
        <span>创建第一把 API Key</span>
      </button>
    </div>

    <div v-else class="key-list">
      <article
        v-for="item in keys"
        :key="item.id"
        :class="['key-card', resolveStatusClass(item)]"
      >
        <div class="key-top-row">
          <div class="key-identity">
            <span class="key-name">{{ item.name }}</span>
            <span :class="['status-badge', resolveStatusClass(item)]">
              {{ resolveStatusLabel(item) }}
            </span>
            <code class="key-mask mono-num">{{ item.keyPrefix }}</code>
          </div>

          <div class="key-actions">
            <button type="button" class="row-action-btn" @click="toggleStats(item.id)">
              <Activity :size="12" :stroke-width="1.6" />
              <span>{{ expandedKeyId === item.id ? '收起审计' : '审计日志' }}</span>
            </button>
            <button
              v-if="!item.revokedAt"
              type="button"
              class="row-action-btn"
              @click="openEditModal(item)"
            >
              编辑
            </button>
            <button
              v-if="!item.revokedAt"
              type="button"
              class="row-action-btn"
              @click="handleToggleActive(item)"
            >
              {{ item.isActive ? '停用' : '启用' }}
            </button>
            <button
              v-if="!item.revokedAt"
              type="button"
              class="row-action-btn is-warn"
              @click="handleRevoke(item)"
            >
              吊销
            </button>
            <button
              type="button"
              class="row-action-btn is-danger"
              @click="handleDelete(item)"
            >
              <Trash2 :size="12" :stroke-width="1.6" />
            </button>
          </div>
        </div>

        <div class="key-meta-grid mono-num">
          <div class="meta-chip">
            <span class="meta-k">请求</span>
            <span class="meta-v">{{ item.requestCount.toLocaleString() }} 次</span>
          </div>
          <div class="meta-chip">
            <span class="meta-k">Token</span>
            <span class="meta-v">
              {{ (item.totalPromptTokens + item.totalCompletionTokens).toLocaleString() }}
            </span>
          </div>
          <div class="meta-chip">
            <span class="meta-k">积分预算</span>
            <span class="meta-v">
              {{ item.creditsUsed.toLocaleString() }}
              {{ item.creditLimit ? ` / ${item.creditLimit.toLocaleString()}` : '（无封顶）' }}
            </span>
          </div>
          <div class="meta-chip">
            <span class="meta-k">速率</span>
            <span class="meta-v">{{ item.rpmLimit }} RPM</span>
          </div>
          <div class="meta-chip">
            <span class="meta-k">模型范围</span>
            <span class="meta-v">
              {{ item.allowedModels?.length ? `限制 ${item.allowedModels.length} 个` : '全部激活模型' }}
            </span>
          </div>
          <div class="meta-chip">
            <span class="meta-k">有效期</span>
            <span class="meta-v">{{ item.expiresAt ? formatDate(item.expiresAt) : '长期有效' }}</span>
          </div>
        </div>

        <div v-if="item.lastUsedAt" class="key-last-seen mono-num">
          最近调用：{{ formatDateTime(item.lastUsedAt) }}
          <template v-if="item.lastUsedIp"> · IP {{ item.lastUsedIp }}</template>
        </div>

        <div v-if="expandedKeyId === item.id" class="key-audit-drawer">
          <div v-if="statsLoading" class="skeleton-line" />
          <div
            v-else-if="!(statsById[item.id]?.recentTraces?.length)"
            class="audit-empty"
          >
            近 7 天暂无通过该密钥发起的网关调用链路记录。
          </div>
          <div v-else class="audit-list">
            <div
              v-for="trace in (statsById[item.id]?.recentTraces ?? []).slice(0, 6)"
              :key="trace.id"
              class="audit-row mono-num"
            >
              <span :class="['trace-dot', `st-${trace.status}`]" />
              <span class="trace-id">{{ trace.traceId }}</span>
              <span class="trace-title">{{ trace.title || 'API 网关推理' }}</span>
              <span class="trace-tokens">
                {{ (trace.totalPromptTokens + trace.totalCompletionTokens).toLocaleString() }} tok
              </span>
              <span class="trace-credits">-{{ trace.totalCredits }} 积分</span>
              <span class="trace-ms">{{ trace.durationMs }}ms</span>
            </div>
          </div>
        </div>
      </article>
    </div>

    <a-modal
      v-model:open="editorOpen"
      :title="editingKeyId ? '编辑 API 密钥权限与限额' : '新建个人 API Key'"
      :confirm-loading="submitting"
      ok-text="确认保存"
      cancel-text="取消"
      :width="520"
      @ok="handleSubmitForm"
    >
      <div class="key-form">
        <label class="form-group">
          <span class="form-label">密钥名称 *</span>
          <input
            v-model="form.name"
            type="text"
            maxlength="64"
            class="form-input"
            placeholder="例如：Cursor IDE / ERJ Code BYOK / 自动化脚本"
          />
        </label>

        <div class="form-group">
          <span class="form-label">有效期预设</span>
          <div class="preset-chips">
            <button
              v-for="preset in expiryPresets"
              :key="preset.key"
              type="button"
              :class="['preset-btn', { active: form.expiryPreset === preset.key }]"
              @click="form.expiryPreset = preset.key"
            >
              {{ preset.label }}
            </button>
          </div>
        </div>

        <button
          type="button"
          class="advanced-toggle-btn"
          @click="showAdvancedFields = !showAdvancedFields"
        >
          <span>{{ showAdvancedFields ? '收起高级安全护栏' : '展开高级安全护栏（限流 / 预算 / 模型白名单）' }}</span>
        </button>

        <div v-if="showAdvancedFields" class="advanced-box">
          <div class="advanced-row-2">
            <label class="form-group">
              <span class="form-label">每分钟速率上限 (RPM)</span>
              <input
                v-model.number="form.rpmLimit"
                type="number"
                min="1"
                max="1200"
                class="form-input mono-num"
              />
            </label>

            <label class="form-group">
              <span class="form-label">单 Key 积分预算上限（留空不封顶）</span>
              <input
                v-model="form.creditLimitStr"
                type="number"
                min="1"
                placeholder="例如：500"
                class="form-input mono-num"
              />
            </label>
          </div>

          <label class="form-group">
            <span class="form-label">可用模型白名单（留空代表全部已启用模型）</span>
            <a-select
              v-model:value="form.allowedModels"
              mode="multiple"
              allow-clear
              placeholder="选择允许调用的模型，留空不限制"
              style="width: 100%"
              :options="modelSelectOptions"
            />
          </label>
        </div>
      </div>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { Activity, Copy, KeyRound, Plus, ShieldCheck, Terminal, Trash2 } from 'lucide-vue-next'
import { useApiKeyManagerPanel } from './ApiKeyManagerPanel'
import type { ApiKeyManagerPanelProps } from './ApiKeyManagerPanel.types'

defineOptions({
  name: 'ApiKeyManagerPanel',
})

const props = withDefaults(defineProps<ApiKeyManagerPanelProps>(), {
  visible: true,
})

const emit = defineEmits<{
  'keys-changed': []
}>()

const {
  loading,
  submitting,
  keys,
  createdPlainResult,
  showSnippetDrawer,
  activeSnippetTab,
  expandedKeyId,
  statsLoading,
  statsById,
  editorOpen,
  editingKeyId,
  showAdvancedFields,
  expiryPresets,
  snippetTabs,
  form,
  gatewayBaseUrl,
  activeKeyCount,
  totalRequests,
  totalCreditsUsed,
  modelSelectOptions,
  activeSnippetCode,
  copyText,
  openCreateModal,
  openEditModal,
  handleSubmitForm,
  handleToggleActive,
  handleRevoke,
  handleDelete,
  toggleStats,
  resolveStatusClass,
  resolveStatusLabel,
  formatDate,
  formatDateTime,
} = useApiKeyManagerPanel(props, () => emit('keys-changed'))
</script>

<style lang="scss" scoped src="./ApiKeyManagerPanel.scss"></style>
