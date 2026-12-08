<template>
  <div class="main-layout">
    <!-- 顶部统一导航栏：全局永久常驻，彻底消除 Tab 切换频闪 -->
    <AppHeaderNav />

    <!-- 主工作区：KeepAlive 缓存核心视图，去除串联 out-in 淡出阻塞实现零顿挫瞬切 -->
    <main class="main-layout-body">
      <router-view v-slot="{ Component, route }">
        <keep-alive :include="cachedViews">
          <component :is="Component" :key="route.name || route.path" />
        </keep-alive>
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
