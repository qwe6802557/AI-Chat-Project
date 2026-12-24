<template>
  <div class="xterm-pane" :class="terminalStore.themeMode">
    <div ref="containerRef" class="xterm-host" />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAppearanceStore } from '@/stores/appearance'
import { useSshStore } from '@/stores/ssh'
import { useTerminalStore, type TerminalThemeMode } from '@/stores/terminal'
import { useWorkspaceStore } from '@/stores/workspace'
import { normalizeWorkspaceKey } from '../../../../../electron/ipc/workspace-uri'

const CERAMIC_LIGHT_THEME: ITheme = {
  background: '#F7F9FC',
  foreground: '#0B1220',
  cursor: '#2563EB',
  cursorAccent: '#FFFFFF',
  selectionBackground: 'rgba(37, 99, 235, 0.16)',
  black: '#0B1220',
  red: '#DC2626',
  green: '#059669',
  yellow: '#B45309',
  blue: '#1D4ED8',
  magenta: '#6D28D9',
  cyan: '#0369A1',
  white: '#475569',
  brightBlack: '#64748B',
  brightRed: '#EF4444',
  brightGreen: '#10B981',
  brightYellow: '#D97706',
  brightBlue: '#2563EB',
  brightMagenta: '#7C3AED',
  brightCyan: '#0284C7',
  brightWhite: '#1E293B',
}

const SLATE_DARK_THEME: ITheme = {
  background: '#0A090D',
  foreground: '#F4F4F6',
  cursor: '#3B82F6',
  cursorAccent: '#0A090D',
  selectionBackground: 'rgba(59, 130, 246, 0.28)',
  black: '#16151B',
  red: '#F87171',
  green: '#73DACA',
  yellow: '#E0AF68',
  blue: '#7AA2F7',
  magenta: '#BB9AF7',
  cyan: '#7DCFFF',
  white: '#C8C7CE',
  brightBlack: '#696872',
  brightRed: '#FCA5A5',
  brightGreen: '#6EE7B7',
  brightYellow: '#FDE68A',
  brightBlue: '#93C5FD',
  brightMagenta: '#D8B4FE',
  brightCyan: '#A5F3FC',
  brightWhite: '#F4F4F6',
}

const appearanceStore = useAppearanceStore()
const terminalStore = useTerminalStore()
const workspaceStore = useWorkspaceStore()
const sshStore = useSshStore()
const containerRef = ref<HTMLElement | null>(null)

let term: Terminal | null = null
let fitAddon: FitAddon | null = null
let resizeObserver: ResizeObserver | null = null
let unsubscribeRuntime: (() => void) | null = null
let unsubscribeReconnected: (() => void) | null = null
let ptyCreateSeq = 0

const normalizeRootKey = (raw: string): string =>
  normalizeWorkspaceKey(raw, { caseInsensitiveLocal: true })

const killActivePtyIfPresent = async () => {
  const prevId = terminalStore.activeTerminalId
  if (!prevId) return
  terminalStore.activeTerminalId = null
  await runtimeBridge
    .invoke({
      type: 'terminal:kill',
      terminalId: prevId,
    })
    .catch(() => undefined)
}

const resolveTheme = (mode: TerminalThemeMode): ITheme =>
  mode === 'slate-dark' ? SLATE_DARK_THEME : CERAMIC_LIGHT_THEME

const createPtySession = async () => {
  if (!runtimeBridge.isElectronRuntimeAvailable() || !term) return
  const seq = ++ptyCreateSeq
  await killActivePtyIfPresent()

  const pendingHostId = workspaceStore.activeSshHostId
  if (
    workspaceStore.isPendingRemote ||
    Boolean(pendingHostId && !sshStore.isHostConnected(pendingHostId))
  ) {
    terminalStore.sshHostId = pendingHostId
    terminalStore.boundWorkspaceRoot = ''
    terminalStore.exited = true
    return
  }

  const expectedRoot = workspaceStore.workspaceRoot
  const res = await runtimeBridge.invoke<{
    terminalId: string
    backendName: 'node-pty' | 'spawn'
    sshHostId?: string
    workspaceRoot?: string
  }>({
    type: 'terminal:create',
    cols: term.cols || 100,
    rows: term.rows || 14,
  })

  // 并发切换工作区时回收晚到的过期 PTY，防止孤儿进程与目录句柄残留
  if (!term || seq !== ptyCreateSeq) {
    void runtimeBridge
      .invoke({
        type: 'terminal:kill',
        terminalId: res.terminalId,
      })
      .catch(() => undefined)
    return
  }

  terminalStore.activeTerminalId = res.terminalId
  terminalStore.backendLabel = res.backendName
  terminalStore.sshHostId = res.sshHostId ?? null
  terminalStore.boundWorkspaceRoot = res.workspaceRoot ?? expectedRoot
  terminalStore.exited = false
}

const clearTerminal = () => {
  term?.clear()
  terminalStore.clearRecentOutput()
}

defineExpose({
  restartSession: createPtySession,
  clearTerminal,
})

watch(
  () => terminalStore.themeMode,
  (mode) => {
    if (term) {
      term.options.theme = resolveTheme(mode)
    }
  },
)

watch(
  () => [terminalStore.dockVisible, terminalStore.activeTab, terminalStore.dockHeight],
  () => {
    if (terminalStore.dockVisible && terminalStore.activeTab === 'terminal') {
      requestAnimationFrame(() => fitAddon?.fit())
    }
  },
)

watch(
  () => appearanceStore.codeFontSize,
  (nextSize) => {
    if (term) {
      term.options.fontSize = nextSize
      requestAnimationFrame(() => fitAddon?.fit())
    }
  },
)

watch(
  () => [workspaceStore.workspaceRoot, workspaceStore.isPendingRemote] as const,
  ([nextRoot, nextPending]) => {
    if (!term || !runtimeBridge.isElectronRuntimeAvailable()) return
    const trimmedRoot = nextRoot.trim()
    const nextHostId = workspaceStore.activeSshHostId

    if (!trimmedRoot) {
      if (
        terminalStore.activeTerminalId ||
        terminalStore.boundWorkspaceRoot ||
        terminalStore.sshHostId
      ) {
        ptyCreateSeq += 1
        terminalStore.boundWorkspaceRoot = ''
        terminalStore.sshHostId = null
        terminalStore.exited = false
        terminalStore.clearRecentOutput()
        void killActivePtyIfPresent()
      }
      return
    }

    if (nextPending || Boolean(nextHostId && !sshStore.isHostConnected(nextHostId))) {
      if (
        !terminalStore.activeTerminalId &&
        terminalStore.exited &&
        terminalStore.sshHostId === nextHostId &&
        !terminalStore.boundWorkspaceRoot
      ) {
        return
      }
      ptyCreateSeq += 1
      terminalStore.boundWorkspaceRoot = ''
      terminalStore.sshHostId = nextHostId
      terminalStore.exited = true
      terminalStore.clearRecentOutput()
      void killActivePtyIfPresent()
      term.writeln('\r\n[已切换至待连接的 SSH 工作区，完成主机连接后将自动打开远端终端]')
      return
    }

    const nextKey = normalizeRootKey(trimmedRoot)
    const boundKey = normalizeRootKey(terminalStore.boundWorkspaceRoot)
    if (
      nextKey === boundKey &&
      Boolean(terminalStore.activeTerminalId) &&
      !terminalStore.exited
    ) {
      return
    }

    terminalStore.clearRecentOutput()
    if (nextHostId) {
      const hostLabel = sshStore.getHostLabel(nextHostId)
      const remoteDir = workspaceStore.activeRemotePath || trimmedRoot
      term.writeln(
        `\r\n[已切换至 SSH 工作区 ${hostLabel}:${remoteDir}，正在重新打开远端终端...]`,
      )
    } else {
      term.writeln(`\r\n[已切换工作区至 ${trimmedRoot}，正在重新打开本地终端...]`)
    }

    void createPtySession().catch((err) => {
      terminalStore.exited = true
      term?.writeln(`[终端重建失败] ${err instanceof Error ? err.message : String(err)}`)
    })
  },
)

onMounted(async () => {
  if (!containerRef.value) return
  term = new Terminal({
    cursorBlink: true,
    // xterm Canvas 测量不支持 CSS var(...)，必须传入真实等宽字体栈
    fontFamily: "'JetBrains Mono', Consolas, 'Courier New', monospace",
    fontSize: appearanceStore.codeFontSize,
    lineHeight: 1.5,
    theme: resolveTheme(terminalStore.themeMode),
  })
  fitAddon = new FitAddon()
  term.loadAddon(fitAddon)
  term.open(containerRef.value)
  requestAnimationFrame(() => fitAddon?.fit())

  term.onData((data) => {
    if (terminalStore.activeTerminalId) {
      void runtimeBridge.invoke({
        type: 'terminal:write',
        terminalId: terminalStore.activeTerminalId,
        data,
      })
    }
  })

  term.onResize(({ cols, rows }) => {
    if (terminalStore.activeTerminalId) {
      void runtimeBridge.invoke({
        type: 'terminal:resize',
        terminalId: terminalStore.activeTerminalId,
        cols,
        rows,
      })
    }
  })

  unsubscribeRuntime = runtimeBridge.onEvent((evt) => {
    if (
      evt.type === 'terminal:data' &&
      evt.terminalId === terminalStore.activeTerminalId
    ) {
      term?.write(evt.data)
      terminalStore.appendTerminalOutput(evt.data)
    } else if (
      evt.type === 'terminal:exit' &&
      evt.terminalId === terminalStore.activeTerminalId
    ) {
      term?.writeln(
        terminalStore.sshHostId
          ? `\r\n[SSH 终端连接已断开，退出码 ${evt.exitCode}，可点击右上角重新连接]`
          : `\r\n[终端进程已退出，退出码 ${evt.exitCode}]`,
      )
      terminalStore.activeTerminalId = null
      terminalStore.boundWorkspaceRoot = ''
      terminalStore.exited = true
    }
  })

  unsubscribeReconnected = runtimeBridge.onReconnected(() => {
    // 旧 UtilityProcess 消亡后其终端 ID 已失效，置空后等待工作区根目录恢复完成再重建 PTY
    ptyCreateSeq += 1
    terminalStore.activeTerminalId = null
    terminalStore.boundWorkspaceRoot = ''
    terminalStore.exited = false
    if (workspaceStore.isPendingRemote) {
      terminalStore.exited = true
      term?.writeln('\r\n[本地 Runtime 已自动重连；远程 SSH 工作区待重新连接]')
      return
    }
    term?.writeln('\r\n[本地 Runtime 已自动重连，正在恢复终端会话...]')
    void workspaceStore
      .resyncRuntimeWorkspaceRoot()
      .then(() => createPtySession())
      .catch((err) => {
        terminalStore.exited = true
        term?.writeln(`[终端重建失败] ${err instanceof Error ? err.message : String(err)}`)
      })
  })

  resizeObserver = new ResizeObserver(() => {
    fitAddon?.fit()
  })
  resizeObserver.observe(containerRef.value)

  if (runtimeBridge.isElectronRuntimeAvailable()) {
    const initialHostId = workspaceStore.activeSshHostId
    if (
      workspaceStore.isPendingRemote ||
      Boolean(initialHostId && !sshStore.isHostConnected(initialHostId))
    ) {
      terminalStore.sshHostId = initialHostId
      terminalStore.boundWorkspaceRoot = ''
      terminalStore.exited = true
      term.writeln('[当前 SSH 工作区尚未连接，完成主机连接后将自动打开远端终端]')
    } else {
      await createPtySession().catch((err) => {
        term?.writeln(`[终端初始化失败] ${err instanceof Error ? err.message : String(err)}`)
      })
    }
  } else {
    terminalStore.backendLabel = 'node-pty'
    term.writeln('\x1b[1;34mPS D:\\aiChatProjects>\x1b[0m npm test -- code-gateway.spec.ts')
    term.writeln('\x1b[32mPASS\x1b[0m src/modules/code-gateway/code-gateway.service.spec.ts')
    term.writeln('  \x1b[32m✓\x1b[0m 正常流式透传 reasoning / tool_call_delta 并按实耗 Token 结算积分')
    term.writeln('  \x1b[32m✓\x1b[0m 客户端提前中断或空输出时原子调用 releaseChatCharge 退还预扣积分')
    term.writeln('\x1b[90m[UI 预览沙盒] 交互式本地 PTY 请执行 npm run dev:code 启动桌面端。\x1b[0m')
  }
})

onBeforeUnmount(() => {
  ptyCreateSeq += 1
  resizeObserver?.disconnect()
  unsubscribeRuntime?.()
  unsubscribeReconnected?.()
  terminalStore.boundWorkspaceRoot = ''
  if (terminalStore.activeTerminalId) {
    void runtimeBridge
      .invoke({
        type: 'terminal:kill',
        terminalId: terminalStore.activeTerminalId,
      })
      .catch(() => undefined)
    terminalStore.activeTerminalId = null
  }
  term?.dispose()
  term = null
})
</script>

<style scoped>
.xterm-pane {
  width: 100%;
  height: 100%;
  padding: 6px 10px;
  overflow: hidden;
  background: var(--erj-term-light-bg);
  box-shadow: inset 0 1px 3px rgba(15, 23, 42, 0.04);
}

.xterm-pane.slate-dark {
  background: var(--erj-term-dark-bg);
  box-shadow: none;
}

.xterm-pane :deep(.xterm-viewport) {
  background-color: var(--erj-term-light-bg) !important;
}

.xterm-pane.slate-dark :deep(.xterm-viewport) {
  background-color: var(--erj-term-dark-bg) !important;
}

.xterm-host {
  width: 100%;
  height: 100%;
}
</style>
