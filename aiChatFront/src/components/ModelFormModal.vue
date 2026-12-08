<template>
  <a-modal
    :open="open"
    :title="isEdit ? `编辑模型 · ${editingModel?.modelName || ''}` : '新增模型'"
    width="620px"
    :confirm-loading="saving"
    ok-text="保存模型"
    cancel-text="取消"
    destroy-on-close
    @update:open="emit('update:open', $event)"
    @ok="handleSubmit"
  >
    <a-form layout="vertical" class="model-form">
      <div class="grid-two">
        <a-form-item
          label="所属供应商"
          required
          :validate-status="errors.providerId ? 'error' : undefined"
          :help="errors.providerId"
        >
          <a-select
            v-model:value="formState.providerId"
            placeholder="请选择供应商"
            :options="providerOptions"
            @change="errors.providerId = ''"
          />
        </a-form-item>

        <a-form-item label="模型分类" required>
          <a-select v-model:value="formState.category" :options="categoryOptions" />
        </a-form-item>
      </div>

      <div class="grid-two">
        <a-form-item
          label="展示名称"
          required
          :validate-status="errors.modelName ? 'error' : undefined"
          :help="errors.modelName"
        >
          <a-input
            v-model:value="formState.modelName"
            placeholder="例如 GLM-5.4"
            @input="errors.modelName = ''"
          />
        </a-form-item>

        <a-form-item
          label="站内唯一 Model ID"
          required
          :validate-status="errors.modelId ? 'error' : undefined"
          :help="errors.modelId"
        >
          <a-input
            v-model:value="formState.modelId"
            class="mono-input"
            placeholder="例如 qiniu/glm-5.4"
            @input="errors.modelId = ''"
          />
        </a-form-item>
      </div>

      <div class="grid-two">
        <a-form-item
          label="广场 / 对话展示简名（可选）"
          help="留空时自动提取干净名称，如 GLM 5.4 / MiniMax M4"
        >
          <a-input
            v-model:value="formState.shortName"
            placeholder="例如 Conatus Free / GLM 5.4"
          />
        </a-form-item>

        <a-form-item
          label="上游调用模型 ID（可选）"
          help="留空默认向第三方发送站内 Model ID"
        >
          <a-input
            v-model:value="formState.upstreamModelId"
            class="mono-input"
            placeholder="留空则默认等同于站内 Model ID"
          />
        </a-form-item>
      </div>

      <div class="grid-four">
        <a-form-item label="预占积分">
          <a-input-number v-model:value="formState.creditCost" :min="0" style="width: 100%;" />
        </a-form-item>
        <a-form-item label="输入倍率 (/1k tok)">
          <a-input-number v-model:value="formState.inputPrice" :min="0" :step="0.01" style="width: 100%;" />
        </a-form-item>
        <a-form-item label="输出倍率 (/1k tok)">
          <a-input-number v-model:value="formState.outputPrice" :min="0" :step="0.01" style="width: 100%;" />
        </a-form-item>
        <a-form-item label="排序权重">
          <a-input-number v-model:value="formState.sortOrder" style="width: 100%;" />
        </a-form-item>
      </div>

      <div class="grid-two">
        <a-form-item label="上下文长度 (Tokens)">
          <a-input-number v-model:value="formState.contextLength" :min="0" style="width: 100%;" />
        </a-form-item>
        <a-form-item label="最大输出 (Tokens)">
          <a-input-number v-model:value="formState.maxOutput" :min="0" style="width: 100%;" />
        </a-form-item>
      </div>

      <div class="capability-toggles">
        <label class="toggle-item">
          <a-switch v-model:checked="formState.supportsReasoning" size="small" :disabled="!isDynamicSelected" />
          <span>支持深度思考过程</span>
        </label>
        <label class="toggle-item">
          <a-switch v-model:checked="formState.supportsVision" size="small" :disabled="formState.category !== 'chat'" />
          <span>支持视觉图像输入</span>
        </label>
        <label class="toggle-item">
          <a-switch v-model:checked="formState.isActive" size="small" />
          <span>立即上架到模型广场</span>
        </label>
      </div>

      <a-form-item label="模型描述（可选）" style="margin-top: 12px;">
        <a-input v-model:value="formState.description" placeholder="简述模型特点或免费/闲时策略" />
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  createModel,
  updateModel,
  type AdminAiProvider,
  type BackendAiModel,
} from '@/api/model'

const props = defineProps<{
  open: boolean
  providers: AdminAiProvider[]
  editingModel?: BackendAiModel | null
}>()

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
  (e: 'saved'): void
}>()

const categoryOptions = [
  { label: '对话补全 (chat)', value: 'chat' },
  { label: '图像生成 (image)', value: 'image' },
  { label: '视频生成 (video)', value: 'video' },
  { label: '语音交互 (voice)', value: 'voice' },
]

const isEdit = computed(() => Boolean(props.editingModel))
const saving = ref(false)

const formState = reactive({
  providerId: '',
  modelName: '',
  shortName: '',
  modelId: '',
  upstreamModelId: '',
  category: 'chat' as 'chat' | 'image' | 'video' | 'voice',
  creditCost: 100,
  inputPrice: 0,
  outputPrice: 0,
  contextLength: 128000,
  maxOutput: 8192,
  sortOrder: 0,
  supportsReasoning: false,
  supportsVision: false,
  isActive: true,
  description: '',
})

const errors = reactive({
  providerId: '',
  modelName: '',
  modelId: '',
})

const providerOptions = computed(() =>
  props.providers.map((item) => ({
    label:
      item.adapterType === 'openai_compatible'
        ? `${item.name} (动态 OpenAI)`
        : `${item.name} (内置)`,
    value: item.id,
  })),
)

const isDynamicSelected = computed(() => {
  const matched = props.providers.find((item) => item.id === formState.providerId)
  return matched?.adapterType === 'openai_compatible'
})

watch(
  () => [props.open, props.editingModel] as const,
  ([isOpen, model]) => {
    if (!isOpen) return
    errors.providerId = ''
    errors.modelName = ''
    errors.modelId = ''

    if (model) {
      formState.providerId = model.providerId
      formState.modelName = model.modelName
      formState.shortName = model.plazaMeta?.shortName || model.shortName || ''
      formState.modelId = model.modelId
      formState.upstreamModelId = model.upstreamModelId || ''
      formState.category = model.category || 'chat'
      formState.creditCost = model.creditCost ?? 100
      formState.inputPrice = Number(model.inputPrice || 0)
      formState.outputPrice = Number(model.outputPrice || 0)
      formState.contextLength = model.contextLength || 0
      formState.maxOutput = model.maxOutput || 0
      formState.sortOrder = model.sortOrder ?? 0
      formState.supportsReasoning = Boolean(model.supportsReasoning)
      formState.supportsVision = Boolean(model.supportsVision)
      formState.isActive = model.isActive
      formState.description = model.description || ''
      return
    }

    const firstDynamic = props.providers.find((item) => item.adapterType === 'openai_compatible')
    formState.providerId = firstDynamic?.id || props.providers[0]?.id || ''
    formState.modelName = ''
    formState.shortName = ''
    formState.modelId = ''
    formState.upstreamModelId = ''
    formState.category = 'chat'
    formState.creditCost = 100
    formState.inputPrice = 0
    formState.outputPrice = 0
    formState.contextLength = 128000
    formState.maxOutput = 8192
    formState.sortOrder = 0
    formState.supportsReasoning = false
    formState.supportsVision = false
    formState.isActive = true
    formState.description = ''
  },
  { immediate: true },
)

const validateForm = (): boolean => {
  errors.providerId = ''
  errors.modelName = ''
  errors.modelId = ''
  let valid = true

  if (!formState.providerId) {
    errors.providerId = '请选择供应商'
    valid = false
  }
  if (!formState.modelName.trim()) {
    errors.modelName = '请输入展示名称'
    valid = false
  }
  if (!formState.modelId.trim()) {
    errors.modelId = '请输入站内唯一 Model ID'
    valid = false
  }
  return valid
}

const handleSubmit = async () => {
  if (!validateForm()) return

  saving.value = true
  try {
    const existingMeta = props.editingModel?.plazaMeta || {}
    const trimmedShortName = formState.shortName.trim()
    const nextPlazaMeta = {
      ...existingMeta,
      ...(trimmedShortName ? { shortName: trimmedShortName } : {}),
    }

    const payload = {
      providerId: formState.providerId,
      modelName: formState.modelName.trim(),
      modelId: formState.modelId.trim(),
      upstreamModelId: formState.upstreamModelId.trim() || null,
      category: formState.category,
      creditCost: formState.creditCost,
      inputPrice: formState.inputPrice,
      outputPrice: formState.outputPrice,
      contextLength: formState.contextLength,
      maxOutput: formState.maxOutput,
      sortOrder: formState.sortOrder,
      supportsReasoning: formState.supportsReasoning,
      supportsVision: formState.category === 'chat' ? formState.supportsVision : false,
      isActive: formState.isActive,
      description: formState.description.trim() || undefined,
      ...(Object.keys(nextPlazaMeta).length > 0 ? { plazaMeta: nextPlazaMeta } : {}),
    }

    if (isEdit.value && props.editingModel) {
      const res = await updateModel(props.editingModel.id, payload)
      if (res.code === 0) {
        message.success(`已更新模型: ${payload.modelName}`)
        window.dispatchEvent(new CustomEvent('aichat:models-updated'))
        emit('saved')
        emit('update:open', false)
      }
    } else {
      const res = await createModel(payload)
      if (res.code === 0) {
        message.success(`已新增模型: ${payload.modelName}`)
        window.dispatchEvent(new CustomEvent('aichat:models-updated'))
        emit('saved')
        emit('update:open', false)
      }
    }
  } catch {
    // 全局请求拦截器已负责错误提示
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.model-form {
  font-family: var(--erj-font-body);
}

.model-form :deep(.ant-form-item) {
  margin-bottom: 12px;
}

.grid-two {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.grid-four {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}

.mono-input {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.capability-toggles {
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  padding: 10px 12px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
}

.toggle-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--erj-ink-secondary);
  cursor: pointer;
}
</style>
