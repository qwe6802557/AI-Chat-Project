<template>
  <Teleport to="body">
    <div
      v-if="layoutStore.sshModalOpen"
      class="ssh-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="SSH 远程主机管理"
      @click.self="layoutStore.closeSshModal()"
    >
      <div class="ssh-window">
        <aside class="ssh-rail">
          <div class="rail-top">
            <span class="rail-title">SSH 主机</span>
            <div class="rail-top-acts">
              <button
                type="button"
                class="rail-icon-btn"
                title="重新扫描 ~/.ssh/config 与主机状态"
                :disabled="sshStore.loading"
                @click="refreshHosts"
              >
                <RefreshCw :size="13" :stroke-width="1.65" />
              </button>
              <button
                type="button"
                class="rail-icon-btn is-add"
                title="新增 SSH 主机"
                @click="enterCreateMode"
              >
                <Plus :size="14" :stroke-width="1.8" />
              </button>
            </div>
          </div>

          <div class="rail-search-wrap">
            <Search :size="12.5" :stroke-width="1.6" class="search-icon" />
            <input
              v-model="searchQuery"
              type="text"
              class="rail-search"
              placeholder="筛选别名或地址..."
            />
          </div>

          <div class="rail-scroll">
            <template v-if="filteredAppHosts.length > 0">
              <div class="rail-group-label">已保存</div>
              <button
                v-for="item in filteredAppHosts"
                :key="item.config.id"
                type="button"
                :class="[
                  'host-row',
                  `st-${item.status}`,
                  { active: !isCreateMode && selectedHostId === item.config.id },
                ]"
                @click="selectHost(item.config.id)"
              >
                <span :class="['host-dot', `st-${item.status}`]" aria-hidden="true" />
                <div class="host-row-copy">
                  <span class="host-row-name" :title="item.config.label">
                    {{ item.config.label }}
                  </span>
                  <span class="host-row-sub mono-num">
                    {{ formatEndpoint(item.config) }}
                  </span>
                </div>
              </button>
            </template>

            <template v-if="filteredConfigHosts.length > 0">
              <div class="rail-group-label mono-num">~/.ssh/config</div>
              <button
                v-for="item in filteredConfigHosts"
                :key="item.config.id"
                type="button"
                :class="[
                  'host-row',
                  `st-${item.status}`,
                  { active: !isCreateMode && selectedHostId === item.config.id },
                ]"
                @click="selectHost(item.config.id)"
              >
                <span :class="['host-dot', `st-${item.status}`]" aria-hidden="true" />
                <div class="host-row-copy">
                  <span class="host-row-name" :title="item.config.label">
                    {{ item.config.label }}
                  </span>
                  <span class="host-row-sub mono-num">
                    {{ formatEndpoint(item.config) }}
                  </span>
                </div>
              </button>
            </template>

            <div
              v-if="filteredAppHosts.length === 0 && filteredConfigHosts.length === 0"
              class="rail-empty"
            >
              <span>{{ searchQuery.trim() ? '无匹配主机' : '尚未配置 SSH 主机' }}</span>
              <button
                v-if="!searchQuery.trim() && !isCreateMode"
                type="button"
                class="rail-empty-btn"
                @click="enterCreateMode"
              >
                新增主机
              </button>
            </div>
          </div>
        </aside>

        <section class="ssh-main">
          <header class="main-header">
            <div class="main-head-copy">
              <template v-if="isCreateMode">
                <h3 class="main-title">新增 SSH 主机</h3>
                <span class="main-sub">
                  {{
                    form.authMode === 'interactive'
                      ? '支持纯内存交互式口令 / 动态验证码认证（绝不落盘），不修改 ~/.ssh/config'
                      : '使用本机 OpenSSH 密钥或 ssh-agent 认证，不修改 ~/.ssh/config'
                  }}
                </span>
              </template>
              <template v-else-if="selectedHost">
                <div class="title-line">
                  <span :class="['host-dot', `st-${selectedHost.status}`]" aria-hidden="true" />
                  <h3 class="main-title">{{ selectedHost.config.label }}</h3>
                  <span v-if="selectedHost.config.source === 'ssh-config'" class="source-tag mono-num">
                    ssh-config
                  </span>
                </div>
                <span class="main-sub mono-num">
                  {{ formatEndpoint(selectedHost.config) }}
                  <template v-if="selectedHost.config.proxyJump">
                    · via {{ selectedHost.config.proxyJump }}
                  </template>
                </span>
              </template>
              <template v-else>
                <h3 class="main-title">连接远程 Linux 工作区</h3>
                <span class="main-sub">选择左侧主机或新增一台 SSH 服务器</span>
              </template>
            </div>

            <div class="main-head-acts">
              <template v-if="!isCreateMode && selectedHost">
                <button
                  v-if="selectedHost.status === 'connected'"
                  type="button"
                  class="head-btn is-danger-ghost"
                  :disabled="actionBusy"
                  @click="handleDisconnect"
                >
                  <Unplug :size="13" :stroke-width="1.65" />
                  <span>断开连接</span>
                </button>
                <button
                  v-else
                  type="button"
                  class="head-btn is-primary"
                  :disabled="isSelectedConnecting || actionBusy"
                  @click="handleConnect()"
                >
                  <Plug :size="13" :stroke-width="1.65" />
                  <span>{{ isSelectedConnecting ? '连接中...' : '连接' }}</span>
                </button>
              </template>

              <button
                type="button"
                class="close-btn"
                title="关闭窗口 (Esc)"
                @click="layoutStore.closeSshModal()"
              >
                <X :size="15" :stroke-width="1.65" />
              </button>
            </div>
          </header>

          <div
            v-if="showSshMissingNotice"
            class="notice-strip is-danger"
            role="alert"
          >
            未检测到本机 OpenSSH 客户端（ssh.exe）。请在 Windows「可选功能」中安装 OpenSSH 客户端后重试。
          </div>

          <div v-if="!isCreateMode && selectedHost" class="seg-bar" role="tablist">
            <button
              type="button"
              role="tab"
              :aria-selected="activeTab === 'browse'"
              :class="['seg-btn', { active: activeTab === 'browse' }]"
              @click="switchTab('browse')"
            >
              浏览目录
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="activeTab === 'config'"
              :class="['seg-btn', { active: activeTab === 'config' }]"
              @click="switchTab('config')"
            >
              连接配置
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="activeTab === 'logs'"
              :class="['seg-btn', { active: activeTab === 'logs' }]"
              @click="switchTab('logs')"
            >
              连接日志
            </button>
          </div>

          <div class="main-body">
            <!-- 新增主机表单 -->
            <form
              v-if="isCreateMode"
              class="host-form"
              @submit.prevent="handleSaveHost(false)"
            >
              <div class="form-grid">
                <label class="field">
                  <span class="field-label">显示名称 *</span>
                  <input
                    v-model="form.label"
                    type="text"
                    class="field-input"
                    placeholder="例如：测试服务器"
                    required
                  />
                </label>

                <label class="field">
                  <span class="field-label">主机地址 / IP *</span>
                  <input
                    v-model="form.hostName"
                    type="text"
                    class="field-input mono-num"
                    placeholder="192.168.1.10 或 example.com"
                    required
                  />
                </label>

                <label class="field">
                  <span class="field-label">用户名 *</span>
                  <input
                    v-model="form.user"
                    type="text"
                    class="field-input mono-num"
                    placeholder="ubuntu"
                    required
                  />
                </label>

                <label class="field">
                  <span class="field-label">端口</span>
                  <input
                    v-model.number="form.port"
                    type="number"
                    min="1"
                    max="65535"
                    class="field-input mono-num"
                  />
                </label>

                <label class="field is-wide">
                  <span class="field-label">私钥路径（IdentityFile，可选；留空使用 ssh-agent 或默认密钥）</span>
                  <input
                    v-model="form.identityFile"
                    type="text"
                    class="field-input mono-num"
                    placeholder="~/.ssh/id_ed25519"
                  />
                </label>

                <label class="field">
                  <span class="field-label">跳板机（ProxyJump，可选）</span>
                  <input
                    v-model="form.proxyJump"
                    type="text"
                    class="field-input mono-num"
                    placeholder="bastion-host"
                  />
                </label>

                <label class="field">
                  <span class="field-label">默认远端目录（可选）</span>
                  <input
                    v-model="form.defaultPath"
                    type="text"
                    class="field-input mono-num"
                    placeholder="~/projects"
                  />
                </label>

                <label class="field is-wide">
                  <span class="field-label">远端 Node.js 路径覆盖（需 &gt;= 18，留空自动探测 nvm/volta/fnm/PATH）</span>
                  <input
                    v-model="form.nodePath"
                    type="text"
                    class="field-input mono-num"
                    placeholder="/usr/local/bin/node"
                  />
                </label>

                <div class="field is-wide">
                  <span class="field-label">认证方式（密码与口令仅在内存中瞬时传递，不落盘）</span>
                  <div class="auth-seg" role="radiogroup" aria-label="认证方式">
                    <button
                      type="button"
                      role="radio"
                      :aria-checked="form.authMode === 'key-only'"
                      :class="['auth-seg-btn', { active: form.authMode === 'key-only' }]"
                      @click="form.authMode = 'key-only'"
                    >
                      仅密钥 (BatchMode)
                    </button>
                    <button
                      type="button"
                      role="radio"
                      :aria-checked="form.authMode === 'interactive'"
                      :class="['auth-seg-btn', { active: form.authMode === 'interactive' }]"
                      @click="form.authMode = 'interactive'"
                    >
                      密钥或口令
                    </button>
                  </div>
                </div>
              </div>

              <div v-if="formError" class="form-error">{{ formError }}</div>

              <footer class="form-footer">
                <button
                  v-if="sshStore.hosts.length > 0"
                  type="button"
                  class="head-btn"
                  :disabled="savingHost"
                  @click="cancelCreateMode"
                >
                  取消
                </button>
                <div class="footer-right">
                  <button type="submit" class="head-btn" :disabled="savingHost">
                    {{ savingHost ? '保存中...' : '仅保存' }}
                  </button>
                  <button
                    type="button"
                    class="head-btn is-primary"
                    :disabled="savingHost"
                    @click="handleSaveHost(true)"
                  >
                    保存并连接
                  </button>
                </div>
              </footer>
            </form>

            <!-- 空状态 -->
            <div v-else-if="!selectedHost" class="empty-stage">
              <Server :size="28" :stroke-width="1.35" class="empty-icon" />
              <p class="empty-title">通过系统 OpenSSH 接入远端工作区</p>
              <p class="empty-desc">
                大模型调用、API 密钥与会话历史均保留在本机，文件读写、命令执行与 Git 交付通过单条受信任的 SSH 通道代理至远端 Linux 主机。
              </p>
              <button type="button" class="head-btn is-primary" @click="enterCreateMode">
                <Plus :size="13.5" :stroke-width="1.8" />
                <span>新增 SSH 主机</span>
              </button>
            </div>

            <!-- 浏览目录视图 -->
            <template v-else-if="activeTab === 'browse'">
              <SshAuthPromptCard
                v-if="activeHostAuthPrompt"
                :prompt="activeHostAuthPrompt"
                :submitting="authResponding"
                @submit="handleSubmitAuthPrompt"
                @cancel="handleCancelAuthPrompt"
              />

              <div v-else-if="isSelectedConnecting" class="connecting-stage">
                <div class="pulse-bars" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <p class="connecting-title">{{ stageLabel(selectedHost.stage) }}</p>
                <p class="connecting-sub mono-num">{{ formatEndpoint(selectedHost.config) }}</p>
                <div class="shimmer-track" aria-hidden="true">
                  <span class="shimmer-fill" />
                </div>
              </div>

              <SshHostKeyCard
                v-else-if="
                  activeFailure &&
                  (activeFailure.code === 'host_key_unknown' ||
                    activeFailure.code === 'host_key_changed')
                "
                :mode="activeFailure.code === 'host_key_changed' ? 'changed' : 'unknown'"
                :host-label="selectedHost.config.sshConfigAlias || selectedHost.config.label"
                :error-message="activeFailure.message"
                :details="activeFailure.details"
                :busy="actionBusy"
                @trust="handleTrustHostKey"
                @cancel="sshStore.clearFailure(selectedHost.config.id)"
              />

              <section
                v-else-if="activeFailure && activeFailure.code === 'node_missing'"
                class="diag-card"
                role="alert"
              >
                <h4 class="diag-title">远端主机缺少 Node.js 18+ 运行环境</h4>
                <p class="diag-desc">{{ activeFailure.message }}</p>
                <div v-if="activeFailure.details?.detectedNodeVersion" class="diag-meta mono-num">
                  检测到版本：{{ activeFailure.details.detectedNodeVersion }}
                </div>
                <div
                  v-if="activeFailure.details?.probedPaths && activeFailure.details.probedPaths.length > 0"
                  class="diag-meta mono-num"
                >
                  已探测路径：{{ activeFailure.details.probedPaths.join('、') }}
                </div>
                <div v-if="activeFailure.details?.installHint" class="cmd-well mono-num">
                  <code>{{ activeFailure.details.installHint }}</code>
                  <button
                    type="button"
                    class="copy-btn"
                    @click="copyText(activeFailure.details.installHint)"
                  >
                    <Copy :size="12" :stroke-width="1.65" />
                    <span>复制</span>
                  </button>
                </div>
                <footer class="diag-actions">
                  <button type="button" class="head-btn" @click="jumpToNodePathConfig">
                    配置自定义 Node 路径
                  </button>
                  <button type="button" class="head-btn is-primary" @click="handleConnect()">
                    重新探测并连接
                  </button>
                </footer>
              </section>

              <section
                v-else-if="activeFailure"
                class="diag-card"
                role="alert"
              >
                <h4 class="diag-title">连接失败</h4>
                <p class="diag-desc">{{ activeFailure.message }}</p>
                <pre v-if="activeFailure.details?.rawStderr" class="stderr-well mono-num">{{ activeFailure.details.rawStderr }}</pre>
                <footer class="diag-actions">
                  <button type="button" class="head-btn" @click="switchTab('logs')">
                    查看日志
                  </button>
                  <button
                    v-if="activeFailure.code === 'auth_failed'"
                    type="button"
                    class="head-btn"
                    @click="handleConnect(undefined, true)"
                  >
                    使用密码 / 口令重试
                  </button>
                  <button type="button" class="head-btn is-primary" @click="handleConnect()">
                    重试连接
                  </button>
                </footer>
              </section>

              <template v-else-if="selectedHost.status === 'connected'">
                <div class="telemetry-strip mono-num">
                  <span v-if="selectedHost.nodeVersion">Node {{ selectedHost.nodeVersion }}</span>
                  <span v-if="selectedHost.remotePlatform">
                    {{ selectedHost.remotePlatform }}{{ selectedHost.remoteArch ? `/${selectedHost.remoteArch}` : '' }}
                  </span>
                  <span v-if="typeof selectedHost.rttMs === 'number'">
                    RTT {{ selectedHost.rttMs }} ms
                  </span>
                  <span v-if="selectedHost.activeRunCount > 0">
                    活跃任务 {{ selectedHost.activeRunCount }}
                  </span>
                </div>

                <SshRemoteDirPicker
                  :dir-list="currentHostDirList"
                  :loading="sshStore.dirLoading"
                  :error="sshStore.dirError"
                  :recent-paths="selectedHost.config.recentPaths"
                  :opening="openingWorkspace"
                  @navigate="handleNavigateDir"
                  @open="handleOpenRemoteDir"
                />
              </template>

              <div v-else class="empty-stage">
                <Server :size="26" :stroke-width="1.35" class="empty-icon" />
                <p class="empty-title">尚未连接至 {{ selectedHost.config.label }}</p>
                <p class="empty-desc">
                  默认使用本机公钥或 ssh-agent 免密认证；如需私钥口令或密码，可在「连接配置」切换为「密钥或口令」（纯内存不落盘）。
                </p>
                <button
                  type="button"
                  class="head-btn is-primary"
                  :disabled="actionBusy"
                  @click="handleConnect()"
                >
                  <Plug :size="13" :stroke-width="1.65" />
                  <span>连接主机</span>
                </button>
              </div>
            </template>

            <!-- 连接配置视图 -->
            <form
              v-else-if="activeTab === 'config'"
              class="host-form"
              @submit.prevent="handleSaveHost(false)"
            >
              <div
                v-if="selectedHost.config.source === 'ssh-config'"
                class="readonly-box"
              >
                <div class="readonly-note">
                  该主机由本机 <code class="mono-num">~/.ssh/config</code> 自动发现（别名
                  <code class="mono-num">{{ selectedHost.config.sshConfigAlias || selectedHost.config.id }}</code>），原始连接参数保持只读，下方仅覆盖 ERJ Code 本地元数据。
                </div>
                <div class="readonly-kv mono-num">
                  <span>HostName: {{ selectedHost.config.hostName }}</span>
                  <span>User: {{ selectedHost.config.user || '(默认)' }}</span>
                  <span>Port: {{ selectedHost.config.port }}</span>
                  <span v-if="selectedHost.config.identityFile">
                    IdentityFile: {{ selectedHost.config.identityFile }}
                  </span>
                  <span v-if="selectedHost.config.proxyJump">
                    ProxyJump: {{ selectedHost.config.proxyJump }}
                  </span>
                </div>
              </div>

              <div class="form-grid">
                <label class="field is-wide">
                  <span class="field-label">显示名称 *</span>
                  <input
                    v-model="form.label"
                    type="text"
                    class="field-input"
                    required
                  />
                </label>

                <template v-if="selectedHost.config.source === 'app'">
                  <label class="field">
                    <span class="field-label">主机地址 / IP *</span>
                    <input
                      v-model="form.hostName"
                      type="text"
                      class="field-input mono-num"
                      required
                    />
                  </label>

                  <label class="field">
                    <span class="field-label">端口</span>
                    <input
                      v-model.number="form.port"
                      type="number"
                      min="1"
                      max="65535"
                      class="field-input mono-num"
                    />
                  </label>

                  <label class="field">
                    <span class="field-label">用户名 *</span>
                    <input
                      v-model="form.user"
                      type="text"
                      class="field-input mono-num"
                      required
                    />
                  </label>

                  <label class="field">
                    <span class="field-label">跳板机（ProxyJump）</span>
                    <input
                      v-model="form.proxyJump"
                      type="text"
                      class="field-input mono-num"
                    />
                  </label>

                  <label class="field is-wide">
                    <span class="field-label">私钥路径（IdentityFile）</span>
                    <input
                      v-model="form.identityFile"
                      type="text"
                      class="field-input mono-num"
                    />
                  </label>
                </template>

                <label class="field">
                  <span class="field-label">默认远端目录</span>
                  <input
                    v-model="form.defaultPath"
                    type="text"
                    class="field-input mono-num"
                    placeholder="~/projects"
                  />
                </label>

                <label class="field">
                  <span class="field-label">远端 Node.js 路径覆盖</span>
                  <input
                    ref="nodePathInputRef"
                    v-model="form.nodePath"
                    type="text"
                    class="field-input mono-num"
                    placeholder="留空自动探测"
                  />
                </label>

                <div class="field is-wide">
                  <span class="field-label">认证方式（密码与口令仅在内存中瞬时传递，不落盘）</span>
                  <div class="auth-seg" role="radiogroup" aria-label="认证方式">
                    <button
                      type="button"
                      role="radio"
                      :aria-checked="form.authMode === 'key-only'"
                      :class="['auth-seg-btn', { active: form.authMode === 'key-only' }]"
                      @click="form.authMode = 'key-only'"
                    >
                      仅密钥 (BatchMode)
                    </button>
                    <button
                      type="button"
                      role="radio"
                      :aria-checked="form.authMode === 'interactive'"
                      :class="['auth-seg-btn', { active: form.authMode === 'interactive' }]"
                      @click="form.authMode = 'interactive'"
                    >
                      密钥或口令
                    </button>
                  </div>
                </div>
              </div>

              <div v-if="formError" class="form-error">{{ formError }}</div>

              <footer class="form-footer">
                <button
                  v-if="selectedHost.config.source === 'app'"
                  type="button"
                  class="head-btn is-danger-ghost"
                  :disabled="savingHost || actionBusy"
                  @click="handleDeleteHost"
                >
                  <Trash2 :size="13" :stroke-width="1.65" />
                  <span>删除主机</span>
                </button>
                <span v-else />
                <div class="footer-right">
                  <button type="submit" class="head-btn" :disabled="savingHost">
                    {{ savingHost ? '保存中...' : '保存配置' }}
                  </button>
                  <button
                    type="button"
                    class="head-btn is-primary"
                    :disabled="savingHost"
                    @click="handleSaveHost(true)"
                  >
                    保存并连接
                  </button>
                </div>
              </footer>
            </form>

            <!-- 连接日志视图 -->
            <div v-else class="logs-stage">
              <div class="logs-toolbar">
                <label class="logs-filter">
                  <input v-model="onlySelectedHostLogs" type="checkbox" />
                  <span>仅显示当前主机日志（已脱敏）</span>
                </label>
                <div class="logs-acts">
                  <button type="button" class="mini-btn" @click="refreshLogs">刷新</button>
                  <button type="button" class="mini-btn" @click="handleClearLogs">清空</button>
                </div>
              </div>

              <div class="logs-well mono-num">
                <div v-if="visibleLogs.length === 0" class="logs-empty">
                  暂无 SSH 连接日志
                </div>
                <div
                  v-for="entry in visibleLogs"
                  :key="entry.id"
                  :class="['log-line', `lv-${entry.level}`]"
                >
                  <span class="log-time">{{ formatLogTime(entry.timestamp) }}</span>
                  <span class="log-src">[{{ entry.source }}]</span>
                  <span class="log-msg">{{ entry.message }}</span>
                  <span v-if="entry.detail" class="log-detail">{{ entry.detail }}</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  Copy,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
  Unplug,
  X,
} from 'lucide-vue-next'
import type {
  SshAuthMode,
  SshConnectStage,
  SshHostConfig,
  SshHostSaveInput,
} from '../../../../../electron/ipc/protocol'
import { formatSshWorkspaceUri } from '../../../../../electron/ipc/workspace-uri'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useSshStore } from '@/stores/ssh'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import SshAuthPromptCard from './SshAuthPromptCard.vue'
import SshHostKeyCard from './SshHostKeyCard.vue'
import SshRemoteDirPicker from './SshRemoteDirPicker.vue'

const layoutStore = useWorkbenchLayoutStore()
const sshStore = useSshStore()
const workspaceStore = useWorkspaceStore()
const agentStore = useAgentTaskStore()

const searchQuery = ref('')
const selectedHostId = ref<string | null>(null)
const isCreateMode = ref(false)
const activeTab = ref<'browse' | 'config' | 'logs'>('browse')
const onlySelectedHostLogs = ref(true)
const savingHost = ref(false)
const actionBusy = ref(false)
const authResponding = ref(false)
const openingWorkspace = ref(false)
const formError = ref('')
const nodePathInputRef = ref<HTMLInputElement | null>(null)

const form = reactive({
  id: '',
  label: '',
  hostName: '',
  port: 22,
  user: 'ubuntu',
  identityFile: '',
  proxyJump: '',
  nodePath: '',
  defaultPath: '',
  authMode: 'key-only' as SshAuthMode,
})

const matchesQuery = (cfg: SshHostConfig): boolean => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return true
  return (
    cfg.label.toLowerCase().includes(q) ||
    cfg.hostName.toLowerCase().includes(q) ||
    cfg.user.toLowerCase().includes(q) ||
    (cfg.sshConfigAlias || '').toLowerCase().includes(q)
  )
}

const filteredAppHosts = computed(() =>
  sshStore.appHosts.filter((item) => matchesQuery(item.config)),
)
const filteredConfigHosts = computed(() =>
  sshStore.configHosts.filter((item) => matchesQuery(item.config)),
)

const selectedHost = computed(() => sshStore.getHostById(selectedHostId.value) ?? null)

const isSelectedConnecting = computed(
  () =>
    Boolean(selectedHost.value) &&
    (selectedHost.value?.status === 'connecting' ||
      sshStore.connectingHostId === selectedHost.value?.config.id),
)

const activeFailure = computed(() => {
  const id = selectedHost.value?.config.id
  return id ? sshStore.pendingFailure[id] : undefined
})

const activeHostAuthPrompt = computed(() => {
  const id = selectedHost.value?.config.id
  const prompt = sshStore.activeAuthPrompt
  if (!id || !prompt || prompt.hostId !== id) return null
  return prompt
})

const currentHostDirList = computed(() => {
  const id = selectedHost.value?.config.id
  if (!id || sshStore.dirList?.hostId !== id) return null
  return sshStore.dirList
})

const showSshMissingNotice = computed(
  () =>
    runtimeBridge.isElectronRuntimeAvailable() &&
    !sshStore.loading &&
    sshStore.sshBinary === null &&
    sshStore.sshConfigPath.length > 0,
)

const visibleLogs = computed(() => {
  if (!onlySelectedHostLogs.value || !selectedHost.value) {
    return sshStore.logs
  }
  const id = selectedHost.value.config.id
  return sshStore.logs.filter((entry) => entry.hostId === id)
})

const formatEndpoint = (cfg: SshHostConfig): string => {
  const prefix = cfg.user ? `${cfg.user}@` : ''
  const suffix = cfg.port && cfg.port !== 22 ? `:${cfg.port}` : ''
  return `${prefix}${cfg.hostName}${suffix}`
}

const stageLabel = (stage?: SshConnectStage): string => {
  if (stage === 'probing_node') return '正在探测远端 Node.js 运行环境...'
  if (stage === 'uploading_agent') return '正在通过 SSH 通道上传远端代理...'
  if (stage === 'starting_agent') return '正在校验 SHA-256 并启动远端代理...'
  if (stage === 'ready') return '远端代理已就绪'
  return '正在建立 OpenSSH 安全通道...'
}

const formatLogTime = (ts: number): string => {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

const populateFormFromHost = (cfg: SshHostConfig) => {
  form.id = cfg.id
  form.label = cfg.label
  form.hostName = cfg.hostName
  form.port = cfg.port || 22
  form.user = cfg.user || ''
  form.identityFile = cfg.identityFile || ''
  form.proxyJump = cfg.proxyJump || ''
  form.nodePath = cfg.nodePath || ''
  form.defaultPath = cfg.defaultPath || ''
  form.authMode = cfg.authMode === 'interactive' ? 'interactive' : 'key-only'
  formError.value = ''
}

const resetCreateForm = () => {
  form.id = ''
  form.label = ''
  form.hostName = ''
  form.port = 22
  form.user = 'ubuntu'
  form.identityFile = ''
  form.proxyJump = ''
  form.nodePath = ''
  form.defaultPath = ''
  form.authMode = 'key-only'
  formError.value = ''
}

const loadInitialDirsForHost = async (hostId: string) => {
  const host = sshStore.getHostById(hostId)
  if (!host || host.status !== 'connected') return
  const initialPath =
    (workspaceStore.activeSshHostId === hostId ? workspaceStore.activeRemotePath : null) ||
    host.config.defaultPath ||
    host.config.recentPaths[0] ||
    '~'
  await sshStore.listRemoteDirs(hostId, initialPath).catch(() => undefined)
}

const selectHost = (hostId: string) => {
  isCreateMode.value = false
  selectedHostId.value = hostId
  const host = sshStore.getHostById(hostId)
  if (host) {
    populateFormFromHost(host.config)
    if (activeTab.value === 'browse' && host.status === 'connected') {
      void loadInitialDirsForHost(hostId)
    } else if (activeTab.value === 'logs') {
      void refreshLogs()
    }
  }
}

const enterCreateMode = () => {
  isCreateMode.value = true
  resetCreateForm()
}

const cancelCreateMode = () => {
  isCreateMode.value = false
  if (selectedHost.value) {
    populateFormFromHost(selectedHost.value.config)
  } else if (sshStore.hosts.length > 0) {
    selectHost(sshStore.hosts[0].config.id)
  }
}

const switchTab = (tab: 'browse' | 'config' | 'logs') => {
  activeTab.value = tab
  if (!selectedHost.value) return
  if (tab === 'config') {
    populateFormFromHost(selectedHost.value.config)
  } else if (tab === 'browse' && selectedHost.value.status === 'connected') {
    if (sshStore.dirList?.hostId !== selectedHost.value.config.id) {
      void loadInitialDirsForHost(selectedHost.value.config.id)
    }
  } else if (tab === 'logs') {
    void refreshLogs()
  }
}

const jumpToNodePathConfig = async () => {
  switchTab('config')
  await nextTick()
  nodePathInputRef.value?.focus()
}

const refreshHosts = async () => {
  try {
    await sshStore.loadHosts()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '加载 SSH 主机列表失败')
  }
}

const refreshLogs = async () => {
  const hostId = onlySelectedHostLogs.value ? selectedHost.value?.config.id : undefined
  await sshStore.loadLogs(hostId, 200).catch(() => undefined)
}

const handleClearLogs = async () => {
  const hostId = onlySelectedHostLogs.value ? selectedHost.value?.config.id : undefined
  await sshStore.clearLogs(hostId)
}

const handleConnect = async (targetHostId?: string, interactive = false) => {
  const id = targetHostId || selectedHost.value?.config.id
  if (!id) return
  actionBusy.value = true
  activeTab.value = 'browse'
  try {
    const res = await sshStore.connectHost(id, { interactive })
    if (res.ok) {
      message.success(`已连接至 ${res.host.config.label}`)
      await loadInitialDirsForHost(id)
    } else if (res.code === 'auth_cancelled') {
      message.info(res.message)
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : 'SSH 连接失败')
  } finally {
    actionBusy.value = false
  }
}

const handleSubmitAuthPrompt = async (requestId: string, value: string) => {
  authResponding.value = true
  try {
    await sshStore.respondAuthPrompt(requestId, value)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '提交身份验证失败')
  } finally {
    authResponding.value = false
  }
}

const handleCancelAuthPrompt = async (requestId: string) => {
  authResponding.value = true
  try {
    await sshStore.respondAuthPrompt(requestId, null)
  } catch {
    // 忽略连接已关闭
  } finally {
    authResponding.value = false
  }
}

const handleTrustHostKey = async (token: string) => {
  const id = selectedHost.value?.config.id
  if (!id) return
  actionBusy.value = true
  try {
    const res = await sshStore.trustHostKey(id, token)
    if (res.ok) {
      message.success(`已信任指纹并连接至 ${res.host.config.label}`)
      await loadInitialDirsForHost(id)
    } else {
      message.error(res.message)
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '写入主机指纹失败')
  } finally {
    actionBusy.value = false
  }
}

const handleDisconnect = async () => {
  const host = selectedHost.value
  if (!host) return
  actionBusy.value = true
  try {
    await sshStore.disconnectHost(host.config.id)
    message.info(`已断开与 ${host.config.label} 的连接`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '断开连接失败')
  } finally {
    actionBusy.value = false
  }
}

const handleSaveHost = async (connectAfterSave: boolean) => {
  formError.value = ''
  const isConfigOverride = !isCreateMode.value && selectedHost.value?.config.source === 'ssh-config'
  const label = form.label.trim()
  if (!label) {
    formError.value = '请填写显示名称'
    return
  }

  const input: SshHostSaveInput = isConfigOverride
    ? {
        id: selectedHost.value?.config.id,
        label,
        source: 'ssh-config',
        nodePath: form.nodePath.trim() || undefined,
        defaultPath: form.defaultPath.trim() || undefined,
        authMode: form.authMode,
      }
    : {
        id: isCreateMode.value ? undefined : selectedHost.value?.config.id,
        label,
        hostName: form.hostName.trim(),
        port: Number(form.port) || 22,
        user: form.user.trim(),
        identityFile: form.identityFile.trim() || undefined,
        proxyJump: form.proxyJump.trim() || undefined,
        nodePath: form.nodePath.trim() || undefined,
        defaultPath: form.defaultPath.trim() || undefined,
        authMode: form.authMode,
        source: 'app',
      }

  if (!isConfigOverride && (!input.hostName || !input.user)) {
    formError.value = '请填写主机地址与用户名'
    return
  }

  savingHost.value = true
  try {
    const saved = await sshStore.saveHost(input)
    isCreateMode.value = false
    selectedHostId.value = saved.config.id
    populateFormFromHost(saved.config)
    message.success(`已保存主机配置：${saved.config.label}`)
    if (connectAfterSave) {
      await handleConnect(saved.config.id)
    } else {
      activeTab.value = 'browse'
    }
  } catch (err) {
    formError.value = err instanceof Error ? err.message : '保存主机配置失败'
  } finally {
    savingHost.value = false
  }
}

const handleDeleteHost = async () => {
  const host = selectedHost.value
  if (!host || host.config.source !== 'app') return
  actionBusy.value = true
  try {
    await sshStore.deleteHost(host.config.id)
    message.success(`已删除主机：${host.config.label}`)
    if (sshStore.hosts.length > 0) {
      selectHost(sshStore.hosts[0].config.id)
    } else {
      selectedHostId.value = null
      enterCreateMode()
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '删除主机失败')
  } finally {
    actionBusy.value = false
  }
}

const handleNavigateDir = async (targetPath: string, includeHidden: boolean) => {
  const id = selectedHost.value?.config.id
  if (!id) return
  await sshStore.listRemoteDirs(id, targetPath, includeHidden).catch(() => undefined)
}

const handleOpenRemoteDir = async (remotePath: string) => {
  const host = selectedHost.value
  if (!host) return
  openingWorkspace.value = true
  try {
    let resolved = remotePath.trim()
    if (resolved === '~' || resolved.startsWith('~/')) {
      const home = sshStore.dirList?.homedir || host.remoteHomedir
      if (!home) {
        const listed = await sshStore.listRemoteDirs(host.config.id, resolved)
        resolved = listed.currentPath
      } else {
        resolved = resolved === '~' ? home : `${home.replace(/\/+$/, '')}${resolved.slice(1)}`
      }
    }
    const uri = formatSshWorkspaceUri(host.config.id, resolved)
    agentStore.setActiveSessionStandalone(false)
    await workspaceStore.openWorkspace(uri, { recordRecent: true })
    await Promise.allSettled([agentStore.refreshSessions(), sshStore.loadHosts()])
    layoutStore.closeSshModal()
    message.success(`已打开远程工作区：${host.config.label} · ${workspaceStore.workspaceName}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开远程工作区失败')
  } finally {
    openingWorkspace.value = false
  }
}

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制到剪贴板')
  } catch {
    message.warning('复制失败，请手动选中复制')
  }
}

watch(
  () => layoutStore.sshModalOpen,
  async (open) => {
    if (!open) return
    searchQuery.value = ''
    formError.value = ''
    await sshStore.loadHosts().catch(() => undefined)
    if (layoutStore.sshModalCreateMode) {
      enterCreateMode()
      return
    }
    isCreateMode.value = false
    const requested = layoutStore.sshModalInitialHostId
    const targetId =
      (requested && sshStore.getHostById(requested)?.config.id) ||
      (workspaceStore.activeSshHostId &&
        sshStore.getHostById(workspaceStore.activeSshHostId)?.config.id) ||
      sshStore.connectedHosts[0]?.config.id ||
      sshStore.hosts[0]?.config.id ||
      null

    activeTab.value = layoutStore.sshModalInitialTab || 'browse'
    if (targetId) {
      selectHost(targetId)
    } else {
      selectedHostId.value = null
      enterCreateMode()
    }
  },
)

const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && layoutStore.sshModalOpen) {
    layoutStore.closeSshModal()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<style scoped>
.ssh-overlay {
  position: fixed;
  inset: 0;
  z-index: 1060;
  background: var(--erj-modal-backdrop);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.ssh-window {
  width: min(760px, 100%);
  height: min(540px, 86vh);
  border-radius: var(--erj-radius-lg);
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-bg-canvas);
  box-shadow: var(--erj-shadow-modal);
  display: flex;
  overflow: hidden;
}

.ssh-rail {
  width: 220px;
  flex-shrink: 0;
  background: var(--erj-bg-chrome);
  border-right: 1px solid var(--erj-border-subtle);
  display: flex;
  flex-direction: column;
  padding: 12px 0;
  gap: 8px;
}

.rail-top {
  padding: 0 12px 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.rail-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.rail-top-acts {
  display: flex;
  align-items: center;
  gap: 4px;
}

.rail-icon-btn {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.rail-icon-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.rail-icon-btn.is-add:hover:not(:disabled) {
  color: var(--erj-accent);
  background: var(--erj-accent-soft);
}

.rail-icon-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.rail-search-wrap {
  margin: 0 10px;
  position: relative;
  display: flex;
  align-items: center;
}

.search-icon {
  position: absolute;
  left: 8px;
  color: var(--erj-ink-subtle);
  pointer-events: none;
}

.rail-search {
  width: 100%;
  height: 28px;
  padding: 0 8px 0 26px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.rail-search:focus {
  border-color: var(--erj-accent);
}

.rail-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rail-group-label {
  padding: 8px 8px 4px;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  letter-spacing: 0.02em;
}

.host-row {
  position: relative;
  width: 100%;
  padding: 7px 8px 7px 11px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.host-row::before {
  content: '';
  position: absolute;
  left: 2px;
  top: 6px;
  bottom: 6px;
  width: 3px;
  border-radius: 99px;
  background: transparent;
}

.host-row:hover {
  background: var(--erj-surface-subtle);
}

.host-row.active {
  background: var(--erj-pill-active);
}

.host-row.st-connected::before {
  background: var(--erj-mint);
}

.host-row.st-connecting::before {
  background: var(--erj-accent);
}

.host-row.st-disconnected::before {
  background: var(--erj-amber);
}

.host-row.st-error::before {
  background: var(--erj-coral);
}

.host-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--erj-ink-subtle);
}

.host-dot.st-connected {
  background: var(--erj-mint);
}

.host-dot.st-connecting {
  background: var(--erj-accent);
  animation: ssh-breath 1.2s ease-in-out infinite;
}

.host-dot.st-disconnected {
  background: var(--erj-amber);
}

.host-dot.st-error {
  background: var(--erj-coral);
}

@keyframes ssh-breath {
  0%,
  100% {
    opacity: 0.35;
    transform: scale(0.9);
  }
  50% {
    opacity: 1;
    transform: scale(1.18);
  }
}

.host-row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.host-row-name {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.host-row-sub {
  font-size: 10.5px;
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rail-empty {
  padding: 28px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--erj-ink-muted);
  text-align: center;
}

.rail-empty-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: 5px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 11.5px;
  cursor: pointer;
}

.ssh-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.main-header {
  padding: 14px 16px 12px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.main-head-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.title-line {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.main-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.source-tag {
  flex-shrink: 0;
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
}

.main-sub {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.main-head-acts {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 6px;
}

.head-btn {
  height: 28px;
  padding: 0 11px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  transition: background-color 0.14s ease, opacity 0.14s ease, color 0.14s ease;
}

.head-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
}

.head-btn.is-primary {
  border-color: transparent;
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
}

.head-btn.is-primary:hover:not(:disabled) {
  background: var(--erj-cta-hover);
}

.head-btn.is-danger-ghost:hover:not(:disabled) {
  border-color: var(--erj-coral-border);
  background: var(--erj-coral-soft);
  color: var(--erj-diff-del-ink);
}

.head-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.close-btn {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.close-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.notice-strip {
  padding: 8px 16px;
  font-size: 12px;
  border-bottom: 1px solid var(--erj-coral-border);
  background: var(--erj-coral-soft);
  color: var(--erj-diff-del-ink);
}

.seg-bar {
  padding: 8px 16px 0;
  display: flex;
  align-items: center;
  gap: 16px;
  border-bottom: 1px solid var(--erj-border-hairline);
}

.seg-btn {
  position: relative;
  padding: 6px 2px 8px;
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.14s ease;
}

.seg-btn:hover {
  color: var(--erj-ink-primary);
}

.seg-btn.active {
  color: var(--erj-ink-primary);
}

.seg-btn.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--erj-accent);
}

.main-body {
  flex: 1;
  min-height: 0;
  padding: 14px 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.telemetry-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.empty-stage,
.connecting-stage {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 8px;
  padding: 20px;
}

.empty-icon {
  color: var(--erj-ink-subtle);
  margin-bottom: 2px;
}

.empty-title,
.connecting-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.empty-desc,
.connecting-sub {
  margin: 0 0 6px;
  max-width: 360px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--erj-ink-muted);
}

.pulse-bars {
  display: inline-flex;
  align-items: flex-end;
  gap: 4px;
  height: 18px;
  margin-bottom: 4px;
}

.pulse-bars span {
  width: 3px;
  height: 16px;
  border-radius: 2px;
  background: var(--erj-accent);
  transform-origin: bottom center;
  animation: ssh-bar 1s var(--erj-ease-spring) infinite;
}

.pulse-bars span:nth-child(2) {
  animation-delay: 0.16s;
}

.pulse-bars span:nth-child(3) {
  animation-delay: 0.32s;
}

@keyframes ssh-bar {
  0%,
  100% {
    transform: scaleY(0.35);
    opacity: 0.45;
  }
  50% {
    transform: scaleY(1);
    opacity: 1;
  }
}

.shimmer-track {
  width: 220px;
  height: 3px;
  border-radius: 99px;
  background: var(--erj-surface-subtle);
  overflow: hidden;
  position: relative;
}

.shimmer-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 45%;
  border-radius: 99px;
  background: var(--erj-accent);
  animation: ssh-slide 1.3s ease-in-out infinite;
}

@keyframes ssh-slide {
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(320%);
  }
}

.diag-card {
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-coral-border);
  background: var(--erj-coral-soft);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.diag-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.diag-desc,
.diag-meta {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--erj-ink-secondary);
  word-break: break-all;
}

.cmd-well {
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  padding: 8px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
}

.cmd-well code {
  flex: 1;
  min-width: 0;
  font-family: var(--erj-font-mono);
  word-break: break-all;
  color: var(--erj-ink-primary);
}

.copy-btn {
  flex-shrink: 0;
  height: 24px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.stderr-well {
  margin: 0;
  padding: 8px 10px;
  max-height: 120px;
  overflow: auto;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  color: var(--erj-ink-secondary);
  font-size: 11px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-all;
}

.diag-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 2px;
}

.host-form {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.readonly-box {
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-subtle);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.readonly-note {
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
  line-height: 1.45;
}

.readonly-kv {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 12px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.field.is-wide {
  grid-column: 1 / -1;
}

.field-label {
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
}

.field-input {
  height: 30px;
  padding: 0 9px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.field-input:focus {
  border-color: var(--erj-accent);
}

.form-error {
  font-size: 12px;
  color: var(--erj-diff-del-ink);
}

.form-footer {
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.footer-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}

.logs-stage {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.logs-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.logs-filter {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--erj-ink-secondary);
  cursor: pointer;
}

.logs-acts {
  display: flex;
  align-items: center;
  gap: 6px;
}

.mini-btn {
  height: 24px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  cursor: pointer;
}

.mini-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.logs-well {
  flex: 1;
  min-height: 180px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  padding: 8px 10px;
  overflow-y: auto;
  font-size: 11px;
  line-height: 1.5;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.logs-empty {
  margin: auto;
  color: var(--erj-ink-muted);
}

.log-line {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  color: var(--erj-ink-secondary);
  word-break: break-all;
}

.log-time {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.log-src {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.log-line.lv-warn .log-msg {
  color: var(--erj-amber-ink);
}

.log-line.lv-error .log-msg {
  color: var(--erj-diff-del-ink);
}

.log-detail {
  color: var(--erj-ink-muted);
}

.auth-seg {
  display: inline-grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding: 2px;
  gap: 2px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  max-width: 304px;
}

.auth-seg-btn {
  height: 26px;
  padding: 0 10px;
  border: none;
  border-radius: var(--erj-radius-xs);
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.auth-seg-btn:hover:not(.active) {
  color: var(--erj-ink-primary);
}

.auth-seg-btn.active {
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  box-shadow: var(--erj-shadow-subtle);
}

:root[data-theme='dark'] .auth-seg-btn.active {
  background: var(--erj-bg-active);
  color: var(--erj-ink-primary);
}
</style>
