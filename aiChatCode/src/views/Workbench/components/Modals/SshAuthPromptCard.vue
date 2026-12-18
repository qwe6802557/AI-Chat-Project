<template>
  <section class="auth-prompt-card" role="dialog" aria-label="SSH 交互式身份验证">
    <header class="card-head">
      <KeyRound :size="16" :stroke-width="1.75" class="head-icon" />
      <div class="head-copy">
        <div class="title-row">
          <h4 class="card-title">{{ titleText }}</h4>
          <span v-if="stepIndex > 1" class="step-badge">第 {{ stepIndex }} 步验证</span>
        </div>
        <p class="card-sub">
          <template v-if="stepIndex > 1">
            上一步凭据已提交，请继续完成主机 {{ prompt.hostLabel }} 的二次验证（已暂停超时计时）。
          </template>
          <template v-else>
            主机 {{ prompt.hostLabel }} 请求交互式凭据验证（已暂停握手超时计时）。
          </template>
        </p>
      </div>
    </header>

    <div class="prompt-well mono-num" :title="prompt.prompt">
      {{ prompt.prompt }}
    </div>

    <form class="prompt-form" @submit.prevent="handleSubmit">
      <label class="field">
        <span class="field-label">{{ inputLabel }}</span>
        <div class="secret-wrap">
          <input
            ref="inputRef"
            v-model="secretValue"
            :type="revealed ? 'text' : 'password'"
            class="secret-input mono-num"
            :placeholder="inputPlaceholder"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            :disabled="submitting"
            @keydown.esc.prevent.stop="handleCancel"
          />
          <button
            type="button"
            class="reveal-btn"
            :title="revealed ? '隐藏输入内容' : '显示输入内容'"
            :disabled="submitting"
            @click="revealed = !revealed"
          >
            <EyeOff v-if="revealed" :size="14" :stroke-width="1.65" />
            <Eye v-else :size="14" :stroke-width="1.65" />
          </button>
        </div>
      </label>

      <p class="security-note">
        仅本次认证通过本机回环在内存中传递，绝不写入磁盘或连接日志。
      </p>

      <footer class="card-actions">
        <button
          type="button"
          class="btn-ghost"
          :disabled="submitting"
          @click="handleCancel"
        >
          取消
        </button>
        <button
          type="submit"
          class="btn-primary"
          :disabled="!canSubmit"
        >
          <span v-if="submitting" class="submit-dot" aria-hidden="true" />
          <span>{{ submitLabel }}</span>
        </button>
      </footer>
    </form>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Eye, EyeOff, KeyRound } from 'lucide-vue-next'
import type { SshAuthPromptPayload } from '../../../../../electron/ipc/protocol'

const props = defineProps<{
  prompt: SshAuthPromptPayload
  submitting?: boolean
}>()

const emit = defineEmits<{
  submit: [requestId: string, value: string]
  cancel: [requestId: string]
}>()

const inputRef = ref<HTMLInputElement | null>(null)
const secretValue = ref('')
const revealed = ref(false)

const stepIndex = computed(() => Math.max(1, props.prompt.stepIndex ?? 1))

const canSubmit = computed(
  () => !props.submitting && (secretValue.value.length > 0 || Boolean(props.prompt.allowEmpty)),
)

const submitLabel = computed(() => {
  if (props.submitting) return '验证中...'
  if (props.prompt.allowEmpty && secretValue.value.length === 0) return '确认并继续'
  return '提交验证'
})

const titleText = computed(() => {
  if (props.prompt.kind === 'passphrase') return '请输入私钥解密口令'
  if (props.prompt.kind === 'verification') return '请输入动态验证码'
  if (props.prompt.kind === 'password') return '请输入 SSH 登录密码'
  return '需要完成身份验证'
})

const inputLabel = computed(() => {
  if (props.prompt.kind === 'passphrase') return '私钥口令（Passphrase）'
  if (props.prompt.kind === 'verification') return '动态验证码 / 二次验证'
  return '密码 / 口令'
})

const inputPlaceholder = computed(() => {
  if (props.prompt.allowEmpty) return '直接回车确认推送或输入动态验证码'
  if (props.prompt.kind === 'passphrase') return '输入私钥解密口令后回车'
  if (props.prompt.kind === 'verification') return '输入 6 位或动态验证码'
  return '输入密码后回车提交'
})

const focusInput = async () => {
  await nextTick()
  inputRef.value?.focus()
}

watch(
  () => props.prompt.requestId,
  () => {
    secretValue.value = ''
    revealed.value = Boolean(props.prompt.echo)
    void focusInput()
  },
)

onMounted(() => {
  revealed.value = Boolean(props.prompt.echo)
  void focusInput()
})

const handleSubmit = () => {
  if (!canSubmit.value) return
  const payload = secretValue.value
  secretValue.value = ''
  emit('submit', props.prompt.requestId, payload)
}

const handleCancel = () => {
  if (props.submitting) return
  secretValue.value = ''
  emit('cancel', props.prompt.requestId)
}
</script>

<style scoped>
.auth-prompt-card {
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-accent-border);
  border-left: 3px solid var(--erj-accent);
  background: var(--erj-accent-soft);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.card-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.head-icon {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--erj-accent);
}

.head-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.card-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.step-badge {
  height: 19px;
  padding: 0 7px;
  border-radius: 4px;
  border: 1px solid var(--erj-accent-border);
  background: var(--erj-surface);
  color: var(--erj-link-ink);
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
}

.card-sub,
.security-note {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--erj-ink-secondary);
}

.security-note {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.prompt-well {
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  padding: 8px 10px;
  font-size: 11.5px;
  color: var(--erj-ink-primary);
  word-break: break-all;
}

.prompt-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.secret-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.secret-input {
  width: 100%;
  height: 32px;
  padding: 0 34px 0 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  outline: none;
  transition: border-color 0.14s ease;
}

.secret-input::placeholder {
  font-family: var(--erj-font-body);
  color: var(--erj-ink-subtle);
}

.secret-input:focus {
  border-color: var(--erj-accent);
}

.reveal-btn {
  position: absolute;
  right: 4px;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.reveal-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.card-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.btn-ghost,
.btn-primary {
  height: 30px;
  padding: 0 12px;
  border-radius: var(--erj-radius-sm);
  font-size: 12.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: transform 0.12s var(--erj-ease-spring), opacity 0.14s ease, background-color 0.14s ease;
}

.btn-ghost:active:not(:disabled),
.btn-primary:active:not(:disabled) {
  transform: translateY(-1px);
}

.btn-ghost {
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
}

.btn-ghost:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.btn-primary {
  border: 1px solid transparent;
  background: var(--erj-accent);
  color: var(--erj-on-accent, #ffffff);
}

.btn-primary:hover:not(:disabled) {
  background: var(--erj-accent-hover);
}

.btn-ghost:disabled,
.btn-primary:disabled,
.reveal-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.submit-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--erj-on-accent, #ffffff);
  animation: ssh-auth-pulse 1.1s ease-in-out infinite;
}

@keyframes ssh-auth-pulse {
  0%,
  100% {
    opacity: 0.35;
    transform: scale(0.85);
  }
  50% {
    opacity: 1;
    transform: scale(1.15);
  }
}
</style>
