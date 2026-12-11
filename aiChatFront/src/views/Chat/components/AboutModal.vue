<template>
  <a-modal
    :open="open"
    :footer="null"
    :closable="true"
    :centered="true"
    :width="532"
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
          下载手机客户端 (Android)
        </a-button>
        <a-button class="visit-repo-btn" @click="handleVisitRepo">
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
import { RefreshCw } from 'lucide-vue-next'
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
  padding: 54px 24px 22px;
  text-align: center;
  background: var(--erj-surface);
  overflow: hidden;
  isolation: isolate;
}

.about-skylight-backdrop {
  position: absolute;
  inset: 0 0 auto 0;
  height: 272px;
  background: radial-gradient(
    ellipse 84% 72% at 50% 0%,
    rgba(147, 197, 253, 0.36) 0%,
    rgba(219, 234, 254, 0.18) 48%,
    rgba(255, 255, 255, 0) 80%
  );
  pointer-events: none;
  z-index: -2;
}

.about-dot-matrix {
  position: absolute;
  inset: 0 0 auto 0;
  height: 256px;
  background-image: radial-gradient(rgba(100, 145, 210, 0.24) 1px, transparent 1px);
  background-size: 8px 8px;
  -webkit-mask-image: radial-gradient(ellipse 74% 78% at 50% 10%, #000 0%, rgba(0, 0, 0, 0.45) 48%, transparent 82%);
  mask-image: radial-gradient(ellipse 74% 78% at 50% 10%, #000 0%, rgba(0, 0, 0, 0.45) 48%, transparent 82%);
  pointer-events: none;
  z-index: -1;
}

.app-brand-dock {
  width: 104px;
  height: 104px;
  border-radius: 24px;
  background: linear-gradient(180deg, #ffffff 0%, #f4f7fb 100%);
  border: 1px solid #e2e6e9;
  box-shadow:
    inset 0 1px 0 #ffffff,
    0 14px 30px -10px rgba(37, 99, 235, 0.16),
    0 4px 12px -4px rgba(15, 23, 42, 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 28px;
}

.app-brand-logo {
  width: 66px;
  height: 66px;
  border-radius: 15px;
  object-fit: contain;
  display: block;
}

.app-name {
  font-family: var(--erj-font-display);
  font-size: 30px;
  font-weight: 700;
  color: #0f172a;
  margin: 0 0 12px 0;
  letter-spacing: -0.025em;
  line-height: 1.15;
}

.version-track {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 18px;
}

.app-version {
  display: inline-flex;
  align-items: center;
  font-family: var(--erj-font-body);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 600;
  color: #334155;
  background: #eef4ff;
  border: 1px solid #d6e4fa;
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
  color: #334155;
  line-height: 1.62;
  margin: 0 0 18px 0;
  max-width: 456px;
}

.feature-pills {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-bottom: 26px;
}

.feature-pill {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 12px;
  font-size: 12px;
  font-weight: 400;
  color: #475569;
  background: var(--erj-surface);
  border: 1px solid #e2e8f0;
  border-radius: var(--erj-radius-full);
}

.action-buttons {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  margin-bottom: 26px;

  .check-update-btn,
  .download-mobile-btn,
  .visit-repo-btn {
    width: 100%;
    height: 39px;
    border-radius: 8px;
    font-size: 13.5px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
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
  padding-top: 18px;
  border-top: 1px solid #e8eaed;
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
