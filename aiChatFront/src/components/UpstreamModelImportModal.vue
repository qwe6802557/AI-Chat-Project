<template>
  <a-modal
    :open="open"
    :title="`从上游同步模型 · ${provider?.name || ''}`"
    width="940px"
    :confirm-loading="importing"
    :ok-text="selectedRows.length > 0 ? `导入已选 (${selectedRows.length})` : '导入模型'"
    cancel-text="取消"
    destroy-on-close
    @update:open="emit('update:open', $event)"
    @ok="handleImport"
  >
    <div class="import-container">
      <div class="import-toolbar">
        <div class="toolbar-left">
          <a-input-search
            v-model:value="searchKeyword"
            placeholder="筛选上游模型 ID..."
            size="small"
            style="width: 240px;"
            allow-clear
          />
          <a-checkbox v-model:checked="onlyShowNew">仅显示未导入</a-checkbox>
          <span class="summary-meta">
            上游共 <strong class="mono-text">{{ rows.length }}</strong> 个 · 已勾选
            <strong class="mono-text">{{ selectedRows.length }}</strong> 个
          </span>
        </div>

        <a-button size="small" :loading="loading" @click="loadUpstreamModels">
          <template #icon><ReloadOutlined /></template>
          重新拉取
        </a-button>
      </div>

      <a-alert
        v-if="loadError"
        type="error"
        show-icon
        :message="loadError"
      />

      <a-table
        :data-source="filteredRows"
        :columns="columns"
        :loading="loading"
        row-key="upstreamId"
        size="small"
        :pagination="{ pageSize: 8, showTotal: (total: number) => `共 ${total} 项` }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'selected'">
            <a-checkbox v-model:checked="record.selected" />
          </template>

          <template v-else-if="column.key === 'upstreamId'">
            <div class="upstream-id-cell">
              <code class="mono-code">{{ record.upstreamId }}</code>
              <span v-if="record.alreadyExists" class="conflict-tag">
                站内已存在
              </span>
            </div>
          </template>

          <template v-else-if="column.key === 'modelName'">
            <a-input
              v-model:value="record.modelName"
              size="small"
              placeholder="展示名称"
            />
          </template>

          <template v-else-if="column.key === 'modelId'">
            <a-input
              v-model:value="record.modelId"
              size="small"
              class="mono-input"
              placeholder="站内唯一 ID"
            />
          </template>

          <template v-else-if="column.key === 'supportsReasoning'">
            <a-switch v-model:checked="record.supportsReasoning" size="small" />
          </template>

          <template v-else-if="column.key === 'supportsVision'">
            <a-switch v-model:checked="record.supportsVision" size="small" />
          </template>

          <template v-else-if="column.key === 'creditCost'">
            <a-input-number
              v-model:value="record.creditCost"
              size="small"
              :min="0"
              :max="10000"
              style="width: 82px;"
            />
          </template>
        </template>
      </a-table>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { ReloadOutlined } from '@ant-design/icons-vue'
import {
  batchCreateModels,
  fetchProviderModels,
  type AdminAiProvider,
  type BackendAiModel,
} from '@/api/model'

interface ImportDraftRow {
  upstreamId: string
  alreadyExists: boolean
  selected: boolean
  modelName: string
  modelId: string
  supportsReasoning: boolean
  supportsVision: boolean
  creditCost: number
}

const props = defineProps<{
  open: boolean
  provider: AdminAiProvider | null
}>()

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
  (e: 'imported', models: BackendAiModel[]): void
}>()

const columns = [
  { title: '选', key: 'selected', width: 46, align: 'center' as const },
  { title: '上游模型 ID', key: 'upstreamId', width: 220 },
  { title: '展示名称', key: 'modelName', width: 170 },
  { title: '站内 Model ID', key: 'modelId', width: 200 },
  { title: '思考', key: 'supportsReasoning', width: 66, align: 'center' as const },
  { title: '视觉', key: 'supportsVision', width: 66, align: 'center' as const },
  { title: '预占积分', key: 'creditCost', width: 100, align: 'center' as const },
]

const loading = ref(false)
const importing = ref(false)
const loadError = ref('')
const searchKeyword = ref('')
const onlyShowNew = ref(false)
const rows = ref<ImportDraftRow[]>([])

const suggestAliasId = (providerName: string, upstreamId: string): string => {
  const slug = providerName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')
  if (!slug || upstreamId.toLowerCase().startsWith(`${slug}/`)) {
    return upstreamId
  }
  return `${slug}/${upstreamId}`
}

const inferDefaults = (id: string) => {
  const lower = id.toLowerCase()
  const isFree = lower.includes('free')
  const supportsReasoning = /reason|thinking|-r1\b|glm-5|kimi-k|deepseek-v4|sensenova-6/i.test(id)
  const supportsVision =
    /vl|vision|omni|glm-5\.4|glm-5\.3-flash|qwen4|qwen3\.[5678]-(plus|flash|max|397b)|minimax-m[34]|doubao-seed-2|kimi-k(2\.[67]|3)|step-5|deepseek-v4\.1|hy4|sensenova-6|mimo-v2\.6|claude|gpt-(4o|5|6)|gemini/i.test(
      id,
    )
  return {
    supportsReasoning,
    supportsVision,
    creditCost: isFree ? 0 : 100,
  }
}

const loadUpstreamModels = async () => {
  if (!props.provider) return
  loading.value = true
  loadError.value = ''

  try {
    const res = await fetchProviderModels({ providerId: props.provider.id })
    if (res.code === 0 && res.data) {
      const providerName = props.provider.name
      rows.value = res.data.models.map((item) => {
        const defaults = inferDefaults(item.id)
        const modelId = item.alreadyExists
          ? suggestAliasId(providerName, item.id)
          : item.id

        return {
          upstreamId: item.id,
          alreadyExists: item.alreadyExists,
          selected: false,
          modelName: item.id,
          modelId,
          supportsReasoning: defaults.supportsReasoning,
          supportsVision: defaults.supportsVision,
          creditCost: defaults.creditCost,
        }
      })
    } else {
      loadError.value = res.message || '拉取上游模型失败'
    }
  } catch (err: unknown) {
    loadError.value = err instanceof Error && err.message ? err.message : '拉取上游模型失败'
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.open, props.provider?.id] as const,
  ([isOpen, providerId]) => {
    if (isOpen && providerId) {
      searchKeyword.value = ''
      rows.value = []
      loadUpstreamModels()
    }
  },
  { immediate: true },
)

const filteredRows = computed(() => {
  const kw = searchKeyword.value.trim().toLowerCase()
  return rows.value.filter((row) => {
    if (onlyShowNew.value && row.alreadyExists) return false
    if (!kw) return true
    return (
      row.upstreamId.toLowerCase().includes(kw) ||
      row.modelId.toLowerCase().includes(kw) ||
      row.modelName.toLowerCase().includes(kw)
    )
  })
})

const selectedRows = computed(() => rows.value.filter((row) => row.selected))

const handleImport = async () => {
  if (!props.provider) return
  if (selectedRows.value.length === 0) {
    message.warning('请至少勾选一个要导入的模型')
    return
  }

  importing.value = true
  try {
    const res = await batchCreateModels({
      providerId: props.provider.id,
      models: selectedRows.value.map((row) => ({
        modelName: row.modelName.trim() || row.upstreamId,
        modelId: row.modelId.trim() || row.upstreamId,
        upstreamModelId: row.upstreamId,
        category: 'chat',
        supportsReasoning: row.supportsReasoning,
        supportsVision: row.supportsVision,
        creditCost: row.creditCost,
      })),
    })

    if (res.code === 0 && res.data) {
      message.success(`成功导入 ${res.data.length} 个模型`)
      window.dispatchEvent(new CustomEvent('aichat:models-updated'))
      emit('imported', res.data)
      emit('update:open', false)
    }
  } catch {
    // 全局请求拦截器已负责错误提示
  } finally {
    importing.value = false
  }
}
</script>

<style scoped>
.import-container {
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-family: var(--erj-font-body);
}

.import-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.toolbar-left {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.summary-meta {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.mono-text,
.mono-code,
.mono-input {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.mono-code {
  font-size: 12px;
  color: var(--erj-ink-primary);
}

.upstream-id-cell {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.conflict-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-amber-soft);
  border: 1px solid #fde68a;
  color: #92400e;
  font-size: 11px;
  font-weight: 500;
  margin: 0;
}
</style>
