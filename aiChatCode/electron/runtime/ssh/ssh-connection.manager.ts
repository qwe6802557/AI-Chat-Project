import {
  spawn,
  type ChildProcessWithoutNullStreams,
  type SpawnOptionsWithoutStdio,
} from 'node:child_process'
import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import type {
  SshAuthPromptPayload,
  SshConnectErrorCode,
  SshConnectFailureDetails,
  SshConnectResult,
  SshConnectStage,
  SshConnectionStatus,
  SshHostConfig,
  SshHostKeyFingerprint,
  SshHostListResult,
  SshHostSaveInput,
  SshHostView,
  SshLogEntry,
  SshRemoteDirListResult,
} from '../../ipc/protocol'
import { SshAskpassBroker } from './ssh-askpass.broker'
import { SshHostStore } from './ssh-host.store'
import { SshLogBuffer } from './ssh-log.buffer'
import {
  BOOT_ERR_PREFIX,
  BOOT_NEED_AGENT_PREFIX,
  buildRemoteBootstrapCommand,
  buildSshConnectionArgs,
  checkOpenSshAskpassSupport,
  extractOffendingKeyLocation,
  formatKnownHostsTarget,
  resolveSshBinary,
  scanHostKeyFingerprints,
  tryDecodeRpcFrame,
} from './ssh-utils'

interface AgentBundleCache {
  buffer: Buffer
  sha256: string
  hash8: string
}

interface PendingRpcCall {
  resolve: (data: unknown) => void
  reject: (err: Error) => void
  onOutput?: (chunk: string) => void
}

interface ActiveSshConnection {
  hostId: string
  child: ChildProcessWithoutNullStreams
  rl: readline.Interface
  pending: Map<string, PendingRpcCall>
  reqSeq: number
  closingIntentionally: boolean
  remotePid?: number
  pingTimer?: ReturnType<typeof setInterval>
}

interface HostRuntimeMeta {
  status: SshConnectionStatus
  stage?: SshConnectStage
  error?: string
  errorCode?: SshConnectErrorCode
  failureDetails?: SshConnectFailureDetails
  nodeVersion?: string
  remotePlatform?: string
  remoteArch?: string
  remoteHomedir?: string
  rttMs?: number
  connectedAt?: number
}

interface PendingHostKeyEntry {
  hostId: string
  hostName: string
  port: number
  rawKeyLines: string[]
  fingerprints: SshHostKeyFingerprint[]
  expiresAt: number
}

const CONNECT_HANDSHAKE_TIMEOUT_MS = 30_000
const PENDING_HOST_KEY_TTL_MS = 5 * 60 * 1000
const PING_INTERVAL_MS = 30_000

const DEFAULT_NODE_INSTALL_HINT =
  'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs'

function resolveDefaultAgentBundlePath(): string {
  const dir = path.dirname(fileURLToPath(import.meta.url))
  return path.join(dir, 'remote-runtime.mjs')
}

function classifySshStderr(stderr: string): {
  kind: 'host_key_changed' | 'host_key_unknown' | 'auth_failed' | 'other'
} {
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED|OFFENDING .* KEY/i.test(stderr)) {
    return { kind: 'host_key_changed' }
  }
  if (/Host key verification failed|No .* host key is known/i.test(stderr)) {
    return { kind: 'host_key_unknown' }
  }
  if (
    /Permission denied|Authentication failed|publickey|Too many authentication failures/i.test(
      stderr,
    )
  ) {
    return { kind: 'auth_failed' }
  }
  return { kind: 'other' }
}

/**
 * 可注入的 SSH 子进程启动函数签名（避免 Node spawn 重载在单测替身中产生歧义）
 */
export type SshSpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptionsWithoutStdio,
) => ChildProcessWithoutNullStreams

/**
 * SSH 主机连接池、单连接自举上传、TOFU 主机指纹校验与 NDJSON-RPC 复用管理器
 */
export class SshConnectionManager {
  private readonly connections = new Map<string, ActiveSshConnection>()
  private readonly metaByHost = new Map<string, HostRuntimeMeta>()
  private readonly connectingPromises = new Map<string, Promise<SshConnectResult>>()
  private readonly pendingHostKeys = new Map<string, PendingHostKeyEntry>()
  private readonly askpassBrokers = new Map<string, SshAskpassBroker>()
  private readonly logBuffer: SshLogBuffer
  private readonly agentBundlePath: string
  private readonly knownHostsPath: string
  private readonly sshBinaryOverride?: string
  private readonly hostKeyScanner: typeof scanHostKeyFingerprints
  private readonly spawnProcess: SshSpawnFn
  private readonly handshakeTimeoutMs: number
  private readonly promptTimeoutMs?: number
  private bundleCache: AgentBundleCache | null = null

  constructor(
    private readonly hostStore: SshHostStore,
    private readonly callbacks: {
      onHostsChanged?: (hosts: SshHostView[]) => void
      onHostStateChanged?: (host: SshHostView) => void
      onLogsAppended?: (entries: SshLogEntry[]) => void
      onHostDisconnected?: (hostId: string, reason: string) => void
      onAuthPrompt?: (prompt: SshAuthPromptPayload) => void
      onAuthPromptClosed?: (requestId: string) => void
      getActiveRunCount?: (hostId: string) => number
    } = {},
    options: {
      agentBundlePath?: string
      knownHostsPath?: string
      sshBinary?: string
      hostKeyScanner?: typeof scanHostKeyFingerprints
      spawnProcess?: SshSpawnFn
      handshakeTimeoutMs?: number
      promptTimeoutMs?: number
    } = {},
  ) {
    this.logBuffer = new SshLogBuffer((entries) => this.callbacks.onLogsAppended?.(entries))
    this.agentBundlePath = options.agentBundlePath || resolveDefaultAgentBundlePath()
    this.knownHostsPath = options.knownHostsPath || path.join(os.homedir(), '.ssh', 'known_hosts')
    this.sshBinaryOverride = options.sshBinary
    this.hostKeyScanner = options.hostKeyScanner || scanHostKeyFingerprints
    this.spawnProcess = options.spawnProcess || spawn
    this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? CONNECT_HANDSHAKE_TIMEOUT_MS
    this.promptTimeoutMs = options.promptTimeoutMs
  }

  private getMeta(hostId: string): HostRuntimeMeta {
    let meta = this.metaByHost.get(hostId)
    if (!meta) {
      meta = { status: 'idle' }
      this.metaByHost.set(hostId, meta)
    }
    return meta
  }

  private buildHostView(config: SshHostConfig): SshHostView {
    const meta = this.getMeta(config.id)
    return {
      config,
      status: meta.status,
      stage: meta.stage,
      error: meta.error,
      errorCode: meta.errorCode,
      failureDetails: meta.failureDetails,
      nodeVersion: meta.nodeVersion,
      remotePlatform: meta.remotePlatform,
      remoteArch: meta.remoteArch,
      remoteHomedir: meta.remoteHomedir,
      rttMs: meta.rttMs,
      connectedAt: meta.connectedAt,
      activeRunCount: this.callbacks.getActiveRunCount?.(config.id) ?? 0,
    }
  }

  private emitHostState(config: SshHostConfig): SshHostView {
    const view = this.buildHostView(config)
    this.callbacks.onHostStateChanged?.(view)
    return view
  }

  private emitAllHosts(): SshHostView[] {
    const views = this.hostStore.getCachedHosts().map((cfg) => this.buildHostView(cfg))
    this.callbacks.onHostsChanged?.(views)
    return views
  }

  private getSshBinary(): string {
    if (this.sshBinaryOverride) return this.sshBinaryOverride
    return resolveSshBinary()
  }

  private async loadAgentBundle(): Promise<AgentBundleCache> {
    if (this.bundleCache) return this.bundleCache
    const buffer = await fsp.readFile(this.agentBundlePath)
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex')
    this.bundleCache = { buffer, sha256, hash8: sha256.slice(0, 8) }
    return this.bundleCache
  }

  isConnected(hostId: string): boolean {
    const conn = this.connections.get(hostId)
    return Boolean(conn && !conn.closingIntentionally) && this.getMeta(hostId).status === 'connected'
  }

  getHostViewSync(hostId: string): SshHostView | undefined {
    const cfg = this.hostStore.getCachedHosts().find((h) => h.id === hostId)
    return cfg ? this.buildHostView(cfg) : undefined
  }

  async listHosts(): Promise<SshHostListResult> {
    const configs = await this.hostStore.reload()
    let sshBinary: string | null = null
    try {
      sshBinary = this.getSshBinary()
    } catch {
      sshBinary = null
    }
    return {
      hosts: configs.map((cfg) => this.buildHostView(cfg)),
      sshBinary,
      sshConfigPath: this.hostStore.getSshConfigPath(),
    }
  }

  async saveHost(input: SshHostSaveInput): Promise<{ hosts: SshHostView[]; savedHost: SshHostView }> {
    const { savedHost } = await this.hostStore.saveHost(input)
    const views = this.emitAllHosts()
    const savedView = views.find((v) => v.config.id === savedHost.id) || this.buildHostView(savedHost)
    return { hosts: views, savedHost: savedView }
  }

  async deleteHost(hostId: string): Promise<SshHostView[]> {
    if (this.connections.has(hostId)) {
      await this.disconnect(hostId)
    }
    this.metaByHost.delete(hostId)
    await this.hostStore.deleteHost(hostId)
    return this.emitAllHosts()
  }

  async recordRecentPath(hostId: string, remotePath: string): Promise<void> {
    await this.hostStore.recordRecentPath(hostId, remotePath)
    this.emitAllHosts()
  }

  listLogs(hostId?: string, limit?: number): SshLogEntry[] {
    return this.logBuffer.list(hostId, limit)
  }

  clearLogs(hostId?: string): void {
    this.logBuffer.clear(hostId)
  }

  async resolveInteractiveTerminalCommand(
    hostId: string,
    remotePath: string,
    shellQuote: (s: string) => string,
  ): Promise<{ shell: string; args: string[] }> {
    const host = await this.hostStore.getHostById(hostId)
    if (!host) {
      throw new Error(`未找到 SSH 主机配置: ${hostId}`)
    }
    const sshBin = this.getSshBinary()
    const { args, target } = buildSshConnectionArgs(host, {
      allocateTty: true,
      allowInteractiveAuth: host.authMode === 'interactive',
    })
    const remoteCmd = `cd ${shellQuote(remotePath)} && exec "\${SHELL:-/bin/sh}" -l`
    return {
      shell: sshBin,
      args: [...args, '--', target, remoteCmd],
    }
  }

  /**
   * 投递用户在 UI 中输入的交互式 SSH 口令或取消信号（纯内存透传）
   */
  respondAuthPrompt(requestId: string, value: string | null): boolean {
    for (const broker of this.askpassBrokers.values()) {
      if (broker.respond(requestId, value)) return true
    }
    return false
  }

  private disposeAskpassBroker(hostId: string): void {
    const broker = this.askpassBrokers.get(hostId)
    if (!broker) return
    this.askpassBrokers.delete(hostId)
    broker.dispose()
  }

  /**
   * 建立到指定 SSH 主机的单条 stdio NDJSON-RPC 长连接（幂等复用）
   */
  async connect(hostId: string, options?: { interactive?: boolean }): Promise<SshConnectResult> {
    const host = await this.hostStore.getHostById(hostId)
    if (!host) {
      throw new Error(`未找到 SSH 主机配置: ${hostId}`)
    }

    if (this.isConnected(hostId)) {
      return { ok: true, host: this.buildHostView(host) }
    }

    const inflight = this.connectingPromises.get(hostId)
    if (inflight) return inflight

    const task = this.performConnect(host, Boolean(options?.interactive)).finally(() => {
      this.connectingPromises.delete(hostId)
    })
    this.connectingPromises.set(hostId, task)
    return task
  }

  private async failConnect(
    host: SshHostConfig,
    code: SshConnectErrorCode,
    message: string,
    details?: SshConnectFailureDetails,
  ): Promise<SshConnectResult> {
    const meta = this.getMeta(host.id)
    meta.status = 'error'
    meta.stage = undefined
    meta.error = message
    meta.errorCode = code
    meta.failureDetails = details
    this.logBuffer.append({
      hostId: host.id,
      hostLabel: host.label,
      level: 'error',
      source: 'lifecycle',
      message,
      detail: details?.rawStderr,
    })
    const view = this.emitHostState(host)
    return { ok: false, code, message, details, host: view }
  }

  private cancelConnect(host: SshHostConfig): SshConnectResult {
    const meta = this.getMeta(host.id)
    meta.status = 'idle'
    meta.stage = undefined
    meta.error = undefined
    meta.errorCode = undefined
    meta.failureDetails = undefined
    const msg = '已取消 SSH 身份验证'
    this.logBuffer.append({
      hostId: host.id,
      hostLabel: host.label,
      level: 'info',
      source: 'lifecycle',
      message: `${msg}（${host.label}）`,
    })
    const view = this.emitHostState(host)
    return { ok: false, code: 'auth_cancelled', message: msg, host: view }
  }

  private async performConnect(
    host: SshHostConfig,
    interactiveOverride = false,
  ): Promise<SshConnectResult> {
    let sshBin: string
    try {
      sshBin = this.getSshBinary()
    } catch (err) {
      return this.failConnect(
        host,
        'ssh_missing',
        err instanceof Error ? err.message : '未找到本机 OpenSSH 客户端',
      )
    }

    let bundle: AgentBundleCache
    try {
      bundle = await this.loadAgentBundle()
    } catch (err) {
      return this.failConnect(
        host,
        'connect_failed',
        `无法读取远端代理产物 (${this.agentBundlePath}): ${err instanceof Error ? err.message : String(err)}`,
      )
    }

    const allowInteractive = Boolean(interactiveOverride || host.authMode === 'interactive')
    if (allowInteractive && !this.sshBinaryOverride) {
      const support = await checkOpenSshAskpassSupport(sshBin)
      if (!support.supported) {
        return this.failConnect(
          host,
          'auth_failed',
          `当前本机 OpenSSH (${support.version}) 低于 8.4，不支持 SSH_ASKPASS_REQUIRE 交互认证；请升级 OpenSSH 或改用免密私钥 / ssh-agent`,
        )
      }
    }

    let args: string[]
    let target: string
    try {
      const built = buildSshConnectionArgs(host, {
        disableTty: true,
        allowInteractiveAuth: allowInteractive,
      })
      args = built.args
      target = built.target
    } catch (err) {
      return this.failConnect(
        host,
        'connect_failed',
        err instanceof Error ? err.message : String(err),
      )
    }

    const meta = this.getMeta(host.id)
    meta.status = 'connecting'
    meta.stage = 'connecting'
    meta.error = undefined
    meta.errorCode = undefined
    meta.failureDetails = undefined
    this.emitHostState(host)

    this.logBuffer.append({
      hostId: host.id,
      hostLabel: host.label,
      level: 'info',
      source: 'lifecycle',
      message: `正在连接 ${target} (${path.basename(sshBin)})`,
    })

    const bootstrapCmd = buildRemoteBootstrapCommand({
      hash8: bundle.hash8,
      fullSha256: bundle.sha256,
      byteLength: bundle.buffer.byteLength,
      customNodePath: host.nodePath,
    })

    let handshakeSettled = false
    let handshakeTimer: ReturnType<typeof setTimeout> | null = null
    let onHandshakeTimeout: (() => void) | null = null
    let onAuthCancelled: (() => void) | null = null

    const clearHandshakeTimer = () => {
      if (handshakeTimer) {
        clearTimeout(handshakeTimer)
        handshakeTimer = null
      }
    }

    const scheduleHandshakeTimer = () => {
      clearHandshakeTimer()
      if (handshakeSettled || !onHandshakeTimeout) return
      handshakeTimer = setTimeout(() => onHandshakeTimeout?.(), this.handshakeTimeoutMs)
    }

    let askpassEnv: Record<string, string> | undefined
    if (allowInteractive) {
      this.disposeAskpassBroker(host.id)
      const broker = new SshAskpassBroker(
        host.id,
        host.label,
        {
          onPrompt: (payload) => this.callbacks.onAuthPrompt?.(payload),
          onPromptClosed: (requestId) => this.callbacks.onAuthPromptClosed?.(requestId),
          onWaitingChanged: (waiting) => {
            // 等待用户输入口令期间暂停握手超时，避免打字耗时导致误断连
            if (waiting) clearHandshakeTimer()
            else scheduleHandshakeTimer()
          },
          onUserCancel: () => {
            // 用户显式取消当前验证时立即中止整次握手，避免 OpenSSH 继续连续弹出重试提示
            onAuthCancelled?.()
          },
        },
        { promptTimeoutMs: this.promptTimeoutMs },
      )
      this.askpassBrokers.set(host.id, broker)
      try {
        const started = await broker.start()
        askpassEnv = started.env
      } catch (err) {
        this.disposeAskpassBroker(host.id)
        return this.failConnect(
          host,
          'connect_failed',
          `初始化 SSH_ASKPASS 中转器失败: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }

    const child = this.spawnProcess(sshBin, [...args, '--', target, bootstrapCmd], {
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      ...(askpassEnv ? { env: { ...process.env, ...askpassEnv } } : {}),
    })

    const rl = readline.createInterface({
      input: child.stdout,
      crlfDelay: Number.POSITIVE_INFINITY,
    })

    const conn: ActiveSshConnection = {
      hostId: host.id,
      child,
      rl,
      pending: new Map(),
      reqSeq: 0,
      closingIntentionally: false,
    }

    let stderrBuf = ''
    let bootErrLine = ''
    let spawnError: Error | null = null
    let agentUploaded = false

    child.stderr.on('data', (chunk: Buffer | string) => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      if (stderrBuf.length < 16 * 1024) {
        stderrBuf += text
      }
      const trimmed = text.trim()
      if (trimmed) {
        this.logBuffer.append({
          hostId: host.id,
          hostLabel: host.label,
          level: 'debug',
          source: 'stderr',
          message: trimmed.slice(0, 400),
          detail: trimmed.length > 400 ? trimmed : undefined,
        })
      }
    })

    return new Promise<SshConnectResult>((resolve) => {
      const finishHandshake = (resultPromise: Promise<SshConnectResult>) => {
        if (handshakeSettled) return
        handshakeSettled = true
        clearHandshakeTimer()
        this.disposeAskpassBroker(host.id)
        void resultPromise.then(resolve)
      }

      onAuthCancelled = () => {
        if (handshakeSettled) return
        conn.closingIntentionally = true
        try {
          child.kill()
        } catch {
          // 忽略已退出进程
        }
        finishHandshake(Promise.resolve(this.cancelConnect(host)))
      }

      onHandshakeTimeout = () => {
        conn.closingIntentionally = true
        try {
          child.kill()
        } catch {
          // 忽略已退出进程
        }
        finishHandshake(
          this.failConnect(
            host,
            'connect_failed',
            `连接 ${host.label} 超时（${Math.round(this.handshakeTimeoutMs / 1000)}s）`,
            { rawStderr: stderrBuf.trim() || undefined },
          ),
        )
      }
      scheduleHandshakeTimer()

      child.on('error', (err) => {
        spawnError = err
        if (!handshakeSettled) {
          const isEnoent = (err as NodeJS.ErrnoException).code === 'ENOENT'
          finishHandshake(
            this.failConnect(
              host,
              isEnoent ? 'ssh_missing' : 'connect_failed',
              isEnoent
                ? '未找到 OpenSSH 客户端（ssh.exe），请先启用 Windows OpenSSH 客户端或设置 ERJ_CODE_SSH_BIN'
                : `启动 SSH 进程失败: ${err.message}`,
            ),
          )
        }
      })

      rl.on('line', (rawLine) => {
        const line = rawLine.replace(/\r$/, '')
        if (!line) return

        if (line.startsWith(BOOT_ERR_PREFIX)) {
          bootErrLine = line.slice(BOOT_ERR_PREFIX.length)
          return
        }

        if (line.startsWith(BOOT_NEED_AGENT_PREFIX) && !agentUploaded) {
          agentUploaded = true
          meta.stage = 'uploading_agent'
          this.emitHostState(host)
          this.logBuffer.append({
            hostId: host.id,
            hostLabel: host.label,
            level: 'info',
            source: 'bootstrap',
            message: `远端未命中缓存，正在上传远程代理 (${Math.round(bundle.buffer.byteLength / 1024)} KB, ${bundle.hash8})`,
          })
          try {
            child.stdin.write(bundle.buffer)
            meta.stage = 'starting_agent'
            this.emitHostState(host)
          } catch (writeErr) {
            finishHandshake(
              this.failConnect(
                host,
                'connect_failed',
                `上传远程代理失败: ${writeErr instanceof Error ? writeErr.message : String(writeErr)}`,
              ),
            )
          }
          return
        }

        const frame = tryDecodeRpcFrame(line) as
          | { kind: 'event'; type: string; payload?: Record<string, unknown> }
          | { kind: 'response'; id: string; ok: boolean; data?: unknown; error?: string }
          | null

        if (!frame) {
          if (!handshakeSettled) {
            this.logBuffer.append({
              hostId: host.id,
              hostLabel: host.label,
              level: 'debug',
              source: 'bootstrap',
              message: line.slice(0, 300),
            })
          }
          return
        }

        if (frame.kind === 'event' && frame.type === 'ready' && !handshakeSettled) {
          const payload = frame.payload || {}
          conn.remotePid = typeof payload.pid === 'number' ? payload.pid : undefined
          this.connections.set(host.id, conn)
          meta.status = 'connected'
          meta.stage = 'ready'
          meta.error = undefined
          meta.errorCode = undefined
          meta.failureDetails = undefined
          meta.nodeVersion =
            typeof payload.nodeVersion === 'string' ? payload.nodeVersion : undefined
          meta.remotePlatform =
            typeof payload.platform === 'string' ? payload.platform : undefined
          meta.remoteArch = typeof payload.arch === 'string' ? payload.arch : undefined
          meta.remoteHomedir =
            typeof payload.homedir === 'string' ? payload.homedir : undefined
          meta.connectedAt = Date.now()

          conn.pingTimer = setInterval(() => {
            void this.ping(host.id).catch(() => undefined)
          }, PING_INTERVAL_MS)

          this.logBuffer.append({
            hostId: host.id,
            hostLabel: host.label,
            level: 'info',
            source: 'lifecycle',
            message: `已连接 ${host.label}（Node v${meta.nodeVersion || '?'}，${meta.remotePlatform || '?'}/${meta.remoteArch || '?'}）`,
          })

          finishHandshake(
            this.hostStore
              .markConnected(host.id)
              .catch(() => this.hostStore.getCachedHosts())
              .then((hosts) => {
                const updatedCfg = hosts.find((h) => h.id === host.id) || host
                const view = this.emitHostState(updatedCfg)
                this.emitAllHosts()
                void this.ping(host.id).catch(() => undefined)
                return { ok: true as const, host: view }
              }),
          )
          return
        }

        if (frame.kind === 'event' && frame.type === 'tool:output') {
          const callId = typeof frame.payload?.callId === 'string' ? frame.payload.callId : ''
          const chunk = typeof frame.payload?.chunk === 'string' ? frame.payload.chunk : ''
          if (callId && chunk) {
            conn.pending.get(callId)?.onOutput?.(chunk)
          }
          return
        }

        if (frame.kind === 'response') {
          const waiter = conn.pending.get(frame.id)
          if (!waiter) return
          conn.pending.delete(frame.id)
          if (frame.ok) {
            waiter.resolve(frame.data)
          } else {
            waiter.reject(new Error(frame.error || '远端代理执行失败'))
          }
        }
      })

      child.on('close', (exitCode) => {
        rl.close()
        if (conn.pingTimer) {
          clearInterval(conn.pingTimer)
          conn.pingTimer = undefined
        }

        if (!handshakeSettled) {
          if (spawnError) return
          finishHandshake(this.handleHandshakeFailure(host, sshBin, exitCode, bootErrLine, stderrBuf))
          return
        }

        const wasCurrent = this.connections.get(host.id) === conn
        if (wasCurrent) {
          this.connections.delete(host.id)
        }

        const disconnectReason = conn.closingIntentionally
          ? '已主动断开 SSH 连接'
          : `SSH 连接意外断开（退出码 ${exitCode ?? -1}）`

        for (const waiter of conn.pending.values()) {
          waiter.reject(new Error(disconnectReason))
        }
        conn.pending.clear()

        if (wasCurrent) {
          meta.status = conn.closingIntentionally ? 'idle' : 'disconnected'
          meta.stage = undefined
          meta.rttMs = undefined
          meta.error = conn.closingIntentionally ? undefined : disconnectReason
          this.logBuffer.append({
            hostId: host.id,
            hostLabel: host.label,
            level: conn.closingIntentionally ? 'info' : 'warn',
            source: 'lifecycle',
            message: disconnectReason,
          })
          const latestCfg = this.hostStore.getCachedHosts().find((h) => h.id === host.id) || host
          this.emitHostState(latestCfg)
          this.callbacks.onHostDisconnected?.(host.id, disconnectReason)
        }
      })
    })
  }

  private async handleHandshakeFailure(
    host: SshHostConfig,
    sshBin: string,
    exitCode: number | null,
    bootErrLine: string,
    stderrBuf: string,
  ): Promise<SshConnectResult> {
    if (bootErrLine.startsWith('NODE_MISSING:')) {
      const detail = bootErrLine.slice('NODE_MISSING:'.length)
      const [detectedVer, probedRaw] = detail.split('|')
      const probedPaths = (probedRaw || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const msg = detectedVer
        ? `远端检测到 Node.js v${detectedVer}，低于最低要求 v18`
        : '远端主机未检测到 Node.js >= 18'
      return this.failConnect(host, 'node_missing', msg, {
        detectedNodeVersion: detectedVer || undefined,
        probedPaths,
        installHint: DEFAULT_NODE_INSTALL_HINT,
        rawStderr: stderrBuf.trim() || undefined,
      })
    }

    const stderr = stderrBuf.trim()
    const classified = classifySshStderr(stderr)

    if (classified.kind === 'host_key_changed') {
      const targetKey = formatKnownHostsTarget(host.hostName, host.port)
      return this.failConnect(
        host,
        'host_key_changed',
        `远端主机 ${host.hostName}:${host.port} 的 SSH 指纹已发生变化，已强制阻断连接以防范中间人攻击`,
        {
          hostName: host.hostName,
          port: host.port,
          offendingLocation: extractOffendingKeyLocation(stderr),
          removeCommand: `ssh-keygen -R ${targetKey}`,
          rawStderr: stderr,
        },
      )
    }

    if (classified.kind === 'host_key_unknown') {
      if (host.proxyJump) {
        const alias = host.sshConfigAlias || `${host.user}@${host.hostName}`
        return this.failConnect(
          host,
          'host_key_unknown',
          `首次连接经跳板机访问的主机 ${host.label}，请先在终端执行一次 ssh ${alias} 核验并保存主机指纹`,
          {
            hostName: host.hostName,
            port: host.port,
            viaProxyJump: true,
            proxyAlias: alias,
            rawStderr: stderr,
          },
        )
      }
      try {
        const scanned = await this.hostKeyScanner(sshBin, host.hostName, host.port)
        const token = crypto.randomUUID()
        this.pendingHostKeys.set(token, {
          hostId: host.id,
          hostName: host.hostName,
          port: host.port,
          rawKeyLines: scanned.rawKeyLines,
          fingerprints: scanned.fingerprints,
          expiresAt: Date.now() + PENDING_HOST_KEY_TTL_MS,
        })
        return this.failConnect(
          host,
          'host_key_unknown',
          `首次连接未知主机 ${host.hostName}:${host.port}，请核对 SSH 指纹后信任并继续`,
          {
            hostName: host.hostName,
            port: host.port,
            token,
            fingerprints: scanned.fingerprints,
            rawStderr: stderr,
          },
        )
      } catch (scanErr) {
        const alias = host.sshConfigAlias || `${host.user}@${host.hostName}`
        return this.failConnect(
          host,
          'host_key_unknown',
          `无法自动获取主机指纹（${scanErr instanceof Error ? scanErr.message : String(scanErr)}），请先在终端执行 ssh ${alias} 完成首次指纹确认`,
          {
            hostName: host.hostName,
            port: host.port,
            viaProxyJump: true,
            proxyAlias: alias,
            rawStderr: stderr,
          },
        )
      }
    }

    if (classified.kind === 'auth_failed') {
      return this.failConnect(
        host,
        'auth_failed',
        `SSH 鉴权失败：请检查私钥权限与 authorized_keys，或点击「使用密码 / 口令重试」进行纯内存交互式认证`,
        { rawStderr: stderr },
      )
    }

    return this.failConnect(
      host,
      'connect_failed',
      stderr
        ? `SSH 连接失败（退出码 ${exitCode ?? -1}）：${stderr.split(/\r?\n/)[0]}`
        : `SSH 连接失败（退出码 ${exitCode ?? -1}）`,
      { rawStderr: stderr || undefined },
    )
  }

  /**
   * 将用户显式确认的精确主机公钥行写入 ~/.ssh/known_hosts 并立即重试连接
   */
  async trustHostKey(hostId: string, token: string): Promise<SshConnectResult> {
    const entry = this.pendingHostKeys.get(token)
    this.pendingHostKeys.delete(token)
    if (!entry || entry.hostId !== hostId || entry.expiresAt < Date.now()) {
      throw new Error('主机指纹确认令牌已过期或无效，请重新发起连接以核验指纹')
    }

    await fsp.mkdir(path.dirname(this.knownHostsPath), { recursive: true, mode: 0o700 })
    const existing = await fsp.readFile(this.knownHostsPath, 'utf8').catch(() => '')
    const needsLeadingNewline = existing.length > 0 && !existing.endsWith('\n')
    const addition = `${needsLeadingNewline ? '\n' : ''}${entry.rawKeyLines.join('\n')}\n`
    await fsp.appendFile(this.knownHostsPath, addition, { encoding: 'utf8', mode: 0o600 })

    const host = await this.hostStore.getHostById(hostId)
    this.logBuffer.append({
      hostId,
      hostLabel: host?.label || hostId,
      level: 'info',
      source: 'lifecycle',
      message: `已信任并写入 ${entry.hostName}:${entry.port} 的 SSH 公钥指纹至 known_hosts`,
    })

    return this.connect(hostId)
  }

  async disconnect(hostId: string): Promise<void> {
    this.disposeAskpassBroker(hostId)
    const conn = this.connections.get(hostId)
    if (!conn) {
      const host = this.hostStore.getCachedHosts().find((h) => h.id === hostId)
      if (host) {
        this.getMeta(hostId).status = 'idle'
        this.getMeta(hostId).error = undefined
        this.emitHostState(host)
      }
      return
    }
    conn.closingIntentionally = true
    const wasCurrent = this.connections.get(hostId) === conn
    if (wasCurrent) {
      this.connections.delete(hostId)
    }
    if (conn.pingTimer) {
      clearInterval(conn.pingTimer)
      conn.pingTimer = undefined
    }
    const reason = '已主动断开 SSH 连接'
    for (const waiter of conn.pending.values()) {
      waiter.reject(new Error(reason))
    }
    conn.pending.clear()
    if (wasCurrent) {
      const meta = this.getMeta(hostId)
      meta.status = 'idle'
      meta.stage = undefined
      meta.rttMs = undefined
      meta.error = undefined
      const host = this.hostStore.getCachedHosts().find((h) => h.id === hostId)
      if (host) {
        this.logBuffer.append({
          hostId,
          hostLabel: host.label,
          level: 'info',
          source: 'lifecycle',
          message: reason,
        })
        this.emitHostState(host)
      }
      this.callbacks.onHostDisconnected?.(hostId, reason)
    }
    try {
      conn.child.stdin.end()
    } catch {
      // 忽略已关闭管道
    }
    try {
      conn.child.kill()
    } catch {
      // 忽略已退出进程
    }
  }

  disposeAll(): void {
    for (const broker of this.askpassBrokers.values()) {
      broker.dispose()
    }
    this.askpassBrokers.clear()
    for (const conn of this.connections.values()) {
      conn.closingIntentionally = true
      if (conn.pingTimer) clearInterval(conn.pingTimer)
      try {
        conn.child.kill()
      } catch {
        // 忽略已退出进程
      }
      for (const waiter of conn.pending.values()) {
        waiter.reject(new Error('应用正在关闭，SSH 连接已中止'))
      }
      conn.pending.clear()
    }
    this.connections.clear()
  }

  /**
   * 通过已建立的单条 stdio 长连接发起 NDJSON-RPC 调用
   */
  async call<T = unknown>(
    hostId: string,
    method: string,
    params: Record<string, unknown> = {},
    options?: { abortSignal?: AbortSignal; onOutput?: (chunk: string) => void; timeoutMs?: number },
  ): Promise<T> {
    const conn = this.connections.get(hostId)
    if (!conn) {
      throw new Error(`SSH 主机 ${hostId} 未连接，请先连接后重试`)
    }
    if (options?.abortSignal?.aborted) {
      throw new Error('操作已中止')
    }

    const id = `rrpc_${Date.now()}_${++conn.reqSeq}`
    const payload = JSON.stringify({ id, method, params }) + '\n'

    return new Promise<T>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const cleanup = () => {
        if (timer) clearTimeout(timer)
        options?.abortSignal?.removeEventListener('abort', onAbort)
      }

      const onAbort = () => {
        if (!conn.pending.has(id)) return
        conn.pending.delete(id)
        cleanup()
        try {
          const cancelId = `cancel_${id}`
          conn.child.stdin.write(
            `${JSON.stringify({ id: cancelId, method: 'rpc:cancel', params: { callId: id } })}\n`,
          )
        } catch {
          // 忽略通道已断开
        }
        reject(new Error('操作已中止'))
      }

      if (options?.timeoutMs && options.timeoutMs > 0) {
        timer = setTimeout(() => {
          if (!conn.pending.has(id)) return
          conn.pending.delete(id)
          cleanup()
          reject(new Error(`远端调用 ${method} 超时（${Math.round(options.timeoutMs! / 1000)}s）`))
        }, options.timeoutMs)
      }

      options?.abortSignal?.addEventListener('abort', onAbort, { once: true })

      conn.pending.set(id, {
        resolve: (data) => {
          cleanup()
          resolve(data as T)
        },
        reject: (err) => {
          cleanup()
          reject(err)
        },
        onOutput: options?.onOutput,
      })

      try {
        conn.child.stdin.write(payload)
      } catch (err) {
        conn.pending.delete(id)
        cleanup()
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  async ping(hostId: string): Promise<{ rttMs: number }> {
    const start = Date.now()
    await this.call(hostId, 'ping', {}, { timeoutMs: 8000 })
    const rttMs = Math.max(1, Date.now() - start)
    const meta = this.getMeta(hostId)
    meta.rttMs = rttMs
    const cfg = this.hostStore.getCachedHosts().find((h) => h.id === hostId)
    if (cfg) this.emitHostState(cfg)
    return { rttMs }
  }

  async listRemoteDirs(
    hostId: string,
    targetPath?: string,
    includeHidden = false,
  ): Promise<SshRemoteDirListResult> {
    const res = await this.call<Omit<SshRemoteDirListResult, 'hostId'>>(
      hostId,
      'dir:list',
      { targetPath, includeHidden },
      { timeoutMs: 15_000 },
    )
    return { ...res, hostId }
  }
}
