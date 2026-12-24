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
import { defineAsyncComponent, ref } from 'vue'
import AgentTaskPanel from './components/Agent/AgentTaskPanel.vue'
import SecondarySessionPane from './components/Agent/SecondarySessionPane.vue'
import BentoMissionDeck from './components/Bento/BentoMissionDeck.vue'
import ProjectCapabilityHub from './components/Hub/ProjectCapabilityHub.vue'
import SplitReviewStage from './components/SplitStage/SplitReviewStage.vue'
import BottomDockPanel from './components/Terminal/BottomDockPanel.vue'
import SshDisconnectBanner from './components/TopBar/SshDisconnectBanner.vue'
import StageTopHeader from './components/TopBar/StageTopHeader.vue'
import { type AgentPanelExposed, useWorkbenchView } from './WorkbenchView'

const PluginsView = defineAsyncComponent(() => import('./components/Plugins/PluginsView.vue'))
const SshHostModal = defineAsyncComponent(() => import('./components/Modals/SshHostModal.vue'))
const WorkspaceSearchModal = defineAsyncComponent(
  () => import('./components/Modals/WorkspaceSearchModal.vue'),
)

const agentPanelRef = ref<AgentPanelExposed | null>(null)

const {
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
} = useWorkbenchView(agentPanelRef)
</script>

<style scoped lang="scss" src="./WorkbenchView.scss"></style>
