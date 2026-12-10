<template>
  <AuthShellLayout
    title="欢迎回到 ERJ Chat"
    subtitle="登录以同步您的历史会话、知识库与积分账本"
    :show-mode-tabs="true"
    active-tab="login"
  >
    <a-form
      :model="formState"
      :rules="rules"
      layout="vertical"
      class="auth-form"
      @finish="handleLogin"
    >
      <a-form-item label="用户名或邮箱" name="username">
        <a-input
          v-model:value="formState.username"
          placeholder="请输入用户名或邮箱"
          size="large"
          autocomplete="username email"
        />
      </a-form-item>

      <a-form-item label="登录密码" name="password">
        <a-input-password
          v-model:value="formState.password"
          placeholder="请输入登录密码"
          size="large"
          autocomplete="current-password"
        />
      </a-form-item>

      <a-form-item label="图形验证码" name="captcha">
        <div class="auth-inline-action-wrap">
          <a-input
            v-model:value="formState.captcha"
            placeholder="请输入验证码"
            size="large"
            class="auth-inline-input"
            autocomplete="off"
            :maxlength="6"
          />

          <button
            type="button"
            class="captcha-trigger"
            aria-label="刷新图形验证码"
            title="点击刷新验证码"
            @click="handleRefreshCaptcha"
          >
            <img
              v-if="captchaImage"
              :src="captchaImage"
              alt="图形验证码"
              class="captcha-image"
            />
            <span v-else class="captcha-loading">
              <RefreshCw :size="15" :stroke-width="1.6" aria-hidden="true" />
              <span class="captcha-retry-text">点击获取</span>
            </span>
            <span class="captcha-refresh-hint">点击刷新</span>
          </button>
        </div>
      </a-form-item>

      <div class="login-options">
        <a-checkbox v-model:checked="formState.remember">记住账号</a-checkbox>
        <button type="button" class="forgot-link" @click="handleForgotPassword">
          忘记密码?
        </button>
      </div>

      <a-form-item class="submit-form-item">
        <a-button
          type="primary"
          html-type="submit"
          size="large"
          :loading="loading"
          class="auth-submit-btn"
        >
          <span>进入 ERJ Chat 工作台</span>
          <ArrowRight :size="15" :stroke-width="1.75" aria-hidden="true" />
        </a-button>
      </a-form-item>
    </a-form>

    <div class="auth-social-divider">
      <span>或通过第三方账号继续</span>
    </div>

    <div class="auth-social-grid">
      <button
        type="button"
        class="auth-social-btn"
        :disabled="Boolean(oauthLoadingPlatform)"
        @click="handleSocialLogin('wechat')"
      >
        <BrandIcon name="wechat" variant="mono" :size="17" />
        <span>微信登录</span>
      </button>
      <button
        type="button"
        class="auth-social-btn"
        :disabled="Boolean(oauthLoadingPlatform)"
        @click="handleSocialLogin('qq')"
      >
        <BrandIcon name="qq" variant="mono" :size="17" />
        <span>QQ 登录</span>
      </button>
    </div>

    <template #footer>
      <span>还没有账号?</span>
      <button type="button" @click="handleGoToRegister">立即注册</button>
    </template>
  </AuthShellLayout>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { ArrowRight, RefreshCw } from 'lucide-vue-next'
import AuthShellLayout from '@/components/AuthShellLayout.vue'
import BrandIcon from '@/components/common/BrandIcon.vue'
import { getCaptcha, login } from '@/api/auth'
import { useOAuthPopup } from '@/hooks/useOAuthPopup'
import type { LoginParams } from '@/interface/auth'
import { useAuthStore } from '@/stores'
import logger from '@/utils/logger'

defineOptions({
  name: 'LoginPage',
})

const router = useRouter()
const authStore = useAuthStore()
const loading = ref(false)
const { oauthLoadingPlatform, handleSocialLogin } = useOAuthPopup()

const captchaImage = ref<string>('')
const captchaId = ref<string>('')

const formState = reactive({
  username: '',
  password: '',
  captcha: '',
  remember: false,
})

const fetchCaptcha = async () => {
  try {
    const response = await getCaptcha()
    captchaImage.value = response.data.captchaImage
    captchaId.value = response.data.captchaId
  } catch (error) {
    logger.error('获取验证码失败:', error)
    message.error('获取验证码失败，请刷新页面重试')
  }
}

const handleRefreshCaptcha = () => {
  formState.captcha = ''
  fetchCaptcha()
}

onMounted(() => {
  const usernameFromQuery = router.currentRoute?.value?.query?.username as string | undefined
  if (usernameFromQuery) {
    formState.username = usernameFromQuery
  } else {
    const rememberedUsername = authStore.rememberedUsername
    if (rememberedUsername) {
      formState.username = rememberedUsername
      formState.remember = true
    }
  }

  fetchCaptcha()
})

const rules = {
  username: [
    { required: true, message: '请输入用户名或邮箱!', trigger: 'blur' },
    { min: 3, message: '账号不能少于3位!', trigger: 'blur' },
    { max: 100, message: '账号不能超过100位!', trigger: 'blur' },
  ],
  password: [
    { required: true, message: '请输入密码!', trigger: 'blur' },
    { min: 6, message: '密码不能小于6位!', trigger: 'blur' },
  ],
  captcha: [
    { required: true, message: '请输入验证码!', trigger: 'blur' },
    { min: 4, message: '验证码不能少于4位!', trigger: 'blur' },
    { max: 6, message: '验证码不能超过6位!', trigger: 'blur' },
  ],
}

const handleLogin = async () => {
  if (loading.value) return
  loading.value = true
  try {
    const loginParams: LoginParams = {
      username: formState.username,
      password: formState.password,
      captcha: formState.captcha,
      captchaId: captchaId.value,
    }

    const response = await login(loginParams)

    authStore.setAuthSession({
      token: response.data.token,
      user: response.data.user,
    })

    if (formState.remember) {
      authStore.setRememberedUsername(formState.username)
    } else {
      authStore.setRememberedUsername(null)
    }

    message.success('登录成功!')

    const redirect = router.currentRoute?.value?.query?.redirect as string | undefined
    router.push(redirect || '/chat')
  } catch (err: any) {
    logger.debug('登录失败:', err)
    fetchCaptcha()
    formState.captcha = ''
  } finally {
    loading.value = false
  }
}

const handleForgotPassword = () => {
  router.push('/forgot-password')
}

const handleGoToRegister = () => {
  router.push('/register')
}
</script>

<style scoped lang="scss">
.captcha-trigger {
  position: relative;
  width: 124px;
  height: 40px;
  flex-shrink: 0;
  padding: 0;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: #eef2f7;
  overflow: hidden;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: var(--erj-shadow-subtle);
  transition: border-color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);

  &:hover {
    border-color: var(--erj-accent);
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.08);

    .captcha-refresh-hint {
      opacity: 1;
    }
  }
}

.captcha-image {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
  mix-blend-mode: multiply;
}

.captcha-loading {
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 500;
}

.captcha-retry-text {
  letter-spacing: 0.02em;
}

.captcha-refresh-hint {
  position: absolute;
  inset: auto 0 0;
  padding: 2px 0;
  background: rgba(15, 23, 42, 0.72);
  color: var(--erj-surface);
  font-size: 10px;
  line-height: 1.4;
  text-align: center;
  opacity: 0;
  transition: opacity 0.2s var(--erj-ease-spring);
}

.login-options {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: -2px 0 18px;

  :deep(.ant-checkbox-wrapper) {
    font-size: 13px;
    color: var(--erj-ink-secondary);
  }
}

.forgot-link {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-accent);
  cursor: pointer;

  &:hover {
    color: var(--erj-accent-hover);
    text-decoration: underline;
  }
}

.submit-form-item {
  margin-bottom: 0 !important;
}
</style>
