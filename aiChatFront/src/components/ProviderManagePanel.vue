<template>
  <div class="provider-manage-panel">
    <div class="toolbar">
      <div class="filter-group">
        <a-input-search
          v-model:value="searchKeyword"
          placeholder="搜索供应商名称或接口地址..."
          size="small"
          style="width: 240px;"
          allow-clear
        />
        <span class="provider-summary">
          共 <strong>{{ providers.length }}</strong> 家 · 动态
          <strong>{{ dynamicCount }}</strong> 家
        </span>
      </div>

      <div class="action-group">
        <a-button
          type="primary"
          size="small"
          @click="openCreateModal"
        >
          <template #icon><PlusOutlined /></template>
          新增动态供应商
        </a-button>

        <a-button
          size="small"
          :loading="loading"
          @click="fetchProviders"
        >
          <template #icon><ReloadOutlined /></template>
          刷新
        </a-button>
      </div>
    </div>

    <a-table
      :data-source="filteredProviders"
      :columns="columns"
      :loading="loading"
      row-key="id"
      size="middle"
      :pagination="{ pageSize: 8, showTotal: (total: number) => `共 ${total} 家供应商` }"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'name'">
          <div class="provider-name-cell">
            <span class="provider-title">{{ record.name }}</span>
            <span v-if="record.description" class="provider-desc">{{ record.description }}</span>
          </div>
        </template>

        <template v-else-if="column.key === 'adapterType'">
          <span
            :class="[
              'erj-pill',
              record.adapterType === 'openai_compatible' ? 'erj-pill-accent' : 'erj-pill-slate',
            ]"
          >
            {{ record.adapterType === 'openai_compatible' ? '动态 OpenAI' : '内置环境变量' }}
          </span>
        </template>

        <template v-else-if="column.key === 'baseUrl'">
          <span
            v-if="record.adapterType === 'openai_compatible' && record.baseUrl"
            class="mono-url"
            :title="record.baseUrl"
          >
            {{ record.baseUrl }}
          </span>
          <span v-else class="muted-text">服务端 .env 托管</span>
        </template>

        <template v-else-if="column.key === 'credential'">
          <div class="credential-cell">
            <template v-if="record.adapterType === 'openai_compatible'">
              <span v-if="record.hasApiKey" class="erj-pill erj-pill-mint mono-tag">
                {{ record.apiKeyMasked || '已加密存储' }}
              </span>
              <span v-else class="erj-pill erj-pill-coral">未配置密钥</span>
            </template>
            <template v-else>
              <span :class="['erj-pill', record.isConfigured ? 'erj-pill-mint' : 'erj-pill-slate']">
                {{ record.isConfigured ? '环境变量已就绪' : '环境变量未启用' }}
              </span>
            </template>
          </div>
        </template>

        <template v-else-if="column.key === 'modelCount'">
          <span class="mono-num">{{ record.modelCount }}</span>
        </template>

        <template v-else-if="column.key === 'isActive'">
          <a-switch
            size="small"
            :checked="record.isActive"
            :loading="updatingIds.has(record.id)"
            @change="(checked: boolean | string | number) => handleToggleActive(record, Boolean(checked))"
          />
        </template>

        <template v-else-if="column.key === 'actions'">
          <div class="action-cell">
            <template v-if="record.adapterType === 'openai_compatible'">
              <a-button
                type="link"
                size="small"
                :loading="testingIds.has(record.id)"
                @click="handleTestConnection(record)"
              >
                测试
              </a-button>

              <a-button
                type="link"
                size="small"
                @click="openImportModal(record)"
              >
                同步模型
              </a-button>

              <a-button
                type="link"
                size="small"
                @click="openEditModal(record)"
              >
                编辑
              </a-button>

              <a-popconfirm
                title="删除供应商将级联清理其关联的全部模型，确认继续？"
                ok-text="确认删除"
                cancel-text="取消"
                @confirm="handleDeleteProvider(record)"
              >
                <a-button type="link" size="small" danger>删除</a-button>
              </a-popconfirm>
            </template>
            <span v-else class="muted-text">内置只读</span>
          </div>
        </template>
      </template>
    </a-table>

    <ProviderFormModal
      v-model:open="showFormModal"
      :editing-provider="editingProvider"
      @saved="handleProviderSaved"
    />

    <UpstreamModelImportModal
      v-model:open="showImportModal"
      :provider="importingProvider"
      @imported="handleModelsImported"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons-vue'
import {
  deleteProvider,
  getAdminProviders,
  testProviderConnection,
  updateProvider,
  type AdminAiProvider,
} from '@/api/model'
import ProviderFormModal from './ProviderFormModal.vue'
import UpstreamModelImportModal from './UpstreamModelImportModal.vue'

const emit = defineEmits<{
  (e: 'providers-changed'): void
  (e: 'models-imported'): void
}>()

const columns = [
  { title: '供应商', key: 'name', width: 200 },
  { title: '接入方式', key: 'adapterType', width: 120 },
  { title: '接口地址', key: 'baseUrl', ellipsis: true },
  { title: '凭据状态', key: 'credential', width: 165 },
  { title: '模型数', key: 'modelCount', width: 76, align: 'center' as const },
  { title: '启用', key: 'isActive', width: 76, align: 'center' as const },
  { title: '操作', key: 'actions', width: 225, align: 'center' as const },
]

const loading = ref(false)
const providers = ref<AdminAiProvider[]>([])
const searchKeyword = ref('')
const updatingIds = reactive(new Set<string>())
const testingIds = reactive(new Set<string>())

const showFormModal = ref(false)
const editingProvider = ref<AdminAiProvider | null>(null)
const showImportModal = ref(false)
const importingProvider = ref<AdminAiProvider | null>(null)

const dynamicCount = computed(
  () => providers.value.filter((item) => item.adapterType === 'openai_compatible').length,
)

const filteredProviders = computed(() => {
  const kw = searchKeyword.value.trim().toLowerCase()
  if (!kw) return providers.value
  return providers.value.filter(
    (item) =>
      item.name.toLowerCase().includes(kw) ||
      (item.baseUrl || '').toLowerCase().includes(kw) ||
      (item.description || '').toLowerCase().includes(kw),
  )
})

const fetchProviders = async () => {
  loading.value = true
  try {
    const res = await getAdminProviders()
    if (res.code === 0 && Array.isArray(res.data)) {
      providers.value = res.data
    }
  } catch {
    // 全局请求拦截器已负责错误提示
  } finally {
    loading.value = false
  }
}

defineExpose({ fetchProviders })

onMounted(() => {
  fetchProviders()
})

const openCreateModal = () => {
  editingProvider.value = null
  showFormModal.value = true
}

const openEditModal = (provider: AdminAiProvider) => {
  editingProvider.value = provider
  showFormModal.value = true
}

const openImportModal = (provider: AdminAiProvider) => {
  importingProvider.value = provider
  showImportModal.value = true
}

const handleProviderSaved = () => {
  fetchProviders()
  emit('providers-changed')
}

const handleModelsImported = () => {
  fetchProviders()
  emit('models-imported')
}

const handleToggleActive = async (record: AdminAiProvider, nextActive: boolean) => {
  updatingIds.add(record.id)
  const previous = record.isActive
  record.isActive = nextActive

  try {
    const res = await updateProvider(record.id, { isActive: nextActive })
    if (res.code === 0) {
      message.success(`已${nextActive ? '启用' : '停用'}供应商: ${record.name}`)
      window.dispatchEvent(new CustomEvent('aichat:models-updated'))
      emit('providers-changed')
    } else {
      record.isActive = previous
    }
  } catch {
    record.isActive = previous
  } finally {
    updatingIds.delete(record.id)
  }
}

const handleTestConnection = async (record: AdminAiProvider) => {
  testingIds.add(record.id)
  try {
    const res = await testProviderConnection({ providerId: record.id })
    if (res.code === 0 && res.data) {
      if (res.data.ok) {
        message.success(
          `${record.name} 连通正常 (${res.data.latencyMs}ms · ${res.data.modelCount} 个模型)`,
        )
      } else {
        message.error(
          `${record.name} 连接失败: ${res.data.errorMessage || '请检查配置'}`,
        )
      }
    }
  } catch {
    // 全局请求拦截器已负责错误提示
  } finally {
    testingIds.delete(record.id)
  }
}

const handleDeleteProvider = async (record: AdminAiProvider) => {
  try {
    const res = await deleteProvider(record.id)
    if (res.code === 0) {
      message.success(`已删除供应商: ${record.name}`)
      window.dispatchEvent(new CustomEvent('aichat:models-updated'))
      fetchProviders()
      emit('providers-changed')
    }
  } catch {
    // 全局请求拦截器已负责错误提示
  }
}
</script>

<style scoped>
.provider-manage-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 420px;
  font-family: var(--erj-font-body);
}

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.filter-group {
  display: flex;
  align-items: center;
  gap: 12px;
}

.provider-summary {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.action-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.provider-name-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.provider-title {
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.provider-desc {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.erj-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: var(--erj-radius-full);
  font-size: 11px;
  font-weight: 500;
  border: 1px solid var(--erj-border);
}

.erj-pill-accent {
  background: var(--erj-accent-soft);
  color: var(--erj-accent-hover);
  border-color: var(--erj-accent-border);
}

.erj-pill-mint {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
  border-color: #a7f3d0;
}

.erj-pill-coral {
  background: var(--erj-coral-soft);
  color: var(--erj-error);
  border-color: #fecaca;
}

.erj-pill-slate {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  border-color: var(--erj-border);
}

.mono-url,
.mono-tag,
.mono-num {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.mono-url {
  font-size: 12px;
  color: var(--erj-ink-secondary);
}

.mono-tag {
  font-size: 11px;
}

.muted-text {
  font-size: 12px;
  color: var(--erj-ink-subtle);
}

.credential-cell {
  display: flex;
  align-items: center;
}

.action-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
}
</style>
