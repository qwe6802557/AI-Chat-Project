<template>
  <div class="account-page-grid">
    <!-- 左侧：冰蓝顶幅骑跨头像陶瓷名片 -->
    <aside class="page-profile-card">
      <div class="profile-banner" aria-hidden="true" />
      <div class="profile-card-body">
        <div class="profile-identity-block">
          <div class="profile-avatar-ring">
            <AvatarUploader
              :size="80"
              :avatar="userAccount.avatar ?? undefined"
              :username="userAccount.username"
              @upload-success="emit('avatar-change', $event)"
            />
          </div>
          <h2 class="profile-username">{{ userAccount.username || '未知用户' }}</h2>
          <p class="profile-email">{{ userAccount.email || '未设置邮箱' }}</p>
          <span class="profile-tier-pill">
            <span class="tier-dot" aria-hidden="true" />
            <span>个人账号 · {{ getRoleDisplayName(userAccount.role || 'user') }}</span>
          </span>
        </div>

        <div class="profile-section">
          <h3 class="section-heading">账号信息</h3>
          <div class="info-row">
            <span class="info-label"><i class="row-dot" aria-hidden="true" />绑定邮箱</span>
            <span v-if="userAccount.email" class="info-email-group">
              <span class="info-value email-plain" :title="userAccount.email">{{ userAccount.email }}</span>
              <span class="bound-dot-only" title="已绑定" />
            </span>
            <span v-else class="status-pill">未设置</span>
          </div>

          <div class="info-row">
            <span class="info-label"><i class="row-dot" aria-hidden="true" />手机号</span>
            <div class="info-right-inline">
              <template v-if="isEditingPhone">
                <a-input
                  ref="phoneInputRef"
                  :value="editingPhone"
                  placeholder="请输入手机号"
                  size="small"
                  class="phone-input-compact"
                  :maxlength="11"
                  @update:value="emit('update:editingPhone', $event)"
                  @blur="emit('phone-blur')"
                  @keydown.enter="emit('phone-save')"
                  @keydown.escape="emit('phone-cancel')"
                />
                <button type="button" class="inline-outline-btn" @click="emit('phone-save')">保存</button>
              </template>
              <template v-else>
                <span class="info-value mono-num">{{ formatPhone(userAccount.phone) }}</span>
                <button type="button" class="inline-outline-btn" @click="emit('start-edit-phone')">
                  <Pencil :size="11" :stroke-width="1.6" aria-hidden="true" />
                  <span>修改</span>
                </button>
              </template>
            </div>
          </div>

          <div class="info-row">
            <span class="info-label"><i class="row-dot" aria-hidden="true" />用户 UID</span>
            <div class="info-right-inline">
              <span class="info-value mono-num uid-short" :title="userAccount.id">
                {{ userAccount.id ? `${userAccount.id.slice(0, 12)}…` : '未生成' }}
              </span>
              <button
                type="button"
                class="inline-outline-btn"
                :disabled="!userAccount.id"
                @click="emit('copy-uid')"
              >
                <Copy :size="11" :stroke-width="1.6" aria-hidden="true" />
                <span>复制</span>
              </button>
            </div>
          </div>
        </div>

        <div class="profile-section is-last">
          <h3 class="section-heading">使用与安全</h3>
          <div class="info-row">
            <span class="info-label"><i class="row-dot" aria-hidden="true" />会话总量</span>
            <span class="info-value mono-num">{{ conversationStatsSummary.totalSessions.toLocaleString() }} 次</span>
          </div>
          <div class="info-row">
            <span class="info-label"><i class="row-dot" aria-hidden="true" />累计 Token</span>
            <span class="info-value mono-num">{{ formatToken(conversationStatsSummary.totalTokens) }}</span>
          </div>
          <div class="info-row">
            <span class="info-label"><i class="row-dot" aria-hidden="true" />注册时间</span>
            <span class="info-value mono-num">{{ formatDate(userAccount.createdAt) }}</span>
          </div>
        </div>
      </div>
    </aside>

    <!-- 右侧：光学陶瓷丝绸光带资产卡 + 瑞士去网格线积分明细表 -->
    <div class="page-right-stack">
      <section class="page-credits-hero-card">
        <div class="asset-silk-backdrop" aria-hidden="true">
          <svg class="asset-silk-svg" viewBox="0 0 760 216" preserveAspectRatio="none" fill="none">
            <defs>
              <linearGradient id="erj-silk-main" x1="310" y1="216" x2="740" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#2563EB" />
                <stop offset="52%" stop-color="#0EA5E9" />
                <stop offset="100%" stop-color="#22D3EE" />
              </linearGradient>
              <linearGradient id="erj-silk-sheen" x1="420" y1="216" x2="760" y2="20" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28" />
                <stop offset="55%" stop-color="#E0F2FE" stop-opacity="0.16" />
                <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
              </linearGradient>
            </defs>
            <polygon points="492,0 760,0 760,216 408,216" fill="url(#erj-silk-main)" />
            <polygon points="536,0 648,0 564,216 452,216" fill="url(#erj-silk-sheen)" />
            <g stroke="rgba(255,255,255,0.45)" stroke-width="1">
              <line x1="498" y1="8" x2="506" y2="12" />
              <line x1="492" y1="24" x2="498" y2="27" />
              <line x1="486" y1="40" x2="494" y2="44" />
              <line x1="480" y1="56" x2="486" y2="59" />
              <line x1="474" y1="72" x2="482" y2="76" />
              <line x1="468" y1="88" x2="474" y2="91" />
              <line x1="462" y1="104" x2="470" y2="108" />
              <line x1="456" y1="120" x2="462" y2="123" />
              <line x1="450" y1="136" x2="458" y2="140" />
            </g>
          </svg>
        </div>

        <div class="hero-card-foreground">
          <div class="hero-top-row">
            <span class="free-open-pill">
              <span class="free-pill-dot" aria-hidden="true" />
              <span>免费开放 · 无订阅墙</span>
            </span>
            <button
              type="button"
              class="inline-outline-btn is-glass-action"
              :disabled="ledgerLoading"
              @click="emit('refresh')"
            >
              <RefreshCw :size="12" :stroke-width="1.6" :class="{ 'is-spinning': ledgerLoading }" aria-hidden="true" />
              <span>刷新数据</span>
            </button>
          </div>

          <div class="hero-asset-columns">
            <div class="hero-balance-col">
              <div class="hero-balance-row">
                <strong class="hero-balance-number tabular-sans">
                  {{ userAccount.credits.remaining.toLocaleString() }}
                </strong>
                <span class="hero-balance-unit">积分</span>
                <span class="hero-ratio-pill tabular-sans">剩余 {{ remainingCreditPercent }}%</span>
              </div>

              <div class="hero-progress-track" role="progressbar" :aria-valuenow="remainingCreditPercent" aria-valuemin="0" aria-valuemax="100">
                <div class="hero-progress-fill" :style="{ width: `${remainingCreditPercent}%` }" />
              </div>

              <p class="hero-footnote">
                免费开放全栈 AI 平台 · 用于多模型对话、生图、视频与语音推理
                <template v-if="userAccount.credits.reserved">
                  · 预占 {{ userAccount.credits.reserved.toLocaleString() }} 积分
                </template>
              </p>
            </div>

            <div class="hero-trend-glass-card">
              <div class="trend-metrics-row">
                <div class="strip-cell">
                  <span class="strip-label">累计获取</span>
                  <strong class="strip-value tabular-sans">
                    {{ userAccount.credits.total.toLocaleString() }}
                  </strong>
                </div>
                <div class="strip-cell has-divider">
                  <span class="strip-label">累计消耗</span>
                  <strong class="strip-value tabular-sans">
                    {{ userAccount.credits.consumed.toLocaleString() }}
                  </strong>
                </div>
              </div>

              <div class="trend-spark-row">
                <span class="spark-caption">近 7 日走势</span>
                <MiniSparkline
                  :values="sevenDayTrendValues"
                  :width="172"
                  :height="36"
                  stroke-start="#2563EB"
                  stroke-end="#0EA5E9"
                  aria-label="近 7 日积分余额走势图"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="page-ledger-card">
        <div class="ledger-card-heading page-card-tab-head">
          <div class="page-card-tab-group" role="tablist">
            <button
              type="button"
              role="tab"
              :aria-selected="pageRightTab === 'ledger'"
              :class="['page-card-tab-btn', { active: pageRightTab === 'ledger' }]"
              @click="emit('update:pageRightTab', 'ledger')"
            >
              近期积分变动明细
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="pageRightTab === 'api-keys'"
              :class="['page-card-tab-btn', { active: pageRightTab === 'api-keys' }]"
              @click="emit('update:pageRightTab', 'api-keys')"
            >
              API 密钥与开放网关
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="pageRightTab === 'cloud-notes'"
              :class="['page-card-tab-btn', { active: pageRightTab === 'cloud-notes' }]"
              @click="emit('update:pageRightTab', 'cloud-notes')"
            >
              云笔记联动
            </button>
          </div>
        </div>
        <CreditLedgerPanel
          v-if="pageRightTab === 'ledger'"
          :items="recentCreditLedger"
          :loading="ledgerLoading"
          :total="ledgerTotal"
          :page="ledgerPage"
          :page-size="ledgerPageSize"
          variant="swiss"
          @page-change="emit('ledger-page-change', $event)"
        />
        <ApiKeyManagerPanel
          v-else-if="pageRightTab === 'api-keys'"
          :visible="pageRightTab === 'api-keys'"
          @keys-changed="emit('keys-changed')"
        />
        <CloudNotesBindingPanel
          v-else
          :visible="pageRightTab === 'cloud-notes'"
        />
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Copy, Pencil, RefreshCw } from 'lucide-vue-next'
import MiniSparkline from '@/components/common/MiniSparkline.vue'
import ApiKeyManagerPanel from '../../../ApiKeyManagerPanel'
import AvatarUploader from '../../../AvatarUploader.vue'
import CloudNotesBindingPanel from '../../../CloudNotesBindingPanel'
import CreditLedgerPanel from '../../../CreditLedgerPanel'
import { useAccountPageLayout, type AccountPageLayoutProps } from './AccountPageLayout'

defineOptions({
  name: 'AccountPageLayout',
})

const props = defineProps<AccountPageLayoutProps>()

const emit = defineEmits<{
  'update:pageRightTab': [tab: 'ledger' | 'api-keys' | 'cloud-notes']
  'update:editingPhone': [value: string]
  'avatar-change': [avatarUrl: string]
  'start-edit-phone': []
  'phone-save': []
  'phone-cancel': []
  'phone-blur': []
  'copy-uid': []
  refresh: []
  'ledger-page-change': [page: number]
  'keys-changed': []
}>()

const { phoneInputRef, formatDate, formatPhone, formatToken, getRoleDisplayName } =
  useAccountPageLayout(props)
</script>

<style lang="scss" scoped src="./AccountPageLayout.scss"></style>
