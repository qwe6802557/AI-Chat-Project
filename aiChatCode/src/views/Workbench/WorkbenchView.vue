<template>
  <div class="workbench-shell" :class="{ 'is-resizing': Boolean(resizingSide) }">
    <StageTopHeader />

    <div class="workbench-body">
      <ProjectCapabilityHub :width="effectiveLeftWidth" />

      <div
        v-if="!layoutStore.leftHubCollapsed"
        class="sash-v"
        :class="{ active: resizingSide === 'left' }"
        title="拖拽调节左侧栏宽度"
        @pointerdown="(e) => startHorizontalResize('left', e)"
      />

      <div class="main-plane">
        <SshDisconnectBanner />
        <!-- 形态一：全景 Agent 协同 + 可选双会话拆分 + 右侧单一「概览」面板 -->
        <main v-if="layoutStore.viewMode === 'overview'" class="plane-body overview-body">
          <div class="overview-center-col">
            <div
              class="overview-session-stage"
              :class="
                layoutStore.secondarySessionPane
                  ? `is-split-${layoutStore.secondarySessionPane.direction}`
                  : ''
              "
            >
              <div class="primary-session-pane">
                <AgentTaskPanel ref="agentPanelRef" variant="overview" />
              </div>
              <SecondarySessionPane
                v-if="layoutStore.secondarySessionPane"
                :pane="layoutStore.secondarySessionPane"
              />
            </div>
            <BottomDockPanel v-if="terminalMounted" v-show="terminalStore.dockVisible" />
          </div>

          <template v-if="layoutStore.rightOverviewVisible">
            <div
              class="sash-v"
              :class="{ active: resizingSide === 'bento' }"
              title="拖拽调节右侧概览面板宽度"
              @pointerdown="(e) => startHorizontalResize('bento', e)"
            />
            <BentoMissionDeck :width="effectiveBentoWidth" />
          </template>
        </main>

        <!-- 形态二：分屏代码 Diff 审查与 Git 交付 -->
        <main v-else-if="layoutStore.viewMode === 'split'" class="plane-body split-body">
          <AgentTaskPanel
            ref="agentPanelRef"
            variant="split"
            :width="effectiveSplitAgentWidth"
          />

          <div
            class="sash-v"
            :class="{ active: resizingSide === 'splitAgent' }"
            title="拖拽调节中栏对话区宽度"
            @pointerdown="(e) => startHorizontalResize('splitAgent', e)"
          />

          <SplitReviewStage />
        </main>

        <!-- 形态三：全舞台插件中心（市场 / 已安装 / PPT 工作室与工程治理） -->
        <main v-else class="plane-body plugins-body">
          <PluginsView
            @apply-skill="handleApplySkill"
            @attach-context="handleAttachContext"
          />
        </main>
      </div>
    </div>

    <WorkspaceSearchModal />
    <SshHostModal />
  </div>
</template>

<script setup lang="ts">
import { nextTick, computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
import AgentTaskPanel from './components/Agent/AgentTaskPanel.vue'
import SecondarySessionPane from './components/Agent/SecondarySessionPane.vue'
import BentoMissionDeck from './components/Bento/BentoMissionDeck.vue'
import ProjectCapabilityHub from './components/Hub/ProjectCapabilityHub.vue'
import SplitReviewStage from './components/SplitStage/SplitReviewStage.vue'
import BottomDockPanel from './components/Terminal/BottomDockPanel.vue'
import SshDisconnectBanner from './components/TopBar/SshDisconnectBanner.vue'
import StageTopHeader from './components/TopBar/StageTopHeader.vue'

const PluginsView = defineAsyncComponent(() => import('./components/Plugins/PluginsView.vue'))
const SshHostModal = defineAsyncComponent(() => import('./components/Modals/SshHostModal.vue'))
const WorkspaceSearchModal = defineAsyncComponent(
  () => import('./components/Modals/WorkspaceSearchModal.vue'),
)

type ResizeTarget = 'left' | 'bento' | 'splitAgent'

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

const agentPanelRef = ref<InstanceType<typeof AgentTaskPanel> | null>(null)

const leftHubWidth = ref(236)
const bentoDeckWidth = ref(252)
const splitAgentWidth = ref(360)
const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1200)
const terminalMounted = ref(terminalStore.dockVisible)
const resizingSide = ref<ResizeTarget | null>(null)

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

const clamp = (val: number, min: number, max: number) => Math.min(max, Math.max(min, val))

const handleWindowResize = () => {
  viewportWidth.value = window.innerWidth
}

const onPointerMove = (e: PointerEvent) => {
  if (!resizingSide.value) return
  const delta = e.clientX - resizeStartX
  if (resizingSide.value === 'left') {
    leftHubWidth.value = clamp(resizeInitialWidth + delta, isNarrowViewport.value ? 172 : 200, 320)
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

const startHorizontalResize = (side: ResizeTarget, e: PointerEvent) => {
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
  // Alt+Shift+P：置顶或取消置顶当前激活会话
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
  // Ctrl+Alt+A：归档当前激活会话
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
  // Ctrl+D / Ctrl+Shift+D：向右 / 向下拆分当前会话（编辑代码时保留 CodeMirror 原生多光标行为）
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
      // 必须先恢复新 Runtime 的 workspace:set-root 与 MCP defaultCwd，再对账运行态与同步生态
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
    // 严格在 workspace:set-root 之后再拉起 MCP 与生态同步，确保 stdio 服务继承工作区根目录
    void ecosystemStore.syncAll().catch(() => undefined)
    // 无论是否打开本地项目，都加载历史会话（含「不关联项目」独立自由对话）与活跃运行快照
    await agentStore.refreshSessions().catch(() => undefined)
    await agentStore.syncActiveRunsFromRuntime().catch(() => undefined)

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
  if (silentUpdateTimer) {
    clearTimeout(silentUpdateTimer)
    silentUpdateTimer = null
  }
})
</script>

<style scoped>
.workbench-shell {
  width: 100%;
  height: 100%;
  max-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--erj-bg-chrome);
  overflow: hidden;
}

.workbench-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.workbench-shell.is-resizing {
  user-select: none;
  cursor: col-resize;
}

.main-plane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--erj-bg-canvas);
  overflow: hidden;
}

/* 深色模式下由主画布承接左上圆角发丝边，使顶栏与侧栏融为一体（对齐 Antigravity 外壳层次） */
:root[data-theme='dark'] .main-plane {
  border-top-left-radius: 10px;
  border-top: 1px solid var(--erj-border-subtle);
  border-left: 1px solid var(--erj-border-subtle);
}

.plane-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.plugins-body {
  background: var(--erj-bg-canvas);
}

.overview-center-col {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.overview-session-stage {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.overview-session-stage.is-split-horizontal {
  flex-direction: row;
}

.overview-session-stage.is-split-vertical {
  flex-direction: column;
}

.primary-session-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.sash-v {
  width: 5px;
  margin: 0 -2px;
  position: relative;
  z-index: 12;
  cursor: col-resize;
  flex-shrink: 0;
}

.sash-v::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 2px;
  width: 1px;
  background: transparent;
  transition: background-color 0.14s ease, width 0.14s ease;
}

.sash-v:hover::after,
.sash-v.active::after {
  width: 2px;
  background: var(--erj-accent);
}
</style>
