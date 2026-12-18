<template>
  <section
    :class="['hostkey-card', mode === 'changed' ? 'is-danger' : 'is-warn']"
    role="alert"
  >
    <header class="card-head">
      <ShieldAlert
        v-if="mode === 'changed'"
        :size="16"
        :stroke-width="1.75"
        class="head-icon"
      />
      <ShieldQuestion
        v-else
        :size="16"
        :stroke-width="1.75"
        class="head-icon"
      />
      <div class="head-copy">
        <h4 class="card-title">
          {{ mode === 'changed' ? '远端主机指纹已变更，已阻止连接' : '首次连接，请确认主机指纹' }}
        </h4>
        <p class="card-sub">
          <template v-if="mode === 'changed'">
            目标主机公钥与本地 known_hosts 记录不一致，可能存在中间人攻击或服务器重装。为保障安全，系统不支持跳过校验。
          </template>
          <template v-else-if="details?.viaProxyJump">
            该主机通过跳板机（ProxyJump）访问，无法从本机直接扫描公钥指纹。请先在系统终端执行一次首次登录确认指纹，再返回重试。
          </template>
          <template v-else>
            请核对下方由 ssh-keyscan 获取的 SHA-256 指纹是否与目标服务器一致。确认后将精确写入本机 ~/.ssh/known_hosts。
          </template>
        </p>
      </div>
    </header>

    <div v-if="details?.hostName" class="target-meta mono-num">
      <span>{{ details.hostName }}{{ details.port && details.port !== 22 ? `:${details.port}` : '' }}</span>
    </div>

    <template v-if="mode === 'unknown'">
      <div v-if="details?.viaProxyJump" class="cmd-well mono-num">
        <code>ssh {{ details.proxyAlias || hostLabel }}</code>
        <button
          type="button"
          class="copy-btn"
          title="复制终端命令"
          @click="copyText(`ssh ${details.proxyAlias || hostLabel}`)"
        >
          <Copy :size="12.5" :stroke-width="1.65" />
          <span>复制</span>
        </button>
      </div>

      <div v-else-if="details?.fingerprints && details.fingerprints.length > 0" class="fp-well mono-num">
        <div
          v-for="fp in details.fingerprints"
          :key="`${fp.keyType}:${fp.fingerprint}`"
          class="fp-row"
        >
          <span class="fp-type">{{ fp.keyType }}{{ fp.bits ? ` ${fp.bits}` : '' }}</span>
          <span class="fp-val">{{ fp.fingerprint }}</span>
        </div>
      </div>

      <p v-else class="fallback-msg">{{ errorMessage }}</p>

      <footer class="card-actions">
        <button type="button" class="btn-ghost" :disabled="busy" @click="emit('cancel')">
          取消
        </button>
        <button
          v-if="!details?.viaProxyJump && details?.token"
          type="button"
          class="btn-primary"
          :disabled="busy"
          @click="emit('trust', details.token)"
        >
          {{ busy ? '正在写入并连接...' : '信任并继续' }}
        </button>
      </footer>
    </template>

    <template v-else>
      <div v-if="details?.offendingLocation" class="offending-line mono-num">
        冲突记录：{{ details.offendingLocation }}
      </div>

      <div v-if="removeCommand" class="cmd-well mono-num">
        <code>{{ removeCommand }}</code>
        <button
          type="button"
          class="copy-btn"
          title="复制清理旧指纹命令"
          @click="copyText(removeCommand)"
        >
          <Copy :size="12.5" :stroke-width="1.65" />
          <span>复制</span>
        </button>
      </div>

      <p class="card-note">
        若已确认服务器近期重装或更换密钥，请在终端运行上述命令移除旧记录后再重新连接。
      </p>

      <footer class="card-actions">
        <button type="button" class="btn-ghost" @click="emit('cancel')">
          关闭
        </button>
      </footer>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { message } from 'ant-design-vue'
import { Copy, ShieldAlert, ShieldQuestion } from 'lucide-vue-next'
import type { SshConnectFailureDetails } from '../../../../../electron/ipc/protocol'

const props = defineProps<{
  mode: 'unknown' | 'changed'
  hostLabel: string
  errorMessage: string
  details?: SshConnectFailureDetails
  busy?: boolean
}>()

const emit = defineEmits<{
  trust: [token: string]
  cancel: []
}>()

const removeCommand = computed(() => {
  if (props.details?.removeCommand) return props.details.removeCommand
  if (!props.details?.hostName) return ''
  const port = props.details.port || 22
  const target = port === 22 ? props.details.hostName : `[${props.details.hostName}]:${port}`
  return `ssh-keygen -R "${target}"`
})

const copyText = async (text: string) => {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制到剪贴板')
  } catch {
    message.warning('复制失败，请手动选中命令复制')
  }
}
</script>

<style scoped>
.hostkey-card {
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.hostkey-card.is-warn {
  border-color: var(--erj-amber-border);
  border-left: 3px solid var(--erj-amber);
  background: var(--erj-amber-soft);
}

.hostkey-card.is-danger {
  border-color: var(--erj-coral-border);
  border-left: 3px solid var(--erj-coral);
  background: var(--erj-coral-soft);
}

.card-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.head-icon {
  flex-shrink: 0;
  margin-top: 2px;
}

.is-warn .head-icon {
  color: var(--erj-amber);
}

.is-danger .head-icon {
  color: var(--erj-coral);
}

.head-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.card-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.card-sub,
.card-note,
.fallback-msg {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--erj-ink-secondary);
}

.target-meta,
.offending-line {
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
  word-break: break-all;
}

.fp-well,
.cmd-well {
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  padding: 9px 11px;
  font-size: 11.5px;
  color: var(--erj-ink-primary);
}

.fp-well {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 132px;
  overflow-y: auto;
}

.fp-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  line-height: 1.45;
}

.fp-type {
  flex-shrink: 0;
  min-width: 82px;
  color: var(--erj-ink-muted);
  font-weight: 500;
}

.fp-val {
  flex: 1;
  min-width: 0;
  word-break: break-all;
  user-select: all;
}

.cmd-well {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.cmd-well code {
  flex: 1;
  min-width: 0;
  font-family: var(--erj-font-mono);
  word-break: break-all;
  user-select: all;
}

.copy-btn {
  flex-shrink: 0;
  height: 24px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.copy-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.card-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 2px;
}

.btn-ghost,
.btn-primary {
  height: 30px;
  padding: 0 12px;
  border-radius: var(--erj-radius-sm);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: opacity 0.14s ease, background-color 0.14s ease;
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
.btn-primary:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
