import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { SshAuthMode, SshHostConfig, SshHostSaveInput } from '../../ipc/protocol'
import { isValidSshHostId, normalizeRemotePosixPath } from '../../ipc/workspace-uri'
import { parseSshConfigFile } from './ssh-config.parser'
import { validateSshHostFields } from './ssh-utils'

interface PersistedAppHost {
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
  recentPaths: string[]
  lastConnectedAt?: number
}

interface PersistedConfigOverride {
  label?: string
  nodePath?: string
  defaultPath?: string
  authMode?: SshAuthMode
  recentPaths: string[]
  lastConnectedAt?: number
}

interface PersistedSshHostsDocument {
  version: 1
  appHosts: PersistedAppHost[]
  configOverrides: Record<string, PersistedConfigOverride>
}

const MAX_RECENT_PATHS = 8

function slugifyHostId(label: string): string {
  const base = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, 40)
  return base || `ssh-${crypto.randomUUID().slice(0, 8)}`
}

/**
 * SSH 主机双源存储（只读发现 ~/.ssh/config + <userData>/ssh-hosts.json 持久化应用内主机与扩展元数据）
 */
export class SshHostStore {
  private readonly storePath: string
  private readonly sshConfigPath: string
  private loaded = false
  private appHosts: PersistedAppHost[] = []
  private configOverrides: Record<string, PersistedConfigOverride> = {}
  private cachedMerged: SshHostConfig[] = []

  constructor(
    private readonly storageBaseDir: string,
    options?: { sshConfigPath?: string },
  ) {
    this.storePath = path.join(storageBaseDir, 'ssh-hosts.json')
    this.sshConfigPath = options?.sshConfigPath ?? path.join(os.homedir(), '.ssh', 'config')
  }

  getSshConfigPath(): string {
    return this.sshConfigPath
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    try {
      const raw = await fs.readFile(this.storePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<PersistedSshHostsDocument>
      if (Array.isArray(parsed.appHosts)) {
        this.appHosts = parsed.appHosts
          .filter((item) => item && typeof item.id === 'string' && isValidSshHostId(item.id))
          .map((item) => ({
            ...item,
            port: Number.isInteger(item.port) ? item.port : 22,
            recentPaths: Array.isArray(item.recentPaths)
              ? item.recentPaths.filter((p): p is string => typeof p === 'string').slice(0, MAX_RECENT_PATHS)
              : [],
          }))
      }
      if (parsed.configOverrides && typeof parsed.configOverrides === 'object') {
        this.configOverrides = { ...parsed.configOverrides }
      }
    } catch {
      this.appHosts = []
      this.configOverrides = {}
    }
  }

  private async persist(): Promise<void> {
    await fs.mkdir(path.dirname(this.storePath), { recursive: true })
    const doc: PersistedSshHostsDocument = {
      version: 1,
      appHosts: this.appHosts,
      configOverrides: this.configOverrides,
    }
    const tmpPath = `${this.storePath}.${process.pid}.tmp`
    await fs.writeFile(tmpPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8')
    await fs.rename(tmpPath, this.storePath)
  }

  /**
   * 重新扫描 ~/.ssh/config 并与应用内主机配置合并
   */
  async reload(): Promise<SshHostConfig[]> {
    await this.ensureLoaded()
    const configHosts = await parseSshConfigFile(this.sshConfigPath)
    const merged: SshHostConfig[] = []
    const seenIds = new Set<string>()

    for (const appHost of this.appHosts) {
      seenIds.add(appHost.id.toLowerCase())
      merged.push({
        ...appHost,
        source: 'app',
        recentPaths: [...appHost.recentPaths],
      })
    }

    for (const cfg of configHosts) {
      const id = cfg.alias
      if (seenIds.has(id.toLowerCase())) continue
      seenIds.add(id.toLowerCase())
      const ov = this.configOverrides[id]
      merged.push({
        id,
        label: ov?.label?.trim() || cfg.alias,
        hostName: cfg.hostName,
        port: cfg.port,
        user: cfg.user,
        identityFile: cfg.identityFile,
        proxyJump: cfg.proxyJump,
        nodePath: ov?.nodePath?.trim() || undefined,
        defaultPath: ov?.defaultPath?.trim() || undefined,
        authMode: ov?.authMode === 'interactive' ? 'interactive' : 'key-only',
        source: 'ssh-config',
        sshConfigAlias: cfg.alias,
        recentPaths: Array.isArray(ov?.recentPaths) ? [...ov.recentPaths] : [],
        lastConnectedAt: ov?.lastConnectedAt,
      })
    }

    merged.sort((a, b) => {
      if ((b.lastConnectedAt ?? 0) !== (a.lastConnectedAt ?? 0)) {
        return (b.lastConnectedAt ?? 0) - (a.lastConnectedAt ?? 0)
      }
      if (a.source !== b.source) return a.source === 'app' ? -1 : 1
      return a.label.localeCompare(b.label)
    })

    this.cachedMerged = merged
    return merged
  }

  getCachedHosts(): SshHostConfig[] {
    return this.cachedMerged.map((h) => ({ ...h, recentPaths: [...h.recentPaths] }))
  }

  async getHostById(hostId: string): Promise<SshHostConfig | undefined> {
    if (!this.loaded || this.cachedMerged.length === 0) {
      await this.reload()
    }
    return this.cachedMerged.find((h) => h.id === hostId)
  }

  /**
   * 新增或更新应用内 SSH 主机；对 ssh-config 来源仅保存非连接覆盖元数据（绝不修改 ~/.ssh/config）
   */
  async saveHost(input: SshHostSaveInput): Promise<{ hosts: SshHostConfig[]; savedHost: SshHostConfig }> {
    await this.ensureLoaded()
    await this.reload()

    const label = input.label.trim()
    if (!label || label.length > 64) {
      throw new Error('主机名称不能为空且不超过 64 个字符')
    }

    const defaultPath = input.defaultPath?.trim()
      ? normalizeRemotePosixPath(input.defaultPath)
      : undefined
    const nodePath = input.nodePath?.trim() || undefined
    if (nodePath && /[\0\r\n]/.test(nodePath)) {
      throw new Error('自定义 Node 路径包含非法字符')
    }
    const authMode: SshAuthMode | undefined =
      input.authMode === 'interactive'
        ? 'interactive'
        : input.authMode === 'key-only'
          ? 'key-only'
          : undefined

    const existing = input.id
      ? this.cachedMerged.find((h) => h.id === input.id)
      : undefined

    if (existing?.source === 'ssh-config' || input.source === 'ssh-config') {
      const targetId = existing?.id || input.id?.trim()
      if (!targetId) {
        throw new Error('缺少 SSH 配置主机标识')
      }
      const prev = this.configOverrides[targetId]
      this.configOverrides[targetId] = {
        label,
        nodePath,
        defaultPath,
        authMode: authMode ?? prev?.authMode ?? 'key-only',
        recentPaths: prev?.recentPaths ? [...prev.recentPaths] : [],
        lastConnectedAt: prev?.lastConnectedAt,
      }
      await this.persist()
      const hosts = await this.reload()
      const savedHost = hosts.find((h) => h.id === targetId)
      if (!savedHost) throw new Error('保存 SSH 主机覆盖配置失败')
      return { hosts, savedHost }
    }

    const hostName = (input.hostName || '').trim()
    const port = Number(input.port ?? 22)
    const user = (input.user || '').trim()
    const identityFile = input.identityFile?.trim() || undefined
    const proxyJump = input.proxyJump?.trim() || undefined

    validateSshHostFields({ hostName, port, user, identityFile, proxyJump, nodePath })

    if (existing && existing.source === 'app') {
      const idx = this.appHosts.findIndex((h) => h.id === existing.id)
      if (idx >= 0) {
        this.appHosts[idx] = {
          ...this.appHosts[idx],
          label,
          hostName,
          port,
          user,
          identityFile,
          proxyJump,
          nodePath,
          defaultPath,
          authMode: authMode ?? this.appHosts[idx].authMode ?? 'key-only',
        }
      }
      await this.persist()
      const hosts = await this.reload()
      const savedHost = hosts.find((h) => h.id === existing.id)!
      return { hosts, savedHost }
    }

    const baseId = input.id?.trim() && isValidSshHostId(input.id.trim())
      ? input.id.trim()
      : slugifyHostId(label)
    let id = baseId
    const usedIds = new Set(this.cachedMerged.map((h) => h.id.toLowerCase()))
    let suffix = 2
    while (usedIds.has(id.toLowerCase())) {
      id = `${baseId.slice(0, 56)}-${suffix}`
      suffix += 1
    }

    this.appHosts.push({
      id,
      label,
      hostName,
      port,
      user,
      identityFile,
      proxyJump,
      nodePath,
      defaultPath,
      authMode: authMode ?? 'key-only',
      recentPaths: [],
    })
    await this.persist()
    const hosts = await this.reload()
    const savedHost = hosts.find((h) => h.id === id)!
    return { hosts, savedHost }
  }

  /**
   * 删除应用内主机，或清除 ssh-config 来源主机的扩展覆盖配置
   */
  async deleteHost(hostId: string): Promise<SshHostConfig[]> {
    await this.ensureLoaded()
    const before = this.appHosts.length
    this.appHosts = this.appHosts.filter((h) => h.id !== hostId)
    const hadOverride = hostId in this.configOverrides
    if (hadOverride) {
      delete this.configOverrides[hostId]
    }
    if (before !== this.appHosts.length || hadOverride) {
      await this.persist()
    }
    return this.reload()
  }

  async markConnected(hostId: string): Promise<SshHostConfig[]> {
    await this.ensureLoaded()
    const now = Date.now()
    const appHost = this.appHosts.find((h) => h.id === hostId)
    if (appHost) {
      appHost.lastConnectedAt = now
    } else {
      const prev = this.configOverrides[hostId]
      this.configOverrides[hostId] = {
        ...prev,
        recentPaths: prev?.recentPaths ? [...prev.recentPaths] : [],
        lastConnectedAt: now,
      }
    }
    await this.persist()
    return this.reload()
  }

  async recordRecentPath(hostId: string, remotePath: string): Promise<SshHostConfig[]> {
    await this.ensureLoaded()
    const normalized = normalizeRemotePosixPath(remotePath)
    const appHost = this.appHosts.find((h) => h.id === hostId)
    if (appHost) {
      appHost.recentPaths = [
        normalized,
        ...appHost.recentPaths.filter((p) => p !== normalized),
      ].slice(0, MAX_RECENT_PATHS)
    } else {
      const prev = this.configOverrides[hostId]
      const list = prev?.recentPaths ? [...prev.recentPaths] : []
      this.configOverrides[hostId] = {
        ...prev,
        recentPaths: [normalized, ...list.filter((p) => p !== normalized)].slice(0, MAX_RECENT_PATHS),
      }
    }
    await this.persist()
    return this.reload()
  }
}
