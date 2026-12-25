import { computed, nextTick, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { getCurrentUserAccount } from '@/api/user'
import { useConversationStore } from '@/stores'
import { useAuthStore } from '@/stores/auth'
import type { RecentCreditLedgerItem } from '@/types/user'
import logger from '@/utils/logger'
import { buildSevenDayCreditTrend, computeRemainingCreditPercent } from '../../utils/creditTrend'
import {
  buildConversationStatsSummary,
  buildModelUsageBreakdown,
} from '../../utils/conversationInsights'
import {
  ACCOUNT_TAB_OPTIONS,
  formatLedgerAmount,
  formatLedgerTime,
  formatToken,
  getLedgerAmountClass,
  getRoleDisplayName,
  type AccountModalProps,
  type AccountTabKey,
} from './AccountModal.types'

interface AccountModalCallbacks {
  onUpdateOpen: (value: boolean) => void
}

/** 管理个人账户中心弹窗与独立页面双模式共享的状态与接口交互 */
export function useAccountModal(
  props: AccountModalProps,
  callbacks: AccountModalCallbacks,
) {
  const resolvePageRightTab = (
    tab?: AccountTabKey,
  ): 'ledger' | 'api-keys' | 'cloud-notes' => {
    if (tab === 'api-keys') return 'api-keys'
    if (tab === 'cloud-notes') return 'cloud-notes'
    return 'ledger'
  }

  const activeTab = ref<AccountTabKey>(props.initialTab ?? 'overview')
  const pageRightTab = ref<'ledger' | 'api-keys' | 'cloud-notes'>(
    resolvePageRightTab(props.initialTab),
  )

  const authStore = useAuthStore()
  const conversationStore = useConversationStore()
  const ledgerLoading = ref(false)
  const recentCreditLedger = ref<RecentCreditLedgerItem[]>([])
  const ledgerPage = ref(1)
  const ledgerPageSize = 10
  const ledgerTotal = ref(0)

  const isVisible = computed(() => props.inline || !!props.open)
  const isPageLayout = computed(() => props.inline && props.layoutMode === 'page')

  const containerProps = computed(() => {
    if (props.inline) {
      return {}
    }

    return {
      open: props.open,
      title: '个人账户中心',
      footer: null,
      closable: true,
      centered: true,
      destroyOnClose: true,
      wrapClassName: 'erj-ceramic-modal',
      width: '920px',
    }
  })

  const userAccount = computed(() => authStore.getUserAccount())

  const conversationStatsSummary = computed(() =>
    buildConversationStatsSummary(
      conversationStore.conversations,
      conversationStore.conversations,
    ),
  )

  const modelUsageBreakdown = computed(() =>
    buildModelUsageBreakdown(conversationStore.conversations, 4),
  )

  const previewLedgerItems = computed(() => recentCreditLedger.value.slice(0, 4))

  const creditsPercent = computed(() => {
    const { total, consumed } = userAccount.value.credits
    if (total <= 0) return 0
    return Math.min(100, Math.round((consumed / total) * 100))
  })

  const remainingCreditPercent = computed(() =>
    computeRemainingCreditPercent(userAccount.value.credits),
  )

  const sevenDayTrendValues = computed(() =>
    buildSevenDayCreditTrend(recentCreditLedger.value, userAccount.value.credits.remaining),
  )

  const userRoleClass = computed(() => userAccount.value.role || 'user')

  const isEditingPhone = ref(false)
  const editingPhone = ref('')
  const phoneInputRef = ref<HTMLInputElement | null>(null)

  const startEditPhone = () => {
    editingPhone.value = userAccount.value.phone?.replace(/\*+/g, '') || ''
    isEditingPhone.value = true
    nextTick(() => {
      phoneInputRef.value?.focus()
    })
  }

  const handlePhoneSave = () => {
    const phone = editingPhone.value.trim()
    if (phone && !/^1[3-9]\d{9}$/.test(phone)) {
      message.warning('请输入正确的手机号')
      return
    }
    authStore.updatePhone(phone)
    isEditingPhone.value = false
    message.success('手机号更新成功')
  }

  const handlePhoneCancel = () => {
    isEditingPhone.value = false
    editingPhone.value = ''
  }

  const handlePhoneBlur = () => {
    setTimeout(() => {
      if (isEditingPhone.value) {
        handlePhoneCancel()
      }
    }, 150)
  }

  const handleAvatarChange = (avatarUrl: string) => {
    authStore.setUserAvatar(avatarUrl)
  }

  const handleCopyUserId = async () => {
    const userId = userAccount.value.id
    if (!userId) return
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(userId)
        message.success('已复制用户标识')
        return
      }
    } catch {
      // 剪贴板不可用时走降级提示
    }
    message.info(`用户标识：${userId}`)
  }

  const fetchAccountDetails = async (page: number = 1) => {
    if (!authStore.isAuthenticated) {
      recentCreditLedger.value = []
      ledgerTotal.value = 0
      return
    }

    ledgerLoading.value = true
    try {
      const response = await getCurrentUserAccount({
        ledgerPage: page,
        ledgerPageSize,
      })
      if (response.data.user?.credits) {
        authStore.setUserCredits(response.data.user.credits)
      }

      const ledgerPageData = response.data.recentLedger
      const items = ledgerPageData?.items || []
      recentCreditLedger.value = items
      ledgerPage.value = ledgerPageData?.page || page
      ledgerTotal.value = ledgerPageData?.total ?? items.length
    } catch (error) {
      logger.error('加载账户详情失败:', error)
      message.warning('加载积分流水失败，请稍后重试')
    } finally {
      ledgerLoading.value = false
    }
  }

  const handleRefreshAccount = () => {
    void fetchAccountDetails(ledgerPage.value || 1)
  }

  const handleLedgerPageChange = (nextPage: number) => {
    void fetchAccountDetails(nextPage)
  }

  const handleClose = () => {
    if (props.inline) return
    isEditingPhone.value = false
    editingPhone.value = ''
    callbacks.onUpdateOpen(false)
  }

  const handleModalOpenChange = (nextOpen: boolean) => {
    if (!props.inline) {
      callbacks.onUpdateOpen(nextOpen)
    }
  }

  watch(
    () => props.initialTab,
    (nextTab) => {
      if (!nextTab) return
      activeTab.value = nextTab
      pageRightTab.value = resolvePageRightTab(nextTab)
    },
  )

  watch(
    isVisible,
    (newValue) => {
      if (newValue) {
        const preferredTab = props.initialTab ?? 'overview'
        activeTab.value = preferredTab
        pageRightTab.value = resolvePageRightTab(preferredTab)
        ledgerPage.value = 1
        ledgerTotal.value = 0
        recentCreditLedger.value = []
        void fetchAccountDetails(1)
        return
      }

      isEditingPhone.value = false
      editingPhone.value = ''
      ledgerLoading.value = false
      ledgerPage.value = 1
      ledgerTotal.value = 0
      recentCreditLedger.value = []
    },
    { immediate: true },
  )

  return {
    activeTab,
    pageRightTab,
    tabOptions: ACCOUNT_TAB_OPTIONS,
    ledgerLoading,
    recentCreditLedger,
    ledgerPage,
    ledgerPageSize,
    ledgerTotal,
    isVisible,
    isPageLayout,
    containerProps,
    userAccount,
    conversationStatsSummary,
    modelUsageBreakdown,
    previewLedgerItems,
    creditsPercent,
    remainingCreditPercent,
    sevenDayTrendValues,
    userRoleClass,
    isEditingPhone,
    editingPhone,
    phoneInputRef,
    formatToken,
    formatLedgerTime,
    formatLedgerAmount,
    getLedgerAmountClass,
    getRoleDisplayName,
    startEditPhone,
    handlePhoneSave,
    handlePhoneCancel,
    handlePhoneBlur,
    handleAvatarChange,
    handleCopyUserId,
    fetchAccountDetails,
    handleRefreshAccount,
    handleLedgerPageChange,
    handleClose,
    handleModalOpenChange,
  }
}
