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
import SshAuthPromptCard from '../SshAuthPromptCard.vue'
import SshHostKeyCard from '../SshHostKeyCard.vue'
import SshRemoteDirPicker from '../SshRemoteDirPicker.vue'
import { useSshHostModal } from './SshHostModal'

const {
  layoutStore,
  sshStore,
  searchQuery,
  selectedHostId,
  isCreateMode,
  activeTab,
  onlySelectedHostLogs,
  savingHost,
  actionBusy,
  authResponding,
  openingWorkspace,
  formError,
  nodePathInputRef,
  form,
  filteredAppHosts,
  filteredConfigHosts,
  selectedHost,
  isSelectedConnecting,
  activeFailure,
  activeHostAuthPrompt,
  currentHostDirList,
  showSshMissingNotice,
  visibleLogs,
  formatEndpoint,
  stageLabel,
  formatLogTime,
  selectHost,
  enterCreateMode,
  cancelCreateMode,
  switchTab,
  jumpToNodePathConfig,
  refreshHosts,
  refreshLogs,
  handleClearLogs,
  handleConnect,
  handleSubmitAuthPrompt,
  handleCancelAuthPrompt,
  handleTrustHostKey,
  handleDisconnect,
  handleSaveHost,
  handleDeleteHost,
  handleNavigateDir,
  handleOpenRemoteDir,
  copyText,
} = useSshHostModal()
</script>

<style scoped lang="scss" src="./SshHostModal.scss"></style>
