<template>
  <div v-if="visible" class="ssh-disconnect-banner" role="status">
    <div class="banner-left">
      <span v-if="isConnecting" class="status-dot is-connecting" aria-hidden="true" />
      <AlertTriangle v-else :size="13.5" :stroke-width="1.5" class="banner-icon" />
      <span class="banner-text">
        <template v-if="isConnecting">
          正在连接 SSH 主机 {{ hostLabel }}（{{ remotePath }}）...
        </template>
        <template v-else-if="workspaceStore.isPendingRemote">
          远程工作区 {{ hostLabel }} 尚未连接，已保留本地历史会话，点击连接后即可浏览文件与执行任务。
        </template>
        <template v-else>
          与 SSH 主机 {{ hostLabel }} 的连接已断开，进行中的任务已停止，未保存的编辑器内容已保留。
        </template>
      </span>
    </div>

    <div class="banner-actions">
      <button
        type="button"
        class="banner-btn"
        @click="openLogs"
      >
        查看日志
      </button>
      <button
        type="button"
        class="banner-btn is-primary"
        :disabled="isConnecting"
        @click="handleReconnect"
      >
        {{ workspaceStore.isPendingRemote ? '连接工作区' : '重新连接' }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { AlertTriangle } from 'lucide-vue-next'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useSshStore } from '@/stores/ssh'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

const workspaceStore = useWorkspaceStore()
const sshStore = useSshStore()
const layoutStore = useWorkbenchLayoutStore()
const agentStore = useAgentTaskStore()

const reconnecting = ref(false)

const hostId = computed(() => workspaceStore.activeSshHostId)
const hostView = computed(() => sshStore.getHostById(hostId.value))
const hostLabel = computed(() => sshStore.getHostLabel(hostId.value))
const remotePath = computed(() => workspaceStore.activeRemotePath || '/')

const isConnecting = computed(
  () =>
    reconnecting.value ||
    (Boolean(hostId.value) &&
      (sshStore.connectingHostId === hostId.value || hostView.value?.status === 'connecting')),
)

const visible = computed(() => {
  if (!workspaceStore.isRemoteWorkspace || !hostId.value) return false
  if (agentStore.isActiveSessionStandalone) return false
  return !sshStore.isHostConnected(hostId.value) || workspaceStore.isPendingRemote
})

const openLogs = () => {
  layoutStore.openSshModal({ hostId: hostId.value, tab: 'logs' })
}

const handleReconnect = async () => {
  const id = hostId.value
  const uri = workspaceStore.workspaceRoot
  if (!id || !uri) return
  reconnecting.value = true
  try {
    await sshStore.loadHosts().catch(() => undefined)
    if (!sshStore.getHostById(id)) {
      message.warning(`未找到主机配置 ${id}，请在 SSH 管理面板中新增或重新选择`)
      layoutStore.openSshModal({ tab: 'config', create: true })
      return
    }
    const res = await sshStore.connectHost(id)
    if (!res.ok) {
      if (res.code === 'auth_cancelled') {
        message.info(res.message)
        return
      }
      layoutStore.openSshModal({ hostId: id, tab: 'browse' })
      message.error(res.message)
      return
    }
    await workspaceStore.openWorkspace(uri, { preserveTabs: true, recordRecent: true })
    await agentStore.refreshSessions().catch(() => undefined)
    message.success(`已重新连接至 ${res.host.config.label}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : 'SSH 重连失败')
  } finally {
    reconnecting.value = false
  }
}
</script>

<style scoped>
.ssh-disconnect-banner {
  height: 34px;
  flex-shrink: 0;
  padding: 0 12px;
  border-bottom: 1px solid var(--erj-amber-border);
  border-left: 3px solid var(--erj-amber);
  background: var(--erj-amber-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.banner-left {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--erj-amber);
  flex-shrink: 0;
}

.status-dot.is-connecting {
  background: var(--erj-accent);
  animation: ssh-dot-pulse 1.2s ease-in-out infinite;
}

@keyframes ssh-dot-pulse {
  0%,
  100% {
    opacity: 0.4;
    transform: scale(0.9);
  }
  50% {
    opacity: 1;
    transform: scale(1.15);
  }
}

.banner-icon {
  color: var(--erj-amber);
  flex-shrink: 0;
}

.banner-text {
  font-size: 12px;
  color: var(--erj-amber-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.banner-actions {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 6px;
}

.banner-btn {
  height: 24px;
  padding: 0 9px;
  border-radius: 5px;
  border: 1px solid var(--erj-amber-border);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, opacity 0.14s ease;
}

.banner-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
}

.banner-btn.is-primary {
  border-color: var(--erj-accent);
  background: var(--erj-accent);
  color: var(--erj-on-accent, #ffffff);
}

.banner-btn.is-primary:hover:not(:disabled) {
  background: var(--erj-accent-hover);
}

.banner-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
