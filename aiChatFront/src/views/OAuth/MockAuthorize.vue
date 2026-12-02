<template>
  <div class="mock-auth-page">
    <div class="mock-auth-column">
      <section class="mock-auth-card" aria-label="QQ 互联沙盒授权">
        <div class="sandbox-badge" role="status">
          <span class="sandbox-dot" aria-hidden="true" />
          <span>开发者沙盒测试环境 · SANDBOX</span>
        </div>

        <div class="bridge-graphic" aria-hidden="true">
          <span class="provider-badge">
            <QqOutlined />
          </span>
          <span class="bridge-line">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 12h14M15 8l4 4-4 4" />
            </svg>
          </span>
          <BrandLogoMark size="sm" :show-wordmark="false" />
        </div>

        <header class="card-header">
          <h1 class="card-title">QQ 互联快捷登录</h1>
          <p class="card-subtitle">授权 ERJ Chat 访问以下基础账号信息</p>
        </header>

        <div class="account-well">
          <div class="avatar-monogram" aria-hidden="true">Q</div>
          <div class="account-meta">
            <div class="nickname-row">
              <span class="nickname">QQ 体验用户 (沙盒)</span>
              <span class="openid-tag">openid: qq_sandbox_preview</span>
            </div>
            <div class="app-name">正在申请授权登录：<strong>ERJ Chat</strong></div>
          </div>
        </div>

        <div class="scope-section">
          <div class="scope-title">该应用将获得以下权限</div>
          <ul class="scope-list">
            <li class="scope-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M8.5 12.5l2.5 2.5 4.5-5" />
              </svg>
              <span>获取您的昵称与公开头像信息</span>
            </li>
            <li class="scope-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M8.5 12.5l2.5 2.5 4.5-5" />
              </svg>
              <span>读取基础账户识别标识</span>
            </li>
          </ul>
        </div>

        <div class="sandbox-callout">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 16v-4M12 8h.01" />
          </svg>
          <p>
            当前处于本地或无域名沙盒联调模式，点击「同意并授权」将自动模拟完整 QQ 授权闭环；首次授权沙盒账号将创建档案并获赠 2,000 积分额度。
          </p>
        </div>

        <div class="actions">
          <button type="button" class="btn btn-primary" @click="handleAuthorize">
            同意并授权
          </button>
          <button type="button" class="btn btn-secondary" @click="handleCancel">
            取消授权
          </button>
        </div>
      </section>

      <SiteIcpFooter />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { QqOutlined } from '@ant-design/icons-vue'
import BrandLogoMark from '@/components/BrandLogoMark.vue'
import SiteIcpFooter from '@/components/SiteIcpFooter.vue'

defineOptions({
  name: 'MockAuthorizePage',
})

const route = useRoute()
const router = useRouter()

const handleAuthorize = () => {
  const state = (route.query.state as string) || 'mock_state'
  const platform = (route.query.platform as string) || 'qq'
  const randomSuffix = Math.random().toString(36).slice(2, 8)
  const mockCode = `mock_code_${randomSuffix}`

  router.replace({
    path: '/oauth/callback',
    query: {
      platform,
      code: mockCode,
      state,
    },
  })
}

const handleCancel = () => {
  if (window.opener) {
    window.close()
  } else {
    router.replace('/login')
  }
}
</script>

<style scoped lang="scss">
.mock-auth-page {
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background: var(--erj-canvas);
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
}

.mock-auth-column {
  width: 100%;
  max-width: 440px;
}

.mock-auth-card {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-xl);
  padding: 28px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.05);
}

.sandbox-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  margin-bottom: 20px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-amber-soft);
  border: 1px solid rgba(245, 158, 11, 0.28);
  color: #92400e;
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;

  .sandbox-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--erj-radius-full);
    background: var(--erj-amber);
    flex-shrink: 0;
  }
}

.bridge-graphic {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}

.provider-badge {
  width: 30px;
  height: 30px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  color: var(--erj-ink-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
}

.bridge-line {
  color: var(--erj-ink-subtle);
  display: inline-flex;
  align-items: center;

  svg {
    width: 16px;
    height: 16px;
  }
}

.card-header {
  padding-bottom: 16px;
  border-bottom: 1px solid var(--erj-border);
}

.card-title {
  margin: 0 0 4px;
  font-family: var(--erj-font-display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.card-subtitle {
  margin: 0;
  font-size: 13px;
  color: var(--erj-ink-muted);
}

.account-well {
  display: flex;
  align-items: center;
  gap: 14px;
  margin: 18px 0;
  padding: 14px;
  border-radius: var(--erj-radius-lg);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
}

.avatar-monogram {
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border-radius: var(--erj-radius-full);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  color: var(--erj-accent);
  font-family: var(--erj-font-display);
  font-size: 17px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}

.account-meta {
  min-width: 0;
  flex: 1;
}

.nickname-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.nickname {
  font-size: 14px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.openid-tag {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.app-name {
  margin-top: 4px;
  font-size: 12px;
  color: var(--erj-ink-muted);

  strong {
    color: var(--erj-ink-primary);
    font-weight: 600;
  }
}

.scope-section {
  margin-bottom: 18px;
}

.scope-title {
  margin-bottom: 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-muted);
}

.scope-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.scope-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--erj-ink-secondary);

  svg {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    color: var(--erj-mint);
  }
}

.sandbox-callout {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  margin-bottom: 20px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  color: var(--erj-ink-secondary);

  svg {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    margin-top: 2px;
    color: var(--erj-accent);
  }

  p {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
  }
}

.actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.btn {
  height: 42px;
  border-radius: var(--erj-radius-md);
  font-family: var(--erj-font-body);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s var(--erj-ease-spring), border-color 0.2s var(--erj-ease-spring),
    transform 0.2s var(--erj-ease-spring);
}

.btn-primary {
  border: none;
  background: var(--erj-accent);
  color: var(--erj-surface);

  &:hover {
    background: var(--erj-accent-hover);
    transform: translateY(-1px);
  }
}

.btn-secondary {
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);

  &:hover {
    border-color: var(--erj-border-strong);
    background: var(--erj-canvas);
    color: var(--erj-ink-primary);
  }
}
</style>
