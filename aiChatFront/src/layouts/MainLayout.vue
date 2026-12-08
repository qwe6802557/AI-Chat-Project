<template>
  <div class="main-layout">
    <!-- 顶部统一导航栏：全局永久常驻，彻底消除 Tab 切换频闪 -->
    <AppHeaderNav />

    <!-- 主工作区：KeepAlive 缓存 + 幕后双帧就绪再揭幕（彻底消除首次冷挂载掉帧闪影） -->
    <main class="main-layout-body">
      <router-view v-slot="{ Component, route }">
        <transition
          :css="false"
          @leave="handleViewLeave"
          @leave-cancelled="handleViewLeaveCancelled"
        >
          <keep-alive :include="cachedViews">
            <component :is="Component" :key="route.name || route.path" />
          </keep-alive>
        </transition>
      </router-view>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import AppHeaderNav from '@/components/AppHeaderNav.vue'

defineOptions({
  name: 'MainLayout',
})

// 缓存的主工作台视图组件名（对齐各页面 defineOptions name）
const cachedViews = ref([
  'ChatPage',
  'ModelPlazaPage',
  'ImageWorkbenchPage',
  'VideoWorkbenchPage',
  'VoiceWorkbenchPage',
  'KnowledgeBaseWorkbench',
  'WorkflowStudioPage',
])

interface ActiveLeaveState {
  raf1?: number
  raf2?: number
  animation?: Animation
  done: () => void
}

const activeLeaves = new WeakMap<Element, ActiveLeaveState>()

/**
 * 清理离场元素附加的定位与过渡内联样式，确保 KeepAlive 再次激活时样式完全干净
 */
const resetLeaveInlineStyles = (el: HTMLElement) => {
  el.style.removeProperty('position')
  el.style.removeProperty('inset')
  el.style.removeProperty('width')
  el.style.removeProperty('height')
  el.style.removeProperty('z-index')
  el.style.removeProperty('pointer-events')
  el.style.removeProperty('will-change')
  el.style.removeProperty('opacity')
}

const cleanupLeaveState = (el: Element) => {
  const state = activeLeaves.get(el)
  if (!state) return
  if (state.raf1 !== undefined) cancelAnimationFrame(state.raf1)
  if (state.raf2 !== undefined) cancelAnimationFrame(state.raf2)
  state.animation?.cancel()
  activeLeaves.delete(el)
  if (el instanceof HTMLElement) {
    resetLeaveInlineStyles(el)
  }
}

/**
 * 幕后双帧就绪再揭幕：
 * 1) 同步把离场旧页锁定在原位盖住舞台（opacity: 1，pointer-events: none），遮挡新页首次挂载的主线程抖动；
 * 2) 待双 rAF 确认底层新页已完成首次挂载与首帧 Layout Paint 后，再以满帧 60fps 播放 150ms 平滑淡出。
 */
const handleViewLeave = (el: Element, done: () => void) => {
  cleanupLeaveState(el)

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (
    prefersReducedMotion ||
    !(el instanceof HTMLElement) ||
    typeof el.animate !== 'function' ||
    typeof requestAnimationFrame !== 'function'
  ) {
    done()
    return
  }

  el.style.position = 'absolute'
  el.style.inset = '0'
  el.style.width = '100%'
  el.style.height = '100%'
  el.style.zIndex = '2'
  el.style.pointerEvents = 'none'
  el.style.willChange = 'opacity'
  el.style.opacity = '1'

  const state: ActiveLeaveState = { done }
  activeLeaves.set(el, state)

  state.raf1 = requestAnimationFrame(() => {
    state.raf1 = undefined
    state.raf2 = requestAnimationFrame(() => {
      state.raf2 = undefined
      if (activeLeaves.get(el) !== state) return

      const anim = el.animate(
        [{ opacity: 1 }, { opacity: 0 }],
        {
          duration: 150,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          fill: 'forwards',
        },
      )
      state.animation = anim

      const finish = () => {
        if (activeLeaves.get(el) !== state) return
        activeLeaves.delete(el)
        anim.cancel()
        resetLeaveInlineStyles(el)
        done()
      }

      anim.onfinish = finish
      anim.oncancel = finish
    })
  })
}

const handleViewLeaveCancelled = (el: Element) => {
  cleanupLeaveState(el)
}
</script>

<style scoped lang="scss">
.main-layout {
  display: flex;
  flex-direction: column;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background-color: var(--erj-canvas);
}

.main-layout-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
}
</style>
