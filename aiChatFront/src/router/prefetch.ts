/**
 * 工作台一级路由懒加载与智能预热管理
 * - 与 router/index.ts 共享同一套动态 import 工厂，确保 Vite 分包与预加载 100% 命中同一 chunk
 * - 支持悬停/聚焦即时预加载 + 首屏稳定后空闲错峰预热，消除首次切 Tab 下载阻塞
 */
export type WorkbenchRouteMode =
  | 'chat'
  | 'image'
  | 'video'
  | 'voice'
  | 'knowledge'
  | 'workflow'
  | 'models'

export const WORKBENCH_ROUTE_PATHS: Record<WorkbenchRouteMode, string> = {
  chat: '/chat',
  image: '/image',
  video: '/video',
  voice: '/voice',
  knowledge: '/knowledge',
  workflow: '/workflow',
  models: '/models',
}

export const WORKBENCH_VIEW_LOADERS: Record<WorkbenchRouteMode, () => Promise<unknown>> = {
  chat: () => import('../views/Chat/index.vue'),
  image: () => import('../views/Image/index.vue'),
  video: () => import('../views/Video/index.vue'),
  voice: () => import('../views/Voice/index.vue'),
  knowledge: () => import('../views/KnowledgeBase/index.vue'),
  workflow: () => import('../views/Workflow/index.vue'),
  models: () => import('../views/Models/index.vue'),
}

const PREFETCH_PRIORITY_ORDER: readonly WorkbenchRouteMode[] = [
  'chat',
  'image',
  'video',
  'models',
  'voice',
  'knowledge',
  'workflow',
]

const prefetchedModes = new Set<WorkbenchRouteMode>()

/**
 * 预加载指定工作台路由对应的异步 chunk（幂等去重）
 */
export function prefetchWorkbenchRoute(mode: WorkbenchRouteMode): void {
  // 单元测试环境下避免无意义触发整页模块动态导入
  if (import.meta.env.MODE === 'test') {
    return
  }
  if (prefetchedModes.has(mode)) {
    return
  }
  const loader = WORKBENCH_VIEW_LOADERS[mode]
  if (!loader) return

  prefetchedModes.add(mode)
  void loader().catch(() => {
    // 网络波动加载失败时释放标记，允许下次悬停或点击重试
    prefetchedModes.delete(mode)
  })
}

/**
 * 在浏览器空闲时段按优先级错峰预热其余工作台路由，避免抢占首屏带宽
 * 返回取消函数，供组件卸载时清理定时器
 */
export function scheduleIdleWorkbenchPrefetch(currentMode?: WorkbenchRouteMode): () => void {
  if (import.meta.env.MODE === 'test' || typeof window === 'undefined') {
    return () => {}
  }

  // 弱网或用户开启省流量模式时跳过后台静默预热（仍保留悬停按需预加载）
  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string }
  }).connection
  if (connection?.saveData || connection?.effectiveType === '2g' || connection?.effectiveType === 'slow-2g') {
    return () => {}
  }

  const queue = PREFETCH_PRIORITY_ORDER.filter(
    (mode) => mode !== currentMode && !prefetchedModes.has(mode),
  )
  let cancelled = false
  let timerId: number | null = null
  let idleId: number | null = null

  const runNext = () => {
    if (cancelled || queue.length === 0) return
    const nextMode = queue.shift()
    if (nextMode) {
      prefetchWorkbenchRoute(nextMode)
    }
    if (queue.length > 0 && !cancelled) {
      timerId = window.setTimeout(scheduleStep, 250)
    }
  }

  const scheduleStep = () => {
    if (cancelled || queue.length === 0) return
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(runNext, { timeout: 1200 })
    } else {
      timerId = window.setTimeout(runNext, 120)
    }
  }

  // 首屏渲染稳定 600ms 后错峰预热其余 Tab chunk，确保刷新后首次点击即可命中内存模块缓存
  timerId = window.setTimeout(scheduleStep, 600)

  return () => {
    cancelled = true
    if (timerId !== null) {
      window.clearTimeout(timerId)
      timerId = null
    }
    const win = window as Window & { cancelIdleCallback?: (id: number) => void }
    if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleId)
      idleId = null
    }
  }
}
