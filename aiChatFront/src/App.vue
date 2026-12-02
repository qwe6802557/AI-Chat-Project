<script setup lang="ts">
import { RouterView } from 'vue-router'
import zhCN from 'ant-design-vue/es/locale/zh_CN'
import type { ThemeConfig } from 'ant-design-vue/es/config-provider/context'

const antThemeConfig: ThemeConfig = {
  token: {
    colorPrimary: '#2563EB',
    colorInfo: '#2563EB',
    colorSuccess: '#10B981',
    colorWarning: '#F59E0B',
    colorError: '#EF4444',
    colorTextBase: '#0F172A',
    colorBgBase: '#FFFFFF',
    borderRadius: 8,
    fontFamily: "'Instrument Sans', 'PingFang SC', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, sans-serif",
  },
}
</script>

<template>
  <a-config-provider :locale="zhCN" :theme="antThemeConfig">
    <div class="main-app-container">
      <RouterView />
    </div>
  </a-config-provider>
</template>
