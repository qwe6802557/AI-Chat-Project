<template>
  <AuthShellLayout
    title="忘记密码"
    subtitle="请输入您的邮箱地址，通过发送验证码来重置您的密码"
  >
    <template #icon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
        <path d="M3 3v5h5" />
        <rect x="9" y="11" width="6" height="5" rx="1" />
        <path d="M10.5 11V9.5a1.5 1.5 0 0 1 3 0V11" />
      </svg>
    </template>

    <a-form
      :model="formState"
      :rules="rules"
      layout="vertical"
      class="auth-form"
      autocomplete="off"
      @finish="handleResetPassword"
    >
      <a-form-item label="注册邮箱地址" name="email">
        <a-input
          v-model:value="formState.email"
          placeholder="请输入注册时的邮箱地址"
          size="large"
          autocomplete="off"
          @input="handleEmailInput"
        >
          <template #prefix>
            <MailOutlined />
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
              <SafetyOutlined />
            </template>
          </a-input>

          <a-button
            type="button"
            :disabled="!canSendCode || countdown > 0 || sendingCode"
            :loading="sendingCode"
            class="auth-send-code-btn"
            @click="handleSendCode"
          >
            {{ countdown > 0 ? `${countdown}s` : '获取验证码' }}
          </a-button>
        </div>
      </a-form-item>

      <a-form-item label="新密码" name="newPassword">
        <a-input-password
          v-model:value="formState.newPassword"
          placeholder="请输入不少于6位的新密码"
          size="large"
          autocomplete="new-password"
        >
          <template #prefix>
            <LockOutlined />
          </template>
        </a-input-password>
      </a-form-item>

      <a-form-item label="确认新密码" name="confirmPassword">
        <a-input-password
          v-model:value="formState.confirmPassword"
          placeholder="请再次输入新密码"
          size="large"
          autocomplete="new-password"
        >
          <template #prefix>
            <LockOutlined />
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
          <span>确认重置密码</span>
          <RightOutlined />
        </a-button>
      </a-form-item>
    </a-form>

    <template #footer>
      <span>想起密码了？</span>
      <button type="button" @click="handleGoToLogin">返回登录</button>
    </template>
  </AuthShellLayout>
</template>

<script setup lang="ts">
import { onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import {
  LockOutlined,
  MailOutlined,
  RightOutlined,
  SafetyOutlined,
} from '@ant-design/icons-vue'
import AuthShellLayout from '@/components/AuthShellLayout.vue'
import { resetPassword, sendEmailCode } from '@/api/auth'
import logger from '@/utils/logger'

defineOptions({
  name: 'ForgotPasswordPage',
})

const router = useRouter()

const loading = ref(false)
const sendingCode = ref(false)
const countdown = ref(0)
const canSendCode = ref(false)
let countdownTimer: ReturnType<typeof setInterval> | null = null

const formState = reactive({
  email: '',
  verifyCode: '',
  newPassword: '',
  confirmPassword: '',
})

const rules = {
  email: [
    { required: true, message: '请输入您的邮箱!', trigger: 'blur' },
    { type: 'email', message: '邮箱格式不正确!', trigger: 'blur' },
  ],
  verifyCode: [
    { required: true, message: '请输入验证码!', trigger: 'blur' },
    { pattern: /^\d{6}$/, message: '验证码为6位数字!', trigger: 'blur' },
  ],
  newPassword: [
    { required: true, message: '请输入新密码!', trigger: 'blur' },
    { min: 6, message: '密码不能少于6位!', trigger: 'blur' },
  ],
  confirmPassword: [
    { required: true, message: '请确认新密码!', trigger: 'blur' },
    {
      validator: (_rule: never, value: string) => {
        if (value !== formState.newPassword) {
          return Promise.reject('两次输入的密码不一致!')
        }
        return Promise.resolve()
      },
      trigger: 'blur',
    },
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
      purpose: 'reset-password',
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
  } catch (err: unknown) {
    logger.debug('发送验证码失败:', err)
  } finally {
    sendingCode.value = false
  }
}

const handleResetPassword = async () => {
  loading.value = true
  try {
    await resetPassword({
      email: formState.email,
      emailCode: formState.verifyCode,
      newPassword: formState.newPassword,
    })

    message.success('密码重置成功! 请重新登录')

    setTimeout(() => {
      router.push({ name: 'login' })
    }, 1000)
  } catch (err: unknown) {
    logger.debug('重置密码失败:', err)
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
