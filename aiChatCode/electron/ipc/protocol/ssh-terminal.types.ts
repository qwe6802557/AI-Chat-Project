/**
 * SSH 远程主机配置、连接状态、TOFU 指纹与日志契约
 */
export type SshHostSource = 'app' | 'ssh-config'
export type SshAuthMode = 'key-only' | 'interactive'
export type SshAuthPromptKind = 'password' | 'passphrase' | 'verification' | 'other'
export type SshConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error'

export type SshConnectStage =
  | 'connecting'
  | 'probing_node'
  | 'uploading_agent'
  | 'starting_agent'
  | 'ready'

export type SshConnectErrorCode =
  | 'ssh_missing'
  | 'host_key_unknown'
  | 'host_key_changed'
  | 'node_missing'
  | 'auth_failed'
  | 'auth_cancelled'
  | 'connect_failed'

export interface SshHostConfig {
  id: string
  label: string
  hostName: string
  port: number
  user: string
  identityFile?: string
  proxyJump?: string
  nodePath?: string
  defaultPath?: string
  authMode?: SshAuthMode
  source: SshHostSource
  sshConfigAlias?: string
  recentPaths: string[]
  lastConnectedAt?: number
}

export interface SshHostSaveInput {
  id?: string
  label: string
  hostName?: string
  port?: number
  user?: string
  identityFile?: string
  proxyJump?: string
  nodePath?: string
  defaultPath?: string
  authMode?: SshAuthMode
  source?: SshHostSource
}

export interface SshAuthPromptPayload {
  requestId: string
  hostId: string
  hostLabel: string
  prompt: string
  kind: SshAuthPromptKind
  echo: boolean
  stepIndex?: number
  allowEmpty?: boolean
}

export interface SshHostKeyFingerprint {
  keyType: string
  bits?: number
  fingerprint: string
}

export interface SshConnectFailureDetails {
  hostName?: string
  port?: number
  token?: string
  fingerprints?: SshHostKeyFingerprint[]
  viaProxyJump?: boolean
  proxyAlias?: string
  offendingLocation?: string
  removeCommand?: string
  detectedNodeVersion?: string
  probedPaths?: string[]
  installHint?: string
  rawStderr?: string
}

export interface SshHostView {
  config: SshHostConfig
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
  activeRunCount: number
}

export type SshConnectResult =
  | { ok: true; host: SshHostView }
  | {
      ok: false
      code: SshConnectErrorCode
      message: string
      details?: SshConnectFailureDetails
      host: SshHostView
    }

export interface SshHostListResult {
  hosts: SshHostView[]
  sshBinary: string | null
  sshConfigPath: string
}

export interface SshRemoteDirEntry {
  name: string
  path: string
  isHidden: boolean
  isSymlink: boolean
}

export interface SshRemoteDirListResult {
  hostId: string
  currentPath: string
  parentPath: string | null
  homedir: string
  entries: SshRemoteDirEntry[]
}

export type SshLogLevel = 'info' | 'warn' | 'error' | 'debug'
export type SshLogSource = 'lifecycle' | 'bootstrap' | 'stderr' | 'rpc'

export interface SshLogEntry {
  id: string
  timestamp: number
  hostId: string
  hostLabel: string
  level: SshLogLevel
  source: SshLogSource
  message: string
  detail?: string
}
