<template>
  <div class="auth-shell">
    <aside class="auth-brand-pane" aria-label="ERJ Chat 平台能力概览">
      <div class="brand-pane-grid" aria-hidden="true" />
      <div class="brand-pane-inner">
        <header class="brand-pane-header">
          <router-link v-if="!isElectron" to="/" class="brand-home-anchor" aria-label="ERJ Chat 首页">
            <BrandLogoMark size="md" />
          </router-link>
          <BrandLogoMark v-else size="md" />

          <router-link v-if="!isElectron" to="/" class="back-home-link">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M19 12H5M11 6l-6 6 6 6" />
            </svg>
            <span>返回首页</span>
          </router-link>
        </header>

        <div class="brand-pane-body">
          <div class="brand-sculpture-stage">
            <div class="sculpture-aura" aria-hidden="true" />
            <img
              :src="authCrystalSculpture"
              alt="ERJ Chat 光学晶体几何雕塑"
              class="brand-sculpture-img"
              width="460"
              height="458"
            />
            <div class="sculpture-ground-shadow" aria-hidden="true" />
          </div>

          <div class="brand-manifesto">
            <h1 class="brand-headline">全栈多模态智能协同，即刻免费启程</h1>
            <p class="brand-lead">
              统一接入主流推理模型、私域混合检索知识库与可视化智能体编排。
            </p>
          </div>

          <ul class="capability-index">
            <li class="capability-row">
              <span class="capability-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 3 3 8l9 5 9-5-9-5Z" />
                  <path d="m3 12.5 9 5 9-5" />
                  <path d="m3 17 9 5 9-5" />
                </svg>
              </span>
              <span class="capability-copy">
                <span class="capability-title">多模态模型集群</span>
                <span class="capability-desc">统一路由 DeepSeek、GLM、Qwen 与免费长上下文引擎</span>
              </span>
            </li>
            <li class="capability-row">
              <span class="capability-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
                  <ellipse cx="12" cy="5.5" rx="7.5" ry="3" />
                  <path d="M4.5 5.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" />
                  <path d="M4.5 11.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" />
                </svg>
              </span>
              <span class="capability-copy">
                <span class="capability-title">混合检索知识库与记忆工坊</span>
                <span class="capability-desc">BM25 与 pgvector 双路语义召回，三层长期记忆实时协同</span>
              </span>
            </li>
            <li class="capability-row">
              <span class="capability-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="4" width="6" height="5" rx="1.5" />
                  <rect x="15" y="4" width="6" height="5" rx="1.5" />
                  <rect x="9" y="15" width="6" height="5" rx="1.5" />
                  <path d="M6 9v2.5a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 18 11.5V9" />
                  <path d="M12 13v2" />
                </svg>
              </span>
              <span class="capability-copy">
                <span class="capability-title">敏捷智能体编排与全端同步</span>
                <span class="capability-desc">DAG 条件分支与全链路 Trace，Web · 桌面 · Android 实时同步</span>
              </span>
            </li>
          </ul>
        </div>

        <footer class="brand-pane-footer">
          <span class="footer-status-dot" aria-hidden="true" />
          <span>OPEN ACCESS · 免费开放无订阅墙 · 透明积分账本</span>
        </footer>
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
  width: 52%;
  flex-shrink: 0;
  background: linear-gradient(152deg, #f8fafc 0%, #eef2f8 52%, #e6ecf5 100%);
  border-right: 1px solid var(--erj-border);
  display: flex;
  overflow: hidden;
}

.brand-pane-grid {
  position: absolute;
  inset: 0;
  background-image:
    radial-gradient(circle at 46% 36%, rgba(255, 255, 255, 0.85) 0%, rgba(255, 255, 255, 0) 56%),
    radial-gradient(rgba(11, 18, 32, 0.055) 1px, transparent 1px);
  background-size: 100% 100%, 26px 26px;
  pointer-events: none;
}

.brand-pane-inner {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 580px;
  margin: 0 auto;
  padding: 32px 48px 28px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 20px;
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
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  transition: border-color 0.2s var(--erj-ease-spring), color 0.2s var(--erj-ease-spring),
    background 0.2s var(--erj-ease-spring);

  svg {
    width: 14px;
    height: 14px;
  }

  &:hover {
    color: var(--erj-accent);
    border-color: var(--erj-accent-border);
    background: var(--erj-accent-soft);
  }
}

.brand-pane-body {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.brand-sculpture-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px 0 8px;
  user-select: none;
}

.sculpture-aura {
  position: absolute;
  width: 300px;
  height: 220px;
  border-radius: 9999px;
  background: radial-gradient(
    ellipse at center,
    rgba(37, 99, 235, 0.11) 0%,
    rgba(255, 255, 255, 0.72) 45%,
    rgba(255, 255, 255, 0) 74%
  );
  filter: blur(12px);
  pointer-events: none;
}

.brand-sculpture-img {
  position: relative;
  z-index: 1;
  width: clamp(200px, 21vw, 272px);
  height: auto;
  display: block;
  filter: drop-shadow(0 20px 30px rgba(11, 18, 32, 0.1));
  transition: transform 0.55s var(--erj-ease-spring);

  &:hover {
    transform: translateY(-4px);
  }
}

.sculpture-ground-shadow {
  position: absolute;
  bottom: 2px;
  width: clamp(150px, 16vw, 220px);
  height: 20px;
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(11, 18, 32, 0.12) 0%, rgba(11, 18, 32, 0) 72%);
  pointer-events: none;
}

.brand-manifesto {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.brand-headline {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: clamp(24px, 2.3vw, 29px);
  font-weight: 700;
  line-height: 1.24;
  letter-spacing: -0.025em;
  color: var(--erj-ink-primary);
}

.brand-lead {
  margin: 0;
  font-size: 14px;
  line-height: 1.62;
  color: var(--erj-ink-muted);
}

.capability-index {
  list-style: none;
  margin: 2px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.capability-row {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

.capability-icon {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.88);
  border: 1px solid var(--erj-border);
  box-shadow: var(--erj-shadow-subtle), var(--erj-highlight-inset);
  color: var(--erj-ink-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;

  svg {
    width: 17px;
    height: 17px;
  }
}

.capability-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.capability-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--erj-ink-primary);
}

.capability-desc {
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--erj-ink-muted);
}

.brand-pane-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 14px;
  border-top: 1px solid rgba(203, 213, 225, 0.7);
  font-family: var(--erj-font-mono);
  font-size: 11px;
  letter-spacing: 0.05em;
  color: var(--erj-ink-muted);
}

.footer-status-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint);
  flex-shrink: 0;
}

.auth-form-pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 36px 28px;
  background:
    radial-gradient(circle at 86% 12%, rgba(37, 99, 235, 0.05), transparent 44%),
    linear-gradient(180deg, #f9fbfd 0%, var(--erj-canvas) 100%);
}

.mobile-auth-bar {
  display: none;
  width: 100%;
  max-width: 440px;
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
  max-width: 440px;
}

.auth-card {
  width: 100%;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 18px;
  padding: 32px 34px;
  box-shadow: var(--erj-shadow-floating), var(--erj-highlight-inset);
}

.mode-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  margin-bottom: 24px;
  border-radius: var(--erj-radius-lg);
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
}

.mode-tab-btn {
  height: 36px;
  border: none;
  border-radius: var(--erj-radius-md);
  background: transparent;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-body);
  font-size: 14px;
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
  margin-bottom: 24px;
}

.card-title {
  margin: 0 0 6px;
  font-family: var(--erj-font-display);
  font-size: 22px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.card-subtitle {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--erj-ink-muted);
}

.card-footer {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--erj-border);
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
    margin-bottom: 16px;
  }

  .ant-form-item-label {
    padding-bottom: 6px;

    > label {
      height: auto;
      font-size: 13px;
      font-weight: 500;
      color: var(--erj-ink-secondary);
    }
  }

  .ant-input-affix-wrapper,
  .ant-input {
    min-height: 44px;
    border-radius: var(--erj-radius-md);
    border-color: var(--erj-border);
    background: var(--erj-surface);
    font-family: var(--erj-font-body);
    font-size: 14px;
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
    }

    .ant-input-prefix {
      color: var(--erj-ink-subtle);
      margin-right: 10px;
    }
  }

  .auth-submit-btn {
    width: 100%;
    height: 44px;
    border: none;
    border-radius: var(--erj-radius-md);
    background: var(--erj-accent);
    color: var(--erj-surface);
    font-family: var(--erj-font-body);
    font-size: 14px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    box-shadow: var(--erj-shadow-cta);
    transition: background 0.2s var(--erj-ease-spring), transform 0.2s var(--erj-ease-spring),
      box-shadow 0.2s var(--erj-ease-spring);

    &:hover:not(:disabled) {
      background: var(--erj-accent-hover);
      box-shadow: var(--erj-shadow-cta-hover);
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
    height: 44px;
    min-width: 118px;
    padding: 0 14px;
    border-radius: var(--erj-radius-md);
    border: 1px solid var(--erj-border);
    background: var(--erj-surface-subtle);
    color: var(--erj-ink-primary);
    font-size: 13px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;

    &:hover:not(:disabled) {
      border-color: var(--erj-accent-border);
      background: var(--erj-accent-soft);
      color: var(--erj-accent);
    }

    &:disabled {
      color: var(--erj-ink-subtle);
      background: var(--erj-canvas);
      border-color: var(--erj-border);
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
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  box-shadow: var(--erj-shadow-subtle);
  transition: border-color 0.2s var(--erj-ease-spring), background 0.2s var(--erj-ease-spring),
    color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);

  &:hover:not(:disabled) {
    border-color: var(--erj-border-strong);
    background: var(--erj-surface-code);
    color: var(--erj-ink-primary);
    box-shadow: var(--erj-shadow-card);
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
