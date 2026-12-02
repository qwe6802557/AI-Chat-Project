import { getCurrentScope, onScopeDispose, ref, type Ref } from 'vue'
import type { UseLocalStorageOptions } from '@/types/hooks'
import logger from '@/utils/logger'

export type { UseLocalStorageOptions } from '@/types/hooks'

// 按存储键追踪防抖写入定时器，避免跨实例或清理后延迟回写覆盖最新状态
const pendingTimersByKey = new Map<string, number>()

const clearPendingSave = (storageKey: string): void => {
  const timer = pendingTimersByKey.get(storageKey)
  if (timer !== undefined) {
    clearTimeout(timer)
    pendingTimersByKey.delete(storageKey)
  }
}

/**
 * 通用 LocalStorage Hook
 *
 *
 * @param key - localStorage 的键名
 * @param defaultValue - 默认值
 * @returns
 */
export function useLocalStorage<T>(
  key: string,
  defaultValue: T,
  options: UseLocalStorageOptions<T> = {}
) {
  // 内部可写的 ref
  const data = ref<T>(defaultValue) as Ref<T>

  /**
   * 从 localStorage 加载数据
   */
  const load = (): void => {
    clearPendingSave(key)
    try {
      const saved = localStorage.getItem(key)
      if (saved) {
        const parsed = JSON.parse(saved) as unknown
        data.value = options.deserialize ? options.deserialize(parsed) : (parsed as T)
      } else {
        data.value = defaultValue
      }
    } catch (error) {
      logger.warn(`[useLocalStorage] 加载数据失败 (key: ${key}):`, error)
      data.value = defaultValue
    }
  }

  /**
   * 保存数据
   */
  const save = (): void => {
    clearPendingSave(key)
    try {
      const serialized = options.serialize ? options.serialize(data.value) : data.value
      localStorage.setItem(key, JSON.stringify(serialized))
    } catch (error) {
      logger.error(`[useLocalStorage] 保存数据失败 (key: ${key}):`, error)
    }
  }

  /**
   * 节流/防抖保存
   */
  const saveDebounced = (delayMs: number = 300): void => {
    clearPendingSave(key)
    const timer = window.setTimeout(() => {
      if (pendingTimersByKey.get(key) === timer) {
        pendingTimersByKey.delete(key)
      }
      save()
    }, delayMs)
    pendingTimersByKey.set(key, timer)
  }

  /**
   * 清除数据并重置为默认值
   */
  const clear = (): void => {
    clearPendingSave(key)
    try {
      localStorage.removeItem(key)
      data.value = defaultValue
    } catch (error) {
      logger.error(`[useLocalStorage] 清除数据失败 (key: ${key}):`, error)
    }
  }

  // 加载数据
  load()

  if (getCurrentScope()) {
    onScopeDispose(() => clearPendingSave(key))
  }

  // 返回可修改的 data
  return {
    data,
    load,
    save,
    saveDebounced,
    clear
  }
}
