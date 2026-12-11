import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { useIndexedDbStorage } from '../useIndexedDbStorage'
import {
  resetIndexedDbConnectionForTest,
  stripReactiveProxies,
} from '@/utils/indexedDbKv'

function createFakeIndexedDb() {
  const backingMap = new Map<string, unknown>()

  const fakeDb = {
    objectStoreNames: {
      contains: () => true,
    },
    createObjectStore: () => ({}),
    close: () => {},
    onversionchange: null as (() => void) | null,
    transaction: (_storeName: string, _mode: string) => {
      const tx = {
        oncomplete: null as (() => void) | null,
        onerror: null as (() => void) | null,
        error: null,
        objectStore: () => ({
          get: (key: string) => {
            const req = {
              result: backingMap.get(key),
              error: null,
              onsuccess: null as (() => void) | null,
              onerror: null as (() => void) | null,
            }
            queueMicrotask(() => req.onsuccess?.())
            return req
          },
          put: (val: unknown, key: string) => {
            backingMap.set(key, structuredClone(val))
            const req = { error: null }
            queueMicrotask(() => tx.oncomplete?.())
            return req
          },
          delete: (key: string) => {
            backingMap.delete(key)
            const req = { error: null }
            queueMicrotask(() => tx.oncomplete?.())
            return req
          },
        }),
      }
      return tx
    },
  }

  const factory = {
    open: () => {
      const req = {
        result: fakeDb,
        error: null,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
      }
      queueMicrotask(() => {
        req.onupgradeneeded?.()
        req.onsuccess?.()
      })
      return req
    },
  }

  return { factory, backingMap }
}

describe('useIndexedDbStorage & stripReactiveProxies (P2)', () => {
  const originalIndexedDb = globalThis.indexedDB

  beforeEach(() => {
    localStorage.clear()
    resetIndexedDbConnectionForTest()
  })

  afterEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true,
    })
    resetIndexedDbConnectionForTest()
    localStorage.clear()
  })

  it('strips nested Vue reactive proxies so structuredClone succeeds without DataCloneError', () => {
    const proxyState = reactive({
      id: 'conv-1',
      nested: { tags: ['rag', 'trace'], count: 2 },
    })

    const stripped = stripReactiveProxies(proxyState)
    expect(() => structuredClone(stripped)).not.toThrow()
    expect(stripped).toEqual({
      id: 'conv-1',
      nested: { tags: ['rag', 'trace'], count: 2 },
    })
  })

  it('migrates legacy localStorage data into IndexedDB and frees localStorage quota', async () => {
    const { factory, backingMap } = createFakeIndexedDb()
    Object.defineProperty(globalThis, 'indexedDB', {
      value: factory,
      configurable: true,
      writable: true,
    })

    localStorage.setItem(
      'chatConversations',
      JSON.stringify([{ id: 'legacy-1', title: '旧本地会话' }]),
    )

    const store = useIndexedDbStorage<Array<{ id: string; title: string }>>(
      'chatConversations',
      [],
    )

    // 同步首帧即可读取遗留数据
    expect(store.data.value).toEqual([{ id: 'legacy-1', title: '旧本地会话' }])

    // 等待异步迁移完成：IndexedDB 写入成功且 localStorage 重载荷已被清除
    await store.ready
    expect(backingMap.get('chatConversations')).toEqual([
      { id: 'legacy-1', title: '旧本地会话' },
    ])
    expect(localStorage.getItem('chatConversations')).toBeNull()

    // 更新并保存响应式对象至 IndexedDB
    store.data.value = reactive([
      { id: 'idb-2', title: '大容量异步会话' },
    ]) as Array<{ id: string; title: string }>
    await store.save()
    expect(backingMap.get('chatConversations')).toEqual([
      { id: 'idb-2', title: '大容量异步会话' },
    ])

    // 清空同步复位内存、localStorage 与 IndexedDB
    await store.clear()
    expect(store.data.value).toEqual([])
    expect(backingMap.has('chatConversations')).toBe(false)
  })
})
