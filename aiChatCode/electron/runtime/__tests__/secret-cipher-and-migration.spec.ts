// @vitest-environment node
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { McpServerConfig } from '../../ipc/protocol'
import { McpClientManager } from '../mcp/mcp-client.manager'
import { McpConfigStore } from '../mcp/mcp-config.store'
import {
  attachSecretCipherHost,
  createParentPortSecretCipher,
  createSafeStorageCipher,
  EncryptedSecretFileVault,
  SECRET_CIPHER_PREFIX,
  type SafeStorageLike,
} from '../security/secret-cipher'
import { ToolRegistryService } from '../tools/tool-registry.service'

function createAesSafeStorage(
  key = crypto.randomBytes(32),
  state = { available: true },
): SafeStorageLike & { setAvailable: (next: boolean) => void } {
  return {
    isEncryptionAvailable: () => state.available,
    setAvailable: (next: boolean) => {
      state.available = next
    },
    encryptString: (plainText: string) => {
      const iv = crypto.randomBytes(12)
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
      const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
      const tag = cipher.getAuthTag()
      return Buffer.concat([iv, tag, encrypted])
    },
    decryptString: (payload: Buffer) => {
      const iv = payload.subarray(0, 12)
      const tag = payload.subarray(12, 28)
      const body = payload.subarray(28)
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
    },
  }
}

function createLoopbackUtilityChannel() {
  const hostListeners: Array<(msg: unknown) => void> = []
  const portListeners: Array<(event: { data: unknown }) => void> = []
  return {
    hostProc: {
      on: (_event: 'message', listener: (msg: unknown) => void) => {
        hostListeners.push(listener)
      },
      postMessage: (msg: unknown) => {
        queueMicrotask(() => {
          for (const listener of portListeners) {
            listener({ data: msg })
          }
        })
      },
    },
    parentPort: {
      on: (_event: 'message', listener: (event: { data: unknown }) => void) => {
        portListeners.push(listener)
      },
      postMessage: (msg: unknown) => {
        queueMicrotask(() => {
          for (const listener of hostListeners) {
            listener(msg)
          }
        })
      },
    },
  }
}

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-secret-cipher-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('safeStorage 加密核心、跨进程桥与配置平滑迁移', () => {
  it('支持幂等批量加解密、损坏/跨设备密文安全返回 null 与无钥匙串回退', async () => {
    const safeA = createAesSafeStorage()
    const safeB = createAesSafeStorage()
    const cipherA = createSafeStorageCipher(safeA)
    const cipherB = createSafeStorageCipher(safeB)

    const encrypted = await cipherA.encryptBatch(['sk-secret-1', '', 'Bearer token-2'])
    expect(encrypted[0].startsWith(SECRET_CIPHER_PREFIX)).toBe(true)
    expect(encrypted[1]).toBe('')
    expect(encrypted[2].startsWith(SECRET_CIPHER_PREFIX)).toBe(true)

    const doubleEncrypted = await cipherA.encryptBatch(encrypted)
    expect(doubleEncrypted).toEqual(encrypted)

    const decrypted = await cipherA.decryptBatch([...encrypted, 'legacy-plain'])
    expect(decrypted.hadPlaintext).toBe(true)
    expect(decrypted.values).toEqual(['sk-secret-1', '', 'Bearer token-2', 'legacy-plain'])

    const crossDevice = await cipherB.decryptBatch([encrypted[0], `${SECRET_CIPHER_PREFIX}broken`])
    expect(crossDevice.hadPlaintext).toBe(false)
    expect(crossDevice.values).toEqual([null, null])

    safeA.setAvailable(false)
    expect(await cipherA.encryptBatch(['raw-val'])).toEqual(['raw-val'])
    const unavailableDecrypt = await cipherA.decryptBatch([encrypted[0], 'raw-val'])
    expect(unavailableDecrypt.values).toEqual([null, 'raw-val'])
    expect(unavailableDecrypt.hadPlaintext).toBe(true)
  })

  it('EncryptedSecretFileVault 支持原子加密落盘、空值清理及旧版未加密记录原地升级', async () => {
    const dir = await makeTempDir()
    const filePath = path.join(dir, 'byok-credentials.json')
    const safe = createAesSafeStorage()
    const vault = new EncryptedSecretFileVault(filePath, safe)

    const saveRes = await vault.save('sk-byok-live-key')
    expect(saveRes).toEqual({ persisted: true, encrypted: true })
    const rawEncrypted = await fs.readFile(filePath, 'utf8')
    expect(rawEncrypted).not.toContain('sk-byok-live-key')
    expect(JSON.parse(rawEncrypted).encrypted).toBe(true)
    expect(await vault.load()).toBe('sk-byok-live-key')

    safe.setAvailable(false)
    const fallbackSave = await vault.save('sk-byok-upgrade')
    expect(fallbackSave).toEqual({ persisted: true, encrypted: false })
    expect(JSON.parse(await fs.readFile(filePath, 'utf8')).encrypted).toBe(false)

    safe.setAvailable(true)
    expect(await vault.load()).toBe('sk-byok-upgrade')
    const upgradedRaw = await fs.readFile(filePath, 'utf8')
    expect(upgradedRaw).not.toContain('sk-byok-upgrade')
    expect(JSON.parse(upgradedRaw).encrypted).toBe(true)

    await vault.save('')
    await expect(fs.access(filePath)).rejects.toThrow()
  })

  it('通过主进程与 UtilityProcess 双向消息通道完成 safeStorage RPC 闭环', async () => {
    const safe = createAesSafeStorage()
    const hostCipher = createSafeStorageCipher(safe)
    const { hostProc, parentPort } = createLoopbackUtilityChannel()
    attachSecretCipherHost(hostProc, hostCipher)
    const runtimeCipher = createParentPortSecretCipher(parentPort)

    expect(await runtimeCipher.isAvailable()).toBe(true)
    const enc = await runtimeCipher.encryptBatch(['alpha-token', 'beta-secret'])
    expect(enc.every((v) => v.startsWith(SECRET_CIPHER_PREFIX))).toBe(true)
    const dec = await runtimeCipher.decryptBatch(enc)
    expect(dec).toEqual({ values: ['alpha-token', 'beta-secret'], hadPlaintext: false })
  })

  it('McpConfigStore 与 McpClientManager 自动原地迁移历史明文 env/headers 并保护不可解密密文', async () => {
    const dir = await makeTempDir()
    const configPath = path.join(dir, 'mcp-servers.json')
    const legacyConfigs: McpServerConfig[] = [
      {
        id: 'mcp_stdio_legacy',
        name: 'legacy-stdio',
        transport: 'stdio',
        command: process.execPath,
        args: ['-e', 'process.exit(0)'],
        env: { API_TOKEN: 'sk-plain-mcp-123' },
        enabled: false,
        autoApproveReadOnly: false,
        timeoutMs: 30_000,
      },
      {
        id: 'mcp_http_legacy',
        name: 'legacy-http',
        transport: 'streamable-http',
        url: 'https://mcp.example.com/rpc',
        headers: { Authorization: 'Bearer mcp-secret-xyz' },
        enabled: false,
        autoApproveReadOnly: false,
        timeoutMs: 30_000,
      },
    ]
    await fs.writeFile(configPath, JSON.stringify(legacyConfigs, null, 2), 'utf8')

    const cipherA = createSafeStorageCipher(createAesSafeStorage())
    const storeA = new McpConfigStore(dir, cipherA)
    const loadedFirst = await storeA.loadAll()

    expect(loadedFirst[0].env?.API_TOKEN).toBe('sk-plain-mcp-123')
    expect(loadedFirst[1].headers?.Authorization).toBe('Bearer mcp-secret-xyz')

    const migratedDiskRaw = await fs.readFile(configPath, 'utf8')
    expect(migratedDiskRaw).not.toContain('sk-plain-mcp-123')
    expect(migratedDiskRaw).not.toContain('Bearer mcp-secret-xyz')
    const migratedDiskJson = JSON.parse(migratedDiskRaw) as McpServerConfig[]
    expect(migratedDiskJson[0].env?.API_TOKEN?.startsWith(SECRET_CIPHER_PREFIX)).toBe(true)
    expect(migratedDiskJson[1].headers?.Authorization?.startsWith(SECRET_CIPHER_PREFIX)).toBe(true)

    const manager = new McpClientManager(
      dir,
      new ToolRegistryService(),
      undefined,
      dir,
      undefined,
      cipherA,
    )
    const states = await manager.initialize()
    expect(states.find((s) => s.config.id === 'mcp_stdio_legacy')?.config.env?.API_TOKEN).toBe(
      'sk-plain-mcp-123',
    )
    expect(
      states.find((s) => s.config.id === 'mcp_http_legacy')?.config.headers?.Authorization,
    ).toBe('Bearer mcp-secret-xyz')
    await manager.disposeAll()

    const cipherB = createSafeStorageCipher(createAesSafeStorage())
    const storeB = new McpConfigStore(dir, cipherB)
    const crossDeviceLoaded = await storeB.loadAll()
    expect(crossDeviceLoaded[0].env?.API_TOKEN).toBe('')
    expect(crossDeviceLoaded[1].headers?.Authorization).toBe('')

    const untouchedDiskRaw = await fs.readFile(configPath, 'utf8')
    const untouchedDiskJson = JSON.parse(untouchedDiskRaw) as McpServerConfig[]
    expect(untouchedDiskJson[0].env?.API_TOKEN).toBe(migratedDiskJson[0].env?.API_TOKEN)
    expect(untouchedDiskJson[1].headers?.Authorization).toBe(
      migratedDiskJson[1].headers?.Authorization,
    )
  })
})
