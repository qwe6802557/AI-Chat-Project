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
          <svg class="brand-pane-blueprint" viewBox="0 0 640 520" fill="none" aria-hidden="true">
            <g stroke="rgba(148,163,184,0.22)" stroke-width="1">
              <line x1="120" y1="60" x2="120" y2="460" />
              <line x1="255" y1="40" x2="255" y2="480" />
              <line x1="390" y1="40" x2="390" y2="480" />
              <line x1="525" y1="60" x2="525" y2="460" />
              <line x1="70" y1="130" x2="575" y2="130" />
              <line x1="60" y1="260" x2="585" y2="260" />
              <line x1="70" y1="390" x2="575" y2="390" />
            </g>
            <g stroke="rgba(100,116,139,0.42)" stroke-width="1.2" stroke-linecap="round">
              <path d="M115 130h10M120 125v10" />
              <path d="M250 130h10M255 125v10" />
              <path d="M385 130h10M390 125v10" />
              <path d="M520 130h10M525 125v10" />
              <path d="M115 260h10M120 255v10" />
              <path d="M520 260h10M525 255v10" />
              <path d="M115 390h10M120 385v10" />
              <path d="M250 390h10M255 385v10" />
              <path d="M385 390h10M390 385v10" />
              <path d="M520 390h10M525 385v10" />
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
              width="330"
              height="374"
            />

            <div class="floating-glass-pill pill-bottom-left" aria-hidden="true">
              <span class="floating-pill-dot" />
              <span class="floating-pill-text">Web · 桌面 · Android 实时同步</span>
            </div>
          </div>

          <!-- 11 点钟冷光穿透水晶投射的宽幅菱形折射焦散光网 -->
          <div class="sculpture-caustics-stage" aria-hidden="true">
            <svg class="caustics-svg" viewBox="0 0 480 120" fill="none">
              <defs>
                <radialGradient id="auth-caustic-ambient" cx="55%" cy="48%" r="48%">
                  <stop offset="0%" stop-color="#6A9AD8" stop-opacity="0.38" />
                  <stop offset="48%" stop-color="#98BBE0" stop-opacity="0.22" />
                  <stop offset="100%" stop-color="#C8D8E8" stop-opacity="0" />
                </radialGradient>
                <radialGradient id="auth-caustic-core" cx="56%" cy="50%" r="36%">
                  <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1" />
                  <stop offset="32%" stop-color="#E6F7FF" stop-opacity="0.9" />
                  <stop offset="68%" stop-color="#7DD3FC" stop-opacity="0.32" />
                  <stop offset="100%" stop-color="#38BDF8" stop-opacity="0" />
                </radialGradient>
                <linearGradient id="auth-caustic-beam" x1="120" y1="30" x2="395" y2="95" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stop-color="#7EA9DC" stop-opacity="0.06" />
                  <stop offset="45%" stop-color="#E0F2FE" stop-opacity="0.72" />
                  <stop offset="72%" stop-color="#FFFFFF" stop-opacity="0.92" />
                  <stop offset="100%" stop-color="#93C5FD" stop-opacity="0" />
                </linearGradient>
                <filter id="auth-caustic-blur" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="1.4" />
                </filter>
                <filter id="auth-caustic-soft" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="5.5" />
                </filter>
              </defs>
              <ellipse cx="260" cy="58" rx="205" ry="40" fill="url(#auth-caustic-ambient)" filter="url(#auth-caustic-soft)" />
              <polygon points="168,36 312,26 410,72 246,94 114,66" fill="url(#auth-caustic-beam)" filter="url(#auth-caustic-blur)" />
              <g filter="url(#auth-caustic-blur)" stroke="#60A5FA" stroke-opacity="0.48" stroke-width="1.4">
                <path d="M132 62 L322 36 M168 42 L352 78 M208 32 L298 90 M154 74 L378 56" />
              </g>
              <ellipse cx="268" cy="58" rx="76" ry="18" fill="url(#auth-caustic-core)" />
              <g stroke="#FFFFFF" stroke-opacity="0.88" stroke-width="1.5" stroke-linecap="round" filter="url(#auth-caustic-blur)">
                <line x1="216" y1="58" x2="322" y2="58" />
                <line x1="242" y1="45" x2="296" y2="71" />
                <line x1="296" y1="45" x2="242" y2="71" />
              </g>
            </svg>
          </div>
        </div>

        <div class="brand-bottom-deck">
          <h1 class="brand-headline">全栈多模态智能协同，即刻免费启程</h1>

          <ul class="capability-index">
            <li class="capability-row">
              <span class="capability-icon" aria-hidden="true">
                <Box :size="19" :stroke-width="1.5" />
              </span>
              <span class="capability-copy">
                <span class="capability-title">多模态模型集群</span>
                <span class="capability-desc">覆盖主流大模型，跨模态深度交互</span>
              </span>
            </li>
            <li class="capability-row has-divider">
              <span class="capability-icon" aria-hidden="true">
                <Database :size="19" :stroke-width="1.5" />
              </span>
              <span class="capability-copy">
                <span class="capability-title">混合检索知识库与记忆工坊</span>
                <span class="capability-desc">私有化知识检索与长效记忆沉淀</span>
              </span>
            </li>
            <li class="capability-row has-divider">
              <span class="capability-icon" aria-hidden="true">
                <GitBranch :size="19" :stroke-width="1.5" />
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
import { useRouter } from 'vue-router'
import { ArrowLeft, Box, Database, GitBranch } from 'lucide-vue-next'
import authCrystalSculpture from '@/assets/visuals/auth-crystal-icosahedron.webp'
import BrandLogoMark from '@/components/BrandLogoMark.vue'
import SiteIcpFooter from '@/components/SiteIcpFooter.vue'

defineOptions({
  name: 'AuthShellLayout',
})

const props = withDefaults(
  defineProps<{
    title: string
    subtitle: string
    showModeTabs?: boolean
    activeTab?: 'login' | 'register'
  }>(),
  {
    showModeTabs: false,
    activeTab: 'login',
  },
)

const router = useRouter()

// Electron file:// 运行环境没有 Web 营销着陆页，隐藏返回首页入口
const isElectron = typeof window !== 'undefined' && window.location.protocol === 'file:'

const switchMode = (target: 'login' | 'register') => {
  if (props.activeTab === target) return
  router.push(target === 'login' ? '/login' : '/register')
}
</script>

<style scoped lang="scss">
.auth-shell {
  min-height: 100dvh;
  display: flex;
  background: var(--erj-canvas);
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
}

.auth-brand-pane {
  position: relative;
  width: 50%;
  flex-shrink: 0;
  background: #f3f6fa;
  border-right: 1px solid #e8eef5;
  display: flex;
  overflow: hidden;
}

.brand-pane-skylight {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse 76% 46% at 50% 16%, rgba(147, 197, 253, 0.24) 0%, rgba(186, 230, 253, 0.1) 42%, transparent 72%),
    radial-gradient(circle at 46% 42%, rgba(255, 255, 255, 0.85) 0%, rgba(255, 255, 255, 0) 58%);
  pointer-events: none;
}

.brand-pane-blueprint {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -52%);
  width: min(640px, 112%);
  height: auto;
  mask-image: radial-gradient(ellipse 72% 70% at 50% 48%, #000 35%, transparent 86%);
  -webkit-mask-image: radial-gradient(ellipse 72% 70% at 50% 48%, #000 35%, transparent 86%);
  pointer-events: none;
}

.brand-pane-inner {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 920px;
  margin: 0 auto;
  padding: clamp(24px, 3vh, 36px) clamp(40px, 3.5vw, 64px) clamp(20px, 2.4vh, 28px);
  display: flex;
  flex-direction: column;
  gap: 0;
}

.brand-pane-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.brand-home-anchor {
  display: inline-flex;
  align-items: center;
  text-decoration: none;
}

.back-home-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 4px;
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  transition: color 0.2s var(--erj-ease-spring);

  &:hover {
    color: var(--erj-accent);
  }
}

.brand-sculpture-stage {
  position: relative;
  flex: 1;
  min-height: 360px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 16px 0 38px;
  user-select: none;
}

.sculpture-frame-anchor {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  z-index: 2;
}

.sculpture-aura {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -56%);
  width: 380px;
  height: 300px;
  border-radius: 9999px;
  background: radial-gradient(
    ellipse at 45% 42%,
    rgba(56, 189, 248, 0.18) 0%,
    rgba(37, 99, 235, 0.09) 36%,
    rgba(255, 255, 255, 0.7) 58%,
    rgba(255, 255, 255, 0) 78%
  );
  filter: blur(16px);
  pointer-events: none;
}

.brand-sculpture-img {
  position: relative;
  z-index: 2;
  width: clamp(272px, 21.5vw, 376px);
  height: auto;
  display: block;
  filter: drop-shadow(0 22px 34px rgba(37, 99, 235, 0.14));
  animation: crystal-levitate 5.8s ease-in-out infinite;
}

.sculpture-caustics-stage {
  position: relative;
  margin-top: -30px;
  transform: translateX(20px);
  width: clamp(320px, 32vw, 450px);
  z-index: 1;
  pointer-events: none;
  animation: caustic-breathe 5.8s ease-in-out infinite;
}

.caustics-svg {
  width: 100%;
  height: auto;
  display: block;
}

.floating-glass-pill {
  position: absolute;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(16px);
  border: 1px solid rgba(255, 255, 255, 0.98);
  box-shadow:
    0 0 0 1px rgba(203, 213, 225, 0.5),
    0 12px 28px -8px rgba(15, 23, 42, 0.13),
    inset 0 1px 0 rgba(255, 255, 255, 1);
  pointer-events: none;
}

.pill-top-right {
  top: 30px;
  right: -96px;
}

.pill-bottom-left {
  bottom: 26px;
  left: -94px;
}

.floating-pill-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--erj-accent);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.16);
  flex-shrink: 0;
}

.floating-pill-text {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  white-space: nowrap;
}

@keyframes crystal-levitate {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-7px);
  }
}

@keyframes caustic-breathe {
  0%,
  100% {
    transform: translateX(20px) scale(1);
    opacity: 0.96;
  }
  50% {
    transform: translateX(20px) scale(0.94);
    opacity: 0.78;
  }
}

@media (prefers-reduced-motion: reduce) {
  .brand-sculpture-img,
  .sculpture-caustics-stage {
    animation: none;
  }
}

.brand-bottom-deck {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.brand-headline {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: clamp(21px, 1.65vw, 25px);
  font-weight: 700;
  line-height: 1.24;
  letter-spacing: -0.025em;
  color: var(--erj-ink-primary);
}

.capability-index {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
}

.capability-row {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 9px;

  &.has-divider {
    padding-left: 18px;
    border-left: 1px solid rgba(203, 213, 225, 0.76);
  }
}

.capability-icon {
  color: #334155;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.capability-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.capability-title {
  font-size: 13px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--erj-ink-primary);
  white-space: nowrap;
}

.capability-desc {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--erj-ink-muted);
}

.brand-pane-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 4px;
  padding-top: 14px;
  border-top: 1px solid rgba(203, 213, 225, 0.72);
  font-family: var(--erj-font-body);
  font-size: 11px;
  letter-spacing: 0.01em;
  color: var(--erj-ink-muted);
}

.footer-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--erj-ink-secondary);
}

.footer-mono-tag {
  font-family: var(--erj-font-mono);
  letter-spacing: 0.04em;
  font-weight: 600;
}

.footer-right {
  font-family: var(--erj-font-mono);
  letter-spacing: 0.04em;
  color: var(--erj-ink-subtle);
  white-space: nowrap;
}

.footer-status-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-accent);
  flex-shrink: 0;
}

.auth-form-pane {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 36px 28px 56px;
  background:
    radial-gradient(circle at 86% 10%, rgba(59, 130, 246, 0.06), transparent 44%),
    #f8fafc;
}

@media (min-width: 1025px) {
  .auth-form-pane :deep(.site-icp-footer) {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 24px;
    margin-top: 0;
  }
}

.mobile-auth-bar {
  display: none;
  width: 100%;
  max-width: 404px;
  margin-bottom: 16px;
  align-items: center;
  justify-content: space-between;
}

.mobile-brand-link {
  display: inline-flex;
  text-decoration: none;
}

.mobile-back-link {
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  text-decoration: none;

  &:hover {
    color: var(--erj-accent);
  }
}

.auth-card-column {
  width: 100%;
  max-width: clamp(372px, 22vw, 408px);
}

.auth-card {
  width: 100%;
  background: var(--erj-surface);
  border: 1px solid #e6ecf5;
  border-radius: 18px;
  padding: 24px 28px;
  box-shadow:
    0 2px 6px rgba(15, 23, 42, 0.04),
    0 20px 48px -14px rgba(15, 23, 42, 0.11),
    var(--erj-highlight-inset);
}

.mode-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  margin-bottom: 20px;
  border-radius: 10px;
  background: #f1f5f9;
  border: 1px solid rgba(226, 232, 240, 0.7);
}

.mode-tab-btn {
  height: 32px;
  border: none;
  border-radius: var(--erj-radius-md);
  background: transparent;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-body);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.2s var(--erj-ease-spring), color 0.2s var(--erj-ease-spring),
    box-shadow 0.2s var(--erj-ease-spring);

  &:hover:not(.is-active) {
    color: var(--erj-ink-primary);
  }

  &.is-active {
    background: var(--erj-surface);
    color: var(--erj-ink-primary);
    font-weight: 600;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
  }
}

.card-icon-badge {
  width: 44px;
  height: 44px;
  margin-bottom: 16px;
  border-radius: var(--erj-radius-lg);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  color: var(--erj-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;

  :deep(svg) {
    width: 20px;
    height: 20px;
  }
}

.card-header {
  margin-bottom: 20px;
  text-align: center;
}

.card-title {
  margin: 0 0 5px;
  font-family: var(--erj-font-display);
  font-size: 21px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.card-subtitle {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--erj-ink-muted);
}

.card-footer {
  margin-top: 14px;
  padding-top: 2px;
  border-top: none;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 13px;
  color: var(--erj-ink-muted);

  :deep(a),
  :deep(button) {
    color: var(--erj-accent);
    font-weight: 600;
    background: transparent;
    border: none;
    padding: 0;
    cursor: pointer;

    &:hover {
      color: var(--erj-accent-hover);
      text-decoration: underline;
    }
  }
}

:deep(.auth-form) {
  .ant-form-item {
    margin-bottom: 13px;
  }

  .ant-form-item-label {
    padding-bottom: 5px;

    > label {
      height: auto;
      font-size: 12px;
      font-weight: 600;
      color: #334155;

      &.ant-form-item-required::before {
        display: none !important;
      }
    }
  }

  .ant-checkbox-inner {
    width: 15px;
    height: 15px;
    border-radius: 4px !important;
    border-color: #cbd5e1;
  }

  .ant-input-affix-wrapper,
  .ant-input {
    min-height: 40px;
    border-radius: var(--erj-radius-md);
    border-color: var(--erj-border);
    background: var(--erj-surface);
    font-family: var(--erj-font-body);
    font-size: 13.5px;
    color: var(--erj-ink-primary);
    box-shadow: none;
    transition: border-color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);

    &:hover {
      border-color: var(--erj-border-strong);
    }

    &:focus,
    &.ant-input-affix-wrapper-focused {
      border-color: var(--erj-accent);
      box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
    }

    .ant-input {
      min-height: auto;
      border: none;
      box-shadow: none;
      background: transparent;
      padding: 0;

      &:-webkit-autofill,
      &:-webkit-autofill:hover,
      &:-webkit-autofill:focus {
        -webkit-box-shadow: 0 0 0 1000px #ffffff inset !important;
        -webkit-text-fill-color: var(--erj-ink-primary) !important;
        transition: background-color 9999s ease-out 0s;
      }
    }

    .ant-input-prefix {
      color: var(--erj-ink-subtle);
      margin-right: 10px;
    }
  }

  .auth-submit-btn {
    width: 100%;
    height: 42px;
    border: 1px solid #1d4ed8;
    border-radius: var(--erj-radius-md);
    background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%);
    color: var(--erj-surface);
    font-family: var(--erj-font-body);
    font-size: 14px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    box-shadow: var(--erj-shadow-cta), inset 0 1px 0 rgba(255, 255, 255, 0.22);
    transition: background 0.2s var(--erj-ease-spring), transform 0.2s var(--erj-ease-spring),
      box-shadow 0.2s var(--erj-ease-spring);

    &:hover:not(:disabled) {
      background: linear-gradient(180deg, #1d4ed8 0%, #1e40af 100%);
      box-shadow: var(--erj-shadow-cta-hover), inset 0 1px 0 rgba(255, 255, 255, 0.24);
      transform: translateY(-1px);
    }
  }

  .auth-inline-action-wrap {
    display: flex;
    align-items: stretch;
    gap: 10px;

    .auth-inline-input {
      flex: 1;
      min-width: 0;
    }
  }

  .auth-send-code-btn {
    height: 40px;
    min-width: 112px;
    padding: 0 14px;
    border-radius: var(--erj-radius-md);
    border: 1px solid var(--erj-border);
    background: var(--erj-surface);
    color: var(--erj-ink-primary);
    font-size: 13px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    box-shadow: var(--erj-shadow-ceramic-btn);
    white-space: nowrap;

    &:hover:not(:disabled) {
      border-color: var(--erj-accent-border);
      background: var(--erj-surface);
      color: var(--erj-accent);
      box-shadow: var(--erj-shadow-ceramic-btn-hover);
    }

    &:disabled {
      color: var(--erj-ink-subtle);
      background: var(--erj-canvas);
      border-color: var(--erj-border);
      box-shadow: none;
    }
  }
}

:deep(.auth-social-divider) {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 20px 0 14px;
  color: var(--erj-ink-subtle);
  font-size: 12px;

  &::before,
  &::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--erj-border);
  }
}

:deep(.auth-social-grid) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

:deep(.auth-social-btn) {
  height: 40px;
  padding: 0 14px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: #0f172a;
  font-family: var(--erj-font-body);
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  box-shadow: var(--erj-shadow-ceramic-btn);
  transition: border-color 0.2s var(--erj-ease-spring), background 0.2s var(--erj-ease-spring),
    color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);

  &:hover:not(:disabled) {
    border-color: var(--erj-border-strong);
    background: var(--erj-surface);
    color: var(--erj-ink-primary);
    box-shadow: var(--erj-shadow-ceramic-btn-hover);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

@media (max-width: 1024px) {
  .auth-brand-pane {
    display: none;
  }

  .auth-form-pane {
    justify-content: flex-start;
    padding: 20px 16px 32px;
  }

  .mobile-auth-bar {
    display: flex;
  }
}

@media (max-width: 480px) {
  .auth-card {
    padding: 24px 20px;
    border-radius: var(--erj-radius-lg);
  }
}
</style>
