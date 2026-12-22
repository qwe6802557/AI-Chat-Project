<template>
  <div class="login-stage">
    <header class="login-titlebar">
      <div class="login-titlebar-actions">
        <ThemeModeSegment tooltip-placement="bottom" />
      </div>
      <WindowControls />
    </header>

    <main class="login-portal">
      <header class="portal-head">
        <ErjBrandLogo size="md" />
        <p class="portal-sub">工程智能体桌面工作台 · 与 ERJ Chat 共享账户</p>
      </header>

      <section class="login-card">
        <form class="form-body" @submit.prevent="handleSubmit">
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
                <RefreshCw v-else :size="15" :stroke-width="1.5" />
              </button>
            </div>
          </label>

          <div v-if="errorMsg" class="error-banner" role="alert">{{ errorMsg }}</div>

          <button type="submit" class="primary-cta" :disabled="submitting">
            <span>{{ submitting ? '正在验证身份...' : '登录工作台' }}</span>
            <ArrowRight :size="15" :stroke-width="1.5" />
          </button>
        </form>

        <footer class="card-foot">
          <button
            type="button"
            class="adv-toggle"
            :aria-expanded="advancedOpen"
            @click="advancedOpen = !advancedOpen"
          >
            <SlidersHorizontal :size="12.5" :stroke-width="1.5" />
            <span>连接节点 · {{ activeNodeBadge }}</span>
            <ChevronDown
              :size="12"
              :stroke-width="1.5"
              :class="['adv-caret', { rotated: advancedOpen }]"
            />
          </button>

          <div v-if="advancedOpen" class="adv-drawer">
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

            <label class="field-group">
              <span class="field-label">自定义服务节点地址</span>
              <input
                v-model="apiNodeInput"
                type="text"
                class="ceramic-input mono-num is-compact"
                placeholder="https://aichat.yanggenbwebsite.site"
                @blur="applyCustomNode"
              />
            </label>

            <button
              v-if="!isDesktopRuntime"
              type="button"
              class="preview-sandbox-btn"
              @click="handleEnterPreview"
            >
              进入离线 UI 沙盒预览
            </button>
          </div>
        </footer>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowRight, ChevronDown, RefreshCw, SlidersHorizontal } from 'lucide-vue-next'
import DOMPurify from 'dompurify'
import { getCaptcha } from '@/api/auth'
import { DEFAULT_CLOUD_API_BASE, DEFAULT_LOCAL_API_BASE } from '@/api/request'
import ErjBrandLogo from '@/components/ErjBrandLogo.vue'
import ThemeModeSegment from '@/components/ThemeModeSegment.vue'
import WindowControls from '@/components/WindowControls.vue'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from '@/stores/auth'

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
const advancedOpen = ref(false)

const isDesktopRuntime = computed(() => runtimeBridge.isElectronRuntimeAvailable())
const isCloudNode = computed(() => authStore.apiBaseUrl === DEFAULT_CLOUD_API_BASE)
const isLocalNode = computed(() => authStore.apiBaseUrl === DEFAULT_LOCAL_API_BASE)

const activeNodeBadge = computed(() => {
  if (isCloudNode.value) return '线上云端'
  if (isLocalNode.value) return '本地 :3000'
  return '自定义节点'
})

/**
 * 拉取图形验证码
 * @param options.preserveError 登录失败自动刷新验证码时保留既有错误提示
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
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background-color: var(--erj-bg-chrome);
  overflow-y: auto;
}

.login-titlebar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  z-index: 10;
  -webkit-app-region: drag;
}

.login-titlebar-actions {
  display: inline-flex;
  align-items: center;
  padding-right: 8px;
  -webkit-app-region: no-drag;
}

.login-portal {
  width: 100%;
  max-width: 392px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.portal-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
}

.portal-sub {
  margin: 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
  line-height: 1.5;
}

.login-card {
  padding: 22px 24px 18px;
  border-radius: var(--erj-radius-lg);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-default);
  box-shadow: var(--erj-shadow-subtle);
}

.form-body {
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
}

.ceramic-input {
  height: 36px;
  padding: 0 11px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  color: var(--erj-ink-primary);
  font-size: 13px;
  outline: none;
  transition:
    border-color 0.12s var(--erj-ease-fast),
    background-color 0.12s var(--erj-ease-fast),
    box-shadow 0.12s var(--erj-ease-fast);
}

.ceramic-input.is-compact {
  height: 32px;
  font-size: 12px;
}

.ceramic-input:focus {
  border-color: var(--erj-accent);
  background: var(--erj-bg-canvas);
  box-shadow: 0 0 0 3px var(--erj-accent-soft);
}

.captcha-row {
  display: grid;
  grid-template-columns: 1fr 116px;
  gap: 8px;
}

.captcha-box {
  height: 36px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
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
  object-fit: cover;
  display: block;
}

.captcha-svg {
  width: 100%;
  height: 100%;
  display: block;
  line-height: 0;
}

.captcha-svg :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}

:root[data-theme='dark'] .captcha-box {
  background: var(--erj-bg-well);
  border-color: var(--erj-border-default);
}

:root[data-theme='dark'] .captcha-img,
:root[data-theme='dark'] .captcha-svg :deep(svg) {
  filter: invert(0.91) hue-rotate(180deg) contrast(1.06);
}

.error-banner {
  padding: 8px 11px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-coral-soft);
  border: 1px solid var(--erj-coral-border);
  color: var(--erj-coral);
  font-size: 12px;
}

.primary-cta {
  margin-top: 4px;
  height: 38px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
  font-size: 13px;
  font-weight: 550;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  cursor: pointer;
  box-shadow: none;
  transition: background-color 0.12s var(--erj-ease-fast);
}

.primary-cta:hover:not(:disabled) {
  background: var(--erj-cta-hover);
}

.primary-cta:disabled {
  background: var(--erj-cta-disabled-bg);
  color: var(--erj-cta-disabled-ink);
  cursor: not-allowed;
}

.card-foot {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--erj-border-subtle);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.adv-toggle {
  width: 100%;
  height: 26px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.adv-toggle:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.adv-caret {
  transition: transform 0.14s var(--erj-ease-fast);
}

.adv-caret.rotated {
  transform: rotate(180deg);
}

.adv-drawer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 4px;
}

.node-switcher {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 3px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-bg-well);
  border: 1px solid var(--erj-border-subtle);
}

.node-pill {
  height: 26px;
  border: none;
  border-radius: var(--erj-radius-xs);
  background: transparent;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.node-pill.active {
  background: var(--erj-bg-elevated);
  color: var(--erj-link-ink);
  box-shadow: var(--erj-shadow-subtle);
}

.preview-sandbox-btn {
  height: 30px;
  border: 1px dashed var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  cursor: pointer;
  transition: border-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.preview-sandbox-btn:hover {
  border-color: var(--erj-border-strong);
  color: var(--erj-ink-primary);
}
</style>
