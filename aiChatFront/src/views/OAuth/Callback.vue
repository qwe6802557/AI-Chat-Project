<template>
  <div class="oauth-callback-page">
    <div class="callback-column">
      <section class="callback-card" aria-live="polite">
        <div class="callback-brand">
          <BrandLogoMark size="sm" />
        </div>

        <div v-if="loading" class="status-box">
          <div class="spinner" aria-hidden="true" />
          <div class="status-mono">SYNCING OAUTH TOKEN...</div>
          <h3>正在完成第三方账号授权...</h3>
          <p>安全交换登录凭据中，请稍候</p>
        </div>

        <div v-else-if="success" class="status-box is-success">
          <div class="status-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M8.5 12.5l2.5 2.5 4.5-5" />
            </svg>
          </div>
          <h3>授权成功！</h3>
          <p>正在自动同步登录状态，即将进入 ERJ Chat 工作台...</p>
        </div>

        <div v-else class="status-box is-error">
          <div class="status-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v5M12 16h.01" />
            </svg>
          </div>
          <h3>授权登录失败</h3>
          <p class="error-detail">{{ errorMessage }}</p>
          <button type="button" class="retry-btn" @click="handleClose">关闭窗口</button>
        </div>

        <div class="callback-meta">
          <span>state_machine: {{ stateMachineLabel }}</span>
          <span>RFC 6749</span>
        </div>
      </section>

      <SiteIcpFooter />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BrandLogoMark from '@/components/BrandLogoMark.vue'
import SiteIcpFooter from '@/components/SiteIcpFooter.vue'
import { handleOAuthCallback } from '@/api/oauth'
import { useAuthStore } from '@/stores'

defineOptions({
  name: 'OAuthCallbackPage',
})

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const loading = ref(true)
const success = ref(false)
const errorMessage = ref('')

const stateMachineLabel = computed(() => {
  if (loading.value) return 'PENDING'
  return success.value ? 'OK' : 'ERR'
})

const handleClose = () => {
  if (window.opener) {
    window.close()
  } else {
    router.replace('/login')
  }
}

onMounted(async () => {
  const code = route.query.code as string
  const state = (route.query.state as string) || ''
  const platform = (route.query.platform as string) || 'qq'

  if (!code) {
    loading.value = false
    errorMessage.value = '未检测到授权临时凭证 Code，授权已取消或已失效'
    return
  }

  try {
    const res = await handleOAuthCallback({
      platform,
      code,
      state,
    })

    success.value = true
    loading.value = false

    // 若存在父窗口，跨窗口回传登录会话并在短延迟后关闭弹窗
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(
        {
          type: 'OAUTH_LOGIN_SUCCESS',
          session: res.data,
        },
        window.location.origin,
      )
      setTimeout(() => {
        window.close()
      }, 500)
    } else {
      authStore.setAuthSession(res.data)
      setTimeout(() => {
        router.replace('/chat')
      }, 500)
    }
  } catch (error: any) {
    loading.value = false
    success.value = false
    errorMessage.value =
      error?.response?.data?.message || error?.message || '第三方授权校验失败，请重试'

    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(
        {
          type: 'OAUTH_LOGIN_ERROR',
          message: errorMessage.value,
        },
        window.location.origin,
      )
    }
  }
})
</script>

<style scoped lang="scss">
.oauth-callback-page {
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background: var(--erj-canvas);
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
}

.callback-column {
  width: 100%;
  max-width: 420px;
}

.callback-card {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-xl);
  padding: 28px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.05);
  text-align: center;
}

.callback-brand {
  display: flex;
  justify-content: center;
  margin-bottom: 24px;
}

.status-box {
  padding: 8px 0 4px;

  h3 {
    margin: 16px 0 6px;
    font-family: var(--erj-font-display);
    font-size: 19px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--erj-ink-primary);
  }

  p {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--erj-ink-muted);
  }
}

.status-mono {
  margin-top: 14px;
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--erj-accent);
}

.spinner {
  width: 44px;
  height: 44px;
  margin: 0 auto;
  border: 3px solid var(--erj-border);
  border-top-color: var(--erj-accent);
  border-radius: var(--erj-radius-full);
  animation: erj-spin 0.8s linear infinite;
}

@keyframes erj-spin {
  to {
    transform: rotate(360deg);
  }
}

.status-icon {
  width: 52px;
  height: 52px;
  margin: 0 auto;
  border-radius: var(--erj-radius-full);
  display: inline-flex;
  align-items: center;
  justify-content: center;

  svg {
    width: 24px;
    height: 24px;
  }
}

.status-box.is-success .status-icon {
  background: var(--erj-mint-soft);
  border: 1px solid rgba(16, 185, 129, 0.28);
  color: var(--erj-mint);
}

.status-box.is-error .status-icon {
  background: var(--erj-coral-soft);
  border: 1px solid rgba(239, 68, 68, 0.28);
  color: var(--erj-coral);
}

.error-detail {
  color: var(--erj-coral) !important;
  margin-top: 8px !important;
}

.retry-btn {
  margin-top: 20px;
  height: 38px;
  padding: 0 22px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.2s var(--erj-ease-spring), background 0.2s var(--erj-ease-spring),
    color 0.2s var(--erj-ease-spring);

  &:hover {
    border-color: var(--erj-border-strong);
    background: var(--erj-canvas);
    color: var(--erj-ink-primary);
  }
}

.callback-meta {
  margin-top: 24px;
  padding-top: 14px;
  border-top: 1px solid var(--erj-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-subtle);
}
</style>
