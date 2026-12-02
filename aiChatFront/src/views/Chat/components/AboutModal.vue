<template>
  <a-modal
    :open="open"
    :footer="null"
    :closable="true"
    :centered="true"
    :width="420"
    class="about-modal"
    @cancel="handleClose"
  >
    <div class="about-content">
      <div class="app-brand-mark">
        <BrandLogoMark size="md" :show-wordmark="false" />
      </div>

      <h1 class="app-name">ERJ Chat</h1>

      <span class="app-version">v1.4.1</span>

      <p class="app-description">
        ERJ Chat 是基于多模型智能路由、数字记忆与工作流编排的新一代 AI 工作台，为您提供免费开放的一站式智能协作体验。
      </p>

      <div class="action-buttons">
        <a-button type="primary" class="check-update-btn" @click="handleCheckUpdate">
          <template #icon><SyncOutlined /></template>
          检查更新
        </a-button>
        <a-button class="download-mobile-btn" @click="handleDownloadMobile">
          <template #icon><MobileOutlined /></template>
          下载手机客户端 (Android)
        </a-button>
        <a-button class="visit-repo-btn" @click="handleVisitRepo">
          <template #icon><LinkOutlined /></template>
          访问项目地址
        </a-button>
      </div>

      <!-- 版权信息 -->
      <p class="copyright">&copy; 2026 ERJ Chat. All rights reserved.</p>

      <!-- ICP 备案号合规悬挂 -->
      <SiteIcpFooter />
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue'
import {
  SyncOutlined,
  LinkOutlined,
  MobileOutlined
} from '@ant-design/icons-vue'
import BrandLogoMark from '@/components/BrandLogoMark.vue'
import SiteIcpFooter from '@/components/SiteIcpFooter.vue'
import { resolveApiAssetUrl } from '@/utils/common'

defineOptions({
  name: 'AboutModal'
})

// Props
defineProps<{
  open: boolean
}>()

// Emits
const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

// 关闭弹窗
const handleClose = () => {
  emit('update:open', false)
}

// 检查更新
const handleCheckUpdate = () => {
  // 只显示一个提示-新消息会替换旧消息
  message.success({
    content: '当前已是最新版本',
    key: 'checkUpdate'
  })
}

// 下载手机客户端
const handleDownloadMobile = () => {
  window.open(resolveApiAssetUrl('/downloads/aichat-latest.apk'), '_blank')
}

// 访问项目地址
const handleVisitRepo = () => {
  window.open(import.meta.env.VITE_PROJECT_GIT_URL, '_blank')
}
</script>

<style scoped lang="scss">
.about-modal {
  :deep(.ant-modal-content) {
    border-radius: 12px;
    padding: 0;
    overflow: hidden;
  }

  :deep(.ant-modal-body) {
    padding: 0;
  }

  :deep(.ant-modal-close) {
    top: 16px;
    right: 16px;
    width: 32px;
    height: 32px;

    .ant-modal-close-x {
      width: 32px;
      height: 32px;
      line-height: 32px;
      font-size: 16px;
    }
  }
}

.about-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 40px 28px 28px;
  text-align: center;
  background: var(--erj-surface);
}

.app-brand-mark {
  width: 68px;
  height: 68px;
  border-radius: var(--erj-radius-lg);
  border: 1px solid var(--erj-border);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 18px;
  background: var(--erj-surface-subtle);
}

.app-name {
  font-family: var(--erj-font-display);
  font-size: 24px;
  font-weight: 700;
  color: var(--erj-ink-primary);
  margin: 0 0 8px 0;
  letter-spacing: -0.02em;
}

.app-version {
  display: inline-flex;
  align-items: center;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-accent);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  padding: 2px 10px;
  border-radius: var(--erj-radius-full);
  margin: 0 0 18px 0;
}

.app-description {
  font-size: 13.5px;
  color: var(--erj-ink-secondary);
  line-height: 1.6;
  margin: 0 0 24px 0;
  max-width: 320px;
}

.action-buttons {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  max-width: 248px;
  margin-bottom: 24px;

  .check-update-btn,
  .download-mobile-btn,
  .visit-repo-btn {
    height: 40px;
    border-radius: var(--erj-radius-sm);
    font-size: 13.5px;
    font-weight: 500;

    :deep(.anticon) {
      font-size: 14px;
    }
  }

  .download-mobile-btn,
  .visit-repo-btn {
    border: 1px solid var(--erj-border);
    color: var(--erj-ink-primary);
    background: var(--erj-surface);

    &:hover {
      border-color: var(--erj-accent);
      color: var(--erj-accent);
      background: var(--erj-accent-soft);
    }
  }
}

.copyright {
  font-size: 12px;
  color: var(--erj-ink-subtle);
  margin: 0;
}
</style>
