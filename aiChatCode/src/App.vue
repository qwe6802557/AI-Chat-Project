<template>
  <a-config-provider :theme="antdThemeConfig">
    <div class="erj-code-app">
      <div v-if="booting" class="boot-skeleton">
        <div class="boot-titlebar">
          <WindowControls :show-divider="false" />
        </div>
        <div class="boot-card">
          <div class="boot-bar" />
          <div class="boot-bar short" />
        </div>
      </div>
      <WorkbenchView v-else-if="authStore.isAuthenticated || authStore.isUiPreviewMode" />
      <LoginView v-else />
      <AppearanceSettingsModal />
    </div>
  </a-config-provider>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { theme as antdTheme } from 'ant-design-vue'
import WindowControls from '@/components/WindowControls.vue'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import LoginView from '@/views/Login/LoginView.vue'
import AppearanceSettingsModal from '@/views/Workbench/components/Settings/AppearanceSettingsModal.vue'
import WorkbenchView from '@/views/Workbench/WorkbenchView.vue'

const authStore = useAuthStore()
const appearanceStore = useAppearanceStore()
const layoutStore = useWorkbenchLayoutStore()
const booting = ref(true)

const antdThemeConfig = computed(() => {
  const dark = appearanceStore.isDark
  return {
    algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: appearanceStore.activeAccent,
      borderRadius: 8,
      fontFamily: 'var(--erj-font-body)',
      colorBgBase: dark ? '#070709' : '#FFFFFF',
      colorBgContainer: dark ? '#111015' : '#FFFFFF',
      colorBgElevated: dark ? '#16151B' : '#FFFFFF',
      colorText: dark ? '#F4F4F6' : '#0B1220',
      colorBorder: dark ? 'rgba(255, 255, 255, 0.11)' : '#DCE3EC',
    },
  }
})

const handleGlobalAppShortcuts = (e: KeyboardEvent) => {
  const mod = e.ctrlKey || e.metaKey
  if (!mod) return
  if (e.key === ',') {
    e.preventDefault()
    appearanceStore.toggleSettings()
    return
  }
  if (e.key === '=' || e.key === '+') {
    e.preventDefault()
    void layoutStore.zoomIn()
    return
  }
  if (e.key === '-') {
    e.preventDefault()
    void layoutStore.zoomOut()
    return
  }
  if (e.key === '0') {
    e.preventDefault()
    void layoutStore.resetZoom()
  }
}

onMounted(async () => {
  appearanceStore.initAppearance()
  void layoutStore.syncZoomFactor()
  window.addEventListener('keydown', handleGlobalAppShortcuts)
  try {
    await Promise.all([
      authStore.initSession(),
      layoutStore.initByokCredentials(),
    ])
  } finally {
    booting.value = false
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalAppShortcuts)
})
</script>

<style scoped>
.erj-code-app {
  width: 100%;
  height: 100vh;
  height: 100dvh;
  max-height: 100dvh;
  overflow: hidden;
  background: var(--erj-canvas);
}

.boot-skeleton {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.boot-titlebar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  -webkit-app-region: drag;
}

.boot-card {
  width: 280px;
  padding: 20px;
  border-radius: var(--erj-radius-lg);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-default);
  box-shadow: var(--erj-shadow-card);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.boot-bar {
  height: 12px;
  border-radius: 6px;
  background: var(--erj-surface-subtle);
  animation: erj-pulse 1.4s ease-in-out infinite;
}

.boot-bar.short {
  width: 60%;
}

@keyframes erj-pulse {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 1;
  }
}
</style>
