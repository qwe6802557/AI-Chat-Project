<template>
  <AuthShellLayout
    title="创建您的 ERJ Chat 账号"
    subtitle="免费开放接入 · 注册即享基础对话与创意生成额度"
    :show-mode-tabs="true"
    active-tab="register"
  >
    <a-form
      :model="formState"
      :rules="rules"
      layout="vertical"
      class="auth-form"
      autocomplete="off"
      @finish="handleRegister"
    >
      <a-form-item label="用户名" name="name">
        <a-input
          v-model:value="formState.name"
          placeholder="请输入用户名（至少3位字符）"
          size="large"
          autocomplete="off"
        >
          <template #prefix>
            <User :size="16" :stroke-width="1.5" aria-hidden="true" />
          </template>
        </a-input>
      </a-form-item>

      <a-form-item label="邮箱地址" name="email">
        <a-input
          v-model:value="formState.email"
          placeholder="name@company.com"
          size="large"
          autocomplete="off"
          @input="handleEmailInput"
        >
          <template #prefix>
            <Mail :size="16" :stroke-width="1.5" aria-hidden="true" />
          </template>
        </a-input>
      </a-form-item>

      <a-form-item label="邮箱验证码" name="verifyCode">
        <div class="auth-inline-action-wrap">
          <a-input
            v-model:value="formState.verifyCode"
            placeholder="请输入6位数字验证码"
            size="large"
            class="auth-inline-input"
            autocomplete="off"
            :maxlength="6"
          >
            <template #prefix>
              <ShieldCheck :size="16" :stroke-width="1.5" aria-hidden="true" />
            </template>
          </a-input>

          <a-button
            type="button"
            :disabled="!canSendCode || countdown > 0 || sendingCode"
            :loading="sendingCode"
            class="auth-send-code-btn"
            @click="handleSendCode"
          >
            {{ countdown > 0 ? `${countdown}s` : '发送验证码' }}
          </a-button>
        </div>
      </a-form-item>

      <a-form-item label="设置密码" name="password">
        <a-input-password
          v-model:value="formState.password"
          placeholder="请设置不少于6位的登录密码"
          size="large"
          autocomplete="new-password"
        >
          <template #prefix>
            <Lock :size="16" :stroke-width="1.5" aria-hidden="true" />
          </template>
        </a-input-password>
      </a-form-item>

      <a-form-item class="submit-form-item">
        <a-button
          type="primary"
          html-type="submit"
          size="large"
          :loading="loading"
          class="auth-submit-btn"
        >
          <span>立即注册</span>
          <ArrowRight :size="15" :stroke-width="1.75" aria-hidden="true" />
        </a-button>
      </a-form-item>
    </a-form>

    <div class="auth-social-divider">
      <span>或使用第三方账号快速注册</span>
    </div>

    <div class="auth-social-grid">
      <button
        type="button"
        class="auth-social-btn"
        :disabled="Boolean(oauthLoadingPlatform)"
        @click="handleSocialLogin('wechat')"
      >
        <BrandIcon name="wechat" variant="mono" :size="17" />
        <span>微信扫码</span>
      </button>
      <button
        type="button"
        class="auth-social-btn"
        :disabled="Boolean(oauthLoadingPlatform)"
        @click="handleSocialLogin('qq')"
      >
        <BrandIcon name="qq" variant="mono" :size="17" />
        <span>QQ 互联</span>
      </button>
    </div>

    <template #footer>
      <span>已有账号？</span>
      <button type="button" @click="handleGoToLogin">返回登录</button>
    </template>
  </AuthShellLayout>
</template>

<script setup lang="ts">
import { onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { ArrowRight, Lock, Mail, ShieldCheck, User } from 'lucide-vue-next'
import AuthShellLayout from '@/components/AuthShellLayout.vue'
import BrandIcon from '@/components/common/BrandIcon.vue'
import { register, sendEmailCode } from '@/api/auth'
import { useOAuthPopup } from '@/hooks/useOAuthPopup'
import type { RegisterParams } from '@/interface/auth'
import { useAuthStore } from '@/stores'
import logger from '@/utils/logger'

defineOptions({
  name: 'RegisterPage',
})

const router = useRouter()
const authStore = useAuthStore()
const { oauthLoadingPlatform, handleSocialLogin } = useOAuthPopup()

const loading = ref(false)
const sendingCode = ref(false)
const countdown = ref(0)
const canSendCode = ref(false)
let countdownTimer: ReturnType<typeof setInterval> | null = null

const formState = reactive({
  name: '',
  password: '',
  email: '',
  verifyCode: '',
})

const rules = {
  name: [
    { required: true, message: '请输入您的用户名!', trigger: 'blur' },
    { min: 3, message: '用户名不得少于3个字符!', trigger: 'blur' },
  ],
  password: [
    { required: true, message: '请输入密码!', trigger: 'blur' },
    { min: 6, message: '密码不能少于6位!', trigger: 'blur' },
  ],
  email: [
    { required: true, message: '请输入您的邮箱!', trigger: 'blur' },
    { type: 'email', message: '邮箱格式不正确!', trigger: 'blur' },
  ],
  verifyCode: [
    { required: true, message: '请输入验证码!', trigger: 'blur' },
    { pattern: /^\d{6}$/, message: '验证码为6位数字!', trigger: 'blur' },
  ],
}

const clearCountdownTimer = () => {
  if (countdownTimer) {
    clearInterval(countdownTimer)
    countdownTimer = null
  }
}

const handleEmailInput = () => {
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  canSendCode.value = emailPattern.test(formState.email)
}

watch(() => formState.email, handleEmailInput)

const handleSendCode = async () => {
  if (!canSendCode.value || countdown.value > 0 || sendingCode.value) return

  sendingCode.value = true
  try {
    const res = await sendEmailCode({
      email: formState.email,
      purpose: 'register',
    })

    message.success('验证码已发送到您的邮箱!')

    if (import.meta.env.DEV && res.data?.code) {
      message.info(`开发模式 - 验证码: ${res.data.code}`, 5)
      logger.debug('验证码:', res.data.code)
    }

    clearCountdownTimer()
    countdown.value = 60
    countdownTimer = setInterval(() => {
      countdown.value--
      if (countdown.value <= 0) {
        clearCountdownTimer()
      }
    }, 1000)
  } catch (err: any) {
    logger.debug('发送验证码失败:', err)
  } finally {
    sendingCode.value = false
  }
}

const handleRegister = async () => {
  loading.value = true
  try {
    const params: RegisterParams = {
      username: formState.name,
      password: formState.password,
      email: formState.email,
      emailCode: formState.verifyCode,
    }

    const res = await register(params)

    message.success('注册成功! 正在跳转...')

    if (res.data?.token) {
      authStore.setAuthSession({
        token: res.data.token,
        user: res.data.user,
      })

      setTimeout(() => {
        router.push({ name: 'chat' })
      }, 1000)
    } else {
      setTimeout(() => {
        router.push({
          name: 'login',
          query: { username: formState.name },
        })
      }, 1000)
    }
  } catch (err: any) {
    logger.debug('注册失败:', err)
  } finally {
    loading.value = false
  }
}

const handleGoToLogin = () => {
  router.push('/login')
}

onUnmounted(() => {
  clearCountdownTimer()
})
</script>

<style scoped lang="scss">
.submit-form-item {
  margin-bottom: 0 !important;
}
</style>
