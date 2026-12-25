<template>
  <div class="cloud-notes-binding-panel">
    <div class="panel-head-row">
      <div class="panel-head-copy">
        <div class="panel-title-line">
          <h4>囧人云笔记双向联动</h4>
          <span :class="['status-badge', { 'is-bound': bound }]">
            <CheckCircle2 v-if="bound" :size="13" :stroke-width="1.8" />
            <Link2 v-else :size="13" :stroke-width="1.8" />
            <span>{{ bound ? '已绑定连通' : '未绑定' }}</span>
          </span>
        </div>
        <p>
          配置云笔记个人访问令牌（PAT）后，可将任意 AI 回答一键存入随心记或正式笔记，并在 5 大 IM 渠道零积分速记灵感。
        </p>
      </div>
    </div>

    <a-spin :spinning="loading">
      <div v-if="bound && binding" class="binding-meta-strip">
        <span class="meta-pair">
          <span>当前令牌：</span>
          <span class="meta-mono">{{ binding.patPrefix }}</span>
        </span>
        <span class="meta-pair">
          <span>最近校验：</span>
          <span class="meta-mono">{{ formatDateTime(binding.lastVerifiedAt) }}</span>
        </span>
        <span class="meta-pair">
          <span>最近沉淀：</span>
          <span class="meta-mono">{{ formatDateTime(binding.lastSyncedAt) }}</span>
        </span>
      </div>

      <div class="binding-form-grid">
        <div class="field-block is-full">
          <label class="field-label">云笔记站点地址</label>
          <a-input
            v-model:value="form.baseUrl"
            placeholder="https://notes.yanggenbwebsite.site"
          />
          <span class="field-hint">
            同机部署站点将自动经本地回环直连，零公网延迟；外部站点仅允许安全公网域名。
          </span>
        </div>

        <div class="field-block is-full">
          <label class="field-label">
            云笔记个人访问令牌（PAT）
          </label>
          <a-input-password
            v-model:value="form.patToken"
            :placeholder="bound ? '留空表示继续使用已加密保存的令牌；如需轮换请粘贴新令牌' : '请粘贴在云笔记「设置 → 账号安全」生成的 cn_pat_* 令牌'"
            autocomplete="new-password"
          />
          <span class="field-hint">
            令牌采用 AES-256-GCM 密文落库，且云笔记服务端硬件级隔离加密安全箱。
          </span>
        </div>

        <div class="field-block">
          <label class="field-label">默认随心记分区</label>
          <a-segmented
            v-model:value="form.defaultStorageType"
            :options="[
              { label: '永久保留（推荐）', value: 'permanent' },
              { label: '临时 20 分钟', value: 'temp' },
            ]"
          />
        </div>

        <div class="field-block">
          <label class="field-label">默认正式笔记本</label>
          <a-select
            v-model:value="form.defaultNotebookId"
            allow-clear
            :loading="notebooksLoading"
            :disabled="!bound && notebooks.length === 0"
            placeholder="绑定校验后自动加载非加密笔记本"
          >
            <a-select-option
              v-for="nb in notebooks"
              :key="nb.id"
              :value="nb.id"
            >
              {{ nb.name }}{{ nb.isDefault ? '（默认）' : '' }}
            </a-select-option>
          </a-select>
        </div>

        <div class="field-block is-full">
          <div class="toggle-line">
            <div>
              <div class="field-label">启用云笔记联动与 IM 渠道指令</div>
              <div class="field-hint">关闭后暂停 IM /memo 与 /note 自动拦截，保留已保存凭据。</div>
            </div>
            <a-switch v-model:checked="form.isEnabled" />
          </div>
        </div>

        <div class="field-block is-full distill-section-card">
          <div class="toggle-line">
            <div>
              <div class="field-label">热 / 冷记忆周度自动蒸馏（每周日 22:00）</div>
              <div class="field-hint">
                由后台 Worker 按周将 Memory Vault 情境记忆与高价值对话提炼为结构化 Markdown 周报，幂等归档至云笔记。
              </div>
            </div>
            <a-switch v-model:checked="form.distillEnabled" :disabled="!bound" />
          </div>

          <div class="distill-config-grid">
            <div class="field-block">
              <label class="field-label">周报目标笔记本</label>
              <a-select
                v-model:value="form.distillNotebookId"
                allow-clear
                :loading="notebooksLoading"
                :disabled="!bound && notebooks.length === 0"
                placeholder="留空则写入上方默认正式笔记本"
              >
                <a-select-option
                  v-for="nb in notebooks"
                  :key="nb.id"
                  :value="nb.id"
                >
                  {{ nb.name }}{{ nb.isDefault ? '（默认）' : '' }}
                </a-select-option>
              </a-select>
            </div>

            <div class="field-block">
              <label class="field-label">目标文件夹名称</label>
              <a-input
                v-model:value="form.distillFolderName"
                :maxlength="64"
                placeholder="AI 记忆周报"
              />
            </div>
          </div>

          <div v-if="bound" class="distill-action-row">
            <span class="distill-last-hint">
              最近周报：{{ binding?.lastDistilledTitle ? `${binding.lastDistilledTitle} (${formatDateTime(binding.lastDistilledAt)})` : '尚未生成' }}
            </span>
            <div class="distill-btn-group">
              <a-button
                size="small"
                :loading="previewingDistill"
                @click="handlePreviewDistill"
              >
                预览近 7 天周报
              </a-button>
              <a-button
                size="small"
                type="primary"
                ghost
                :loading="submittingDistill"
                @click="handleConfirmDistillWrite"
              >
                立即蒸馏写入
              </a-button>
            </div>
          </div>
        </div>
      </div>

      <div class="panel-actions-bar">
        <a-button
          type="primary"
          :loading="saving"
          @click="handleSaveBinding"
        >
          {{ bound ? '重新校验并更新配置' : '校验连通并保存绑定' }}
        </a-button>

        <a-popconfirm
          v-if="bound"
          title="确定解除云笔记绑定？"
          description="将清除已加密存储的访问令牌，不影响云笔记已有数据。"
          ok-text="确认解绑"
          cancel-text="取消"
          :ok-button-props="{ danger: true }"
          @confirm="handleUnbind"
        >
          <a-button danger :loading="unbinding">
            解除绑定
          </a-button>
        </a-popconfirm>
      </div>
    </a-spin>

    <div class="im-cheatsheet-card">
      <div class="cheatsheet-title">5 大 IM 渠道零积分速记指令（微信 / 企微 / QQ / 飞书 / 钉钉通用）</div>
      <div class="cheatsheet-list">
        <div><code>/memo 灵感内容</code> 或 <code>/速记 灵感内容</code> — 按默认分区写入随心记</div>
        <div><code>/memo-temp 临时内容</code> — 写入 20 分钟自动销毁的临时随心记</div>
        <div><code>/note 标题（换行）正文</code> — 直接在默认非加密笔记本创建正式笔记</div>
      </div>
    </div>

    <CloudNotesDistillPreviewModal
      :open="distillPreviewOpen"
      :submitting="submittingDistill"
      :result="distillPreviewResult"
      @confirm="handleConfirmDistillWrite"
      @cancel="distillPreviewOpen = false"
    />
  </div>
</template>

<script setup lang="ts">
import { CheckCircle2, Link2 } from 'lucide-vue-next'
import CloudNotesDistillPreviewModal from '../CloudNotesDistillPreviewModal'
import { useCloudNotesBindingPanel } from './CloudNotesBindingPanel'
import type { CloudNotesBindingPanelProps } from './CloudNotesBindingPanel.types'

defineOptions({
  name: 'CloudNotesBindingPanel',
})

const props = defineProps<CloudNotesBindingPanelProps>()

const {
  loading,
  saving,
  unbinding,
  notebooksLoading,
  previewingDistill,
  submittingDistill,
  distillPreviewOpen,
  distillPreviewResult,
  bound,
  binding,
  notebooks,
  form,
  handleSaveBinding,
  handleUnbind,
  handlePreviewDistill,
  handleConfirmDistillWrite,
  formatDateTime,
} = useCloudNotesBindingPanel(props)
</script>

<style lang="scss" scoped src="./CloudNotesBindingPanel.scss"></style>
