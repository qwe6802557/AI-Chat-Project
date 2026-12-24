import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Modal, message } from 'ant-design-vue'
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
import {
  buildSnippetCode,
  EXPIRY_PRESETS,
  formatApiKeyDate,
  formatApiKeyDateTime,
  resolveExpiresIso,
  resolveStatusClass,
  resolveStatusLabel,
  SNIPPET_TABS,
  type ApiKeyFormState,
  type ApiKeyManagerPanelProps,
  type SnippetTabKey,
} from './ApiKeyManagerPanel.types'

/** 管理个人 API Key 列表、限额编辑、吊销删除、Trace 审计与接入代码生成 */
export function useApiKeyManagerPanel(
  props: ApiKeyManagerPanelProps,
  onKeysChanged: () => void,
) {
  const authStore = useAuthStore()

  const loading = ref(false)
  const submitting = ref(false)
  const keys = ref<SharedApiKeySummary[]>([])
  const activeChatModels = ref<BackendAiModel[]>([])
  const createdPlainResult = ref<SharedCreateApiKeyResult | null>(null)
  const showSnippetDrawer = ref(false)
  const activeSnippetTab = ref<SnippetTabKey>('curl')

  const expandedKeyId = ref<string>('')
  const statsLoading = ref(false)
  const statsById = ref<Record<string, ApiKeyStatsResponse>>({})

  const editorOpen = ref(false)
  const editingKeyId = ref<string | null>(null)
  const showAdvancedFields = ref(false)

  const form = reactive<ApiKeyFormState>({
    name: '',
    expiryPreset: 'never',
    rpmLimit: 60,
    creditLimitStr: '',
    allowedModels: [],
  })

  const gatewayBaseUrl = computed(() => `${getApiBaseUrl().replace(/\/+$/, '')}/v1`)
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
  const snippetKeyPlaceholder = computed(
    () => createdPlainResult.value?.plainKey || 'sk-erj-你的个人密钥',
  )
  const activeSnippetCode = computed(() =>
    buildSnippetCode(activeSnippetTab.value, gatewayBaseUrl.value, snippetKeyPlaceholder.value),
  )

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
          ...(form.expiryPreset !== 'never'
            ? { expiresAt: resolveExpiresIso(form.expiryPreset) }
            : {}),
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
      onKeysChanged()
    } finally {
      submitting.value = false
    }
  }

  const handleToggleActive = async (item: SharedApiKeySummary) => {
    const nextActive = !item.isActive
    await updateApiKey(item.id, { isActive: nextActive })
    item.isActive = nextActive
    message.success(nextActive ? '已重新启用密钥' : '已暂停密钥调用')
    onKeysChanged()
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
        onKeysChanged()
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
        onKeysChanged()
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

  return {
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
    expiryPresets: EXPIRY_PRESETS,
    snippetTabs: SNIPPET_TABS,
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
    formatDate: formatApiKeyDate,
    formatDateTime: formatApiKeyDateTime,
  }
}
