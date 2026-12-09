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
        <div class="hero-backdrop" aria-hidden="true" />
        <div class="hero-copy">
          <span class="hero-badge" role="status">
            <span class="badge-dot" aria-hidden="true" />
            <span>免费开放 · 全栈 AI 协同平台</span>
          </span>
          <h1 class="hero-title">免费开放的全栈 AI 协同工作台</h1>
          <p class="hero-subtitle">
            聚合主流推理模型与 OpenAI 兼容通道，内置混合检索知识库、DAG 可视化工作流与多端同步，无需订阅即刻免费使用。
          </p>
          <div class="hero-cta-row">
            <button type="button" class="btn-primary btn-lg" @click="goToWorkspace">
              <span>立即免费开始</span>
              <svg class="cta-arrow-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </button>
            <a href="#downloads" class="btn-secondary btn-lg">下载桌面端 / Android 客户端</a>
          </div>
        </div>

        <div class="hero-stage-frame">
          <div class="stage-callout stage-callout-left" aria-hidden="true">
            <span class="callout-pill">多模型动态路由</span>
            <span class="callout-pin" />
          </div>
          <LandingHeroPreview @enter-workspace="goToWorkspace" />
          <div class="stage-callout stage-callout-right" aria-hidden="true">
            <span class="callout-pin" />
            <span class="callout-pill">混合 RAG 检索</span>
          </div>
        </div>

        <div class="hero-pillars-strip" aria-label="核心能力三大光学支柱">
          <a href="#capabilities" class="pillar-card">
            <div class="pillar-copy">
              <div class="pillar-title-row">
                <svg class="pillar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="6.5" cy="7.5" r="2.5" />
                  <circle cx="17.5" cy="7.5" r="2.5" />
                  <circle cx="12" cy="17" r="2.5" />
                  <path d="M8.8 8.6 10.6 14.8M15.2 8.6 13.4 14.8M9 7.5h6" />
                </svg>
                <h2 class="pillar-title">多模型协同</h2>
              </div>
              <p class="pillar-desc">秒级切换 66+ 前沿模型，0 积分长上下文双引擎默认就绪，轻松应对高密度推理。</p>
            </div>
            <div class="pillar-visual-well" aria-hidden="true">
              <img :src="modelsDualEngineSculpture" alt="" class="pillar-sculpture-img" width="190" height="125" loading="lazy" />
            </div>
          </a>

          <a href="#knowledge" class="pillar-card">
            <div class="pillar-copy">
              <div class="pillar-title-row">
                <svg class="pillar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <ellipse cx="12" cy="5.5" rx="7" ry="2.8" />
                  <path d="M5 5.5v6c0 1.55 3.13 2.8 7 2.8s7-1.25 7-2.8v-6" />
                  <path d="M5 11.5v6c0 1.55 3.13 2.8 7 2.8s7-1.25 7-2.8v-6" />
                </svg>
                <h2 class="pillar-title">混合知识库</h2>
              </div>
              <p class="pillar-desc">融合 BM25 与 pgvector 双路语义召回，搭配可编辑三层长期记忆档案。</p>
            </div>
            <div class="pillar-visual-well" aria-hidden="true">
              <img :src="landingRagVaultSculpture" alt="" class="pillar-sculpture-img is-tall" width="144" height="136" loading="lazy" />
            </div>
          </a>

          <a href="#orchestration" class="pillar-card">
            <div class="pillar-copy">
              <div class="pillar-title-row">
                <svg class="pillar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="6" height="5" rx="1.4" />
                  <rect x="15" y="4" width="6" height="5" rx="1.4" />
                  <rect x="9" y="15" width="6" height="5" rx="1.4" />
                  <path d="M6 9v2.4a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V9M12 13v2" />
                </svg>
                <h2 class="pillar-title">智能体编排</h2>
              </div>
              <p class="pillar-desc">可视化 DAG 工作流画布，灵活组装检索、工具与条件分支，毫秒级全链路观测。</p>
            </div>
            <div class="pillar-visual-well" aria-hidden="true">
              <img :src="landingDagNodesSculpture" alt="" class="pillar-sculpture-img" width="190" height="110" loading="lazy" />
            </div>
          </a>
        </div>
      </section>

      <LandingCapabilitiesBento />

      <section id="downloads" class="sync-download-section">
        <div class="sync-content-col">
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
        </div>

        <div class="sync-visual-stage" aria-hidden="true">
          <div class="sync-visual-halo" />
          <img
            :src="heroOpticalSculpture"
            alt="ERJ Chat 精密光学核心雕塑"
            class="sync-sculpture-img"
            width="540"
            height="279"
            loading="lazy"
          />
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
import heroOpticalSculpture from '@/assets/visuals/hero-optical-sculpture.webp'
import landingDagNodesSculpture from '@/assets/visuals/landing-dag-nodes.webp'
import landingRagVaultSculpture from '@/assets/visuals/landing-rag-vault.webp'
import modelsDualEngineSculpture from '@/assets/visuals/models-dual-engine.webp'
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
  background-image: radial-gradient(rgba(11, 18, 32, 0.055) 1px, transparent 1px);
  background-size: 28px 28px;
  color: var(--erj-ink-secondary);
  overflow-x: hidden;
}

.landing-header {
  position: sticky;
  top: 0;
  z-index: 40;
  height: 60px;
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--erj-border);
  box-shadow: 0 1px 3px rgba(11, 18, 32, 0.03);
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
  gap: 7px;
  min-height: 36px;
  padding: 0 15px;
  border-radius: var(--erj-radius-md);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 0.2s var(--erj-ease-spring),
    border-color 0.2s var(--erj-ease-spring),
    color 0.2s var(--erj-ease-spring),
    box-shadow 0.2s var(--erj-ease-spring),
    transform 0.2s var(--erj-ease-spring);
}

.btn-lg {
  min-height: 44px;
  padding: 0 22px;
  border-radius: 10px;
  font-size: 14px;
}

.cta-arrow-icon {
  width: 15px;
  height: 15px;
  transition: transform 0.2s var(--erj-ease-spring);
}

.btn-primary {
  background: var(--erj-accent);
  border: 1px solid var(--erj-accent);
  color: var(--erj-surface);
  box-shadow: var(--erj-shadow-cta);

  &:hover {
    background: var(--erj-accent-hover);
    border-color: var(--erj-accent-hover);
    box-shadow: var(--erj-shadow-cta-hover);
    transform: translateY(-1px);

    .cta-arrow-icon {
      transform: translateX(2px);
    }
  }

  &:active {
    transform: translateY(0);
  }
}

.btn-secondary {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  color: var(--erj-ink-primary);
  box-shadow: var(--erj-shadow-subtle), var(--erj-highlight-inset);

  &:hover {
    border-color: var(--erj-border-strong);
    background: var(--erj-surface);
    box-shadow: var(--erj-shadow-card);
    transform: translateY(-1px);
  }
}

.btn-ghost {
  background: transparent;
  border: 1px solid transparent;
  color: var(--erj-ink-secondary);
  font-weight: 500;

  &:hover {
    background: var(--erj-surface-subtle);
    color: var(--erj-ink-primary);
  }
}

.landing-main {
  max-width: 1280px;
  margin: 0 auto;
  padding: 52px 32px 88px;
  display: flex;
  flex-direction: column;
  gap: 92px;
}

.hero-section {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 40px;
}

.hero-backdrop {
  position: absolute;
  top: -64px;
  left: 50%;
  transform: translateX(-50%);
  width: min(1080px, 96vw);
  height: 460px;
  background: radial-gradient(
    ellipse at 50% 24%,
    rgba(255, 255, 255, 0.92) 0%,
    rgba(239, 246, 255, 0.56) 44%,
    rgba(245, 247, 250, 0) 74%
  );
  pointer-events: none;
  z-index: 0;
}

.hero-copy {
  position: relative;
  z-index: 1;
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 18px;
}

.hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 14px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  box-shadow: var(--erj-shadow-subtle), var(--erj-highlight-inset);
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.badge-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint);
}

.hero-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: clamp(34px, 4.3vw, 52px);
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.03em;
  color: var(--erj-ink-primary);
}

.hero-subtitle {
  margin: 0;
  max-width: 60ch;
  font-size: 16px;
  line-height: 1.68;
  color: var(--erj-ink-muted);
}

.hero-cta-row {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 12px;
  padding-top: 6px;
}

.hero-stage-frame {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 1040px;
  margin: 0 auto;
}

.stage-callout {
  position: absolute;
  display: inline-flex;
  align-items: center;
  z-index: 2;
  pointer-events: none;
}

.stage-callout-left {
  left: -124px;
  top: 42%;
}

.stage-callout-right {
  right: -120px;
  top: 34%;
}

.callout-pill {
  padding: 6px 12px;
  border-radius: var(--erj-radius-md);
  background: rgba(255, 255, 255, 0.94);
  border: 1px solid var(--erj-border);
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
  white-space: nowrap;
}

.callout-pin {
  width: 28px;
  height: 1px;
  background: linear-gradient(90deg, var(--erj-border-strong), var(--erj-accent-border));
}

.hero-pillars-strip {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 1040px;
  margin: -10px auto 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
}

.pillar-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 118px;
  align-items: center;
  gap: 14px;
  padding: 18px 18px 18px 20px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.96);
  border: 1px solid var(--erj-border);
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  text-decoration: none;
  transition:
    border-color 0.22s var(--erj-ease-spring),
    box-shadow 0.22s var(--erj-ease-spring),
    transform 0.22s var(--erj-ease-spring);

  &:hover {
    border-color: var(--erj-accent-border);
    box-shadow: var(--erj-shadow-card-hover), var(--erj-highlight-inset);
    transform: translateY(-2px);

    .pillar-sculpture-img {
      transform: translateY(-3px) scale(1.03);
    }
  }
}

.pillar-copy {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.pillar-title-row {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.pillar-icon {
  width: 17px;
  height: 17px;
  color: var(--erj-accent);
  flex-shrink: 0;
}

.pillar-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 15.5px;
  font-weight: 700;
  letter-spacing: -0.015em;
  color: var(--erj-ink-primary);
}

.pillar-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.56;
  color: var(--erj-ink-muted);
}

.pillar-visual-well {
  width: 118px;
  height: 98px;
  border-radius: 12px;
  background:
    radial-gradient(circle at 50% 45%, rgba(255, 255, 255, 0.95) 0%, rgba(239, 246, 255, 0.5) 55%, rgba(245, 247, 250, 0.92) 100%);
  border: 1px solid rgba(220, 227, 236, 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px;
  overflow: hidden;
  flex-shrink: 0;
}

.pillar-sculpture-img {
  width: 100%;
  max-height: 82px;
  object-fit: contain;
  display: block;
  filter: drop-shadow(0 8px 12px rgba(11, 18, 32, 0.1));
  transition: transform 0.35s var(--erj-ease-spring);

  &.is-tall {
    width: auto;
    height: 80px;
  }
}

.sync-download-section {
  display: grid;
  grid-template-columns: minmax(0, 1.26fr) minmax(0, 0.74fr);
  align-items: center;
  gap: 32px;
  padding: 36px 40px;
  border-radius: 20px;
  background: linear-gradient(135deg, #ffffff 0%, #f7faff 100%);
  border: 1px solid var(--erj-border);
  box-shadow: var(--erj-shadow-floating), var(--erj-highlight-inset);
  overflow: hidden;
}

.sync-content-col {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.sync-visual-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px 0;
}

.sync-visual-halo {
  position: absolute;
  width: 320px;
  height: 180px;
  border-radius: 9999px;
  background: radial-gradient(
    ellipse at center,
    rgba(37, 99, 235, 0.1) 0%,
    rgba(255, 255, 255, 0) 72%
  );
  filter: blur(14px);
}

.sync-sculpture-img {
  position: relative;
  z-index: 1;
  width: min(100%, 380px);
  height: auto;
  display: block;
  filter: drop-shadow(0 18px 28px rgba(11, 18, 32, 0.1));
}

.sync-copy {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 680px;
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
  font-size: clamp(20px, 2.05vw, 25px);
  font-weight: 600;
  line-height: 1.32;
  letter-spacing: -0.02em;
  text-wrap: balance;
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

@media (max-width: 1280px) {
  .stage-callout {
    display: none;
  }
}

@media (max-width: 1024px) {
  .hero-pillars-strip {
    grid-template-columns: 1fr;
    margin-top: 0;
  }

  .sync-download-section {
    grid-template-columns: 1fr;
    padding: 32px 28px;
  }

  .sync-visual-stage {
    order: -1;
  }

  .sync-sculpture-img {
    width: min(100%, 320px);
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
