import { reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  getCloudNotesBinding,
  listCloudNotesNotebooks,
  saveCloudNotesBinding,
  triggerCloudNotesDistill,
  unbindCloudNotes,
  type CloudNotesBindingView,
  type CloudNotesNotebookOption,
  type TriggerCloudNotesDistillResult,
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
  const previewingDistill = ref(false)
  const submittingDistill = ref(false)
  const distillPreviewOpen = ref(false)
  const distillPreviewResult = ref<TriggerCloudNotesDistillResult | null>(null)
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
    distillEnabled: false,
    distillNotebookId: undefined,
    distillFolderName: 'AI 记忆周报',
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
        form.distillEnabled = Boolean(data.binding.distillEnabled)
        form.distillNotebookId = data.binding.distillNotebookId || undefined
        form.distillFolderName = data.binding.distillFolderName || 'AI 记忆周报'
        void loadNotebooks()
      } else {
        form.baseUrl = suggestedBaseUrl.value
        form.patToken = ''
        form.defaultStorageType = 'permanent'
        form.defaultNotebookId = undefined
        form.isEnabled = true
        form.distillEnabled = false
        form.distillNotebookId = undefined
        form.distillFolderName = 'AI 记忆周报'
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
        distillEnabled: form.distillEnabled,
        distillNotebookId: form.distillNotebookId || null,
        distillFolderName: form.distillFolderName.trim() || 'AI 记忆周报',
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
      form.distillEnabled = false
      form.distillNotebookId = undefined
      form.distillFolderName = 'AI 记忆周报'
      message.success('已解除云笔记绑定并清除加密凭据')
    } catch {
      message.error('解除绑定失败，请稍后重试')
    } finally {
      unbinding.value = false
    }
  }

  const handlePreviewDistill = async () => {
    if (previewingDistill.value) return
    previewingDistill.value = true
    try {
      const res = await triggerCloudNotesDistill({
        days: 7,
        notebookId: form.distillNotebookId || form.defaultNotebookId,
        folderName: form.distillFolderName.trim() || 'AI 记忆周报',
        dryRun: true,
      })
      if (res.data?.skipped) {
        message.info(res.data.reason || '近 7 天暂无可沉淀的记忆与对话')
        return
      }
      distillPreviewResult.value = res.data || null
      distillPreviewOpen.value = Boolean(res.data)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '生成周报预览失败')
    } finally {
      previewingDistill.value = false
    }
  }

  const handleConfirmDistillWrite = async () => {
    if (submittingDistill.value) return
    submittingDistill.value = true
    try {
      const res = await triggerCloudNotesDistill({
        days: 7,
        notebookId: form.distillNotebookId || form.defaultNotebookId,
        folderName: form.distillFolderName.trim() || 'AI 记忆周报',
        dryRun: false,
        title: distillPreviewResult.value?.title,
        markdown: distillPreviewResult.value?.markdown,
      })
      if (res.data?.skipped) {
        message.info(res.data.reason || '近 7 天暂无可沉淀的记忆与对话')
        distillPreviewOpen.value = false
        return
      }
      distillPreviewOpen.value = false
      message.success(
        `已沉淀周报《${res.data?.title || 'AI 记忆周报'}》至云笔记（${res.data?.folderName || 'AI 记忆周报'}）`,
      )
      await loadBindingStatus()
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '沉淀周报写入云笔记失败')
    } finally {
      submittingDistill.value = false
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
    previewingDistill,
    submittingDistill,
    distillPreviewOpen,
    distillPreviewResult,
    bound,
    binding,
    notebooks,
    form,
    loadBindingStatus,
    handleSaveBinding,
    handleUnbind,
    handlePreviewDistill,
    handleConfirmDistillWrite,
    formatDateTime,
  }
}
