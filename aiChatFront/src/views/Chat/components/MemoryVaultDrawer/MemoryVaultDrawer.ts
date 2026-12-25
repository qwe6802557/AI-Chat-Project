import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { message } from 'ant-design-vue'
import {
  getCoreProfile,
  updateCoreProfile,
  getDailyMemories,
  createDailyMemory,
  deleteDailyMemory,
  triggerDistillMemories,
} from '@/api/memory'
import {
  triggerCloudNotesDistill,
  type TriggerCloudNotesDistillResult,
} from '@/api/cloud-notes'
import type { AgentCoreProfile, AgentDailyMemory, MemoryCategory } from '@/interface/memory'
import { getErrorMessage } from './MemoryVaultDrawer.types'

/**
 * 记忆工坊抽屉状态与交互逻辑
 * 管理长期核心画像读写、每日情境记忆语义检索/录入/遗忘及增量蒸馏
 */
export function useMemoryVaultDrawer(
  props: { open: boolean },
  onUpdateOpen: (val: boolean) => void,
) {
  const visible = computed({
    get: () => props.open,
    set: (val: boolean) => onUpdateOpen(val),
  })

  const activeTab = ref<'profile' | 'daily'>('profile')

  // Layer 3 核心画像状态
  const coreProfile = ref<AgentCoreProfile | null>(null)
  const editingSummary = ref('')
  const profileLoading = ref(false)
  const isSavingProfile = ref(false)
  const isDistilling = ref(false)
  const isPreviewingCloudDistill = ref(false)
  const isWritingCloudDistill = ref(false)
  const cloudDistillPreviewOpen = ref(false)
  const cloudDistillPreviewResult = ref<TriggerCloudNotesDistillResult | null>(null)

  // Layer 2 日常情境记忆状态
  const dailyList = ref<AgentDailyMemory[]>([])
  const dailyTotal = ref(0)
  const dailyLoading = ref(false)
  const selectedCategory = ref<string>('')
  const searchKeyword = ref('')
  const showCreateForm = ref(false)
  const newMemoryCategory = ref<MemoryCategory>('fact')
  const newMemoryContent = ref('')
  const isCreatingMemory = ref(false)
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null

  const hasPreferences = computed(() => {
    return coreProfile.value?.preferences && Object.keys(coreProfile.value.preferences).length > 0
  })

  const hasFacts = computed(() => {
    return coreProfile.value?.facts && Object.keys(coreProfile.value.facts).length > 0
  })

  const fetchProfile = async () => {
    profileLoading.value = true
    try {
      const res = await getCoreProfile()
      if (res.data) {
        coreProfile.value = res.data
        editingSummary.value = res.data.rawSummary || ''
      }
    } catch (err: unknown) {
      message.error('获取核心画像失败: ' + getErrorMessage(err))
    } finally {
      profileLoading.value = false
    }
  }

  const fetchDaily = async () => {
    dailyLoading.value = true
    try {
      const trimmedKeyword = searchKeyword.value.trim()
      const res = await getDailyMemories({
        category: selectedCategory.value || undefined,
        keyword: trimmedKeyword || undefined,
        limit: 50,
      })
      if (res.data) {
        dailyList.value = res.data.items || []
        dailyTotal.value = res.data.total || 0
      }
    } catch (err: unknown) {
      message.error('获取情境记忆列表失败: ' + getErrorMessage(err))
    } finally {
      dailyLoading.value = false
    }
  }

  const handleCategoryChange = (val: string) => {
    selectedCategory.value = val
    fetchDaily()
  }

  const handleSearchImmediate = () => {
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer)
      searchDebounceTimer = null
    }
    fetchDaily()
  }

  const handleCreateMemory = async () => {
    const content = newMemoryContent.value.trim()
    if (content.length < 2) return

    isCreatingMemory.value = true
    try {
      const res = await createDailyMemory({
        category: newMemoryCategory.value,
        content,
      })
      const actionText =
        res.data?.action === 'merged' ? '已与高度相似记忆合并更新' : '已保存新记忆'
      message.success(actionText)
      newMemoryContent.value = ''
      showCreateForm.value = false
      fetchDaily()
    } catch (err: unknown) {
      message.error('保存记忆失败: ' + getErrorMessage(err))
    } finally {
      isCreatingMemory.value = false
    }
  }

  const handleSaveProfile = async () => {
    if (!coreProfile.value) return
    isSavingProfile.value = true
    try {
      const res = await updateCoreProfile({
        rawSummary: editingSummary.value,
      })
      if (res.data) {
        coreProfile.value = res.data
        editingSummary.value = res.data.rawSummary || ''
        message.success('核心画像已纠偏保存')
      }
    } catch (err: unknown) {
      message.error('保存核心画像失败: ' + getErrorMessage(err))
    } finally {
      isSavingProfile.value = false
    }
  }

  const handleDeleteMemory = async (id: string) => {
    const prevList = [...dailyList.value]
    dailyList.value = dailyList.value.filter((item) => item.id !== id)
    dailyTotal.value = Math.max(0, dailyTotal.value - 1)
    try {
      await deleteDailyMemory(id)
      message.success('记忆条目已彻底遗忘')
    } catch (err: unknown) {
      dailyList.value = prevList
      dailyTotal.value = prevList.length
      message.error('遗忘记忆失败: ' + getErrorMessage(err))
    }
  }

  const handleDistill = async () => {
    isDistilling.value = true
    try {
      const res = await triggerDistillMemories()
      if (res.data) {
        coreProfile.value = res.data
        editingSummary.value = res.data.rawSummary || ''
        message.success('增量蒸馏成功，核心画像已更新')
        fetchDaily()
      }
    } catch (err: unknown) {
      message.error('记忆蒸馏失败: ' + getErrorMessage(err))
    } finally {
      isDistilling.value = false
    }
  }

  const handleOpenCloudDistillPreview = async () => {
    if (isPreviewingCloudDistill.value) return
    isPreviewingCloudDistill.value = true
    try {
      const res = await triggerCloudNotesDistill({ days: 7, dryRun: true })
      if (res.data?.skipped) {
        message.info(res.data.reason || '近 7 天暂无可沉淀的记忆与对话')
        return
      }
      cloudDistillPreviewResult.value = res.data || null
      cloudDistillPreviewOpen.value = Boolean(res.data)
    } catch (err: unknown) {
      message.error('生成周报预览失败: ' + getErrorMessage(err))
    } finally {
      isPreviewingCloudDistill.value = false
    }
  }

  const handleConfirmCloudDistillWrite = async () => {
    if (isWritingCloudDistill.value) return
    isWritingCloudDistill.value = true
    try {
      const res = await triggerCloudNotesDistill({
        days: 7,
        dryRun: false,
        title: cloudDistillPreviewResult.value?.title,
        markdown: cloudDistillPreviewResult.value?.markdown,
      })
      if (res.data?.skipped) {
        message.info(res.data.reason || '近 7 天暂无可沉淀的记忆与对话')
        cloudDistillPreviewOpen.value = false
        return
      }
      cloudDistillPreviewOpen.value = false
      message.success(
        `已归档周报《${res.data?.title || 'AI 记忆周报'}》至云笔记`,
      )
    } catch (err: unknown) {
      message.error('写入云笔记失败: ' + getErrorMessage(err))
    } finally {
      isWritingCloudDistill.value = false
    }
  }

  watch(searchKeyword, () => {
    if (!visible.value) return
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer)
    }
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null
      fetchDaily()
    }, 300)
  })

  watch(
    visible,
    (open) => {
      if (open) {
        fetchProfile()
        fetchDaily()
      }
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer)
      searchDebounceTimer = null
    }
  })

  return {
    visible,
    activeTab,
    coreProfile,
    editingSummary,
    profileLoading,
    isSavingProfile,
    isDistilling,
    isPreviewingCloudDistill,
    isWritingCloudDistill,
    cloudDistillPreviewOpen,
    cloudDistillPreviewResult,
    dailyList,
    dailyTotal,
    dailyLoading,
    selectedCategory,
    searchKeyword,
    showCreateForm,
    newMemoryCategory,
    newMemoryContent,
    isCreatingMemory,
    hasPreferences,
    hasFacts,
    handleCategoryChange,
    handleSearchImmediate,
    handleCreateMemory,
    handleSaveProfile,
    handleDeleteMemory,
    handleDistill,
    handleOpenCloudDistillPreview,
    handleConfirmCloudDistillWrite,
  }
}
