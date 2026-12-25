import { reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  getCloudNotesBinding,
  listCloudNotesNotebooks,
  saveCloudNotesBinding,
  unbindCloudNotes,
  type CloudNotesBindingView,
  type CloudNotesNotebookOption,
} from '@/api/cloud-notes'
import type {
  CloudNotesBindingFormState,
  CloudNotesBindingPanelProps,
} from './CloudNotesBindingPanel.types'

/** 管理账号中心「囧人云笔记联动」的绑定、校验、默认偏好与解绑逻辑 */
export function useCloudNotesBindingPanel(props: CloudNotesBindingPanelProps) {
  const loading = ref(false)
  const saving = ref(false)
  const unbinding = ref(false)
  const notebooksLoading = ref(false)
  const bound = ref(false)
  const binding = ref<CloudNotesBindingView | null>(null)
  const notebooks = ref<CloudNotesNotebookOption[]>([])
  const suggestedBaseUrl = ref('https://notes.yanggenbwebsite.site')

  const form = reactive<CloudNotesBindingFormState>({
    baseUrl: 'https://notes.yanggenbwebsite.site',
    patToken: '',
    defaultStorageType: 'permanent',
    defaultNotebookId: undefined,
    isEnabled: true,
  })

  const loadNotebooks = async () => {
    notebooksLoading.value = true
    try {
      const res = await listCloudNotesNotebooks()
      notebooks.value = res.data?.notebooks || []
    } catch {
      notebooks.value = []
    } finally {
      notebooksLoading.value = false
    }
  }

  const loadBindingStatus = async () => {
    loading.value = true
    try {
      const res = await getCloudNotesBinding()
      const data = res.data
      bound.value = Boolean(data?.bound)
      binding.value = data?.binding || null
      suggestedBaseUrl.value =
        data?.suggestedBaseUrl || 'https://notes.yanggenbwebsite.site'

      if (data?.binding) {
        form.baseUrl = data.binding.baseUrl
        form.patToken = ''
        form.defaultStorageType = data.binding.defaultStorageType || 'permanent'
        form.defaultNotebookId = data.binding.defaultNotebookId || undefined
        form.isEnabled = data.binding.isEnabled
        void loadNotebooks()
      } else {
        form.baseUrl = suggestedBaseUrl.value
        form.patToken = ''
        form.defaultStorageType = 'permanent'
        form.defaultNotebookId = undefined
        form.isEnabled = true
        notebooks.value = []
      }
    } catch {
      message.warning('获取云笔记联动状态失败，请稍后重试')
    } finally {
      loading.value = false
    }
  }

  const handleSaveBinding = async () => {
    const cleanUrl = form.baseUrl.trim()
    const cleanPat = form.patToken.trim()
    if (!cleanUrl) {
      message.warning('请填写云笔记站点地址')
      return
    }
    if (!bound.value && !cleanPat) {
      message.warning('首次绑定请粘贴云笔记个人访问令牌（cn_pat_*）')
      return
    }

    saving.value = true
    try {
      const res = await saveCloudNotesBinding({
        baseUrl: cleanUrl,
        ...(cleanPat ? { patToken: cleanPat } : {}),
        defaultStorageType: form.defaultStorageType,
        defaultNotebookId: form.defaultNotebookId || null,
        isEnabled: form.isEnabled,
      })
      bound.value = Boolean(res.data?.bound)
      binding.value = res.data?.binding || null
      notebooks.value = res.data?.notebooks || []
      form.patToken = ''
      if (binding.value?.defaultNotebookId) {
        form.defaultNotebookId = binding.value.defaultNotebookId
      }
      message.success('云笔记 PAT 连通校验通过，联动配置已保存')
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error ? err.message : '保存失败，请检查地址与访问令牌'
      message.error(errMsg)
    } finally {
      saving.value = false
    }
  }

  const handleUnbind = async () => {
    unbinding.value = true
    try {
      await unbindCloudNotes()
      bound.value = false
      binding.value = null
      notebooks.value = []
      form.baseUrl = suggestedBaseUrl.value
      form.patToken = ''
      form.defaultStorageType = 'permanent'
      form.defaultNotebookId = undefined
      form.isEnabled = true
      message.success('已解除云笔记绑定并清除加密凭据')
    } catch {
      message.error('解除绑定失败，请稍后重试')
    } finally {
      unbinding.value = false
    }
  }

  const formatDateTime = (iso?: string | null): string => {
    if (!iso) return '暂无记录'
    try {
      return new Date(iso).toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    } catch {
      return iso
    }
  }

  watch(
    () => props.visible,
    (isVisible) => {
      if (isVisible) {
        void loadBindingStatus()
      }
    },
    { immediate: true },
  )

  return {
    loading,
    saving,
    unbinding,
    notebooksLoading,
    bound,
    binding,
    notebooks,
    form,
    loadBindingStatus,
    handleSaveBinding,
    handleUnbind,
    formatDateTime,
  }
}
