import { isProxy, toRaw } from 'vue'

const DB_NAME = 'erj_chat_local_db'
const DB_VERSION = 1
const STORE_NAME = 'kv_store'

let dbConnectionPromise: Promise<IDBDatabase> | null = null

/**
 * 检测当前运行环境是否具备原生 IndexedDB 能力
 */
export function isIndexedDbAvailable(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof globalThis.indexedDB !== 'undefined' &&
    globalThis.indexedDB !== null &&
    typeof globalThis.indexedDB.open === 'function'
  )
}

/**
 * 递归剥离 Vue 响应式 Proxy 包装，防止浏览器 IDBObjectStore.put 抛出 DataCloneError
 */
export function stripReactiveProxies<T>(input: T): T {
  const raw = isProxy(input) ? toRaw(input) : input
  if (raw === null || typeof raw !== 'object') {
    return raw
  }
  if (raw instanceof Date) {
    return new Date(raw.getTime()) as unknown as T
  }
  if (Array.isArray(raw)) {
    return raw.map((item: unknown) => stripReactiveProxies(item)) as unknown as T
  }
  const plain: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== 'function') {
      plain[k] = stripReactiveProxies(v)
    }
  }
  return plain as T
}

function openKvDatabase(): Promise<IDBDatabase> {
  if (dbConnectionPromise) {
    return dbConnectionPromise
  }

  dbConnectionPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME)
        }
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          dbConnectionPromise = null
        }
        resolve(db)
      }
      request.onerror = () => {
        dbConnectionPromise = null
        reject(request.error ?? new Error('打开 IndexedDB 失败'))
      }
    } catch (err) {
      dbConnectionPromise = null
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  })

  return dbConnectionPromise
}

export async function idbGet<T = unknown>(key: string): Promise<T | undefined> {
  const db = await openKvDatabase()
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const store = tx.objectStore(STORE_NAME)
    const req = store.get(key)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => reject(req.error ?? new Error(`读取 IndexedDB 键 ${key} 失败`))
  })
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openKvDatabase()
  const cloneSafeValue = stripReactiveProxies(value)
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    const store = tx.objectStore(STORE_NAME)
    const req = store.put(cloneSafeValue, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () =>
      reject(tx.error ?? req.error ?? new Error(`写入 IndexedDB 键 ${key} 失败`))
  })
}

export async function idbDelete(key: string): Promise<void> {
  const db = await openKvDatabase()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    const store = tx.objectStore(STORE_NAME)
    const req = store.delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () =>
      reject(tx.error ?? req.error ?? new Error(`删除 IndexedDB 键 ${key} 失败`))
  })
}

/**
 * 仅供单测重置缓存的数据库连接句柄
 */
export function resetIndexedDbConnectionForTest(): void {
  dbConnectionPromise = null
}
