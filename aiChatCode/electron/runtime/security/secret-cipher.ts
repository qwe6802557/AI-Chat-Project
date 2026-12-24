import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

export const SECRET_CIPHER_PREFIX = 'erj-enc:v1:'

/**
 * 抽象 Electron safeStorage 最小能力契约，避免 UtilityProcess 与单测直接耦合主进程模块
 */
export interface SafeStorageLike {
  isEncryptionAvailable: () => boolean
  encryptString: (plainText: string) => Buffer
  decryptString: (encrypted: Buffer) => string
}

export interface SecretDecryptBatchResult {
  values: Array<string | null>
  hadPlaintext: boolean
}

/**
 * 跨进程批量凭据加解密适配器
 */
export interface SecretCipherAdapter {
  isAvailable: () => Promise<boolean> | boolean
  encryptBatch: (values: string[]) => Promise<string[]>
  decryptBatch: (values: string[]) => Promise<SecretDecryptBatchResult>
}

interface StoredSecretEnvelope {
  encrypted: boolean
  payload: string
}

export interface UtilityProcessCipherHostTarget {
  on: (event: 'message', listener: (message: unknown) => void) => unknown
  postMessage: (message: unknown) => void
}

export interface ParentPortMessageTarget {
  on: (event: 'message', listener: (event: { data: unknown }) => void) => unknown
  postMessage: (message: unknown) => void
}

interface SecretCipherRpcRequest {
  type: 'secret-cipher:req'
  requestId: string
  action: 'is-available' | 'encrypt-batch' | 'decrypt-batch'
  values?: string[]
}

interface SecretCipherRpcResponse {
  type: 'secret-cipher:res'
  requestId: string
  ok: boolean
  data?: unknown
  error?: string
}

export function isEncryptedSecret(value: string): boolean {
  return value.startsWith(SECRET_CIPHER_PREFIX)
}

/**
 * 基于主进程 safeStorage 构建幂等批量加解密器（已带密文前缀的值不重复加密）
 */
export function createSafeStorageCipher(safeStorage: SafeStorageLike): SecretCipherAdapter {
  return {
    isAvailable: () => safeStorage.isEncryptionAvailable(),

    async encryptBatch(values: string[]): Promise<string[]> {
      if (!safeStorage.isEncryptionAvailable()) {
        return [...values]
      }
      return values.map((val) => {
        if (!val || isEncryptedSecret(val)) return val
        const encrypted = safeStorage.encryptString(val).toString('base64')
        return `${SECRET_CIPHER_PREFIX}${encrypted}`
      })
    },

    async decryptBatch(values: string[]): Promise<SecretDecryptBatchResult> {
      const available = safeStorage.isEncryptionAvailable()
      let hadPlaintext = false
      const out = values.map((val) => {
        if (!val) return ''
        if (!isEncryptedSecret(val)) {
          hadPlaintext = true
          return val
        }
        if (!available) return null
        try {
          const buf = Buffer.from(val.slice(SECRET_CIPHER_PREFIX.length), 'base64')
          return safeStorage.decryptString(buf)
        } catch {
          return null
        }
      })
      return { values: out, hadPlaintext }
    },
  }
}

/**
 * 单密钥原子加密保险库文件（供主进程持久化 BYOK API Key，支持无钥匙串环境的平滑升级）
 */
export class EncryptedSecretFileVault {
  constructor(
    private readonly filePath: string,
    private readonly safeStorage: SafeStorageLike,
  ) {}

  async save(plainText: string): Promise<{ persisted: boolean; encrypted: boolean }> {
    if (!plainText) {
      await this.clear()
      return {
        persisted: true,
        encrypted: this.safeStorage.isEncryptionAvailable(),
      }
    }
    await fs.mkdir(path.dirname(this.filePath), { recursive: true })
    const canEncrypt = this.safeStorage.isEncryptionAvailable()
    const record: StoredSecretEnvelope = canEncrypt
      ? {
          encrypted: true,
          payload: this.safeStorage.encryptString(plainText).toString('base64'),
        }
      : {
          encrypted: false,
          payload: Buffer.from(plainText, 'utf8').toString('base64'),
        }
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tmpPath, JSON.stringify(record), 'utf8')
    await fs.rename(tmpPath, this.filePath)
    return { persisted: true, encrypted: canEncrypt }
  }

  async load(): Promise<string | null> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<StoredSecretEnvelope>
      if (typeof parsed?.payload !== 'string' || !parsed.payload) {
        return null
      }
      const buf = Buffer.from(parsed.payload, 'base64')
      if (parsed.encrypted) {
        if (!this.safeStorage.isEncryptionAvailable()) {
          return null
        }
        return this.safeStorage.decryptString(buf)
      }
      const plain = buf.toString('utf8')
      // 系统加密恢复可用后自动将早期回退记录原地升级为系统级密文
      if (plain && this.safeStorage.isEncryptionAvailable()) {
        await this.save(plain).catch(() => undefined)
      }
      return plain
    } catch {
      return null
    }
  }

  async clear(): Promise<boolean> {
    await fs.rm(this.filePath, { force: true })
    return true
  }
}

/**
 * 在主进程 UtilityProcess 实例上挂载 safeStorage RPC 服务端桥
 */
export function attachSecretCipherHost(
  proc: UtilityProcessCipherHostTarget,
  cipher: SecretCipherAdapter,
): void {
  proc.on('message', (rawMsg: unknown) => {
    const candidate =
      rawMsg && typeof rawMsg === 'object' && 'type' in rawMsg
        ? rawMsg
        : (rawMsg as { data?: unknown } | null)?.data
    const req = candidate as Partial<SecretCipherRpcRequest> | null
    if (!req || req.type !== 'secret-cipher:req' || typeof req.requestId !== 'string') {
      return
    }
    const requestId = req.requestId
    void (async () => {
      try {
        const values = Array.isArray(req.values)
          ? req.values.map((item) => (typeof item === 'string' ? item : ''))
          : []
        let data: unknown
        if (req.action === 'is-available') {
          data = { available: await cipher.isAvailable() }
        } else if (req.action === 'encrypt-batch') {
          data = { values: await cipher.encryptBatch(values) }
        } else if (req.action === 'decrypt-batch') {
          data = await cipher.decryptBatch(values)
        } else {
          throw new Error(`未知的密钥桥操作: ${String(req.action)}`)
        }
        const res: SecretCipherRpcResponse = {
          type: 'secret-cipher:res',
          requestId,
          ok: true,
          data,
        }
        proc.postMessage(res)
      } catch (err) {
        const res: SecretCipherRpcResponse = {
          type: 'secret-cipher:res',
          requestId,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }
        proc.postMessage(res)
      }
    })()
  })
}

/**
 * 在 UtilityProcess 内通过 process.parentPort 调用主进程 safeStorage 的客户端适配器
 */
export function createParentPortSecretCipher(
  parentPort: ParentPortMessageTarget | undefined | null,
  timeoutMs = 5_000,
): SecretCipherAdapter {
  if (!parentPort) {
    return {
      isAvailable: () => false,
      encryptBatch: async (values) => [...values],
      decryptBatch: async (values) => {
        let hadPlaintext = false
        const out = values.map((val) => {
          if (!val) return ''
          if (!isEncryptedSecret(val)) {
            hadPlaintext = true
            return val
          }
          return null
        })
        return { values: out, hadPlaintext }
      },
    }
  }

  const pending = new Map<
    string,
    {
      resolve: (data: unknown) => void
      reject: (err: Error) => void
      timer: ReturnType<typeof setTimeout>
    }
  >()

  parentPort.on('message', (event) => {
    const res = event?.data as Partial<SecretCipherRpcResponse> | null
    if (!res || res.type !== 'secret-cipher:res' || typeof res.requestId !== 'string') {
      return
    }
    const entry = pending.get(res.requestId)
    if (!entry) return
    pending.delete(res.requestId)
    clearTimeout(entry.timer)
    if (res.ok) {
      entry.resolve(res.data)
    } else {
      entry.reject(new Error(res.error || '密钥桥调用失败'))
    }
  })

  const invoke = <T>(
    action: SecretCipherRpcRequest['action'],
    values?: string[],
  ): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const requestId = `sc_${crypto.randomUUID()}`
      const timer = setTimeout(() => {
        pending.delete(requestId)
        reject(new Error(`主进程 safeStorage 响应超时 (${action})`))
      }, timeoutMs)
      pending.set(requestId, {
        resolve: (data) => resolve(data as T),
        reject,
        timer,
      })
      const req: SecretCipherRpcRequest = {
        type: 'secret-cipher:req',
        requestId,
        action,
        ...(values ? { values } : {}),
      }
      parentPort.postMessage(req)
    })

  return {
    async isAvailable(): Promise<boolean> {
      const res = await invoke<{ available: boolean }>('is-available')
      return Boolean(res?.available)
    },
    async encryptBatch(values: string[]): Promise<string[]> {
      if (values.length === 0) return []
      const res = await invoke<{ values: string[] }>('encrypt-batch', values)
      return res.values
    },
    async decryptBatch(values: string[]): Promise<SecretDecryptBatchResult> {
      if (values.length === 0) return { values: [], hadPlaintext: false }
      return invoke<SecretDecryptBatchResult>('decrypt-batch', values)
    },
  }
}
