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
            <span>免费开放 · 全栈 AI 协同平台 · 66+ 多模态模型</span>
          </span>
          <h1 class="hero-title">免费开放的全栈 AI 协同工作台</h1>
          <p class="hero-subtitle">
            聚合前沿推理模型、混合检索知识库与可视化 DAG 编排，全端同步即刻免费使用
          </p>
          <div class="hero-cta-row">
            <button type="button" class="btn-primary btn-lg btn-pill" @click="goToWorkspace">
              <span>立即免费开始</span>
              <ArrowRight class="cta-arrow-icon" :size="15" :stroke-width="1.75" aria-hidden="true" />
            </button>
            <a href="#downloads" class="btn-secondary btn-lg btn-pill">下载桌面端 / Android 客户端</a>
          </div>
        </div>

        <div class="hero-stage-frame">
          <div class="stage-glass-card stage-glass-left" aria-hidden="true">
            <img :src="landingIconRouting" alt="" class="glass-card-3d-icon" width="28" height="27" />
            <div class="glass-card-copy">
              <span class="glass-card-title">多模型动态路由</span>
              <span class="glass-card-meta">0 积分双引擎</span>
            </div>
          </div>

          <div class="hero-optical-bezel">
            <LandingHeroPreview @enter-workspace="goToWorkspace" />
          </div>

          <div class="stage-glass-card stage-glass-right" aria-hidden="true">
            <img :src="landingIconRag" alt="" class="glass-card-3d-icon" width="28" height="29" />
            <div class="glass-card-copy">
              <span class="glass-card-title">混合 RAG 检索</span>
              <span class="glass-card-meta">18ms 语义召回</span>
            </div>
          </div>
        </div>

        <div class="hero-pillars-strip" aria-label="核心能力三大光学支柱">
          <a href="#capabilities" class="pillar-card">
            <div class="pillar-copy">
              <h2 class="pillar-title">多模型协同</h2>
              <p class="pillar-desc">跨模型联合调度与动态协同，充分释放基础集群最大效能</p>
            </div>
            <div class="pillar-visual-well" aria-hidden="true">
              <img :src="landingPillarModels" alt="" class="pillar-sculpture-img" width="60" height="68" loading="lazy" />
            </div>
          </a>

          <a href="#knowledge" class="pillar-card">
            <div class="pillar-copy">
              <h2 class="pillar-title">混合知识库</h2>
              <p class="pillar-desc">混合 RAG 检索与私有向量库结合，实现 18ms 毫秒级语义召回</p>
            </div>
            <div class="pillar-visual-well" aria-hidden="true">
              <img :src="landingPillarRag" alt="" class="pillar-sculpture-img" width="62" height="67" loading="lazy" />
            </div>
          </a>

          <a href="#orchestration" class="pillar-card">
            <div class="pillar-copy">
              <h2 class="pillar-title">智能体编排</h2>
              <p class="pillar-desc">可视化 DAG 编排与多智能体工作流，无缝整合工具与 API</p>
            </div>
            <div class="pillar-visual-well" aria-hidden="true">
              <img :src="landingPillarDag" alt="" class="pillar-sculpture-img" width="60" height="68" loading="lazy" />
            </div>
          </a>
        </div>
      </section>

      <LandingCapabilitiesBento />

      <section id="downloads" class="sync-download-section">
        <div class="sync-content-col">
          <div class="sync-copy">
            <span class="sync-eyebrow">CROSS-PLATFORM SYNC</span>
            <h2 class="sync-title">Web · ERJ Code 编码端 · 桌面端 · 移动端全端协同</h2>
            <p class="sync-desc">
              会话历史、知识库引用与模型额度在所有终端实时同步。ERJ Code 桌面编码智能体直连本地仓库、终端与 MCP 生态，移动端随时触发智能体任务。
            </p>
          </div>
          <div class="sync-cta-group">
            <button type="button" class="btn-primary btn-lg" @click="goToWorkspace">打开 Web 工作台</button>
            <a
              :href="erjCodeDownloadUrl"
              download
              target="_blank"
              rel="noopener noreferrer"
              class="btn-secondary btn-lg"
            >
              ERJ Code (Windows)
            </a>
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
import { ArrowRight } from 'lucide-vue-next'
import heroOpticalSculpture from '@/assets/visuals/hero-optical-sculpture.webp'
import landingIconRag from '@/assets/visuals/landing-icon-rag.webp'
import landingIconRouting from '@/assets/visuals/landing-icon-routing.webp'
import landingPillarDag from '@/assets/visuals/landing-pillar-dag.webp'
import landingPillarModels from '@/assets/visuals/landing-pillar-models.webp'
import landingPillarRag from '@/assets/visuals/landing-pillar-rag.webp'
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

const erjCodeDownloadUrl = computed(() =>
  resolveApiAssetUrl('/downloads/ERJ-Code-latest-Setup.exe'),
)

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
    radial-gradient(rgba(148, 163, 184, 0.2) 1px, transparent 1px);
  background-size: 100% 720px, 18px 18px;
  background-repeat: no-repeat, repeat;
  color: var(--erj-ink-secondary);
  overflow-x: hidden;
}

.landing-header-wrap {
  position: sticky;
  top: 0;
  z-index: 40;
  padding: 17px 24px 0;
  pointer-events: none;
}

.landing-header-capsule {
  pointer-events: auto;
  max-width: 1000px;
  height: 53px;
  margin: 0 auto;
  padding: 0 11px 0 22px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(16px);
  border: 1px solid rgba(226, 232, 240, 0.92);
  box-shadow:
    0 6px 24px -8px rgba(15, 23, 42, 0.08),
    0 1px 2px rgba(15, 23, 42, 0.03),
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
  gap: 36px;
  margin-left: 28px;
}

.nav-anchor {
  font-size: 13.5px;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: #475569;
  white-space: nowrap;
  transition: color 0.2s var(--erj-ease-spring);

  &:hover {
    color: var(--erj-ink-primary);
  }
}

.landing-actions {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-shrink: 0;

  .btn-pill {
    min-height: 33px;
    padding: 0 17px;
    font-size: 13px;
    letter-spacing: 0.015em;
  }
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
  height: 36px;
  min-height: 36px;
  padding: 0 18px;
  border-radius: 10px;
  font-size: 13px;
  letter-spacing: 0.015em;

  &.btn-pill {
    border-radius: var(--erj-radius-full);
    padding: 0 19px;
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
  max-width: 1064px;
  margin: 0 auto;
  padding: 50px 32px 84px;
  display: flex;
  flex-direction: column;
  gap: 144px;
}

.hero-section {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0;
}

.hero-backdrop {
  position: absolute;
  top: -110px;
  left: 50%;
  transform: translateX(-50%);
  width: 100vw;
  max-width: 1920px;
  height: 640px;
  background: radial-gradient(
    ellipse 56% 64% at 50% 22%,
    rgba(147, 197, 253, 0.24) 0%,
    rgba(186, 230, 253, 0.12) 38%,
    rgba(246, 248, 252, 0) 70%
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
  gap: 0;
}

.hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 26px;
  padding: 0 14px;
  border-radius: var(--erj-radius-full);
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  box-shadow: 0 2px 8px -4px rgba(5, 150, 105, 0.14);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.025em;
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
  margin: 23px 0 0;
  font-family: var(--erj-font-display);
  font-size: clamp(32px, 2.75vw, 42px);
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: 0.018em;
  color: var(--erj-ink-primary);
}

.hero-subtitle {
  margin: 14px 0 0;
  max-width: 740px;
  font-size: 14.5px;
  line-height: 1.5;
  letter-spacing: 0.02em;
  color: #475569;
}

.hero-cta-row {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 14px;
  margin-top: 24px;
}

.hero-stage-frame {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 800px;
  margin: 39px auto 0;
}

.hero-optical-bezel {
  padding: 9px;
  border-radius: 18px;
  background: linear-gradient(
    155deg,
    rgba(255, 255, 255, 0.92) 0%,
    rgba(232, 242, 255, 0.68) 52%,
    rgba(255, 255, 255, 0.84) 100%
  );
  backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.98);
  box-shadow:
    0 0 0 1px rgba(203, 213, 225, 0.56),
    0 22px 46px -18px rgba(37, 99, 235, 0.14),
    0 28px 66px -18px rgba(15, 23, 42, 0.14),
    inset 0 1px 0 rgba(255, 255, 255, 1);
}

.stage-glass-card {
  position: absolute;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 11px;
  min-width: 171px;
  padding: 11px 16px 11px 13px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(18px);
  border: 1px solid rgba(255, 255, 255, 0.98);
  box-shadow:
    0 0 0 1px rgba(203, 213, 225, 0.48),
    0 14px 32px -10px rgba(15, 23, 42, 0.14),
    inset 0 1px 0 rgba(255, 255, 255, 1);
  pointer-events: none;
}

.stage-glass-left {
  left: -79px;
  bottom: 47px;
}

.stage-glass-right {
  right: -79px;
  top: 118px;
}

.glass-card-3d-icon {
  width: 28px;
  height: 28px;
  object-fit: contain;
  display: block;
  flex-shrink: 0;
}

.glass-card-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.glass-card-title {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.015em;
  color: var(--erj-ink-primary);
  white-space: nowrap;
}

.glass-card-meta {
  font-family: var(--erj-font-body);
  font-size: 11.5px;
  letter-spacing: 0.01em;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.hero-pillars-strip {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 1000px;
  margin: 40px auto 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 23px;
}

.pillar-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 74px;
  align-items: center;
  gap: 12px;
  min-height: 96px;
  padding: 13px 16px 13px 22px;
  border-radius: 14px;
  background: var(--erj-surface);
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

.pillar-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.015em;
  color: var(--erj-ink-primary);
}

.pillar-desc {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.58;
  letter-spacing: 0.012em;
  color: var(--erj-ink-muted);
}

.pillar-visual-well {
  width: 74px;
  height: 68px;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: visible;
  flex-shrink: 0;
}

.pillar-sculpture-img {
  width: auto;
  height: 62px;
  max-width: 68px;
  object-fit: contain;
  display: block;
  transition: transform 0.35s var(--erj-ease-spring);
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

@media (max-height: 850px) and (min-width: 1025px) {
  .landing-main {
    padding-top: 26px;
    gap: 112px;
  }

  .hero-title {
    margin-top: 15px;
    font-size: 38px;
  }

  .hero-subtitle {
    margin-top: 10px;
  }

  .hero-cta-row {
    margin-top: 18px;
  }

  .hero-stage-frame {
    margin-top: 24px;
  }

  .hero-pillars-strip {
    margin-top: 24px;
  }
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
