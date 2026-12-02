<template>
  <a-modal
    :open="open"
    :title="isEdit ? `编辑供应商 · ${editingProvider?.name || ''}` : '新增动态 OpenAI 兼容供应商'"
    width="560px"
    :confirm-loading="saving"
    ok-text="保存配置"
    cancel-text="取消"
    destroy-on-close
    @update:open="emit('update:open', $event)"
    @ok="handleSubmit"
  >
    <div class="provider-form-body">
      <div v-if="!isEdit" class="preset-section">
        <div class="section-label">快捷接入模板</div>
        <div class="preset-pills">
          <button
            v-for="preset in DYNAMIC_PROVIDER_PRESETS"
            :key="preset.key"
            type="button"
            class="preset-pill"
            :class="{ active: activePresetKey === preset.key }"
            @click="applyPreset(preset)"
          >
            {{ preset.label }}
          </button>
        </div>
      </div>

      <a-form layout="vertical" class="compact-form">
        <div class="form-row-two">
          <a-form-item
            label="供应商名称"
            required
            :validate-status="errors.name ? 'error' : undefined"
            :help="errors.name"
          >
            <a-input
              v-model:value="formState.name"
              placeholder="例如 Qiniu"
              @input="errors.name = ''"
            />
          </a-form-item>

          <a-form-item label="启用状态">
            <div class="switch-field">
              <a-switch
                v-model:checked="formState.isActive"
                checked-children="启用"
                un-checked-children="停用"
              />
              <span class="switch-hint">停用后关联模型将对终端隐藏</span>
            </div>
          </a-form-item>
        </div>

        <a-form-item
          label="OpenAI 兼容 Base URL"
          required
          :validate-status="errors.baseUrl ? 'error' : undefined"
          :help="errors.baseUrl || '需包含协议与版本路径，例如 https://api.qnaigc.com/v1'"
        >
          <a-input
            v-model:value="formState.baseUrl"
            class="mono-input"
            placeholder="https://api.qnaigc.com/v1"
            @input="errors.baseUrl = ''"
          />
        </a-form-item>

        <a-form-item
          label="API Key"
          :required="!isEdit"
          :validate-status="errors.apiKey ? 'error' : undefined"
          :help="apiKeyHelperText"
        >
          <a-input-password
            v-model:value="formState.apiKey"
            class="mono-input"
            :placeholder="isEdit ? '留空表示保持原有密钥不变' : 'sk-...'"
            autocomplete="new-password"
            @input="errors.apiKey = ''"
          />
        </a-form-item>

        <a-form-item
          label="官网或控制台地址（可选）"
          :validate-status="errors.website ? 'error' : undefined"
          :help="errors.website"
        >
          <a-input
            v-model:value="formState.website"
            class="mono-input"
            placeholder="https://portal.qiniu.com/ai-inference/model"
            @input="errors.website = ''"
          />
        </a-form-item>

        <a-form-item label="备注说明（可选）">
          <a-input
            v-model:value="formState.description"
            placeholder="例如：9.2 亿资源包主力对话通道"
          />
        </a-form-item>
      </a-form>

      <div class="connection-probe-bar">
        <a-button
          size="small"
          :loading="testing"
          @click="handleTestConnection"
        >
          <template #icon><ApiOutlined /></template>
          测试接口连通性
        </a-button>

        <div v-if="testResult" class="probe-status" :class="testResult.ok ? 'is-ok' : 'is-fail'">
          <span v-if="testResult.ok" class="mono-text">
            连通正常 · {{ testResult.latencyMs }}ms · 发现 {{ testResult.modelCount }} 个上游模型
          </span>
          <span v-else>
            连接失败 · {{ testResult.errorMessage || '请核对地址与密钥' }}
          </span>
        </div>
      </div>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { ApiOutlined } from '@ant-design/icons-vue'
import {
  createProvider,
  testProviderConnection,
  updateProvider,
  type AdminAiProvider,
  type ProviderConnectionTestResult,
} from '@/api/model'
import {
  DYNAMIC_PROVIDER_PRESETS,
  type DynamicProviderPreset,
} from '@/constants/providerPresets'

const props = defineProps<{
  open: boolean
  editingProvider?: AdminAiProvider | null
}>()

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
  (e: 'saved', provider: AdminAiProvider): void
}>()

const isEdit = computed(() => Boolean(props.editingProvider))
const saving = ref(false)
const testing = ref(false)
const activePresetKey = ref<string>('qiniu')
const testResult = ref<ProviderConnectionTestResult | null>(null)

const formState = reactive({
  name: '',
  baseUrl: '',
  apiKey: '',
  website: '',
  description: '',
  isActive: true,
})

const errors = reactive({
  name: '',
  baseUrl: '',
  apiKey: '',
  website: '',
})

const apiKeyHelperText = computed(() => {
  if (errors.apiKey) return errors.apiKey
  if (isEdit.value && props.editingProvider?.apiKeyMasked) {
    return `当前已保存加密密钥 (${props.editingProvider.apiKeyMasked})，留空则不覆盖`
  }
  return '密钥将在服务端以 AES-256-GCM 加密保存，保存后不再回传明文'
})

const resetErrors = () => {
  errors.name = ''
  errors.baseUrl = ''
  errors.apiKey = ''
  errors.website = ''
}

const applyPreset = (preset: DynamicProviderPreset) => {
  activePresetKey.value = preset.key
  formState.name = preset.name
  formState.baseUrl = preset.baseUrl
  formState.website = preset.website
  formState.description = preset.description
  testResult.value = null
  resetErrors()
}

watch(
  () => [props.open, props.editingProvider] as const,
  ([isOpen, provider]) => {
    if (!isOpen) return
    resetErrors()
    testResult.value = null

    if (provider) {
      activePresetKey.value = ''
      formState.name = provider.name
      formState.baseUrl = provider.baseUrl || ''
      formState.apiKey = ''
      formState.website = provider.website || ''
      formState.description = provider.description || ''
      formState.isActive = provider.isActive
      return
    }

    const defaultPreset = DYNAMIC_PROVIDER_PRESETS[0]
    if (defaultPreset) {
      applyPreset(defaultPreset)
    }
    formState.apiKey = ''
    formState.isActive = true
  },
  { immediate: true },
)

const validateForm = (requireApiKeyForSave: boolean): boolean => {
  resetErrors()
  let valid = true

  if (!formState.name.trim()) {
    errors.name = '请输入供应商名称'
    valid = false
  }

  const normalizedUrl = formState.baseUrl.trim()
  if (!normalizedUrl) {
    errors.baseUrl = '请输入 Base URL'
    valid = false
  } else if (!/^https?:\/\/.+/i.test(normalizedUrl)) {
    errors.baseUrl = '请输入有效的 http(s):// 接口地址'
    valid = false
  }

  if (requireApiKeyForSave && !isEdit.value && !formState.apiKey.trim()) {
    errors.apiKey = '请输入 API Key'
    valid = false
  }

  const trimmedWebsite = formState.website.trim()
  if (trimmedWebsite && !/^https?:\/\/.+/i.test(trimmedWebsite)) {
    errors.website = '请输入有效的官网 URL'
    valid = false
  }

  return valid
}

const handleTestConnection = async () => {
  if (!validateForm(false)) return
  if (!isEdit.value && !formState.apiKey.trim()) {
    errors.apiKey = '请先填入 API Key 再测试连通性'
    return
  }

  testing.value = true
  try {
    const res = await testProviderConnection({
      providerId: props.editingProvider?.id,
      baseUrl: formState.baseUrl.trim(),
      apiKey: formState.apiKey.trim() || undefined,
    })
    if (res.code === 0 && res.data) {
      testResult.value = res.data
    }
  } catch (err: unknown) {
    const msg = err instanceof Error && err.message ? err.message : '连通性探测失败'
    testResult.value = {
      ok: false,
      latencyMs: 0,
      modelCount: 0,
      sampleModels: [],
      errorMessage: msg,
      testedAt: new Date().toISOString(),
    }
  } finally {
    testing.value = false
  }
}

const handleSubmit = async () => {
  if (!validateForm(true)) return

  saving.value = true
  try {
    const commonFields = {
      name: formState.name.trim(),
      baseUrl: formState.baseUrl.trim(),
      website: formState.website.trim() || undefined,
      description: formState.description.trim() || undefined,
      isActive: formState.isActive,
    }

    if (isEdit.value && props.editingProvider) {
      const res = await updateProvider(props.editingProvider.id, {
        ...commonFields,
        ...(formState.apiKey.trim() ? { apiKey: formState.apiKey.trim() } : {}),
      })
      if (res.code === 0 && res.data) {
        message.success(`已更新供应商: ${res.data.name}`)
        emit('saved', res.data)
        emit('update:open', false)
      }
    } else {
      const res = await createProvider({
        ...commonFields,
        adapterType: 'openai_compatible',
        apiKey: formState.apiKey.trim(),
      })
      if (res.code === 0 && res.data) {
        message.success(`已创建动态供应商: ${res.data.name}`)
        emit('saved', res.data)
        emit('update:open', false)
      }
    }
  } catch {
    // 全局请求拦截器已负责错误提示，捕获异常以防控制台产生未处理 Promise 告警
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.provider-form-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
  font-family: var(--erj-font-body);
}

.preset-section {
  padding: 10px 12px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
}

.section-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
  margin-bottom: 8px;
}

.preset-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.preset-pill {
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border-strong);
  border-radius: var(--erj-radius-sm);
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;
}

.preset-pill:hover {
  border-color: var(--erj-accent);
  color: var(--erj-accent);
}

.preset-pill.active {
  background: var(--erj-accent-soft);
  border-color: var(--erj-accent);
  color: var(--erj-accent);
  font-weight: 600;
}

.compact-form :deep(.ant-form-item) {
  margin-bottom: 12px;
}

.form-row-two {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.switch-field {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
}

.switch-hint {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.mono-input,
.mono-text {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.connection-probe-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-canvas);
}

.probe-status {
  font-size: 12px;
  text-align: right;
  word-break: break-word;
}

.probe-status.is-ok {
  color: var(--erj-mint-ink);
}

.probe-status.is-fail {
  color: var(--erj-error);
}
</style>
