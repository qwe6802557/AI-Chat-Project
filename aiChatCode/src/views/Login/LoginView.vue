<template>
  <div class="login-stage">
    <LoginBrandGallery />

    <section class="login-form-pane">
      <div class="login-theme-corner">
        <ThemeModeSegment tooltip-placement="bottom" />
      </div>
      <div class="login-card">
        <div class="card-head">
          <div>
            <h2 class="card-title">登录 ERJ 账号</h2>
            <p class="card-sub">与 ERJ Chat 共享账号体系与可用积分余额</p>
          </div>
          <div class="node-switcher" role="group" aria-label="后端服务节点">
            <button
              type="button"
              :class="['node-pill', { active: isCloudNode }]"
              @click="selectPresetNode(DEFAULT_CLOUD_API_BASE)"
            >
              线上云端
            </button>
            <button
              type="button"
              :class="['node-pill', { active: isLocalNode }]"
              @click="selectPresetNode(DEFAULT_LOCAL_API_BASE)"
            >
              本地 :3000
            </button>
          </div>
        </div>

        <form class="form-body" @submit.prevent="handleSubmit">
          <label class="field-group">
            <span class="field-label">服务节点地址</span>
            <input
              v-model="apiNodeInput"
              type="text"
              class="ceramic-input mono-num"
              placeholder="https://aichat.yanggenbwebsite.site"
              @blur="applyCustomNode"
            />
          </label>

          <label class="field-group">
            <span class="field-label">用户名 / 邮箱</span>
            <input
              v-model="username"
              type="text"
              class="ceramic-input"
              placeholder="请输入 ERJ 账号"
              autocomplete="username"
              required
            />
          </label>

          <label class="field-group">
            <span class="field-label">密码</span>
            <input
              v-model="password"
              type="password"
              class="ceramic-input"
              placeholder="请输入密码"
              autocomplete="current-password"
              required
            />
          </label>

          <label class="field-group">
            <span class="field-label">图形验证码</span>
            <div class="captcha-row">
              <input
                v-model="captchaCode"
                type="text"
                class="ceramic-input mono-num"
                placeholder="输入右侧字符"
                maxlength="6"
                required
              />
              <button
                type="button"
                class="captcha-box"
                title="点击刷新验证码"
                @click="loadCaptcha()"
              >
                <img
                  v-if="captchaImage"
                  :src="captchaImage"
                  alt="图形验证码"
                  class="captcha-img"
                />
                <span v-else-if="captchaSvg" class="captcha-svg" v-html="captchaSvg" />
                <RefreshCw v-else :size="16" :stroke-width="1.5" />
              </button>
            </div>
          </label>

          <div v-if="errorMsg" class="error-banner" role="alert">{{ errorMsg }}</div>

          <button type="submit" class="primary-cta" :disabled="submitting">
            <span>{{ submitting ? '正在验证身份...' : '进入研发工作台' }}</span>
            <ArrowRight :size="16" :stroke-width="1.6" />
          </button>
        </form>

        <div class="preview-divider">
          <span>离线界面检视</span>
        </div>

        <button
          type="button"
          class="preview-sandbox-btn"
          @click="handleEnterPreview"
        >
          <LayoutPanelLeft :size="15" :stroke-width="1.6" />
          <span>预览工作台界面（离线 UI 沙盒）</span>
        </button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowRight, LayoutPanelLeft, RefreshCw } from 'lucide-vue-next'
import DOMPurify from 'dompurify'
import { getCaptcha } from '@/api/auth'
import { DEFAULT_CLOUD_API_BASE, DEFAULT_LOCAL_API_BASE } from '@/api/request'
import { useAuthStore } from '@/stores/auth'
import ThemeModeSegment from '@/components/ThemeModeSegment.vue'
import LoginBrandGallery from './components/LoginBrandGallery.vue'

const authStore = useAuthStore()

const apiNodeInput = ref(authStore.apiBaseUrl)
const username = ref('')
const password = ref('')
const captchaCode = ref('')
const captchaId = ref('')
const captchaImage = ref('')
const captchaSvg = ref('')
const submitting = ref(false)
const errorMsg = ref('')

const isCloudNode = computed(() => authStore.apiBaseUrl === DEFAULT_CLOUD_API_BASE)
const isLocalNode = computed(() => authStore.apiBaseUrl === DEFAULT_LOCAL_API_BASE)

/**
 * 拉取图形验证码
 * @param options.preserveError 登录失败自动刷新验证码时保留既有错误提示，避免吞错
 */
const loadCaptcha = async (options?: { preserveError?: boolean }) => {
  if (!options?.preserveError) {
    errorMsg.value = ''
  }
  try {
    const res = await getCaptcha()
    captchaId.value = res.data.captchaId
    if (res.data.captchaImage) {
      captchaImage.value = res.data.captchaImage
      captchaSvg.value = ''
    } else if (res.data.captchaSvg) {
      captchaImage.value = ''
      captchaSvg.value = DOMPurify.sanitize(res.data.captchaSvg, {
        USE_PROFILES: { svg: true },
      })
    }
  } catch (err) {
    captchaImage.value = ''
    captchaSvg.value = ''
    if (!options?.preserveError || !errorMsg.value) {
      errorMsg.value = err instanceof Error ? err.message : '验证码拉取失败，请检查服务节点'
    }
  }
}

const selectPresetNode = (url: string) => {
  apiNodeInput.value = url
  authStore.switchApiBaseUrl(url)
  void loadCaptcha()
}

const applyCustomNode = () => {
  if (apiNodeInput.value.trim() && apiNodeInput.value.trim() !== authStore.apiBaseUrl) {
    authStore.switchApiBaseUrl(apiNodeInput.value.trim())
    void loadCaptcha()
  }
}

const handleSubmit = async () => {
  if (submitting.value) return
  errorMsg.value = ''
  submitting.value = true
  try {
    authStore.switchApiBaseUrl(apiNodeInput.value.trim())
    await authStore.signIn({
      username: username.value.trim(),
      password: password.value,
      captcha: captchaCode.value.trim(),
      captchaId: captchaId.value,
    })
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '登录失败，请重试'
    captchaCode.value = ''
    await loadCaptcha({ preserveError: true })
  } finally {
    submitting.value = false
  }
}

const handleEnterPreview = () => {
  authStore.enterUiPreview()
}

onMounted(() => {
  void loadCaptcha()
})
</script>

<style scoped>
.login-stage {
  width: 100%;
  height: 100%;
  display: grid;
  grid-template-columns: 1.08fr 1fr;
  background: var(--erj-canvas-skylight), var(--erj-canvas);
}

.login-form-pane {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px;
}

.login-theme-corner {
  position: absolute;
  top: 20px;
  right: 24px;
}

.login-card {
  width: 100%;
  max-width: 468px;
  padding: 28px 30px;
  border-radius: 18px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  box-shadow: var(--erj-shadow-floating), var(--erj-highlight-inset);
}

.card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 22px;
}

.card-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.card-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.node-switcher {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  padding: 3px;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
}

.node-pill {
  border: none;
  background: transparent;
  padding: 4px 10px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition: background-color 0.16s ease, color 0.16s ease;
}

.node-pill.active {
  background: var(--erj-surface);
  color: var(--erj-link-ink);
  box-shadow: var(--erj-shadow-subtle);
}

.form-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
}

.ceramic-input {
  height: 38px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  color: var(--erj-ink-primary);
  font-size: 13px;
  outline: none;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}

.ceramic-input:focus {
  border-color: var(--erj-accent);
  background: var(--erj-surface);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
}

.captcha-row {
  display: grid;
  grid-template-columns: 1fr 124px;
  gap: 10px;
}

.captcha-box {
  height: 38px;
  border-radius: 9px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  padding: 0;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  color: var(--erj-ink-muted);
}

.captcha-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}

:root[data-theme='dark'] .captcha-img {
  filter: invert(0.92) hue-rotate(180deg) contrast(1.06);
}

.captcha-svg :deep(svg) {
  width: 120px;
  height: 36px;
  display: block;
}

.error-banner {
  padding: 9px 12px;
  border-radius: 8px;
  background: var(--erj-coral-soft);
  border: 1px solid var(--erj-coral-border);
  color: var(--erj-coral);
  font-size: 12px;
}

.primary-cta {
  margin-top: 4px;
  height: 40px;
  border: none;
  border-radius: 10px;
  background: var(--erj-accent);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  box-shadow: var(--erj-shadow-cta);
  transition: transform 0.15s var(--erj-ease-spring), background-color 0.15s ease;
}

.primary-cta:hover:not(:disabled) {
  background: var(--erj-accent-hover);
  transform: translateY(-1px);
}

.primary-cta:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.preview-divider {
  position: relative;
  margin: 18px 0 12px;
  text-align: center;
}

.preview-divider::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  background: var(--erj-border-hairline);
}

.preview-divider span {
  position: relative;
  padding: 0 10px;
  background: var(--erj-surface);
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.preview-sandbox-btn {
  width: 100%;
  height: 36px;
  border-radius: 9px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  cursor: pointer;
  box-shadow: var(--erj-shadow-ceramic-btn);
  transition: border-color 0.15s ease, color 0.15s ease, transform 0.15s var(--erj-ease-spring);
}

.preview-sandbox-btn:hover {
  border-color: var(--erj-accent-border);
  color: var(--erj-link-ink);
  background: var(--erj-accent-soft);
  transform: translateY(-1px);
}
</style>
