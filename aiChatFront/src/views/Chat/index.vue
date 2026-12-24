<template>
  <div class="chat-page-layout">
    <div class="chat-main-container">
      <Sidebar
        :conversations="conversations"
        :current-conversation-id="currentConversationId"
        :active-run-states="activeRunStates"
        :is-clearing="isClearing"
        :is-initial-loading="isInitialLoading"
        @new-chat="handleNewConversation"
        @select-conversation="handleSelectConversation"
        @rename-conversation="handleRenameConversation"
        @delete-conversation="handleDeleteConversation"
        @clear-conversations="handleClearConversations"
        @logout="handleLogout"
      />
      <div class="chat-workspace-container">
        <ChatArea
          :style="chatAreaStyle"
          :messages="currentMessages"
          :loading="loading"
          :initial-loading="effectiveInitialLoading"
          :session-loading="isSessionLoading"
          :selected-model="selectedModel"
          :model-options="modelOptions"
          :models-loading="modelsLoading"
          :current-session-id="currentConversationId"
          :has-more-messages="hasMoreMessages"
          :load-more-messages="handleLoadMoreMessages"
          :selected-model-input-price="selectedModelInputPrice"
          :selected-model-output-price="selectedModelOutputPrice"
          :selected-model-reserve-credits="selectedModelReserveCredits"
          :selected-model-reasoning-capability="selectedModelReasoningCapability"
          :selected-model-reasoning-badge-label="selectedModelReasoningBadgeLabel"
          :current-credits-remaining="currentCreditsRemaining"
          :has-credit-snapshot="hasCreditSnapshot"
          :is-queue-paused="isQueuePaused"
          @update:selected-model="handleModelChange"
          @send-message="handleSendMessage"
          @steer-message="handleSteerMessage"
          @stop-generation="handleStopGeneration"
          @retry-message="handleRetryMessage"
          @send-queued-now="handleSendQueuedNow"
          @resume-queue="resumeQueue"
        />
        <ArtifactWorkspace
          v-if="isWorkspaceOpen"
          :style="workspaceStyle"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import ArtifactWorkspace from './components/Artifact/ArtifactWorkspace.vue'
import ChatArea from './components/ChatArea'
import Sidebar from './components/Sidebar'
import { useChatPage } from './ChatPage'

defineOptions({
  name: 'ChatPage',
})

const {
  conversations,
  currentConversationId,
  currentMessages,
  isInitialLoading,
  isSessionLoading,
  effectiveInitialLoading,
  isWorkspaceOpen,
  chatAreaStyle,
  workspaceStyle,
  loading,
  activeRunStates,
  isQueuePaused,
  resumeQueue,
  hasCreditSnapshot,
  currentCreditsRemaining,
  hasMoreMessages,
  isClearing,
  selectedModel,
  modelOptions,
  modelsLoading,
  selectedModelInputPrice,
  selectedModelOutputPrice,
  selectedModelReserveCredits,
  selectedModelReasoningCapability,
  selectedModelReasoningBadgeLabel,
  handleModelChange,
  handleSendMessage,
  handleSteerMessage,
  handleStopGeneration,
  handleSendQueuedNow,
  handleRetryMessage,
  handleLoadMoreMessages,
  handleNewConversation,
  handleSelectConversation,
  handleRenameConversation,
  handleDeleteConversation,
  handleClearConversations,
  handleLogout,
} = useChatPage()
</script>

<style scoped lang="scss" src="./ChatPage.scss"></style>
