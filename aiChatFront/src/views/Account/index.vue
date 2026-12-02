<template>
  <div class="account-page">
    <header class="account-page-header">
      <div class="header-inner">
        <div class="header-brand">
          <BrandLogoMark size="sm" />
          <span class="route-pill">/account</span>
        </div>

        <button class="back-button" type="button" @click="handleBack">
          <ArrowLeftOutlined />
          <span>返回工作台</span>
        </button>
      </div>
    </header>

    <main class="account-page-main">
      <div class="account-stage-container">
        <AccountModal inline layout-mode="page" />
        <SiteIcpFooter />
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeftOutlined } from '@ant-design/icons-vue'
import BrandLogoMark from '@/components/BrandLogoMark.vue'
import SiteIcpFooter from '@/components/SiteIcpFooter.vue'
import AccountModal from '../Chat/components/AccountModal.vue'

defineOptions({
  name: 'AccountPage',
})

const BACK_TARGET_STORAGE_KEY = 'accountPageBackTarget'

const router = useRouter()
const route = useRoute()

const resolveBackTarget = (): string => {
  const fromQuery = typeof route.query.from === 'string' ? route.query.from : ''
  if (fromQuery.startsWith('/')) {
    sessionStorage.setItem(BACK_TARGET_STORAGE_KEY, fromQuery)
    return fromQuery
  }

  const storedTarget = sessionStorage.getItem(BACK_TARGET_STORAGE_KEY) || ''
  if (storedTarget.startsWith('/')) {
    return storedTarget
  }

  return '/chat'
}

const backTarget = computed(() => {
  return resolveBackTarget()
})

const handleBack = async () => {
  await router.push(backTarget.value)
}

watch(
  () => route.query.from,
  () => {
    resolveBackTarget()
  },
  { immediate: true },
)
</script>

<style scoped lang="scss">
.account-page {
  width: 100%;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--erj-canvas);
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
  overflow-x: hidden;
}

.account-page-header {
  position: sticky;
  top: 0;
  z-index: 20;
  height: 56px;
  background: var(--erj-surface);
  border-bottom: 1px solid var(--erj-border);
  padding: 0 24px;
  display: flex;
  align-items: center;
}

.header-inner {
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.header-brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.route-pill {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  padding: 2px 8px;
  border-radius: var(--erj-radius-full);
}

.back-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border: 1px solid var(--erj-border-strong);
  border-radius: var(--erj-radius-md);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;

  &:hover {
    background: var(--erj-canvas);
    border-color: var(--erj-accent);
    color: var(--erj-accent);
  }

  :deep(.anticon) {
    font-size: 13px;
  }
}

.account-page-main {
  flex: 1;
  min-height: 0;
  padding: 24px 20px 32px;
  display: flex;
  justify-content: center;
  overflow-y: auto;
}

.account-stage-container {
  width: 100%;
  max-width: 960px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

@media (max-width: 640px) {
  .account-page-header {
    padding: 0 14px;
  }

  .route-pill {
    display: none;
  }

  .account-page-main {
    padding: 16px 12px 24px;
  }
}
</style>
