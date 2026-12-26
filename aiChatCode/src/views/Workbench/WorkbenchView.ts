import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { message } from 'ant-design-vue'
import type { ContextMentionPayload } from '../../../electron/ipc/protocol'
import { isSshWorkspaceUri } from '../../../electron/ipc/workspace-uri'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAppUpdateStore } from '@/stores/appUpdate'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useEcosystemStore } from '@/stores/ecosystem'
import { usePluginsStore } from '@/stores/plugins'
import { usePresentationStore } from '@/stores/presentation'
import { useSshStore } from '@/stores/ssh'
import { useTerminalStore } from '@/stores/terminal'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import { useCloudNotesDeepLink } from './composables/useCloudNotesDeepLink'

export type WorkbenchResizeTarget = 'left' | 'bento' | 'splitAgent'

export interface AgentPanelExposed {
  applyStarterPrompt: (prompt: string) => void
  attachContextMention: (mention: ContextMentionPayload) => void
}

const clamp = (val: number, min: number, max: number) => Math.min(max, Math.max(min, val))

/**
 * 工作台主舞台逻辑层：管理拖拽分栏、全局快捷键、运行时事件桥接与多 Store 生命周期同步
 */
export function useWorkbenchView(agentPanelRef: Ref<AgentPanelExposed | null>) {
  const authStore = useAuthStore()
  const appearanceStore = useAppearanceStore()
  const appUpdateStore = useAppUpdateStore()
  const agentStore = useAgentTaskStore()
  const cloudSyncStore = useCloudSyncStore()
  const ecosystemStore = useEcosystemStore()
  const pluginsStore = usePluginsStore()
  const presentationStore = usePresentationStore()
  const sshStore = useSshStore()
  const workspaceStore = useWorkspaceStore()
  const terminalStore = useTerminalStore()
  const layoutStore = useWorkbenchLayoutStore()
  const { bindDeepLinkListener } = useCloudNotesDeepLink(agentPanelRef)

  const leftHubWidth = ref(236)
  const bentoDeckWidth = ref(252)
  const splitAgentWidth = ref(360)
  const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1200)
  const terminalMounted = ref(terminalStore.dockVisible)
  const resizingSide = ref<WorkbenchResizeTarget | null>(null)

  watch(
    () => terminalStore.dockVisible,
    (visible) => {
      if (visible) terminalMounted.value = true
    },
  )

  watch(
    () => sshStore.activeAuthPrompt,
    (prompt) => {
      if (prompt && !layoutStore.sshModalOpen) {
        layoutStore.openSshModal({ hostId: prompt.hostId, tab: 'browse' })
      }
    },
  )

  let resizeStartX = 0
  let resizeInitialWidth = 0
  let unsubscribeRuntime: (() => void) | null = null
  let unsubscribeReconnected: (() => void) | null = null
  let unsubscribeRuntimeStatus: (() => void) | null = null
  let unsubscribeUpdateProgress: (() => void) | null = null
  let unsubscribeDeepLink: (() => void) | null = null
  let silentUpdateTimer: ReturnType<typeof setTimeout> | null = null

  const isNarrowViewport = computed(() => viewportWidth.value < 1040)

  // 1080×700 物理窗在 1.2x 缩放下仅 900px 逻辑宽，窄窗收敛侧栏与对话区以保护分屏 Diff 可读宽度
  const effectiveLeftWidth = computed(() => {
    if (layoutStore.viewMode === 'split') {
      return isNarrowViewport.value
        ? Math.min(leftHubWidth.value, 172)
        : Math.min(leftHubWidth.value, 188)
    }
    return isNarrowViewport.value
      ? Math.min(leftHubWidth.value, 204)
      : leftHubWidth.value
  })

  const effectiveBentoWidth = computed(() =>
    isNarrowViewport.value ? Math.min(bentoDeckWidth.value, 224) : bentoDeckWidth.value,
  )

  const effectiveSplitAgentWidth = computed(() =>
    isNarrowViewport.value
      ? Math.min(splitAgentWidth.value, Math.max(264, Math.round(viewportWidth.value * 0.305)))
      : splitAgentWidth.value,
  )

  const handleWindowResize = () => {
    viewportWidth.value = window.innerWidth
  }

  const onPointerMove = (e: PointerEvent) => {
    if (!resizingSide.value) return
    const delta = e.clientX - resizeStartX
    if (resizingSide.value === 'left') {
      leftHubWidth.value = clamp(
        resizeInitialWidth + delta,
        isNarrowViewport.value ? 172 : 200,
        320,
      )
    } else if (resizingSide.value === 'bento') {
      bentoDeckWidth.value = clamp(resizeInitialWidth - delta, 220, 340)
    } else {
      splitAgentWidth.value = clamp(
        resizeInitialWidth + delta,
        isNarrowViewport.value ? 264 : 320,
        560,
      )
    }
  }

  const stopResize = () => {
    resizingSide.value = null
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', stopResize)
  }

  const startHorizontalResize = (side: WorkbenchResizeTarget, e: PointerEvent) => {
    e.preventDefault()
    resizingSide.value = side
    resizeStartX = e.clientX
    resizeInitialWidth =
      side === 'left'
        ? effectiveLeftWidth.value
        : side === 'bento'
          ? effectiveBentoWidth.value
          : effectiveSplitAgentWidth.value
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', stopResize)
  }

  const handleApplySkill = async (prompt: string) => {
    if (layoutStore.viewMode === 'plugins') {
      layoutStore.switchToOverview()
      await nextTick()
    }
    agentPanelRef.value?.applyStarterPrompt(prompt)
  }

  const handleAttachContext = async (mention: ContextMentionPayload) => {
    if (layoutStore.viewMode === 'plugins') {
      layoutStore.switchToOverview()
      await nextTick()
    }
    agentPanelRef.value?.attachContextMention(mention)
  }

  const resolveActiveSessionSummary = () =>
    agentStore.sessions.find((s) => s.id === agentStore.activeSessionId) || null

  const handleGlobalKeydown = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase()
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.shiftKey && key === 'p') {
      e.preventDefault()
      layoutStore.openCommandPalette()
      return
    }
    if (e.altKey && e.shiftKey && !mod && key === 'p') {
      const active = resolveActiveSessionSummary()
      if (active) {
        e.preventDefault()
        void agentStore
          .togglePinSession(active)
          .then(() => {
            message.success(active.pinned ? '已取消置顶当前会话' : '已置顶当前会话')
          })
          .catch((err) => {
            message.error(err instanceof Error ? err.message : '更新置顶状态失败')
          })
      }
      return
    }
    if (mod && e.altKey && !e.shiftKey && key === 'a') {
      const active = resolveActiveSessionSummary()
      if (active) {
        e.preventDefault()
        void agentStore
          .setSessionArchived(active, !active.archived)
          .then(() => {
            message.success(active.archived ? '已取消归档' : '已归档当前会话')
          })
          .catch((err) => {
            message.error(err instanceof Error ? err.message : '归档会话失败')
          })
      }
      return
    }
    if (mod && !e.altKey && key === 'd') {
      const targetEl = e.target as HTMLElement | null
      if (!targetEl?.closest('.cm-editor')) {
        const active = resolveActiveSessionSummary()
        if (active) {
          e.preventDefault()
          layoutStore.openSecondarySessionPane({
            direction: e.shiftKey ? 'vertical' : 'horizontal',
            sessionId: active.id,
            workspaceRoot: active.workspaceRoot,
            title: active.title,
          })
        }
        return
      }
    }
    if (mod && !e.shiftKey && key === 'n') {
      e.preventDefault()
      if (!agentStore.isRunning || authStore.isUiPreviewMode) {
        agentStore.createNewSession()
        layoutStore.switchToOverview()
      }
      return
    }
    if (mod && !e.shiftKey && key === 'o') {
      e.preventDefault()
      void workspaceStore
        .pickAndOpenWorkspace()
        .then((ok) => {
          if (ok) void agentStore.refreshSessions()
        })
        .catch((err) => {
          message.error(err instanceof Error ? err.message : '打开工作区失败')
        })
      return
    }
    if (mod && key === 'j') {
      e.preventDefault()
      terminalStore.toggleDock()
      return
    }
    if (mod && key === 'k') {
      e.preventDefault()
      if (layoutStore.searchModalOpen) layoutStore.closeSearchModal()
      else layoutStore.openSearchModal()
      return
    }
    if (e.altKey && e.key === '1') {
      e.preventDefault()
      layoutStore.switchToOverview()
      return
    }
    if (e.altKey && e.key === '2') {
      e.preventDefault()
      layoutStore.switchToSplit('editor')
    }
  }

  const handleWindowFocus = () => {
    if (
      workspaceStore.isRemoteWorkspace &&
      workspaceStore.activeSshHostId &&
      sshStore.isHostConnected(workspaceStore.activeSshHostId)
    ) {
      void workspaceStore.refreshRemoteWorkspaceOnFocus()
    }
  }

  watch(
    () => [
      authStore.token,
      workspaceStore.primaryProjectRoot,
      agentStore.isActiveSessionStandalone,
    ],
    () => {
      if (!authStore.isUiPreviewMode && runtimeBridge.isElectronRuntimeAvailable()) {
        void cloudSyncStore
          .syncAuth()
          .then(() => cloudSyncStore.loadWorkspacePrefs())
          .catch(() => undefined)
      }
    },
  )

  onMounted(async () => {
    window.addEventListener('keydown', handleGlobalKeydown)
    window.addEventListener('focus', handleWindowFocus)
    window.addEventListener('resize', handleWindowResize)

    if (authStore.isUiPreviewMode) {
      workspaceStore.hydratePreviewWorkspace()
      agentStore.hydratePreviewSession()
      ecosystemStore.hydratePreviewEcosystem()
      cloudSyncStore.hydratePreviewCloud()
      void pluginsStore.syncPrefs()
      void presentationStore.refreshAll()
      return
    }

    unsubscribeRuntime = runtimeBridge.onEvent((evt) => {
      agentStore.handleRuntimeEvent(evt)
      ecosystemStore.handleRuntimeEvent(evt)
      sshStore.handleRuntimeEvent(evt)
      cloudSyncStore.handleRuntimeEvent(evt)
      presentationStore.handleRuntimeEvent(evt)
    })
    unsubscribeRuntimeStatus = runtimeBridge.onStatus((status) => {
      if (status.status === 'crashed' && status.fatal) {
        const fatalReason = '本地 Runtime 进程异常退出次数过多，请重启应用'
        agentStore.handleRuntimeProcessCrashed(fatalReason)
        message.error(fatalReason)
      }
    })
    unsubscribeReconnected = runtimeBridge.onReconnected(() => {
      void (async () => {
        await workspaceStore.resyncRuntimeWorkspaceRoot()
        await Promise.allSettled([
          agentStore.syncActiveRunsFromRuntime({
            interruptReason: '本地 Runtime 进程异常重启，当前执行已中断，请重试',
          }),
          agentStore.refreshSessions(),
          cloudSyncStore.syncAuth().then(() => cloudSyncStore.loadWorkspacePrefs()),
          ecosystemStore.syncAll(),
        ])
        message.success('本地 Runtime 进程已自动恢复重连')
      })()
    })

    await agentStore.loadModels().catch(() => undefined)

    if (runtimeBridge.isElectronRuntimeAvailable()) {
      await runtimeBridge.ensureConnected().catch(() => undefined)
      void cloudSyncStore.syncAll().catch(() => undefined)
      void pluginsStore.syncPrefs().catch(() => undefined)
      void presentationStore.refreshAll().catch(() => undefined)
      void sshStore.loadHosts().catch(() => undefined)
      const lastDir = workspaceStore.recentWorkspaces[0]
      if (lastDir && !workspaceStore.workspaceRoot) {
        if (isSshWorkspaceUri(lastDir)) {
          workspaceStore.setPendingRemoteWorkspace(lastDir)
        } else {
          await workspaceStore.openWorkspace(lastDir).catch(() => undefined)
        }
      }
      void ecosystemStore.syncAll().catch(() => undefined)
      await agentStore.refreshSessions().catch(() => undefined)
      await agentStore.syncActiveRunsFromRuntime().catch(() => undefined)
      unsubscribeDeepLink = await bindDeepLinkListener()

      unsubscribeUpdateProgress = appUpdateStore.bindProgressListener()
      silentUpdateTimer = setTimeout(() => {
        void appUpdateStore.checkForUpdates({ silent: true }).then((info) => {
          if (info?.hasUpdate && info.forceUpdate) {
            appearanceStore.openSettings('general')
          }
        })
      }, 5000)
    }
  })

  onBeforeUnmount(() => {
    stopResize()
    window.removeEventListener('keydown', handleGlobalKeydown)
    window.removeEventListener('focus', handleWindowFocus)
    window.removeEventListener('resize', handleWindowResize)
    unsubscribeRuntime?.()
    unsubscribeReconnected?.()
    unsubscribeRuntimeStatus?.()
    unsubscribeUpdateProgress?.()
    unsubscribeDeepLink?.()
    if (silentUpdateTimer) {
      clearTimeout(silentUpdateTimer)
      silentUpdateTimer = null
    }
  })

  return {
    layoutStore,
    terminalStore,
    terminalMounted,
    resizingSide,
    effectiveLeftWidth,
    effectiveBentoWidth,
    effectiveSplitAgentWidth,
    startHorizontalResize,
    handleApplySkill,
    handleAttachContext,
  }
}
