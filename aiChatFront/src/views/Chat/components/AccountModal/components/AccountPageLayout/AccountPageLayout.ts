import { nextTick, ref, watch } from 'vue'
import type { RecentCreditLedgerItem } from '@/types/user'
import { formatDate, formatPhone } from '@/utils/common'
import { formatToken, getRoleDisplayName } from '../../AccountModal.types'

/** 独立 /account 页面陶瓷双栏视图属性 */
export interface AccountPageLayoutProps {
  userAccount: {
    id?: string
    username?: string
    email?: string
    phone?: string
    role?: string
    avatar?: string | null
    createdAt?: string
    credits: {
      total: number
      consumed: number
      remaining: number
      reserved?: number
    }
  }
  conversationStatsSummary: {
    totalSessions: number
    totalTokens: number
  }
  remainingCreditPercent: number
  sevenDayTrendValues: number[]
  recentCreditLedger: RecentCreditLedgerItem[]
  ledgerLoading: boolean
  ledgerTotal: number
  ledgerPage: number
  ledgerPageSize: number
  pageRightTab: 'ledger' | 'api-keys' | 'cloud-notes'
  isEditingPhone: boolean
  editingPhone: string
}

/** 封装页面模式下手机号输入框自动聚焦与纯格式化 helper */
export function useAccountPageLayout(props: AccountPageLayoutProps) {
  const phoneInputRef = ref<HTMLInputElement | null>(null)

  watch(
    () => props.isEditingPhone,
    (editing) => {
      if (editing) {
        nextTick(() => {
          phoneInputRef.value?.focus()
        })
      }
    },
  )

  return {
    phoneInputRef,
    formatDate,
    formatPhone,
    formatToken,
    getRoleDisplayName,
  }
}
