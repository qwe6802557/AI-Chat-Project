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
    <!-- 独立页面模式 (/account)：非对称陶瓷双栏架构 -->
    <AccountPageLayout
      v-if="isPageLayout"
      :user-account="userAccount"
      :conversation-stats-summary="conversationStatsSummary"
      :remaining-credit-percent="remainingCreditPercent"
      :seven-day-trend-values="sevenDayTrendValues"
      :recent-credit-ledger="recentCreditLedger"
      :ledger-loading="ledgerLoading"
      :ledger-total="ledgerTotal"
      :ledger-page="ledgerPage"
      :ledger-page-size="ledgerPageSize"
      :page-right-tab="pageRightTab"
      :is-editing-phone="isEditingPhone"
      :editing-phone="editingPhone"
      @update:page-right-tab="pageRightTab = $event"
      @update:editing-phone="editingPhone = $event"
      @avatar-change="handleAvatarChange"
      @start-edit-phone="startEditPhone"
      @phone-save="handlePhoneSave"
      @phone-cancel="handlePhoneCancel"
      @phone-blur="handlePhoneBlur"
      @copy-uid="handleCopyUserId"
      @refresh="handleRefreshAccount"
      @ledger-page-change="handleLedgerPageChange"
      @keys-changed="fetchAccountDetails(ledgerPage)"
    />

    <!-- 弹窗模式：保留分段结构与全部交互 -->
    <div v-else class="account-workbench">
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

      <div class="account-tab-stage">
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

              <a-button v-if="isEditingPhone" type="link" size="small" @click="handlePhoneSave">
                保存
              </a-button>
              <a-button v-else type="link" size="small" @click="startEditPhone">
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

        <section v-show="activeTab === 'api-keys'" class="surface-card api-keys-tab-card">
          <ApiKeyManagerPanel
            :visible="isVisible && !isPageLayout && activeTab === 'api-keys'"
            @keys-changed="fetchAccountDetails(ledgerPage)"
          />
        </section>

        <section v-show="activeTab === 'cloud-notes'" class="surface-card api-keys-tab-card">
          <CloudNotesBindingPanel
            :visible="isVisible && !isPageLayout && activeTab === 'cloud-notes'"
          />
        </section>
      </div>
    </div>
  </component>
</template>

<script setup lang="ts">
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
import { formatDate, formatPhone } from '@/utils/common'
import ApiKeyManagerPanel from '../ApiKeyManagerPanel'
import AvatarUploader from '../AvatarUploader.vue'
import ChatStatsPanel from '../ChatStatsPanel.vue'
import CloudNotesBindingPanel from '../CloudNotesBindingPanel'
import CreditLedgerPanel from '../CreditLedgerPanel'
import AccountPageLayout from './components/AccountPageLayout'
import { useAccountModal } from './AccountModal'
import type { AccountModalProps } from './AccountModal.types'

defineOptions({
  name: 'AccountModal',
})

const props = defineProps<AccountModalProps>()
const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const {
  activeTab,
  pageRightTab,
  tabOptions,
  ledgerLoading,
  recentCreditLedger,
  ledgerPage,
  ledgerPageSize,
  ledgerTotal,
  isVisible,
  isPageLayout,
  containerProps,
  userAccount,
  conversationStatsSummary,
  modelUsageBreakdown,
  previewLedgerItems,
  creditsPercent,
  remainingCreditPercent,
  sevenDayTrendValues,
  userRoleClass,
  isEditingPhone,
  editingPhone,
  phoneInputRef,
  formatToken,
  formatLedgerTime,
  formatLedgerAmount,
  getLedgerAmountClass,
  getRoleDisplayName,
  startEditPhone,
  handlePhoneSave,
  handlePhoneCancel,
  handlePhoneBlur,
  handleAvatarChange,
  handleCopyUserId,
  fetchAccountDetails,
  handleRefreshAccount,
  handleLedgerPageChange,
  handleClose,
  handleModalOpenChange,
} = useAccountModal(props, {
  onUpdateOpen: (value) => emit('update:open', value),
})
</script>

<style lang="scss" scoped src="./AccountModal.scss"></style>
