import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Modal, message } from 'ant-design-vue'
import { useAuthStore, useConversationStore, useModelPreferencesStore } from '@/stores'
import { useMobileSidebar } from '@/hooks/useMobileSidebar'
import { resolveApiAssetUrl } from '@/utils/common'
import {
  WORKBENCH_ROUTE_PATHS,
  prefetchWorkbenchRoute,
  scheduleIdleWorkbenchPrefetch,
  type WorkbenchRouteMode,
} from '@/router/prefetch'

export type AppHeaderActiveMode =
  | 'chat'
  | 'models'
  | 'image'
  | 'video'
  | 'audio'
  | 'voice'
  | 'knowledge'
  | 'workflow'

export interface AppHeaderNavProps {
  activeMode?: AppHeaderActiveMode
}

export const WORKBENCH_NAV_ITEMS: ReadonlyArray<{ mode: WorkbenchRouteMode; label: string }> = [
  { mode: 'chat', label: '聊天' },
  { mode: 'image', label: '图片' },
  { mode: 'video', label: '视频' },
  { mode: 'voice', label: '语音' },
  { mode: 'knowledge', label: '知识库' },
  { mode: 'workflow', label: '智能编排' },
  { mode: 'models', label: '模型广场' },
]

/**
 * 全局顶部导航栏状态、工作台切换预加载与用户菜单动作
 */
export function useAppHeaderNav(props: AppHeaderNavProps) {
  const route = useRoute()
  const router = useRouter()
  const authStore = useAuthStore()
  const conversationStore = useConversationStore()
  const modelPreferencesStore = useModelPreferencesStore()

  const showAccountModal = ref(false)
  const userMenuOpen = ref(false)
  const accountModalInitialTab = ref<'overview' | 'ledger' | 'api-keys' | 'profile'>('overview')
  const showAboutModal = ref(false)
  const showModelManageModal = ref(false)
  const showAssistantModal = ref(false)
  const navCenterRef = ref<HTMLElement | null>(null)
  const pendingMode = ref<WorkbenchRouteMode | null>(null)
  let navigationSeq = 0
  let cancelIdlePrefetch: (() => void) | null = null
  const { toggleMobileSidebar, closeMobileSidebar } = useMobileSidebar()

  const isAdmin = computed(
    () =>
      authStore.isAdmin ||
      authStore.userProfile?.role === 'admin' ||
      authStore.getUserAccount().role === 'admin',
  )

  const currentMode = computed(() => {
    if (props.activeMode) return props.activeMode
    if (route.path.startsWith('/models')) return 'models'
    if (route.path.startsWith('/image')) return 'image'
    if (route.path.startsWith('/video')) return 'video'
    if (route.path.startsWith('/voice')) return 'voice'
    if (route.path.startsWith('/knowledge')) return 'knowledge'
    if (route.path.startsWith('/workflow')) return 'workflow'
    return 'chat'
  })

  /** 点击后 0ms 乐观高亮目标 Tab，导航完成或出错时自动回归真实路由状态 */
  const displayMode = computed(() => pendingMode.value ?? currentMode.value)

  const hasSidebar = computed(() =>
    ['chat', 'image', 'video', 'voice'].includes(currentMode.value),
  )

  const scrollActiveTabIntoView = async () => {
    await nextTick()
    const activeTab = navCenterRef.value?.querySelector('.mode-tab.active') as HTMLElement | null
    activeTab?.scrollIntoView?.({ inline: 'center', block: 'nearest' })
  }

  const handleOpenModelManageEvent = () => {
    if (isAdmin.value) {
      showModelManageModal.value = true
    }
  }

  onMounted(() => {
    void scrollActiveTabIntoView()
    window.addEventListener('aichat:open-model-manage', handleOpenModelManageEvent)
    cancelIdlePrefetch = scheduleIdleWorkbenchPrefetch(
      currentMode.value === 'audio' ? 'voice' : currentMode.value,
    )
  })

  onUnmounted(() => {
    window.removeEventListener('aichat:open-model-manage', handleOpenModelManageEvent)
    cancelIdlePrefetch?.()
    cancelIdlePrefetch = null
  })

  watch(currentMode, () => {
    pendingMode.value = null
    closeMobileSidebar()
    void scrollActiveTabIntoView()
  })

  const displayName = computed(() => {
    const profile = authStore.userProfile
    if (!profile) return '未知用户'
    return profile.username || '用户'
  })

  const userInitial = computed(() => {
    const name = authStore.userProfile?.username || 'U'
    return name.charAt(0).toUpperCase()
  })

  const userEmail = computed(() => authStore.userProfile?.email || '')
  const creditsRemaining = computed(() => authStore.userProfile?.credits?.remaining ?? 0)
  const formattedCredits = computed(() => creditsRemaining.value.toLocaleString('en-US'))

  const handleSwitchMode = (mode: WorkbenchRouteMode) => {
    closeMobileSidebar()
    const targetPath = WORKBENCH_ROUTE_PATHS[mode]
    if (!targetPath || route.path === targetPath) {
      pendingMode.value = null
      return
    }

    pendingMode.value = mode
    prefetchWorkbenchRoute(mode)
    const seq = ++navigationSeq

    void Promise.resolve(router.push(targetPath))
      .catch(() => {
        // 忽略重复导航或被新点击取消的导航异常
      })
      .finally(() => {
        if (seq === navigationSeq) {
          pendingMode.value = null
        }
      })
  }

  const handleOpenAccount = () => {
    userMenuOpen.value = false
    accountModalInitialTab.value = 'overview'
    showAccountModal.value = true
  }

  const handleOpenApiKeys = () => {
    userMenuOpen.value = false
    accountModalInitialTab.value = 'api-keys'
    showAccountModal.value = true
  }

  const handleClearConversations = () => {
    const count = conversationStore.conversations.length
    if (count === 0) {
      message.info('暂无对话可清空')
      return
    }

    Modal.confirm({
      title: '清空对话',
      content: `确定要清空所有对话吗？这将删除全部 ${count} 个会话（包括已归档的会话）。此操作不可恢复。`,
      okText: '清空全部',
      okType: 'danger',
      cancelText: '取消',
      async onOk() {
        const userId = authStore.userProfile?.id
        const result = await conversationStore.clearAllConversations(userId)
        if (result) {
          conversationStore.createConversation()
          message.success(`已清空 ${result.deletedCount} 个对话`)
        } else {
          message.error('清空对话失败')
        }
      },
    })
  }

  const mobileDownloadUrl = computed(() => resolveApiAssetUrl('/downloads/aichat-latest.apk'))

  const handleDownloadMobile = () => {
    window.open(mobileDownloadUrl.value, '_blank')
  }

  const handleLogout = () => {
    Modal.confirm({
      title: '退出登录',
      content: '确定要退出登录吗？',
      okText: '退出',
      okType: 'danger',
      cancelText: '取消',
      async onOk() {
        // 先清空认证态并离开工作台，待 KeepAlive 组件卸载后再重置本地偏好
        authStore.clearAuth()
        await router.push('/login')
        conversationStore.resetLocalState()
        modelPreferencesStore.resetLocalState()
        message.success('已成功退出登录')
      },
    })
  }

  return {
    router,
    showAccountModal,
    userMenuOpen,
    accountModalInitialTab,
    showAboutModal,
    showModelManageModal,
    showAssistantModal,
    navCenterRef,
    pendingMode,
    toggleMobileSidebar,
    isAdmin,
    displayMode,
    hasSidebar,
    displayName,
    userInitial,
    userEmail,
    creditsRemaining,
    formattedCredits,
    prefetchWorkbenchRoute,
    handleSwitchMode,
    handleOpenAccount,
    handleOpenApiKeys,
    handleClearConversations,
    handleDownloadMobile,
    handleLogout,
  }
}
