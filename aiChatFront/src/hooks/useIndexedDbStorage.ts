import { getCurrentScope, onScopeDispose, ref, type Ref } from 'vue'
import type { UseLocalStorageOptions } from '@/types/hooks'
import {
  idbDelete,
  idbGet,
  idbSet,
  isIndexedDbAvailable,
  stripReactiveProxies,
} from '@/utils/indexedDbKv'
import logger from '@/utils/logger'

const pendingIdbTimersByKey = new Map<string, number>()

const clearPendingSave = (storageKey: string): void => {
  const timer = pendingIdbTimersByKey.get(storageKey)
  if (timer !== undefined) {
    clearTimeout(timer)
    pendingIdbTimersByKey.delete(storageKey)
  }
}

/**
 * 基于 IndexedDB 的大容量异步持久化 Hook（带旧 localStorage 自动无缝迁移与 JSDOM 兼容回退）
 * 适用于包含长 Markdown 正文、推理链、搜索引用与工具记录的会话缓存，消除 5MB 配额溢出与主线程阻塞
 */
export function useIndexedDbStorage<T>(
  key: string,
  defaultValue: T,
  options: UseLocalStorageOptions<T> = {},
) {
  const data = ref<T>(defaultValue) as Ref<T>
  let mutatedSinceInit = false

  const applyDeserialized = (raw: unknown): void => {
    data.value = options.deserialize ? options.deserialize(raw) : (raw as T)
  }

  const persistFallbackLocalStorage = (serialized: unknown): void => {
    try {
      localStorage.setItem(key, JSON.stringify(serialized))
    } catch (error) {
      logger.error(`[useIndexedDbStorage] 回退写入 localStorage 失败 (key: ${key}):`, error)
    }
  }

  /**
   * 初始化加载：优先同步吸收历史遗留 localStorage 数据并异步迁入 IndexedDB，否则异步读取 IndexedDB
   */
  const load = (): Promise<void> => {
    clearPendingSave(key)
    mutatedSinceInit = false

    let migratedFromLegacy = false
    try {
      const legacyRaw = localStorage.getItem(key)
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as unknown
        applyDeserialized(parsed)
        migratedFromLegacy = true

        if (isIndexedDbAvailable()) {
          const serialized = options.serialize ? options.serialize(data.value) : data.value
          return idbSet(key, serialized)
            .then(() => {
              localStorage.removeItem(key)
            })
            .catch((err) => {
              logger.warn(`[useIndexedDbStorage] 迁移旧 localStorage 至 IndexedDB 失败 (key: ${key}):`, err)
            })
        }
      } else {
        data.value = defaultValue
      }
    } catch (error) {
      logger.warn(`[useIndexedDbStorage] 解析遗留 localStorage 数据失败 (key: ${key}):`, error)
      data.value = defaultValue
    }

    if (migratedFromLegacy || !isIndexedDbAvailable()) {
      return Promise.resolve()
    }

    return idbGet<unknown>(key)
      .then((stored) => {
        if (stored !== undefined && !mutatedSinceInit) {
          applyDeserialized(stored)
        }
      })
      .catch((error) => {
        logger.warn(`[useIndexedDbStorage] 读取 IndexedDB 数据失败 (key: ${key}):`, error)
      })
  }

  /**
   * 异步持久化当前状态（无 IndexedDB 环境自动回退 localStorage）
   */
  const save = (): Promise<void> => {
    clearPendingSave(key)
    mutatedSinceInit = true

    let serialized: unknown
    try {
      const rawSerialized = options.serialize ? options.serialize(data.value) : data.value
      serialized = stripReactiveProxies(rawSerialized)
    } catch (error) {
      logger.error(`[useIndexedDbStorage] 序列化失败 (key: ${key}):`, error)
      return Promise.resolve()
    }

    if (!isIndexedDbAvailable()) {
      persistFallbackLocalStorage(serialized)
      return Promise.resolve()
    }

    return idbSet(key, serialized)
      .then(() => {
        if (localStorage.getItem(key) !== null) {
          localStorage.removeItem(key)
        }
      })
      .catch((error) => {
        logger.warn(`[useIndexedDbStorage] 写入 IndexedDB 失败，回退 localStorage (key: ${key}):`, error)
        persistFallbackLocalStorage(serialized)
      })
  }

  /**
   * 防抖异步写入
   */
  const saveDebounced = (delayMs: number = 300): void => {
    clearPendingSave(key)
    mutatedSinceInit = true
    const timer = window.setTimeout(() => {
      if (pendingIdbTimersByKey.get(key) === timer) {
        pendingIdbTimersByKey.delete(key)
      }
      void save()
    }, delayMs)
    pendingIdbTimersByKey.set(key, timer)
  }

  /**
   * 同步清空内存与 localStorage，并异步删除 IndexedDB 记录
   */
  const clear = (): Promise<void> => {
    clearPendingSave(key)
    mutatedSinceInit = true
    data.value = defaultValue
    try {
      localStorage.removeItem(key)
    } catch (error) {
      logger.warn(`[useIndexedDbStorage] 清理 localStorage 失败 (key: ${key}):`, error)
    }

    if (!isIndexedDbAvailable()) {
      return Promise.resolve()
    }

    return idbDelete(key).catch((error) => {
      logger.warn(`[useIndexedDbStorage] 清理 IndexedDB 失败 (key: ${key}):`, error)
    })
  }

  const ready = load()

  if (getCurrentScope()) {
    onScopeDispose(() => clearPendingSave(key))
  }

  return {
    data,
    ready,
    load,
    save,
    saveDebounced,
    clear,
  }
}
