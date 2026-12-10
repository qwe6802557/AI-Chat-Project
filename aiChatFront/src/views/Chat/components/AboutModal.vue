<template>
  <a-modal
    :open="open"
    :footer="null"
    :closable="true"
    :centered="true"
    :width="480"
    wrap-class-name="erj-ceramic-modal erj-about-modal"
    :mask-style="modalMaskStyle"
    class="about-modal"
    @cancel="handleClose"
  >
    <div class="about-content">
      <div class="about-skylight-backdrop" aria-hidden="true" />
      <div class="about-dot-matrix" aria-hidden="true" />

      <div class="app-brand-dock">
        <img :src="brandLogoUrl" alt="ERJ Chat" class="app-brand-logo" />
      </div>

      <h1 class="app-name">ERJ Chat</h1>

      <div class="version-track">
        <span class="app-version">v1.5.0 · 正式版</span>
        <span class="version-status">
          <span class="status-emerald-dot" aria-hidden="true" />
          已是最新
        </span>
      </div>

      <p class="app-description">
        面向研发与创意团队的全栈多模态 AI 协同工作台，聚合多模型路由、混合知识库与 DAG 编排，全端同步免费使用。
      </p>

      <div class="feature-pills">
        <span class="feature-pill">多模型智能路由</span>
        <span class="feature-pill">混合检索知识库</span>
        <span class="feature-pill">可视化 DAG 编排</span>
      </div>

      <div class="action-buttons">
        <a-button type="primary" class="check-update-btn" @click="handleCheckUpdate">
          <template #icon><RefreshCw :size="15" :stroke-width="1.8" /></template>
          检查更新
        </a-button>
        <a-button class="download-mobile-btn" @click="handleDownloadMobile">
          <template #icon><Smartphone :size="15" :stroke-width="1.7" /></template>
          下载手机客户端 (Android)
        </a-button>
        <a-button class="visit-repo-btn" @click="handleVisitRepo">
          <template #icon><ExternalLink :size="15" :stroke-width="1.7" /></template>
          访问项目仓库
        </a-button>
      </div>

      <div class="about-footer">
        <p class="copyright">&copy; 2026 ERJ Chat. All rights reserved.</p>
        <SiteIcpFooter />
      </div>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue'
import { ExternalLink, RefreshCw, Smartphone } from 'lucide-vue-next'
import brandLogoUrl from '@/assets/logo.png'
import SiteIcpFooter from '@/components/SiteIcpFooter.vue'
import { resolveApiAssetUrl } from '@/utils/common'

defineOptions({
  name: 'AboutModal',
})

defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const modalMaskStyle = {
  backgroundColor: 'rgba(241, 245, 249, 0.56)',
  backdropFilter: 'blur(6px)',
  WebkitBackdropFilter: 'blur(6px)',
}

const handleClose = () => {
  emit('update:open', false)
}

const handleCheckUpdate = () => {
  message.success({
    content: '当前已是最新版本 v1.5.0',
    key: 'checkUpdate',
  })
}

const handleDownloadMobile = () => {
  window.open(resolveApiAssetUrl('/downloads/aichat-latest.apk'), '_blank')
}

const handleVisitRepo = () => {
  window.open(import.meta.env.VITE_PROJECT_GIT_URL, '_blank')
}
</script>

<style scoped lang="scss">
.about-content {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 40px 36px 24px;
  text-align: center;
  background: var(--erj-surface);
  overflow: hidden;
  isolation: isolate;
}

.about-skylight-backdrop {
  position: absolute;
  inset: 0 0 auto 0;
  height: 220px;
  background: radial-gradient(
    ellipse 86% 68% at 50% 0%,
    rgba(59, 130, 246, 0.115) 0%,
    rgba(56, 189, 248, 0.045) 48%,
    rgba(255, 255, 255, 0) 78%
  );
  pointer-events: none;
  z-index: -2;
}

.about-dot-matrix {
  position: absolute;
  inset: 0 0 auto 0;
  height: 210px;
  background-image: radial-gradient(rgba(59, 130, 246, 0.22) 1px, transparent 1px);
  background-size: 14px 14px;
  -webkit-mask-image: radial-gradient(ellipse 72% 76% at 50% 8%, #000 0%, rgba(0, 0, 0, 0.45) 48%, transparent 82%);
  mask-image: radial-gradient(ellipse 72% 76% at 50% 8%, #000 0%, rgba(0, 0, 0, 0.45) 48%, transparent 82%);
  pointer-events: none;
  z-index: -1;
}

.app-brand-dock {
  width: 96px;
  height: 96px;
  border-radius: 22px;
  background: linear-gradient(180deg, #ffffff 0%, #f4f7fb 100%);
  border: 1px solid #e2eaf4;
  box-shadow:
    inset 0 1px 0 #ffffff,
    0 14px 30px -10px rgba(37, 99, 235, 0.18),
    0 4px 12px -4px rgba(15, 23, 42, 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 20px;
}

.app-brand-logo {
  width: 62px;
  height: 62px;
  border-radius: 14px;
  object-fit: contain;
  display: block;
}

.app-name {
  font-family: var(--erj-font-display);
  font-size: 28px;
  font-weight: 700;
  color: var(--erj-ink-primary);
  margin: 0 0 10px 0;
  letter-spacing: -0.02em;
  line-height: 1.15;
}

.version-track {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}

.app-version {
  display: inline-flex;
  align-items: center;
  font-family: var(--erj-font-body);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  padding: 3px 11px;
  border-radius: var(--erj-radius-full);
}

.version-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 500;
  color: #059669;
}

.status-emerald-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #10b981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.18);
}

.app-description {
  font-size: 13.5px;
  color: var(--erj-ink-muted);
  line-height: 1.65;
  margin: 0 0 18px 0;
  max-width: 382px;
  letter-spacing: 0.01em;
}

.feature-pills {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-bottom: 24px;
}

.feature-pill {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
  background: var(--erj-surface);
  border: 1px solid #e2e8f0;
  border-radius: var(--erj-radius-full);
  padding: 4px 12px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.action-buttons {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  max-width: 400px;
  margin-bottom: 24px;

  .check-update-btn,
  .download-mobile-btn,
  .visit-repo-btn {
    height: 42px;
    border-radius: 10px;
    font-size: 13.5px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    transition: all 0.18s var(--erj-ease-spring);
  }

  .check-update-btn {
    background: linear-gradient(180deg, #3b82f6 0%, #2563eb 100%);
    border: none;
    color: #ffffff;
    box-shadow: var(--erj-shadow-cta);

    &:hover {
      background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%);
      box-shadow: var(--erj-shadow-cta-hover);
      transform: translateY(-1px);
    }
  }

  .download-mobile-btn,
  .visit-repo-btn {
    border: 1px solid #e2e8f0;
    color: var(--erj-ink-primary);
    background: var(--erj-surface);
    box-shadow: var(--erj-shadow-ceramic-btn);

    &:hover {
      border-color: #cbd5e1;
      color: var(--erj-accent);
      background: #f8fafc;
      box-shadow: var(--erj-shadow-ceramic-btn-hover);
    }
  }
}

.about-footer {
  width: 100%;
  padding-top: 16px;
  border-top: 1px solid #eef2f7;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;

  :deep(.site-icp-footer) {
    margin-top: 0;
  }
}

.copyright {
  font-size: 12px;
  color: var(--erj-ink-subtle);
  margin: 0;
}
</style>
