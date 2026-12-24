<template>
  <div class="auth-shell">
    <aside class="auth-brand-pane" aria-label="ERJ Chat 平台能力概览">
      <div class="brand-pane-skylight" aria-hidden="true" />

      <div class="brand-pane-inner">
        <header class="brand-pane-header">
          <router-link v-if="!isElectron" to="/" class="brand-home-anchor" aria-label="ERJ Chat 首页">
            <BrandLogoMark size="md" subtitle="多模态智能协同平台" />
          </router-link>
          <BrandLogoMark v-else size="md" subtitle="多模态智能协同平台" />

          <router-link v-if="!isElectron" to="/" class="back-home-link">
            <ArrowLeft :size="14" :stroke-width="1.6" aria-hidden="true" />
            <span>返回首页</span>
          </router-link>
        </header>

        <div class="brand-sculpture-stage">
          <svg class="brand-pane-blueprint" viewBox="0 0 800 500" fill="none" aria-hidden="true">
            <g stroke="rgba(148,163,184,0.2)" stroke-width="1">
              <line x1="100" y1="30" x2="100" y2="470" />
              <line x1="250" y1="20" x2="250" y2="480" />
              <line x1="400" y1="15" x2="400" y2="485" />
              <line x1="550" y1="20" x2="550" y2="480" />
              <line x1="700" y1="30" x2="700" y2="470" />
              <line x1="20" y1="115" x2="780" y2="115" />
              <line x1="10" y1="250" x2="790" y2="250" />
              <line x1="20" y1="385" x2="780" y2="385" />
            </g>
            <g stroke="rgba(100,116,139,0.4)" stroke-width="1.2" stroke-linecap="round">
              <path d="M94 115h12M100 109v12" />
              <path d="M244 115h12M250 109v12" />
              <path d="M394 115h12M400 109v12" />
              <path d="M544 115h12M550 109v12" />
              <path d="M694 115h12M700 109v12" />
              <path d="M94 250h12M100 244v12" />
              <path d="M694 250h12M700 244v12" />
              <path d="M94 385h12M100 379v12" />
              <path d="M244 385h12M250 379v12" />
              <path d="M394 385h12M400 379v12" />
              <path d="M544 385h12M550 379v12" />
              <path d="M694 385h12M700 379v12" />
            </g>
          </svg>
          <div class="sculpture-aura" aria-hidden="true" />

          <div class="sculpture-frame-anchor">
            <div class="floating-glass-pill pill-top-right" aria-hidden="true">
              <span class="floating-pill-dot" />
              <span class="floating-pill-text">66+ 多模态引擎 · 免费开放</span>
            </div>

            <img
              :src="authCrystalSculpture"
              alt="ERJ Chat 光学晶体几何雕塑"
              class="brand-sculpture-img"
              width="320"
              height="365"
            />

            <div class="floating-glass-pill pill-bottom-left" aria-hidden="true">
              <span class="floating-pill-dot" />
              <span class="floating-pill-text">Web · 桌面 · Android 实时同步</span>
            </div>
          </div>

          <!-- 原生 2K 光学折射焦散与建筑冷阴影层，随晶体悬浮呼吸联动 -->
          <div class="sculpture-caustics-stage" aria-hidden="true">
            <img
              :src="authCrystalCaustics"
              alt=""
              class="caustics-img"
              width="480"
              height="115"
            />
          </div>
        </div>

        <div class="brand-bottom-deck">
          <h1 class="brand-headline">全栈多模态智能协同，即刻免费启程</h1>

          <ul class="capability-index">
            <li class="capability-row">
              <span class="capability-icon" aria-hidden="true">
                <img :src="authCapModels" alt="" class="capability-icon-img" width="24" height="26" />
              </span>
              <span class="capability-copy">
                <span class="capability-title">多模态模型集群</span>
                <span class="capability-desc">覆盖主流大模型，跨模态深度交互</span>
              </span>
            </li>
            <li class="capability-row has-divider">
              <span class="capability-icon" aria-hidden="true">
                <img :src="authCapRag" alt="" class="capability-icon-img" width="24" height="25" />
              </span>
              <span class="capability-copy">
                <span class="capability-title">混合检索知识库与记忆工坊</span>
                <span class="capability-desc">私有化知识检索与长效记忆沉淀</span>
              </span>
            </li>
            <li class="capability-row has-divider">
              <span class="capability-icon" aria-hidden="true">
                <img :src="authCapDag" alt="" class="capability-icon-img" width="24" height="25" />
              </span>
              <span class="capability-copy">
                <span class="capability-title">敏捷智能体编排与全端同步</span>
                <span class="capability-desc">低代码工作流，跨端无缝协同</span>
              </span>
            </li>
          </ul>

          <footer class="brand-pane-footer">
            <span class="footer-left">
              <span class="footer-status-dot" aria-hidden="true" />
              <span>
                <span class="footer-mono-tag">OPEN ACCESS</span>
                · 免费开放无订阅墙 · 透明积分账本
              </span>
            </span>
            <span class="footer-right">v1.5.0 / ERJ CHAT</span>
          </footer>
        </div>
      </div>
    </aside>

    <main class="auth-form-pane">
      <header class="mobile-auth-bar">
        <router-link v-if="!isElectron" to="/" class="mobile-brand-link" aria-label="返回 ERJ Chat 首页">
          <BrandLogoMark size="sm" />
        </router-link>
        <BrandLogoMark v-else size="sm" />

        <router-link v-if="!isElectron" to="/" class="mobile-back-link">
          返回首页
        </router-link>
      </header>

      <div class="auth-card-column">
        <section class="auth-card" :aria-label="title">
          <div v-if="showModeTabs" class="mode-tabs" role="tablist" aria-label="认证方式切换">
            <button
              type="button"
              role="tab"
              :aria-selected="activeTab === 'login'"
              :class="['mode-tab-btn', { 'is-active': activeTab === 'login' }]"
              @click="switchMode('login')"
            >
              登录
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="activeTab === 'register'"
              :class="['mode-tab-btn', { 'is-active': activeTab === 'register' }]"
              @click="switchMode('register')"
            >
              注册账号
            </button>
          </div>

          <div v-if="$slots.icon" class="card-icon-badge">
            <slot name="icon" />
          </div>

          <div class="card-header">
            <h2 class="card-title">{{ title }}</h2>
            <p class="card-subtitle">{{ subtitle }}</p>
          </div>

          <slot />

          <div v-if="$slots.footer" class="card-footer">
            <slot name="footer" />
          </div>
        </section>

        <SiteIcpFooter />
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
import authCapDag from '@/assets/visuals/auth-cap-dag.webp'
import authCapModels from '@/assets/visuals/auth-cap-models.webp'
import authCapRag from '@/assets/visuals/auth-cap-rag.webp'
import authCrystalCaustics from '@/assets/visuals/auth-crystal-caustics.webp'
import authCrystalSculpture from '@/assets/visuals/auth-crystal-icosahedron.webp'
import BrandLogoMark from '@/components/BrandLogoMark.vue'
import SiteIcpFooter from '@/components/SiteIcpFooter.vue'
import type { AuthShellLayoutProps } from './AuthShellLayout.types'
import { useAuthShellLayout } from './AuthShellLayout'

defineOptions({
  name: 'AuthShellLayout',
})

const props = withDefaults(defineProps<AuthShellLayoutProps>(), {
  showModeTabs: false,
  activeTab: 'login',
})

const { isElectron, switchMode } = useAuthShellLayout(props)
</script>

<style scoped lang="scss" src="./AuthShellLayout.scss"></style>
