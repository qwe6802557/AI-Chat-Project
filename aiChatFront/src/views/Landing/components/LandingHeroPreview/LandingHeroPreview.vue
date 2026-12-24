<template>
  <div class="hero-preview-shell" aria-label="ERJ Chat 工作台交互演示">
    <div class="preview-body">
      <aside class="preview-sidebar">
        <div class="sidebar-brand-bar">
          <img :src="brandLogoUrl" alt="" class="mini-brand-logo" />
          <span class="mini-brand-name">ERJ Chat</span>
        </div>

        <div class="session-stack">
          <button
            v-for="(session, idx) in PREVIEW_SESSIONS"
            :key="session.id"
            type="button"
            :class="['session-pill', { active: session.id === activeSession.id }]"
            @click="selectSession(session.id)"
          >
            <component :is="SESSION_ICONS[idx]" class="session-icon" :size="13" :stroke-width="1.5" aria-hidden="true" />
            <span class="session-title">{{ session.title }}</span>
          </button>
        </div>

        <div class="sidebar-ghost-lines" aria-hidden="true">
          <span class="ghost-bar w-72" />
          <span class="ghost-bar w-56" />
        </div>
      </aside>

      <div class="preview-main">
        <div class="preview-chrome">
          <span class="mini-tabs" aria-hidden="true">
            <span class="mini-tab is-active">聊天</span>
            <span class="mini-tab">图片</span>
            <span class="mini-tab">视频</span>
            <span class="mini-tab">语音</span>
            <span class="mini-tab">知识库</span>
            <span class="mini-tab">智能编排</span>
            <span class="mini-tab">模型广场</span>
          </span>

          <div class="mini-user-cluster">
            <span class="chrome-path">{{ activeSession.workspaceLabel }}</span>
            <span class="mini-credits">
              <i class="mini-credits-dot" />
              2,450 积分
            </span>
            <span class="mini-avatar" aria-hidden="true">L</span>
          </div>
        </div>

        <div class="preview-stage">
          <div class="user-prompt-row">
            <div class="user-prompt-bubble">{{ activeSession.prompt }}</div>
            <span class="user-mini-badge" aria-hidden="true">L</span>
          </div>

          <div class="assistant-turn">
            <img :src="brandLogoUrl" alt="" class="assistant-mini-logo" aria-hidden="true" />

            <div class="assistant-turn-body">
              <div class="reasoning-box">
                <button
                  type="button"
                  class="reasoning-toggle"
                  :aria-expanded="reasoningExpanded"
                  @click="reasoningExpanded = !reasoningExpanded"
                >
                  <span class="reasoning-label">
                    <span>思考过程 ({{ activeSession.reasoningMeta }})</span>
                    <ChevronDown :size="12" :stroke-width="1.6" :class="{ 'is-open': reasoningExpanded }" aria-hidden="true" />
                  </span>
                </button>
                <p v-if="reasoningExpanded" class="reasoning-content">
                  {{ activeSession.reasoningBody }}
                </p>
              </div>

              <div class="comparison-table-wrap">
                <table class="comparison-table">
                  <thead>
                    <tr>
                      <th>对比维度</th>
                      <th>{{ activeSession.colA }}</th>
                      <th>{{ activeSession.colB }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in activeSession.rows" :key="row.metric">
                      <td class="metric-col">{{ row.metric }}</td>
                      <td>{{ row.valA }}</td>
                      <td>{{ row.valB }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div class="preview-composer">
            <div class="composer-tools" aria-hidden="true">
              <Paperclip :size="13" :stroke-width="1.5" />
              <Globe :size="13" :stroke-width="1.5" />
              <Code2 :size="13" :stroke-width="1.5" />
              <Database :size="13" :stroke-width="1.5" />
            </div>
            <button type="button" class="composer-send-icon" aria-label="进入工作台" @click="$emit('enter-workspace')">
              <SendHorizontal :size="14" :stroke-width="1.6" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  ChevronDown,
  Code2,
  Database,
  Globe,
  MessageSquare,
  Paperclip,
  SendHorizontal,
  Sparkles,
  Workflow,
} from 'lucide-vue-next'
import brandLogoUrl from '@/assets/logo.png'
import { PREVIEW_SESSIONS, useLandingHeroPreview } from './LandingHeroPreview'

defineOptions({
  name: 'LandingHeroPreview',
})

defineEmits<{
  'enter-workspace': []
}>()

const SESSION_ICONS = [MessageSquare, Sparkles, Workflow] as const
const { activeSession, reasoningExpanded, selectSession } = useLandingHeroPreview()
</script>

<style scoped lang="scss" src="./LandingHeroPreview.scss"></style>
