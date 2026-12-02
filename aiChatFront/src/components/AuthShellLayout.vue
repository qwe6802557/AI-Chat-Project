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
          <div class="open-access-pill" role="status">
            <span class="pill-dot" aria-hidden="true" />
            <span>免费开放 · 无需订阅</span>
          </div>

          <h1 class="brand-headline">一个工作台，连接推理模型与私域知识库</h1>
          <p class="brand-lead">
            支持账号密码、邮箱验证与微信/QQ 快捷接入，注册即可免费体验全栈 AI 协同能力。
          </p>

          <ul class="capability-index">
            <li
              v-for="item in capabilityHighlights"
              :key="item.title"
              class="capability-row"
            >
              <span class="capability-main">
                <span class="capability-dot" aria-hidden="true" />
                <span class="capability-title">{{ item.title }}</span>
              </span>
              <span class="capability-tag">{{ item.tag }}</span>
            </li>
          </ul>
        </div>

        <footer class="brand-pane-footer">
          <span>OPEN ACCESS · ZERO SUBSCRIPTION WALL</span>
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

const capabilityHighlights = [
  {
    title: '多模型统一路由',
    tag: 'DeepSeek · GLM · Qwen',
  },
  {
    title: '混合检索 RAG 与记忆工坊',
    tag: 'BM25 + pgvector',
  },
  {
    title: 'DAG 智能体编排与全端同步',
    tag: 'Web · Desktop · Android',
  },
]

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
  width: 48%;
  flex-shrink: 0;
  background: var(--erj-surface);
  border-right: 1px solid var(--erj-border);
  display: flex;
  overflow: hidden;
}

.brand-pane-grid {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(15, 23, 42, 0.08) 1px, transparent 1px);
  background-size: 24px 24px;
  pointer-events: none;
}

.brand-pane-inner {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 540px;
  margin: 0 auto;
  padding: 40px 48px 36px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 32px;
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
  gap: 20px;
}

.open-access-pill {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 8px;
  padding: 6px 12px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint-soft);
  border: 1px solid rgba(16, 185, 129, 0.24);
  color: var(--erj-mint-ink);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.01em;

  .pill-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--erj-radius-full);
    background: var(--erj-mint);
    flex-shrink: 0;
  }
}

.brand-headline {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 32px;
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.025em;
  color: var(--erj-ink-primary);
}

.brand-lead {
  margin: 0;
  font-size: 15px;
  line-height: 1.65;
  color: var(--erj-ink-muted);
}

.capability-index {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.capability-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
}

.capability-main {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.capability-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint);
  flex-shrink: 0;
}

.capability-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.capability-tag {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.brand-pane-footer {
  padding-top: 16px;
  border-top: 1px solid var(--erj-border);
  font-family: var(--erj-font-mono);
  font-size: 11px;
  letter-spacing: 0.08em;
  color: var(--erj-ink-subtle);
}

.auth-form-pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 36px 24px;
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
  border-radius: var(--erj-radius-xl);
  padding: 32px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.05);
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
    box-shadow: 0 4px 12px rgba(37, 99, 235, 0.18);
    transition: background 0.2s var(--erj-ease-spring), transform 0.2s var(--erj-ease-spring);

    &:hover:not(:disabled) {
      background: var(--erj-accent-hover);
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
  transition: border-color 0.2s var(--erj-ease-spring), background 0.2s var(--erj-ease-spring),
    color 0.2s var(--erj-ease-spring);

  &:hover:not(:disabled) {
    border-color: var(--erj-border-strong);
    background: var(--erj-canvas);
    color: var(--erj-ink-primary);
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
