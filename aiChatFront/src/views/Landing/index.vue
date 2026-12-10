<template>
  <div class="landing-page">
    <header class="landing-header-wrap">
      <div class="landing-header-capsule">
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
          <button type="button" class="btn-primary btn-pill" @click="goToWorkspace">免费进入工作台</button>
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
            <button type="button" class="btn-primary btn-lg btn-pill" @click="goToWorkspace">
              <span>立即免费开始</span>
              <ArrowRight class="cta-arrow-icon" :size="16" :stroke-width="1.75" aria-hidden="true" />
            </button>
            <a href="#downloads" class="btn-secondary btn-lg btn-pill">下载桌面端 / Android 客户端</a>
          </div>
        </div>

        <div class="hero-stage-frame">
          <div class="stage-glass-card stage-glass-left" aria-hidden="true">
            <span class="glass-card-icon">
              <Network :size="15" :stroke-width="1.6" />
            </span>
            <div class="glass-card-copy">
              <span class="glass-card-title">多模型动态路由</span>
              <span class="glass-card-meta">66+ 引擎 · 0 积分默认就绪</span>
            </div>
          </div>

          <div class="hero-optical-bezel">
            <LandingHeroPreview @enter-workspace="goToWorkspace" />
          </div>

          <div class="stage-glass-card stage-glass-right" aria-hidden="true">
            <span class="glass-card-icon is-mint">
              <SearchCheck :size="15" :stroke-width="1.6" />
            </span>
            <div class="glass-card-copy">
              <span class="glass-card-title">混合 RAG 检索</span>
              <span class="glass-card-meta">BM25 + pgvector 双路召回</span>
            </div>
          </div>
        </div>

        <div class="hero-pillars-strip" aria-label="核心能力三大光学支柱">
          <a href="#capabilities" class="pillar-card">
            <div class="pillar-copy">
              <div class="pillar-title-row">
                <Network class="pillar-icon" :size="17" :stroke-width="1.6" aria-hidden="true" />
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
                <Database class="pillar-icon" :size="17" :stroke-width="1.6" aria-hidden="true" />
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
                <GitBranch class="pillar-icon" :size="17" :stroke-width="1.6" aria-hidden="true" />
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
import { ArrowRight, Database, GitBranch, Network, SearchCheck } from 'lucide-vue-next'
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
  background-color: #f6f8fc;
  background-image:
    var(--erj-canvas-skylight-strong),
    radial-gradient(rgba(148, 163, 184, 0.3) 1px, transparent 1px);
  background-size: 100% 720px, 18px 18px;
  background-repeat: no-repeat, repeat;
  color: var(--erj-ink-secondary);
  overflow-x: hidden;
}

.landing-header-wrap {
  position: sticky;
  top: 12px;
  z-index: 40;
  padding: 0 24px;
  pointer-events: none;
}

.landing-header-capsule {
  pointer-events: auto;
  max-width: 1000px;
  height: 50px;
  margin: 0 auto;
  padding: 0 12px 0 18px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: blur(16px);
  border: 1px solid rgba(226, 232, 240, 0.94);
  box-shadow:
    0 6px 24px -8px rgba(15, 23, 42, 0.09),
    0 1px 2px rgba(15, 23, 42, 0.04),
    inset 0 1px 0 rgba(255, 255, 255, 0.96);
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

.btn-pill {
  border-radius: var(--erj-radius-full);
  padding: 0 18px;
}

.btn-lg {
  min-height: 40px;
  padding: 0 22px;
  border-radius: 10px;
  font-size: 13.5px;

  &.btn-pill {
    border-radius: var(--erj-radius-full);
    padding: 0 24px;
  }
}

.cta-arrow-icon {
  transition: transform 0.2s var(--erj-ease-spring);
}

.btn-primary {
  background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%);
  border: 1px solid #1d4ed8;
  color: var(--erj-surface);
  box-shadow: var(--erj-shadow-cta), inset 0 1px 0 rgba(255, 255, 255, 0.22);

  &:hover {
    background: linear-gradient(180deg, #1d4ed8 0%, #1e40af 100%);
    border-color: #1e40af;
    box-shadow: var(--erj-shadow-cta-hover), inset 0 1px 0 rgba(255, 255, 255, 0.24);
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
  box-shadow: var(--erj-shadow-ceramic-btn);

  &:hover {
    border-color: var(--erj-accent-border);
    background: var(--erj-surface);
    color: var(--erj-accent);
    box-shadow: var(--erj-shadow-ceramic-btn-hover);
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
  max-width: 1200px;
  margin: 0 auto;
  padding: 20px 32px 72px;
  display: flex;
  flex-direction: column;
  gap: 72px;
}

.hero-section {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
}

.hero-backdrop {
  position: absolute;
  top: -64px;
  left: 50%;
  transform: translateX(-50%);
  width: min(1140px, 98vw);
  height: 480px;
  background: radial-gradient(
    ellipse at 50% 18%,
    rgba(147, 197, 253, 0.24) 0%,
    rgba(186, 230, 253, 0.14) 36%,
    rgba(255, 255, 255, 0.65) 56%,
    rgba(246, 248, 252, 0) 78%
  );
  pointer-events: none;
  z-index: 0;
}

.hero-copy {
  position: relative;
  z-index: 1;
  max-width: 860px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
}

.hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 13px;
  border-radius: var(--erj-radius-full);
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(8px);
  border: 1px solid #d1fae5;
  box-shadow: 0 2px 10px -4px rgba(5, 150, 105, 0.14), var(--erj-highlight-inset);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-mint-ink);
}

.badge-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint-bright);
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.18);
}

.hero-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: clamp(30px, 3.3vw, 44px);
  font-weight: 800;
  line-height: 1.14;
  letter-spacing: -0.03em;
  color: var(--erj-ink-primary);
}

.hero-subtitle {
  margin: 0;
  max-width: 920px;
  font-size: 14px;
  line-height: 1.52;
  color: var(--erj-ink-muted);
}

.hero-cta-row {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 12px;
  padding-top: 4px;
}

.hero-stage-frame {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 820px;
  margin: 2px auto 0;
}

.hero-optical-bezel {
  padding: 7px;
  border-radius: 20px;
  background: linear-gradient(
    155deg,
    rgba(255, 255, 255, 0.9) 0%,
    rgba(232, 242, 255, 0.64) 52%,
    rgba(255, 255, 255, 0.8) 100%
  );
  backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.96);
  box-shadow:
    0 0 0 1px rgba(203, 213, 225, 0.52),
    0 26px 64px -18px rgba(15, 23, 42, 0.16),
    inset 0 1px 0 rgba(255, 255, 255, 1);
}

.stage-glass-card {
  position: absolute;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 8px 13px 8px 10px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: blur(18px);
  border: 1px solid rgba(255, 255, 255, 0.98);
  box-shadow:
    0 0 0 1px rgba(203, 213, 225, 0.48),
    0 12px 30px -10px rgba(15, 23, 42, 0.14),
    inset 0 1px 0 rgba(255, 255, 255, 1);
  pointer-events: none;
}

.stage-glass-left {
  left: -102px;
  bottom: 36px;
}

.stage-glass-right {
  right: -130px;
  top: 76px;
}

.glass-card-icon {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  background: linear-gradient(145deg, #eff6ff 0%, #dbeafe 100%);
  border: 1px solid #bfdbfe;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.92);
  color: var(--erj-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;

  &.is-mint {
    background: linear-gradient(145deg, #ecfdf5 0%, #d1fae5 100%);
    border-color: #a7f3d0;
    color: var(--erj-mint);
  }
}

.glass-card-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.glass-card-title {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--erj-ink-primary);
  white-space: nowrap;
}

.glass-card-meta {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.hero-pillars-strip {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 1040px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}

.pillar-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 92px;
  align-items: center;
  gap: 12px;
  padding: 13px 14px 13px 18px;
  border-radius: 14px;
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
  gap: 5px;
  min-width: 0;
}

.pillar-title-row {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.pillar-icon {
  width: 16px;
  height: 16px;
  color: var(--erj-accent);
  flex-shrink: 0;
}

.pillar-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: -0.015em;
  color: var(--erj-ink-primary);
}

.pillar-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.48;
  color: var(--erj-ink-muted);
}

.pillar-visual-well {
  width: 92px;
  height: 76px;
  border-radius: 10px;
  background: radial-gradient(
    circle at 50% 45%,
    rgba(239, 246, 255, 0.65) 0%,
    rgba(255, 255, 255, 0) 72%
  );
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2px;
  overflow: visible;
  flex-shrink: 0;
}

.pillar-sculpture-img {
  width: 100%;
  max-height: 72px;
  object-fit: contain;
  display: block;
  filter: drop-shadow(0 8px 12px rgba(11, 18, 32, 0.1));
  transition: transform 0.35s var(--erj-ease-spring);

  &.is-tall {
    width: auto;
    height: 70px;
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

@media (max-width: 1200px) {
  .stage-glass-card {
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
  .landing-header-wrap {
    top: 8px;
    padding: 0 12px;
  }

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
