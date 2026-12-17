<template>
  <component
    :is="inline ? 'div' : 'a-modal'"
    v-bind="containerProps"
    :class="[
      'account-modal-host',
      {
        'account-inline-surface': inline && !isPageLayout,
        'account-page-surface': inline && isPageLayout,
      },
    ]"
    @update:open="handleModalOpenChange"
    @cancel="handleClose"
  >
    <!-- 独立页面模式 (/account)：1:1 复刻 #12 非对称陶瓷双栏架构 -->
    <div v-if="isPageLayout" class="account-page-grid">
      <!-- 左侧：冰蓝顶幅骑跨头像陶瓷名片 -->
      <aside class="page-profile-card">
        <div class="profile-banner" aria-hidden="true" />
        <div class="profile-card-body">
          <div class="profile-identity-block">
            <div class="profile-avatar-ring">
              <AvatarUploader
                :size="80"
                :avatar="userAccount.avatar"
                :username="userAccount.username"
                @upload-success="handleAvatarChange"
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
                    v-model:value="editingPhone"
                    placeholder="请输入手机号"
                    size="small"
                    class="phone-input-compact"
                    :maxlength="11"
                    @blur="handlePhoneBlur"
                    @keydown.enter="handlePhoneSave"
                    @keydown.escape="handlePhoneCancel"
                  />
                  <button type="button" class="inline-outline-btn" @click="handlePhoneSave">保存</button>
                </template>
                <template v-else>
                  <span class="info-value mono-num">{{ formatPhone(userAccount.phone) }}</span>
                  <button type="button" class="inline-outline-btn" @click="startEditPhone">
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
                  @click="handleCopyUserId"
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
                @click="handleRefreshAccount"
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
                @click="pageRightTab = 'ledger'"
              >
                近期积分变动明细
              </button>
              <button
                type="button"
                role="tab"
                :aria-selected="pageRightTab === 'api-keys'"
                :class="['page-card-tab-btn', { active: pageRightTab === 'api-keys' }]"
                @click="pageRightTab = 'api-keys'"
              >
                API 密钥与开放网关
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
            @page-change="handleLedgerPageChange"
          />
          <ApiKeyManagerPanel
            v-else
            :visible="isPageLayout && pageRightTab === 'api-keys'"
            @keys-changed="fetchAccountDetails(ledgerPage)"
          />
        </section>
      </div>
    </div>

    <!-- 弹窗模式：保留原有 3 分段结构与全部交互 -->
    <div v-else class="account-workbench">
      <!-- 顶部紧凑身份与额度摘要条 -->
      <section class="account-summary-strip">
        <div class="summary-identity">
          <AvatarUploader
            :size="56"
            :avatar="userAccount.avatar"
            @upload-success="handleAvatarChange"
          />

          <div class="identity-details">
            <div class="identity-title-row">
              <h3 class="summary-username">{{ userAccount.username }}</h3>
              <a-tag :color="userRoleClass === 'admin' ? 'blue' : 'default'" class="role-tag">
                {{ getRoleDisplayName(userAccount.role || 'user') }}
              </a-tag>
            </div>

            <div class="identity-meta-row">
              <span>{{ userAccount.email || '未设置邮箱' }}</span>
              <span class="meta-dot">·</span>
              <span>加入于 {{ formatDate(userAccount.createdAt) }}</span>
            </div>
          </div>
        </div>

        <div class="summary-credits">
          <div class="credits-header-row">
            <span class="credits-title">可用积分</span>
            <span class="credits-percent-badge">已用 {{ creditsPercent }}%</span>
          </div>
          <div class="credits-figure-row">
            <strong class="credits-remaining">{{ userAccount.credits.remaining.toLocaleString() }}</strong>
            <span class="credits-subtext">
              总额 {{ userAccount.credits.total.toLocaleString() }} · 已消耗
              {{ userAccount.credits.consumed.toLocaleString() }}
              <template v-if="userAccount.credits.reserved">
                · 预占 {{ userAccount.credits.reserved.toLocaleString() }}
              </template>
            </span>
          </div>
          <a-progress
            :percent="creditsPercent"
            :show-info="false"
            stroke-color="#2563EB"
            trail-color="#E2E8F0"
            :stroke-width="6"
          />
        </div>
      </section>

      <!-- 中部 Segmented 分段导航 + 刷新工具条 -->
      <div class="account-tab-bar">
        <a-segmented
          v-model:value="activeTab"
          :options="tabOptions"
          size="middle"
        />

        <div class="tab-bar-actions">
          <span class="session-quick-meta">
            会话 {{ conversationStatsSummary.totalSessions.toLocaleString() }} ·
            Token {{ formatToken(conversationStatsSummary.totalTokens) }}
          </span>
          <a-button
            size="small"
            class="refresh-account-btn"
            :loading="ledgerLoading"
            @click="handleRefreshAccount"
          >
            <template #icon><RefreshCw :size="13" :stroke-width="1.6" /></template>
            刷新
          </a-button>
        </div>
      </div>

      <!-- 主工作区内容面板 -->
      <div class="account-tab-stage">
        <!-- Tab 1: 用量与概览 -->
        <section v-show="activeTab === 'overview'" class="overview-grid">
          <ChatStatsPanel
            :summary="conversationStatsSummary"
            :model-breakdown="modelUsageBreakdown"
          />

          <article class="surface-card recent-ledger-card">
            <div class="card-header">
              <div class="card-title-group">
                <Wallet class="card-icon" :size="18" :stroke-width="1.5" />
                <div>
                  <h4>最近积分流水</h4>
                  <p>展示最近 4 条积分变动动态</p>
                </div>
              </div>
              <a-button
                type="link"
                size="small"
                class="view-all-ledger-btn"
                @click="activeTab = 'ledger'"
              >
                查看全部 ({{ ledgerTotal }})
                <ChevronRight :size="14" :stroke-width="1.6" />
              </a-button>
            </div>

            <div v-if="ledgerLoading && recentCreditLedger.length === 0" class="card-state">
              正在加载最近积分流水...
            </div>
            <div v-else-if="recentCreditLedger.length === 0" class="card-state">
              暂无积分流水
            </div>
            <div v-else class="preview-ledger-list">
              <div
                v-for="item in previewLedgerItems"
                :key="item.id"
                class="preview-ledger-row"
              >
                <div class="preview-row-copy">
                  <strong class="preview-row-title">{{ item.title }}</strong>
                  <span class="preview-row-meta">
                    <template v-if="item.description">{{ item.description }} · </template>
                    {{ formatLedgerTime(item.createdAt) }}
                  </span>
                </div>
                <div class="preview-row-metrics">
                  <strong :class="['mono-num', 'preview-amount', getLedgerAmountClass(item.amount)]">
                    {{ formatLedgerAmount(item.amount) }}
                  </strong>
                  <span class="mono-num preview-balance">
                    余额 {{ item.balanceAfter.toLocaleString() }}
                  </span>
                </div>
              </div>
            </div>
          </article>
        </section>

        <!-- Tab 2: 积分流水（分页与筛选表格） -->
        <section v-show="activeTab === 'ledger'" class="surface-card ledger-tab-card">
          <CreditLedgerPanel
            :items="recentCreditLedger"
            :loading="ledgerLoading"
            :total="ledgerTotal"
            :page="ledgerPage"
            :page-size="ledgerPageSize"
            @page-change="handleLedgerPageChange"
          />
        </section>

        <!-- Tab 3: 账号资料与安全 -->
        <section v-show="activeTab === 'profile'" class="surface-card profile-tab-card">
          <div class="card-header">
            <div class="card-title-group">
              <IdCard class="card-icon" :size="18" :stroke-width="1.5" />
              <div>
                <h4>基础资料</h4>
                <p>维护联系方式并核对账号识别标识</p>
              </div>
            </div>
          </div>

          <div class="profile-grid">
            <div class="profile-field">
              <div class="field-copy">
                <span class="field-label">用户名</span>
                <strong class="field-value">{{ userAccount.username || '未知用户' }}</strong>
              </div>
              <User class="field-icon" :size="16" :stroke-width="1.5" />
            </div>

            <div class="profile-field editable">
              <div class="field-copy">
                <span class="field-label">手机号</span>
                <template v-if="isEditingPhone">
                  <a-input
                    ref="phoneInputRef"
                    v-model:value="editingPhone"
                    placeholder="请输入手机号"
                    class="phone-input"
                    :maxlength="11"
                    @blur="handlePhoneBlur"
                    @keydown.enter="handlePhoneSave"
                    @keydown.escape="handlePhoneCancel"
                  />
                </template>
                <strong v-else class="field-value">{{ formatPhone(userAccount.phone) }}</strong>
              </div>

              <a-button
                v-if="isEditingPhone"
                type="link"
                size="small"
                @click="handlePhoneSave"
              >
                保存
              </a-button>
              <a-button
                v-else
                type="link"
                size="small"
                @click="startEditPhone"
              >
                <template #icon><Pencil :size="13" :stroke-width="1.5" /></template>
                修改
              </a-button>
            </div>

            <div class="profile-field">
              <div class="field-copy">
                <span class="field-label">绑定邮箱</span>
                <strong class="field-value">{{ userAccount.email || '未设置' }}</strong>
              </div>
              <Mail class="field-icon" :size="16" :stroke-width="1.5" />
            </div>

            <div class="profile-field">
              <div class="field-copy">
                <span class="field-label">账户角色</span>
                <strong class="field-value">{{ getRoleDisplayName(userAccount.role || 'user') }}</strong>
              </div>
              <a-tag :color="userRoleClass === 'admin' ? 'blue' : 'default'" class="role-tag">
                {{ userAccount.role === 'admin' ? 'Admin' : 'User' }}
              </a-tag>
            </div>

            <div class="profile-field">
              <div class="field-copy">
                <span class="field-label">注册时间</span>
                <strong class="field-value mono-num">{{ formatDate(userAccount.createdAt) }}</strong>
              </div>
              <Calendar class="field-icon" :size="16" :stroke-width="1.5" />
            </div>

            <div class="profile-field">
              <div class="field-copy">
                <span class="field-label">用户标识 (UID)</span>
                <strong class="field-value mono-num uid-full">{{ userAccount.id || '未生成' }}</strong>
              </div>
              <a-button
                type="link"
                size="small"
                :disabled="!userAccount.id"
                @click="handleCopyUserId"
              >
                <template #icon><Copy :size="13" :stroke-width="1.5" /></template>
                复制
              </a-button>
            </div>
          </div>
        </section>

        <!-- Tab 4: 多租户个人 API 密钥管理 -->
        <section v-show="activeTab === 'api-keys'" class="surface-card api-keys-tab-card">
          <ApiKeyManagerPanel
            :visible="isVisible && !isPageLayout && activeTab === 'api-keys'"
            @keys-changed="fetchAccountDetails(ledgerPage)"
          />
        </section>
      </div>
    </div>
  </component>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  Calendar,
  ChevronRight,
  Copy,
  IdCard,
  Mail,
  Pencil,
  RefreshCw,
  User,
  Wallet,
} from 'lucide-vue-next'
import MiniSparkline from '@/components/common/MiniSparkline.vue'
import AvatarUploader from './AvatarUploader.vue'
import ChatStatsPanel from './ChatStatsPanel.vue'
import CreditLedgerPanel from './CreditLedgerPanel.vue'
import ApiKeyManagerPanel from './ApiKeyManagerPanel.vue'
import { buildSevenDayCreditTrend, computeRemainingCreditPercent } from '../utils/creditTrend'
import { getCurrentUserAccount } from '@/api/user'
import { useConversationStore } from '@/stores'
import { useAuthStore } from '@/stores/auth'
import type { RecentCreditLedgerItem } from '@/types/user'
import { ROLE_DISPLAY_MAP } from '@/types/user'
import { formatDate, formatPhone } from '@/utils/common'
import logger from '@/utils/logger'
import {
  buildConversationStatsSummary,
  buildModelUsageBreakdown,
} from '../utils/conversationInsights'

defineOptions({
  name: 'AccountModal',
})

type AccountTabKey = 'overview' | 'ledger' | 'api-keys' | 'profile'

const props = defineProps<{
  open?: boolean
  inline?: boolean
  layoutMode?: 'modal' | 'page'
  initialTab?: AccountTabKey
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const activeTab = ref<AccountTabKey>(props.initialTab ?? 'overview')
const pageRightTab = ref<'ledger' | 'api-keys'>(
  props.initialTab === 'api-keys' ? 'api-keys' : 'ledger',
)
const tabOptions = [
  { label: '用量与概览', value: 'overview' },
  { label: '积分流水', value: 'ledger' },
  { label: 'API 密钥', value: 'api-keys' },
  { label: '账号资料与安全', value: 'profile' },
]

const authStore = useAuthStore()
const conversationStore = useConversationStore()
const ledgerLoading = ref(false)
const recentCreditLedger = ref<RecentCreditLedgerItem[]>([])
const ledgerPage = ref(1)
const ledgerPageSize = 10
const ledgerTotal = ref(0)

const isVisible = computed(() => props.inline || !!props.open)
const isPageLayout = computed(() => props.inline && props.layoutMode === 'page')

const containerProps = computed(() => {
  if (props.inline) {
    return {}
  }

  return {
    open: props.open,
    title: '个人账户中心',
    footer: null,
    closable: true,
    centered: true,
    destroyOnClose: true,
    wrapClassName: 'erj-ceramic-modal',
    width: '920px',
  }
})

const userAccount = computed(() => authStore.getUserAccount())

const conversationStatsSummary = computed(() =>
  buildConversationStatsSummary(
    conversationStore.conversations,
    conversationStore.conversations,
  ),
)

const modelUsageBreakdown = computed(() =>
  buildModelUsageBreakdown(conversationStore.conversations, 4),
)

const previewLedgerItems = computed(() => recentCreditLedger.value.slice(0, 4))

const creditsPercent = computed(() => {
  const { total, consumed } = userAccount.value.credits
  if (total <= 0) {
    return 0
  }
  return Math.min(100, Math.round((consumed / total) * 100))
})

const remainingCreditPercent = computed(() =>
  computeRemainingCreditPercent(userAccount.value.credits),
)

const sevenDayTrendValues = computed(() =>
  buildSevenDayCreditTrend(recentCreditLedger.value, userAccount.value.credits.remaining),
)

const formatToken = (value: number) => {
  if (value >= 10000) {
    return `${(value / 1000).toFixed(1)}k`
  }
  return value.toLocaleString()
}

const userRoleClass = computed(() => userAccount.value.role || 'user')

const isEditingPhone = ref(false)
const editingPhone = ref('')
const phoneInputRef = ref<HTMLInputElement | null>(null)

const startEditPhone = () => {
  editingPhone.value = userAccount.value.phone?.replace(/\*+/g, '') || ''
  isEditingPhone.value = true
  nextTick(() => {
    phoneInputRef.value?.focus()
  })
}

const handlePhoneSave = () => {
  const phone = editingPhone.value.trim()

  if (phone && !/^1[3-9]\d{9}$/.test(phone)) {
    message.warning('请输入正确的手机号')
    return
  }

  authStore.updatePhone(phone)
  isEditingPhone.value = false
  message.success('手机号更新成功')
}

const handlePhoneCancel = () => {
  isEditingPhone.value = false
  editingPhone.value = ''
}

const handlePhoneBlur = () => {
  setTimeout(() => {
    if (isEditingPhone.value) {
      handlePhoneCancel()
    }
  }, 150)
}

const handleAvatarChange = (avatarUrl: string) => {
  authStore.setUserAvatar(avatarUrl)
}

const handleCopyUserId = async () => {
  const userId = userAccount.value.id
  if (!userId) return
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(userId)
      message.success('已复制用户标识')
      return
    }
  } catch {
    // 剪贴板不可用时走降级提示
  }
  message.info(`用户标识：${userId}`)
}

const fetchAccountDetails = async (page: number = 1) => {
  if (!authStore.isAuthenticated) {
    recentCreditLedger.value = []
    ledgerTotal.value = 0
    return
  }

  ledgerLoading.value = true
  try {
    const response = await getCurrentUserAccount({
      ledgerPage: page,
      ledgerPageSize,
    })
    if (response.data.user?.credits) {
      authStore.setUserCredits(response.data.user.credits)
    }

    const ledgerPageData = response.data.recentLedger
    const items = ledgerPageData?.items || []
    recentCreditLedger.value = items
    ledgerPage.value = ledgerPageData?.page || page
    ledgerTotal.value = ledgerPageData?.total ?? items.length
  } catch (error) {
    logger.error('加载账户详情失败:', error)
    message.warning('加载积分流水失败，请稍后重试')
  } finally {
    ledgerLoading.value = false
  }
}

const handleRefreshAccount = () => {
  void fetchAccountDetails(ledgerPage.value || 1)
}

const handleLedgerPageChange = (nextPage: number) => {
  void fetchAccountDetails(nextPage)
}

const formatLedgerTime = (value: string): string => {
  if (!value) {
    return '未知时间'
  }
  try {
    return new Date(value).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return value
  }
}

const formatLedgerAmount = (amount: number): string => {
  if (amount > 0) return `+${amount.toLocaleString()}`
  if (amount < 0) return amount.toLocaleString()
  return '0'
}

const getLedgerAmountClass = (amount: number): string => {
  if (amount > 0) return 'positive'
  if (amount < 0) return 'negative'
  return 'neutral'
}

const getRoleDisplayName = (role: string): string => {
  return ROLE_DISPLAY_MAP[role] || '普通用户'
}

const handleClose = () => {
  if (props.inline) {
    return
  }
  isEditingPhone.value = false
  editingPhone.value = ''
  emit('update:open', false)
}

const handleModalOpenChange = (nextOpen: boolean) => {
  if (!props.inline) {
    emit('update:open', nextOpen)
  }
}

watch(
  () => props.initialTab,
  (nextTab) => {
    if (!nextTab) return
    activeTab.value = nextTab
    pageRightTab.value = nextTab === 'api-keys' ? 'api-keys' : 'ledger'
  },
)

watch(
  isVisible,
  (newValue) => {
    if (newValue) {
      const preferredTab = props.initialTab ?? 'overview'
      activeTab.value = preferredTab
      pageRightTab.value = preferredTab === 'api-keys' ? 'api-keys' : 'ledger'
      ledgerPage.value = 1
      ledgerTotal.value = 0
      recentCreditLedger.value = []
      void fetchAccountDetails(1)
      return
    }

    isEditingPhone.value = false
    editingPhone.value = ''
    ledgerLoading.value = false
    ledgerPage.value = 1
    ledgerTotal.value = 0
    recentCreditLedger.value = []
  },
  { immediate: true },
)
</script>

<style scoped lang="scss">
.account-page-surface {
  width: 100%;
  min-width: 0;
}

.account-page-grid {
  display: grid;
  grid-template-columns: 310px minmax(0, 1fr);
  gap: 20px;
  align-items: stretch;
  font-family: var(--erj-font-body);
}

.tabular-sans {
  font-family: var(--erj-font-display);
  font-variant-numeric: tabular-nums;
}

.page-profile-card {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 16px;
  overflow: hidden;
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  display: flex;
  flex-direction: column;
}

.profile-banner {
  height: 76px;
  background: linear-gradient(135deg, #e8eef5 0%, #eef3f9 60%, #e4ecf6 100%);
  border-bottom: 1px solid rgba(203, 213, 225, 0.55);
}

.profile-card-body {
  padding: 0 22px 22px;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.profile-identity-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding-bottom: 22px;
  border-bottom: 1px solid #f1f5f9;
}

.profile-avatar-ring {
  margin-top: -42px;
  padding: 4px;
  border-radius: 50%;
  background: var(--erj-surface);
  box-shadow: 0 6px 18px -4px rgba(15, 23, 42, 0.12);
}

.profile-username {
  margin: 12px 0 0;
  font-family: var(--erj-font-display);
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.profile-email {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--erj-ink-muted);
}

.profile-tier-pill {
  margin-top: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint-soft);
  border: 1px solid #a7f3d0;
  color: var(--erj-mint-ink);
  font-size: 12px;
  font-weight: 600;
}

.tier-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--erj-mint-bright);
  flex-shrink: 0;
}

.profile-section {
  padding: 18px 0;
  border-bottom: 1px solid #f1f5f9;
  display: flex;
  flex-direction: column;
  gap: 12px;

  &.is-last {
    padding-bottom: 0;
    border-bottom: none;
  }

  .section-heading {
    margin: 0;
    font-family: var(--erj-font-display);
    font-size: 13.5px;
    font-weight: 700;
    color: var(--erj-ink-primary);
  }
}

.info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;

  .info-label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--erj-ink-muted);
    flex-shrink: 0;
  }

  .row-dot {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--erj-ink-subtle);
    flex-shrink: 0;
  }

  .info-value {
    color: var(--erj-ink-primary);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }

  .info-right-inline {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .uid-short {
    font-size: 12px;
    color: var(--erj-ink-secondary);
  }

  .info-email-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .email-plain {
    font-size: 12.5px;
    max-width: 158px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bound-dot-only {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--erj-mint-bright);
    flex-shrink: 0;
  }
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 10px;
  border-radius: var(--erj-radius-full);
  font-size: 11.5px;
  font-weight: 500;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  color: var(--erj-ink-muted);

  &.is-bound {
    background: var(--erj-mint-soft);
    border-color: #a7f3d0;
    color: var(--erj-mint-ink);

    .status-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--erj-mint-bright);
    }
  }
}

.inline-outline-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 11px;
  font-weight: 500;
  box-shadow: var(--erj-shadow-ceramic-btn);
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;

  &.is-glass-action {
    height: 28px;
    padding: 0 11px;
    font-size: 12px;
    background: rgba(255, 255, 255, 0.88);
    backdrop-filter: blur(12px);
    border-color: rgba(255, 255, 255, 0.96);
    color: var(--erj-ink-primary);
  }

  &:hover:not(:disabled) {
    border-color: var(--erj-accent-border);
    color: var(--erj-accent);
    background: var(--erj-surface);
    box-shadow: var(--erj-shadow-ceramic-btn-hover);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.is-spinning {
  animation: icon-spin 0.9s linear infinite;
}

@keyframes icon-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.phone-input-compact {
  width: 116px;
}

.page-right-stack {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.page-credits-hero-card {
  position: relative;
  overflow: hidden;
  background: #ffffff;
  border: 1px solid var(--erj-border);
  border-radius: 16px;
  padding: 20px 24px 18px;
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
}

.asset-silk-backdrop {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  z-index: 0;
}

.asset-silk-svg {
  width: 100%;
  height: 100%;
  display: block;
}

.hero-card-foreground {
  position: relative;
  z-index: 1;
}

.hero-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.free-open-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 11px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint-soft);
  border: 1px solid #a7f3d0;
  color: var(--erj-mint-ink);
  font-size: 11.5px;
  font-weight: 600;
}

.free-pill-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--erj-mint-bright);
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.16);
}

.hero-asset-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 276px;
  align-items: center;
  gap: 20px;
  margin-top: 12px;
}

.hero-balance-col {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.hero-balance-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.hero-balance-number {
  font-size: 42px;
  line-height: 1.04;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: var(--erj-ink-primary);
}

.hero-balance-unit {
  font-size: 15px;
  font-weight: 600;
  color: var(--erj-ink-muted);
}

.hero-ratio-pill {
  padding: 2px 9px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
}

.hero-progress-track {
  width: 100%;
  max-width: 360px;
  height: 9px;
  border-radius: var(--erj-radius-full);
  background: rgba(226, 232, 240, 0.85);
  overflow: hidden;
  box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.06);
}

.hero-progress-fill {
  height: 100%;
  min-width: 6px;
  border-radius: var(--erj-radius-full);
  background: linear-gradient(90deg, #2563eb 0%, #0ea5e9 62%, #22d3ee 100%);
  box-shadow: 0 0 10px rgba(37, 99, 235, 0.25);
  transition: width 0.45s var(--erj-ease-spring);
}

.hero-trend-glass-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px 16px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.82);
  backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.96);
  box-shadow:
    0 10px 28px -8px rgba(15, 23, 42, 0.14),
    0 1px 2px rgba(15, 23, 42, 0.04),
    inset 0 1px 0 rgba(255, 255, 255, 0.98);
}

.trend-metrics-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;

  .strip-cell {
    display: flex;
    flex-direction: column;
    gap: 2px;

    &.has-divider {
      padding-left: 12px;
      border-left: 1px solid rgba(203, 213, 225, 0.75);
    }
  }

  .strip-label {
    font-size: 11px;
    color: var(--erj-ink-muted);
  }

  .strip-value {
    font-size: 17px;
    font-weight: 700;
    color: var(--erj-ink-primary);
  }
}

.trend-spark-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(226, 232, 240, 0.8);
}

.spark-caption {
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.hero-footnote {
  margin: 0;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.page-ledger-card {
  flex: 1;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 16px;
  padding: 18px 22px 16px;
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  display: flex;
  flex-direction: column;
  gap: 10px;

  .ledger-card-heading h3 {
    margin: 0;
    font-family: var(--erj-font-display);
    font-size: 14.5px;
    font-weight: 700;
    color: var(--erj-ink-primary);
  }
}

.page-card-tab-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.page-card-tab-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: 10px;
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
}

.page-card-tab-btn {
  padding: 6px 14px;
  border-radius: 8px;
  border: none;
  background: transparent;
  font-family: var(--erj-font-display);
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-muted);
  cursor: pointer;
  transition: background-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;

  &:hover {
    color: var(--erj-ink-primary);
  }

  &.active {
    background: var(--erj-surface);
    color: var(--erj-ink-primary);
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
  }
}

@media (max-width: 920px) {
  .account-page-grid,
  .hero-asset-columns {
    grid-template-columns: minmax(0, 1fr);
  }
}

.account-inline-surface {
  max-width: 920px;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  margin: 0 auto;
  padding: 22px 24px;
  border-radius: var(--erj-radius-xl);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.05);
}

.account-workbench {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  max-width: 100%;
  min-height: 460px;
  font-family: var(--erj-font-body);
}

.account-summary-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
  padding: 14px 18px;
  border-radius: var(--erj-radius-lg);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
}

.summary-identity {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.identity-details {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.identity-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.summary-username {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 18px;
  line-height: 1.25;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.role-tag {
  margin-inline-end: 0;
  font-size: 11px;
  line-height: 18px;
  font-weight: 600;
}

.identity-meta-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}

.meta-dot {
  color: var(--erj-border-strong);
}

.summary-credits {
  min-width: 280px;
  flex: 0 1 340px;
  display: flex;
  flex-direction: column;
  gap: 4px;

  :deep(.ant-progress) {
    line-height: 1;
  }
}

.credits-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.credits-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
}

.credits-percent-badge {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-accent);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  padding: 1px 8px;
  border-radius: var(--erj-radius-full);
}

.credits-figure-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.credits-remaining {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 22px;
  line-height: 1.1;
  font-weight: 700;
  color: var(--erj-ink-primary);
}

.credits-subtext {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.account-tab-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.tab-bar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.session-quick-meta {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.account-tab-stage {
  min-width: 0;
  min-height: 330px;
}

.overview-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: 16px;
  align-items: stretch;
  min-width: 0;
}

.surface-card {
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
  padding: 16px 18px;
  border-radius: var(--erj-radius-lg);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
}

.recent-ledger-card {
  display: flex;
  flex-direction: column;
}

.card-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.card-title-group {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;

  h4 {
    font-family: var(--erj-font-display);
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--erj-ink-primary);
  }

  p {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--erj-ink-muted);
  }
}

.card-icon {
  font-size: 16px;
  margin-top: 3px;
  color: var(--erj-accent);
  flex-shrink: 0;
}

.view-all-ledger-btn {
  padding-inline: 0;
  font-size: 12.5px;
  flex-shrink: 0;
}

.card-state {
  flex: 1;
  min-height: 180px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--erj-ink-subtle);
}

.preview-ledger-list {
  display: flex;
  flex-direction: column;
}

.preview-ledger-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px solid var(--erj-surface-subtle);
}

.preview-row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.preview-row-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-row-meta {
  font-size: 12px;
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-row-metrics {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  flex-shrink: 0;
}

.mono-num {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.preview-amount {
  font-size: 13.5px;
  font-weight: 600;

  &.positive {
    color: var(--erj-mint-ink);
  }

  &.negative {
    color: var(--erj-error);
  }

  &.neutral {
    color: var(--erj-ink-muted);
  }
}

.preview-balance {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.profile-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.profile-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 62px;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
}

.field-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field-label {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.field-value {
  font-size: 14px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  word-break: break-all;

  &.uid-full {
    font-size: 12px;
    font-weight: 500;
    color: var(--erj-ink-secondary);
  }
}

.field-icon {
  font-size: 16px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.phone-input {
  width: 160px;
  height: 30px;
}

@media (max-width: 768px) {
  .account-inline-surface {
    padding: 16px 14px;
    border-radius: var(--erj-radius-lg);
  }

  .account-summary-strip {
    flex-direction: column;
    align-items: stretch;
    padding: 12px 14px;
  }

  .summary-credits {
    min-width: 0;
    flex: none;
  }

  .account-tab-bar {
    align-items: flex-start;

    :deep(.ant-segmented) {
      max-width: 100%;
    }
  }

  .tab-bar-actions {
    width: 100%;
    justify-content: space-between;
    flex-wrap: wrap;
  }

  .overview-grid,
  .profile-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .surface-card {
    padding: 14px;
  }

  .card-header {
    flex-wrap: wrap;
  }
}
</style>
