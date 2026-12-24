<template>
  <div class="welcome-screen">
    <div class="welcome-content">
      <div class="welcome-hero">
        <div class="welcome-sculpture-stage">
          <div class="welcome-sculpture-aura" aria-hidden="true" />
          <img
            :src="chatWelcomeCoreSculpture"
            alt="ERJ Chat 光学棱镜核心雕塑"
            class="welcome-sculpture-img"
            width="517"
            height="371"
          />
          <div class="welcome-sculpture-shadow" aria-hidden="true" />
        </div>

        <h1 class="welcome-title">今天想探索或构建什么？</h1>
        <p class="welcome-subtitle">ERJ Chat · 免费开放的多模态智能工作台，快速分析架构、检索知识与编排工作流</p>
      </div>

      <div class="welcome-suggestions-grid">
        <button
          v-for="item in welcomeSuggestions"
          :key="item.title"
          type="button"
          class="example-card"
          :disabled="loading"
          @click="handlePromptClick(item.prompt)"
        >
          <span class="example-card-icon" aria-hidden="true">
            <Layers v-if="item.icon === 'architecture'" :size="18" :stroke-width="1.6" />
            <Database v-else-if="item.icon === 'rag'" :size="18" :stroke-width="1.6" />
            <Code2 v-else-if="item.icon === 'code'" :size="18" :stroke-width="1.6" />
            <Workflow v-else :size="18" :stroke-width="1.6" />
          </span>
          <span class="example-card-copy">
            <span class="example-card-title">{{ item.title }}</span>
            <span class="example-card-desc">{{ item.subtitle }}</span>
          </span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Code2, Database, Layers, Workflow } from 'lucide-vue-next'
import { useChatWelcomeHero, type ChatWelcomeHeroProps } from './ChatWelcomeHero'

defineOptions({
  name: 'ChatWelcomeHero',
})

const props = defineProps<ChatWelcomeHeroProps>()
const emit = defineEmits<{
  'prompt-click': [prompt: string]
}>()

const { chatWelcomeCoreSculpture, welcomeSuggestions, handlePromptClick } = useChatWelcomeHero(
  props,
  (prompt) => emit('prompt-click', prompt),
)
</script>

<style lang="scss" scoped src="./ChatWelcomeHero.scss"></style>
