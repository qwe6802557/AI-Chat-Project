<template>
  <div class="landing-page">
    <header class="landing-header">
      <div class="landing-header-inner">
        <a href="#" class="landing-brand-link" aria-label="ERJ Chat 首页">
          <BrandLogoMark size="md" />
        </a>

        <nav class="landing-nav" aria-label="主导航">
          <a href="#capabilities" class="nav-anchor">核心能力</a>
          <a href="#orchestration" class="nav-anchor">智能编排</a>
          <a href="#knowledge" class="nav-anchor">知识库与记忆</a>
          <a href="#downloads" class="nav-anchor">多端下载</a>
        </nav>

        <div class="landing-actions">
          <button type="button" class="btn-ghost" @click="goToLogin">登录</button>
          <button type="button" class="btn-primary" @click="goToWorkspace">免费进入工作台</button>
        </div>
      </div>
    </header>

    <main class="landing-main">
      <section class="hero-section">
        <div class="hero-copy">
          <span class="hero-badge" role="status">
            <span class="badge-dot" aria-hidden="true" />
            <span>免费开放 · 全栈 AI 协同平台</span>
          </span>
          <h1 class="hero-title">多模型对话、私域知识库与智能体编排，一站直达</h1>
          <p class="hero-subtitle">
            聚合主流推理模型与 OpenAI 兼容通道，内置混合检索知识库、DAG 可视化工作流与多端同步，无需订阅即刻免费使用。
          </p>
          <div class="hero-cta-row">
            <button type="button" class="btn-primary btn-lg" @click="goToWorkspace">立即免费开始</button>
            <a href="#downloads" class="btn-secondary btn-lg">下载桌面端 / Android 客户端</a>
          </div>
        </div>

        <LandingHeroPreview @enter-workspace="goToWorkspace" />
      </section>

      <LandingCapabilitiesBento />

      <section id="downloads" class="sync-download-section">
        <div class="sync-copy">
          <span class="sync-eyebrow">CROSS-PLATFORM SYNC</span>
          <h2 class="sync-title">Web · Electron 桌面端 · Flutter 移动端数据无缝同步</h2>
          <p class="sync-desc">
            会话历史、知识库引用与 DAG 编排配置在所有终端实时同步。桌面端支持全局快捷键唤醒，移动端随时随地触发智能体任务。
          </p>
        </div>
        <div class="sync-cta-group">
          <button type="button" class="btn-primary btn-lg" @click="goToWorkspace">打开 Web 工作台</button>
          <a
            :href="windowsDownloadUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="btn-secondary btn-lg"
          >
            Windows 客户端
          </a>
          <a
            :href="androidDownloadUrl"
            download
            target="_blank"
            rel="noopener noreferrer"
            class="btn-secondary btn-lg"
          >
            Android APK
          </a>
        </div>
      </section>
    </main>

    <footer class="landing-footer">
      <div class="landing-footer-inner">
        <div class="footer-top">
          <div class="footer-brand">
            <BrandLogoMark size="sm" />
            <p class="footer-tagline">免费开放 · 企业级多模型 AI 协同工作空间</p>
          </div>
          <div class="footer-links">
            <a href="#capabilities">核心能力</a>
            <a href="#orchestration">智能编排</a>
            <a href="#knowledge">知识库与记忆</a>
            <a href="#downloads">多端下载</a>
          </div>
        </div>
        <div class="footer-bottom">
          <SiteIcpFooter class="footer-icp-reset" />
        </div>
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import BrandLogoMark from '@/components/BrandLogoMark.vue'
import SiteIcpFooter from '@/components/SiteIcpFooter.vue'
import { resolveApiAssetUrl } from '@/utils/common'
import LandingCapabilitiesBento from './components/LandingCapabilitiesBento.vue'
import LandingHeroPreview from './components/LandingHeroPreview.vue'

defineOptions({
  name: 'LandingPage',
})

const router = useRouter()

const androidDownloadUrl = computed(() => resolveApiAssetUrl('/downloads/aichat-latest.apk'))

const windowsDownloadUrl = computed(() => {
  const customUrl = import.meta.env.VITE_WINDOWS_DOWNLOAD_URL?.trim()
  if (customUrl) {
    return customUrl
  }
  const gitRepo = (
    import.meta.env.VITE_PROJECT_GIT_URL || 'https://github.com/qwe6802557/AI-Chat-Project'
  )
    .trim()
    .replace(/\/+$/, '')
  return `${gitRepo}/releases/latest`
})

const goToLogin = () => {
  void router.push('/login')
}

const goToWorkspace = () => {
  void router.push('/chat')
}
</script>

<style scoped lang="scss">
.landing-page {
  min-height: 100dvh;
  background: var(--erj-canvas);
  color: var(--erj-ink-secondary);
  overflow-x: hidden;
}

.landing-header {
  position: sticky;
  top: 0;
  z-index: 40;
  height: 56px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--erj-border);
}

.landing-header-inner {
  max-width: 1280px;
  height: 100%;
  margin: 0 auto;
  padding: 0 32px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}

.landing-brand-link {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

.landing-nav {
  display: flex;
  align-items: center;
  gap: 24px;
}

.nav-anchor {
  font-size: 14px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  transition: color 0.2s var(--erj-ease-spring);

  &:hover {
    color: var(--erj-ink-primary);
  }
}

.landing-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.btn-primary,
.btn-secondary,
.btn-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 0 14px;
  border-radius: var(--erj-radius-md);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 0.2s var(--erj-ease-spring),
    border-color 0.2s var(--erj-ease-spring),
    color 0.2s var(--erj-ease-spring),
    transform 0.2s var(--erj-ease-spring);
}

.btn-lg {
  min-height: 44px;
  padding: 0 20px;
  font-size: 14px;
}

.btn-primary {
  background: var(--erj-accent);
  border: 1px solid var(--erj-accent);
  color: var(--erj-surface);

  &:hover {
    background: var(--erj-accent-hover);
    border-color: var(--erj-accent-hover);
  }

  &:active {
    transform: translateY(1px);
  }
}

.btn-secondary {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  color: var(--erj-ink-primary);

  &:hover {
    border-color: var(--erj-border-strong);
    background: var(--erj-surface-subtle);
  }
}

.btn-ghost {
  background: transparent;
  border: 1px solid transparent;
  color: var(--erj-ink-secondary);

  &:hover {
    background: var(--erj-surface-subtle);
    color: var(--erj-ink-primary);
  }
}

.landing-main {
  max-width: 1280px;
  margin: 0 auto;
  padding: 56px 32px 88px;
  display: flex;
  flex-direction: column;
  gap: 88px;
}

.hero-section {
  display: grid;
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
  align-items: center;
  gap: 40px;
}

.hero-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 20px;
}

.hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.badge-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint);
}

.hero-title {
  font-family: var(--erj-font-display);
  font-size: clamp(32px, 4vw, 46px);
  font-weight: 600;
  line-height: 1.18;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.hero-subtitle {
  max-width: 58ch;
  font-size: 16px;
  line-height: 1.65;
  color: var(--erj-ink-muted);
}

.hero-cta-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding-top: 4px;
}

.sync-download-section {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 32px;
  padding: 32px;
  border-radius: var(--erj-radius-xl);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
}

.sync-copy {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 620px;
}

.sync-eyebrow {
  font-family: var(--erj-font-mono);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.04em;
  color: var(--erj-accent);
}

.sync-title {
  font-family: var(--erj-font-display);
  font-size: clamp(22px, 2.5vw, 28px);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.sync-desc {
  font-size: 14px;
  line-height: 1.65;
  color: var(--erj-ink-muted);
}

.sync-cta-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  flex-shrink: 0;
}

.landing-footer {
  background: var(--erj-surface);
  border-top: 1px solid var(--erj-border);
}

.landing-footer-inner {
  max-width: 1280px;
  margin: 0 auto;
  padding: 32px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.footer-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 20px;
}

.footer-brand {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.footer-tagline {
  font-size: 13px;
  color: var(--erj-ink-muted);
}

.footer-links {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 20px;

  a {
    font-size: 13px;
    color: var(--erj-ink-muted);
    transition: color 0.2s var(--erj-ease-spring);

    &:hover {
      color: var(--erj-ink-primary);
    }
  }
}

.footer-bottom {
  padding-top: 16px;
  border-top: 1px solid var(--erj-surface-subtle);
}

.footer-icp-reset {
  margin-top: 0;
}

@media (max-width: 1024px) {
  .hero-section {
    grid-template-columns: 1fr;
  }

  .sync-download-section {
    flex-direction: column;
    align-items: flex-start;
  }
}

@media (max-width: 768px) {
  .landing-header-inner,
  .landing-main,
  .landing-footer-inner {
    padding-left: 16px;
    padding-right: 16px;
  }

  .landing-nav {
    display: none;
  }

  .landing-main {
    padding-top: 32px;
    padding-bottom: 56px;
    gap: 56px;
  }

  .sync-download-section {
    padding: 24px 20px;
  }
}
</style>
