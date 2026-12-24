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
import { ArrowRight } from 'lucide-vue-next'
import heroOpticalSculpture from '@/assets/visuals/hero-optical-sculpture.webp'
import landingIconRag from '@/assets/visuals/landing-icon-rag.webp'
import landingIconRouting from '@/assets/visuals/landing-icon-routing.webp'
import landingPillarDag from '@/assets/visuals/landing-pillar-dag.webp'
import landingPillarModels from '@/assets/visuals/landing-pillar-models.webp'
import landingPillarRag from '@/assets/visuals/landing-pillar-rag.webp'
import BrandLogoMark from '@/components/BrandLogoMark.vue'
import SiteIcpFooter from '@/components/SiteIcpFooter.vue'
import LandingCapabilitiesBento from './components/LandingCapabilitiesBento'
import LandingHeroPreview from './components/LandingHeroPreview'
import { useLandingPage } from './LandingPage'

defineOptions({
  name: 'LandingPage',
})

const {
  androidDownloadUrl,
  erjCodeDownloadUrl,
  windowsDownloadUrl,
  goToLogin,
  goToWorkspace,
} = useLandingPage()
</script>

<style scoped lang="scss" src="./LandingPage.scss"></style>
