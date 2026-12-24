<template>
  <div class="voice-workbench-layout">
    <!-- 主体区域：左侧共享侧边栏 + 右侧语音瀑布流与悬浮控制台 -->
    <div class="voice-main-container">
      <Sidebar
        :conversations="conversations"
        current-conversation-id=""
        @new-chat="handleNewChatFromVoice"
        @select-conversation="handleSelectConversationFromVoice"
        @rename-conversation="handleRenameConversation"
        @delete-conversation="handleDeleteConversation"
      />
      <div class="voice-workspace">
        <main ref="mainScrollRef" class="voice-workbench-main">
          <VoiceTaskStream
            :tasks="tasks"
            :initial-loading="initialLoading"
            :is-generating="isGenerating"
            :generating-type="generatingType"
            :generating-text="generatingText"
            :generating-elapsed-seconds="generatingElapsedSeconds"
            :current-filter="currentFilter"
            @filter-change="currentFilter = $event"
            @reuse="handleReuseParams"
            @apply-prompt="handleApplyPrompt"
          />
        </main>

        <footer class="voice-workbench-footer">
          <VoiceControlBar
            ref="controlBarRef"
            :loading="isGenerating"
            :unit-cost="20"
            :voices="voices"
            @submit-tts="handleGenerateTts"
            @submit-stt="handleTranscribeStt"
            @model-change="handleModelChange"
            @stop="handleStopGenerate"
          />
        </footer>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import Sidebar from '@/views/Chat/components/Sidebar'
import VoiceControlBar from './components/VoiceControlBar'
import VoiceTaskStream from './components/VoiceTaskStream'
import { useVoiceWorkbenchPage } from './VoicePage'

defineOptions({
  name: 'VoiceWorkbenchPage',
})

const {
  conversations,
  controlBarRef,
  mainScrollRef,
  tasks,
  initialLoading,
  voices,
  isGenerating,
  generatingType,
  generatingText,
  generatingElapsedSeconds,
  currentFilter,
  handleStopGenerate,
  handleModelChange,
  handleGenerateTts,
  handleTranscribeStt,
  handleReuseParams,
  handleApplyPrompt,
  handleNewChatFromVoice,
  handleSelectConversationFromVoice,
  handleRenameConversation,
  handleDeleteConversation,
} = useVoiceWorkbenchPage()
</script>

<style scoped lang="scss" src="./VoicePage.scss"></style>
