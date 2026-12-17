<template>
  <div class="api-key-panel">
    <!-- 顶部接入基地址与配额摘要条 -->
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

    <!-- 可展开的多语言接入示例向导 -->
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

    <!-- 仅创建瞬间展示一次的明文安全凭证卡 -->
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

    <!-- 骨架屏加载态（禁止使用旋转图标加载器） -->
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

    <!-- 密钥卡片列表 -->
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

        <!-- 内联单 Key 近期 Trace 审计 -->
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

    <!-- 新建 / 编辑 API 密钥弹窗 -->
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
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { Activity, Copy, KeyRound, Plus, ShieldCheck, Terminal, Trash2 } from 'lucide-vue-next'
import type { SharedApiKeySummary, SharedCreateApiKeyResult } from '@erj/shared'
import {
  type ApiKeyStatsResponse,
  createApiKey,
  deleteApiKey,
  getApiKeyStats,
  listApiKeys,
  revokeApiKey,
  updateApiKey,
} from '@/api/api-keys'
import { type BackendAiModel, getActiveModels } from '@/api/model'
import { useAuthStore } from '@/stores/auth'
import { getApiBaseUrl } from '@/utils/common'

const props = withDefaults(
  defineProps<{
    visible?: boolean
  }>(),
  {
    visible: true,
  },
)

const emit = defineEmits<{
  'keys-changed': []
}>()

const authStore = useAuthStore()

const loading = ref(false)
const submitting = ref(false)
const keys = ref<SharedApiKeySummary[]>([])
const activeChatModels = ref<BackendAiModel[]>([])
const createdPlainResult = ref<SharedCreateApiKeyResult | null>(null)
const showSnippetDrawer = ref(false)
const activeSnippetTab = ref<'curl' | 'python' | 'node' | 'cursor'>('curl')

const expandedKeyId = ref<string>('')
const statsLoading = ref(false)
const statsById = ref<Record<string, ApiKeyStatsResponse>>({})

const editorOpen = ref(false)
const editingKeyId = ref<string | null>(null)
const showAdvancedFields = ref(false)

type ExpiryPreset = 'never' | '30d' | '90d' | '365d'
const expiryPresets: Array<{ key: ExpiryPreset; label: string }> = [
  { key: 'never', label: '长期有效' },
  { key: '30d', label: '30 天' },
  { key: '90d', label: '90 天' },
  { key: '365d', label: '1 年' },
]

const form = reactive<{
  name: string
  expiryPreset: ExpiryPreset
  rpmLimit: number
  creditLimitStr: string
  allowedModels: string[]
}>({
  name: '',
  expiryPreset: 'never',
  rpmLimit: 60,
  creditLimitStr: '',
  allowedModels: [],
})

const gatewayBaseUrl = computed(() => {
  const base = getApiBaseUrl().replace(/\/+$/, '')
  return `${base}/v1`
})

const activeKeyCount = computed(
  () => keys.value.filter((k) => k.isActive && !k.revokedAt).length,
)

const totalRequests = computed(() =>
  keys.value.reduce((sum, k) => sum + (k.requestCount || 0), 0),
)

const totalCreditsUsed = computed(() =>
  keys.value.reduce((sum, k) => sum + (k.creditsUsed || 0), 0),
)

const modelSelectOptions = computed(() =>
  activeChatModels.value.map((m) => ({
    label: `${m.modelName || m.modelId} (${m.modelId})`,
    value: m.modelId,
  })),
)

const snippetTabs: Array<{ key: 'curl' | 'python' | 'node' | 'cursor'; label: string }> = [
  { key: 'curl', label: 'cURL' },
  { key: 'python', label: 'Python SDK' },
  { key: 'node', label: 'Node / TS' },
  { key: 'cursor', label: 'Cursor / ERJ BYOK' },
]

const snippetKeyPlaceholder = computed(
  () => createdPlainResult.value?.plainKey || 'sk-erj-你的个人密钥',
)

const activeSnippetCode = computed(() => {
  const base = gatewayBaseUrl.value
  const apiKey = snippetKeyPlaceholder.value
  if (activeSnippetTab.value === 'python') {
    return `from openai import OpenAI\n\nclient = OpenAI(\n    base_url="${base}",\n    api_key="${apiKey}",\n)\n\nresp = client.chat.completions.create(\n    model="glm-4-flash",\n    messages=[{"role": "user", "content": "你好，请介绍一下你自己"}],\n)\nprint(resp.choices[0].message.content)`
  }
  if (activeSnippetTab.value === 'node') {
    return `import OpenAI from 'openai';\n\nconst client = new OpenAI({\n  baseURL: '${base}',\n  apiKey: '${apiKey}',\n});\n\nconst res = await client.chat.completions.create({\n  model: 'glm-4-flash',\n  messages: [{ role: 'user', content: '你好' }],\n});\nconsole.log(res.choices[0]?.message?.content);`
  }
  if (activeSnippetTab.value === 'cursor') {
    return `Base URL: ${base}\nAPI Key:  ${apiKey}\n推荐模型: z-ai/glm-5.4 或 deepseek-reasoner\n额度查询: GET ${base}/usage (Authorization: Bearer ${apiKey})`
  }
  return `curl ${base}/chat/completions \\\n  -H "Authorization: Bearer ${apiKey}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"glm-4-flash","messages":[{"role":"user","content":"你好"}]}'`
})

const loadKeysAndModels = async () => {
  if (!authStore.isAuthenticated) return
  loading.value = true
  try {
    const [keysRes, modelsRes] = await Promise.all([
      listApiKeys(),
      Promise.resolve(getActiveModels({ category: 'chat' })).catch(() => null),
    ])
    keys.value = Array.isArray(keysRes.data) ? keysRes.data : []
    if (modelsRes && Array.isArray(modelsRes.data)) {
      activeChatModels.value = modelsRes.data
    }
  } finally {
    loading.value = false
  }
}

watch(
  () => props.visible,
  (isOpen) => {
    if (isOpen) {
      void loadKeysAndModels()
    }
  },
)

onMounted(() => {
  if (props.visible) {
    void loadKeysAndModels()
  }
})

const copyText = async (text: string, label: string) => {
  try {
    await navigator.clipboard.writeText(text)
    message.success(`已复制${label}`)
  } catch {
    message.info(`${label}：${text}`)
  }
}

const resolveExpiresIso = (preset: ExpiryPreset): string | null => {
  if (preset === 'never') return null
  const days = preset === '30d' ? 30 : preset === '90d' ? 90 : 365
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
}

const openCreateModal = () => {
  editingKeyId.value = null
  form.name = ''
  form.expiryPreset = 'never'
  form.rpmLimit = 60
  form.creditLimitStr = ''
  form.allowedModels = []
  showAdvancedFields.value = false
  editorOpen.value = true
}

const openEditModal = (item: SharedApiKeySummary) => {
  editingKeyId.value = item.id
  form.name = item.name
  form.expiryPreset = 'never'
  form.rpmLimit = item.rpmLimit || 60
  form.creditLimitStr = item.creditLimit !== null ? String(item.creditLimit) : ''
  form.allowedModels = item.allowedModels ? [...item.allowedModels] : []
  showAdvancedFields.value = true
  editorOpen.value = true
}

const handleSubmitForm = async () => {
  const cleanName = form.name.trim()
  if (!cleanName) {
    message.warning('请输入密钥名称')
    return
  }

  const rawCreditLimit = String(form.creditLimitStr ?? '').trim()
  const parsedCreditLimit = rawCreditLimit
    ? Math.max(1, Math.trunc(Number(rawCreditLimit)))
    : null
  const allowedModels = form.allowedModels.length > 0 ? [...form.allowedModels] : null

  submitting.value = true
  try {
    if (editingKeyId.value) {
      await updateApiKey(editingKeyId.value, {
        name: cleanName,
        rpmLimit: Math.max(1, Math.trunc(form.rpmLimit || 60)),
        creditLimit: parsedCreditLimit,
        allowedModels,
        ...(form.expiryPreset !== 'never' ? { expiresAt: resolveExpiresIso(form.expiryPreset) } : {}),
      })
      message.success('已更新密钥权限配置')
    } else {
      const res = await createApiKey({
        name: cleanName,
        expiresAt: resolveExpiresIso(form.expiryPreset),
        rpmLimit: Math.max(1, Math.trunc(form.rpmLimit || 60)),
        creditLimit: parsedCreditLimit,
        allowedModels,
      })
      createdPlainResult.value = res.data
      showSnippetDrawer.value = true
      message.success('已创建个人 API Key，请立即复制保存明文')
    }
    editorOpen.value = false
    await loadKeysAndModels()
    emit('keys-changed')
  } finally {
    submitting.value = false
  }
}

const handleToggleActive = async (item: SharedApiKeySummary) => {
  const nextActive = !item.isActive
  await updateApiKey(item.id, { isActive: nextActive })
  item.isActive = nextActive
  message.success(nextActive ? '已重新启用密钥' : '已暂停密钥调用')
  emit('keys-changed')
}

const handleRevoke = (item: SharedApiKeySummary) => {
  Modal.confirm({
    title: `吊销密钥「${item.name}」`,
    content: '吊销后该密钥立即永久失效且无法恢复使用，确定继续吗？',
    okText: '确认吊销',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      await revokeApiKey(item.id)
      await loadKeysAndModels()
      message.success('已吊销 API Key')
      emit('keys-changed')
    },
  })
}

const handleDelete = (item: SharedApiKeySummary) => {
  Modal.confirm({
    title: `删除密钥「${item.name}」`,
    content: '删除后该密钥记录与脱敏前缀将从列表中移除，关联的历史积分流水和链路审计不受影响。',
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      await deleteApiKey(item.id)
      keys.value = keys.value.filter((k) => k.id !== item.id)
      message.success('已删除密钥')
      emit('keys-changed')
    },
  })
}

const toggleStats = async (keyId: string) => {
  if (expandedKeyId.value === keyId) {
    expandedKeyId.value = ''
    return
  }
  expandedKeyId.value = keyId
  statsLoading.value = true
  try {
    const res = await getApiKeyStats(keyId, 7)
    statsById.value = { ...statsById.value, [keyId]: res.data }
  } finally {
    statsLoading.value = false
  }
}

const isExpired = (item: SharedApiKeySummary) =>
  Boolean(item.expiresAt && new Date(item.expiresAt).getTime() <= Date.now())

const resolveStatusClass = (item: SharedApiKeySummary) => {
  if (item.revokedAt) return 'is-revoked'
  if (isExpired(item) || !item.isActive) return 'is-paused'
  if (item.creditLimit !== null && item.creditsUsed >= item.creditLimit) return 'is-paused'
  return 'is-live'
}

const resolveStatusLabel = (item: SharedApiKeySummary) => {
  if (item.revokedAt) return '已吊销'
  if (isExpired(item)) return '已过期'
  if (!item.isActive) return '已停用'
  if (item.creditLimit !== null && item.creditsUsed >= item.creditLimit) return '额度已满'
  return '启用中'
}

const formatDate = (iso: string) => {
  try {
    return new Date(iso).toLocaleDateString('zh-CN')
  } catch {
    return iso
  }
}

const formatDateTime = (iso: string) => {
  try {
    return new Date(iso).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}
</script>

<style scoped lang="scss">
.api-key-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.mono-num {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.gateway-overview-bar {
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 14px;
}

.endpoint-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.endpoint-label {
  font-size: 11.5px;
  font-weight: 600;
  color: #64748b;
}

.endpoint-value-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.endpoint-url {
  padding: 4px 9px;
  border-radius: 6px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  color: #111318;
  font-size: 12px;
}

.metrics-strip {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.metric-cell {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.metric-label {
  font-size: 11px;
  color: #64748b;
}

.metric-value {
  font-size: 14px;
  font-weight: 600;
  color: #111318;
}

.create-primary-btn {
  height: 32px;
  padding: 0 13px;
  border: none;
  border-radius: 8px;
  background: #2f75c3;
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: opacity 0.14s ease;
}

.create-primary-btn:hover {
  opacity: 0.92;
}

.mini-ghost-btn {
  height: 26px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid #dbe2ea;
  background: #ffffff;
  color: #334155;
  font-size: 11.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}

.mini-ghost-btn:hover {
  border-color: #2f75c3;
  color: #2f75c3;
}

.snippet-card {
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.snippet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.snippet-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.snippet-tab {
  height: 26px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid #e2e8f0;
  background: transparent;
  color: #64748b;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.snippet-tab.active {
  border-color: #2f75c3;
  background: #eff6ff;
  color: #2f75c3;
}

.snippet-pre {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px solid #eef2f6;
  font-size: 12px;
  line-height: 1.55;
  color: #1e293b;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.reveal-secret-card {
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid #a7f3d0;
  border-left: 3.5px solid #059669;
  background: #ecfdf5;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.reveal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.reveal-title-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  color: #065f46;
  font-size: 13px;
}

.reveal-icon {
  color: #059669;
}

.reveal-warn-pill {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 5px;
  background: #ffffff;
  color: #047857;
}

.reveal-key-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.reveal-key-code {
  flex: 1;
  padding: 8px 11px;
  border-radius: 7px;
  border: 1px solid #6ee7b7;
  background: #ffffff;
  color: #111318;
  font-size: 12.5px;
  word-break: break-all;
}

.copy-secret-btn {
  height: 34px;
  padding: 0 12px;
  border: none;
  border-radius: 7px;
  background: #059669;
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  flex-shrink: 0;
}

.skeleton-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.skeleton-row,
.skeleton-line {
  border-radius: 10px;
  background: linear-gradient(90deg, #f1f5f9 0%, #e2e8f0 50%, #f1f5f9 100%);
  background-size: 200% 100%;
  animation: erj-api-shimmer 1.4s ease-in-out infinite;
}

.skeleton-row {
  height: 92px;
}

.skeleton-line {
  height: 32px;
}

@keyframes erj-api-shimmer {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

.empty-keys-card {
  padding: 32px 18px;
  border-radius: 12px;
  border: 1px dashed #cbd5e1;
  background: #ffffff;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
}

.empty-icon {
  color: #64748b;
}

.empty-title {
  font-size: 14px;
  font-weight: 600;
  color: #111318;
}

.empty-desc {
  font-size: 12.5px;
  color: #64748b;
  max-width: 440px;
  line-height: 1.5;
}

.key-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.key-card {
  padding: 13px 15px;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  border-left: 3px solid #059669;
  background: #ffffff;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.key-card.is-paused {
  border-left-color: #d97706;
}

.key-card.is-revoked {
  border-left-color: #94a3b8;
  opacity: 0.78;
}

.key-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.key-identity {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.key-name {
  font-size: 14px;
  font-weight: 600;
  color: #111318;
}

.status-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 5px;
}

.status-badge.is-live {
  background: #ecfdf5;
  color: #047857;
}

.status-badge.is-paused {
  background: #fffbeb;
  color: #b45309;
}

.status-badge.is-revoked {
  background: #f1f5f9;
  color: #64748b;
}

.key-mask {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 5px;
  background: #f8fafc;
  color: #475569;
}

.key-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.row-action-btn {
  height: 26px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #475569;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.row-action-btn:hover {
  background: #f8fafc;
  color: #111318;
}

.row-action-btn.is-warn:hover {
  border-color: #f59e0b;
  color: #b45309;
}

.row-action-btn.is-danger:hover {
  border-color: #ef4444;
  color: #dc2626;
}

.key-meta-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
}

.meta-chip {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
}

.meta-k {
  color: #64748b;
}

.meta-v {
  color: #1e293b;
  font-weight: 500;
}

.key-last-seen {
  font-size: 11.5px;
  color: #64748b;
}

.key-audit-drawer {
  padding-top: 8px;
  border-top: 1px solid #f1f5f9;
}

.audit-empty {
  font-size: 12px;
  color: #64748b;
}

.audit-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.audit-row {
  padding: 6px 10px;
  border-radius: 6px;
  background: #f8fafc;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11.5px;
}

.trace-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #059669;
  flex-shrink: 0;
}

.trace-dot.st-failed {
  background: #dc2626;
}

.trace-dot.st-aborted {
  background: #d97706;
}

.trace-id {
  color: #2f75c3;
}

.trace-title {
  flex: 1;
  color: #1e293b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.trace-tokens,
.trace-credits,
.trace-ms {
  color: #64748b;
}

.key-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 4px;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-label {
  font-size: 12.5px;
  font-weight: 600;
  color: #334155;
}

.form-input {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid #cbd5e1;
  font-size: 13px;
  color: #111318;
  outline: none;
}

.form-input:focus {
  border-color: #2f75c3;
}

.preset-chips {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.preset-btn {
  height: 28px;
  padding: 0 11px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #475569;
  font-size: 12px;
  cursor: pointer;
}

.preset-btn.active {
  border-color: #2f75c3;
  background: #eff6ff;
  color: #2f75c3;
  font-weight: 600;
}

.advanced-toggle-btn {
  align-self: flex-start;
  border: none;
  background: transparent;
  padding: 0;
  color: #2f75c3;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.advanced-box {
  padding: 12px;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.advanced-row-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
</style>
