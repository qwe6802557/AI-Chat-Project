<template>
  <div class="login-stage">
    <header class="login-titlebar">
      <div class="login-titlebar-actions">
        <ThemeModeSegment tooltip-placement="bottom" />
      </div>
      <WindowControls />
    </header>

    <main class="login-portal">
      <header class="portal-head">
        <ErjBrandLogo size="md" />
        <p class="portal-sub">工程智能体桌面工作台 · 与 ERJ Chat 共享账户</p>
      </header>

      <section class="login-card">
        <form class="form-body" @submit.prevent="handleSubmit">
          <label class="field-group">
            <span class="field-label">用户名 / 邮箱</span>
            <input
              v-model="username"
              type="text"
              class="ceramic-input"
              placeholder="请输入 ERJ 账号"
              autocomplete="username"
              required
            />
          </label>

          <label class="field-group">
            <span class="field-label">密码</span>
            <input
              v-model="password"
              type="password"
              class="ceramic-input"
              placeholder="请输入密码"
              autocomplete="current-password"
              required
            />
          </label>

          <label class="field-group">
            <span class="field-label">图形验证码</span>
            <div class="captcha-row">
              <input
                v-model="captchaCode"
                type="text"
                class="ceramic-input mono-num"
                placeholder="输入右侧字符"
                maxlength="6"
                required
              />
              <button
                type="button"
                class="captcha-box"
                title="点击刷新验证码"
                @click="loadCaptcha()"
              >
                <img
                  v-if="captchaImage"
                  :src="captchaImage"
                  alt="图形验证码"
                  class="captcha-img"
                />
                <span v-else-if="captchaSvg" class="captcha-svg" v-html="captchaSvg" />
                <RefreshCw v-else :size="15" :stroke-width="1.5" />
              </button>
            </div>
          </label>

          <div v-if="errorMsg" class="error-banner" role="alert">{{ errorMsg }}</div>

          <button type="submit" class="primary-cta" :disabled="submitting">
            <span>{{ submitting ? '正在验证身份...' : '登录工作台' }}</span>
            <ArrowRight :size="15" :stroke-width="1.5" />
          </button>
        </form>

        <footer class="card-foot">
          <button
            type="button"
            class="adv-toggle"
            :aria-expanded="advancedOpen"
            @click="advancedOpen = !advancedOpen"
          >
            <SlidersHorizontal :size="12.5" :stroke-width="1.5" />
            <span>连接节点 · {{ activeNodeBadge }}</span>
            <ChevronDown
              :size="12"
              :stroke-width="1.5"
              :class="['adv-caret', { rotated: advancedOpen }]"
            />
          </button>

          <div v-if="advancedOpen" class="adv-drawer">
            <div class="node-switcher" role="group" aria-label="后端服务节点">
              <button
                type="button"
                :class="['node-pill', { active: isCloudNode }]"
                @click="selectPresetNode(DEFAULT_CLOUD_API_BASE)"
              >
                线上云端
              </button>
              <button
                type="button"
                :class="['node-pill', { active: isLocalNode }]"
                @click="selectPresetNode(DEFAULT_LOCAL_API_BASE)"
              >
                本地 :3000
              </button>
            </div>

            <label class="field-group">
              <span class="field-label">自定义服务节点地址</span>
              <input
                v-model="apiNodeInput"
                type="text"
                class="ceramic-input mono-num is-compact"
                placeholder="https://aichat.yanggenbwebsite.site"
                @blur="applyCustomNode"
              />
            </label>

            <button
              v-if="!isDesktopRuntime"
              type="button"
              class="preview-sandbox-btn"
              @click="handleEnterPreview"
            >
              进入离线 UI 沙盒预览
            </button>
          </div>
        </footer>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ArrowRight, ChevronDown, RefreshCw, SlidersHorizontal } from 'lucide-vue-next'
import ErjBrandLogo from '@/components/ErjBrandLogo.vue'
import ThemeModeSegment from '@/components/ThemeModeSegment.vue'
import WindowControls from '@/components/WindowControls.vue'
import { useLoginView } from './LoginView'

const {
  DEFAULT_CLOUD_API_BASE,
  DEFAULT_LOCAL_API_BASE,
  apiNodeInput,
  username,
  password,
  captchaCode,
  captchaImage,
  captchaSvg,
  submitting,
  errorMsg,
  advancedOpen,
  isDesktopRuntime,
  isCloudNode,
  isLocalNode,
  activeNodeBadge,
  loadCaptcha,
  selectPresetNode,
  applyCustomNode,
  handleSubmit,
  handleEnterPreview,
} = useLoginView()
</script>

<style scoped lang="scss" src="./LoginView.scss"></style>
