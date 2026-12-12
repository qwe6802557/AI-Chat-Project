<template>
  <Teleport to="body">
    <div
      v-if="appearanceStore.settingsOpen"
      class="settings-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="ERJ Code 外观与系统设置"
      @click.self="appearanceStore.closeSettings()"
    >
      <div class="settings-window">
        <aside class="settings-rail">
          <div class="rail-brand">
            <ErjBrandLogo size="sm" />
          </div>

          <div class="rail-search">
            <Search :size="13" :stroke-width="1.6" class="search-icon" />
            <input
              v-model="searchKeyword"
              type="text"
              class="search-input"
              placeholder="搜索设置"
            />
          </div>

          <div class="rail-scroll">
            <div class="rail-group-label">设置</div>
            <button
              v-for="item in NAV_ITEMS"
              :key="item.key"
              type="button"
              :class="['rail-item', { active: appearanceStore.activeSettingsSection === item.key }]"
              @click="appearanceStore.activeSettingsSection = item.key"
            >
              <component :is="item.icon" :size="14" :stroke-width="1.6" />
              <span>{{ item.label }}</span>
            </button>

            <div class="rail-group-label spaced">项目</div>
            <div
              v-for="proj in projectLabels"
              :key="proj"
              class="rail-project-item"
              :title="proj"
            >
              <Folder :size="13" :stroke-width="1.5" />
              <span>{{ proj }}</span>
            </div>
          </div>

          <div class="rail-footer mono-num">ERJ Code · Dual Theme</div>
        </aside>

        <section class="settings-main">
          <button
            type="button"
            class="close-btn"
            title="关闭设置 (Esc)"
            @click="appearanceStore.closeSettings()"
          >
            <X :size="16" :stroke-width="1.6" />
          </button>

          <div class="main-scroll">
            <div class="main-inner">
              <!-- 外观设置主视图（对齐 Antigravity 外观面板规范） -->
            <template v-if="appearanceStore.activeSettingsSection === 'appearance'">
              <header class="section-header">
                <h2 class="section-title">外观</h2>
                <p class="section-subtitle">设置智能体界面的主题和显示选项。</p>
              </header>

              <div v-if="matchesFilter('聊天 会话详情 执行详情')" class="settings-group">
                <div class="group-title">聊天</div>
                <div class="settings-card">
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">会话详情</div>
                      <div class="row-desc">选择会话中思维链与工具参数的默认展开方式。</div>
                    </div>
                    <div class="seg-pill-group">
                      <button
                        type="button"
                        :class="['seg-pill', { active: appearanceStore.sessionDetailMode === 'default' }]"
                        @click="appearanceStore.setSessionDetailMode('default')"
                      >
                        默认
                      </button>
                      <button
                        type="button"
                        :class="['seg-pill', { active: appearanceStore.sessionDetailMode === 'detailed' }]"
                        @click="appearanceStore.setSessionDetailMode('detailed')"
                      >
                        详细
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div v-if="matchesFilter('外观 主题 对比度 字体 大小')" class="settings-group">
                <div class="group-title">外观</div>
                <div class="settings-card">
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">主题</div>
                    </div>
                    <ThemeModeSegment tooltip-placement="top" />
                  </div>

                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">对比度</div>
                    </div>
                    <div class="seg-pill-group">
                      <button
                        type="button"
                        :class="['seg-pill', { active: appearanceStore.contrast === 'default' }]"
                        @click="appearanceStore.setContrast('default')"
                      >
                        默认
                      </button>
                      <button
                        type="button"
                        :class="['seg-pill', { active: appearanceStore.contrast === 'high' }]"
                        @click="appearanceStore.setContrast('high')"
                      >
                        高
                      </button>
                    </div>
                  </div>

                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">字体</div>
                    </div>
                    <select
                      class="pill-select"
                      :value="appearanceStore.uiFontPreset"
                      @change="handleFontChange"
                    >
                      <option value="Instrument Sans">Instrument Sans</option>
                      <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                      <option value="System UI">System UI</option>
                    </select>
                  </div>

                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">代码字体大小</div>
                    </div>
                    <select
                      class="pill-select mono-num"
                      :value="appearanceStore.codeFontSize"
                      @change="handleFontSizeChange"
                    >
                      <option :value="12">12px</option>
                      <option :value="13">13px</option>
                      <option :value="14">14px</option>
                      <option :value="15">15px</option>
                    </select>
                  </div>
                </div>
              </div>

              <div v-if="matchesFilter('浅色主题 背景 前景 强调色 预设')" class="settings-group">
                <div class="group-title">浅色主题</div>
                <div class="settings-card">
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">预设</div></div>
                    <span class="token-pill">默认浅色</span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">背景</div></div>
                    <span class="token-pill mono-num">
                      <span class="swatch" style="background: #FFFFFF; border-color: #CBD5E1" />
                      <span>#FFFFFF</span>
                    </span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">前景</div></div>
                    <span class="token-pill mono-num">
                      <span class="swatch" style="background: #0A0A0C" />
                      <span>#0A0A0C</span>
                    </span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">强调色</div></div>
                    <div class="accent-picker-row">
                      <button
                        v-for="hex in LIGHT_ACCENT_PRESETS"
                        :key="hex"
                        type="button"
                        :class="['accent-dot', { active: appearanceStore.lightAccent === hex }]"
                        :style="{ background: hex }"
                        :title="`切换浅色强调色 ${hex}`"
                        @click="appearanceStore.setAccentColor('light', hex)"
                      />
                      <span class="token-pill mono-num">
                        <span class="swatch" :style="{ background: appearanceStore.lightAccent }" />
                        <span>{{ appearanceStore.lightAccent }}</span>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="preview-toggle-row"
                    @click="showLightPreview = !showLightPreview"
                  >
                    <span>代码预览</span>
                    <ChevronRight :size="13" :class="['chevron', { open: showLightPreview }]" />
                  </button>
                  <ThemeCodePreviewBox v-if="showLightPreview" preview-mode="light" />
                </div>
              </div>

              <div v-if="matchesFilter('深色主题 曜石 背景 前景 强调色 预设')" class="settings-group">
                <div class="group-title">深色主题</div>
                <div class="settings-card">
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">预设</div></div>
                    <span class="token-pill">默认深色</span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">背景</div></div>
                    <span class="token-pill mono-num">
                      <span class="swatch" style="background: #070708; border-color: #323238" />
                      <span>#070708</span>
                    </span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">前景</div></div>
                    <span class="token-pill mono-num">
                      <span class="swatch" style="background: #FFFFFF; border-color: #CBD5E1" />
                      <span>#FFFFFF</span>
                    </span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">强调色</div></div>
                    <div class="accent-picker-row">
                      <button
                        v-for="hex in DARK_ACCENT_PRESETS"
                        :key="hex"
                        type="button"
                        :class="['accent-dot', { active: appearanceStore.darkAccent === hex }]"
                        :style="{ background: hex }"
                        :title="`切换深色强调色 ${hex}`"
                        @click="appearanceStore.setAccentColor('dark', hex)"
                      />
                      <span class="token-pill mono-num">
                        <span class="swatch" :style="{ background: appearanceStore.darkAccent }" />
                        <span>{{ appearanceStore.darkAccent }}</span>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="preview-toggle-row"
                    @click="showDarkPreview = !showDarkPreview"
                  >
                    <span>代码预览</span>
                    <ChevronRight :size="13" :class="['chevron', { open: showDarkPreview }]" />
                  </button>
                  <ThemeCodePreviewBox v-if="showDarkPreview" preview-mode="dark" />
                </div>
              </div>
            </template>

            <!-- 通用设置 -->
            <template v-else-if="appearanceStore.activeSettingsSection === 'general'">
              <header class="section-header">
                <h2 class="section-title">通用</h2>
                <p class="section-subtitle">管理工作区常规行为与会话默认模式。</p>
              </header>
              <div class="settings-group">
                <div class="group-title">工作台布局与执行模式</div>
                <div class="settings-card">
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">默认启动视图</div>
                      <div class="row-desc">全景协同聚焦宽幅 Agent 流与任务指挥舱；分屏审查适合代码 Diff 与 Git 交付。</div>
                    </div>
                    <div class="seg-pill-group">
                      <button
                        type="button"
                        :class="['seg-pill', { active: layoutStore.defaultViewMode === 'overview' }]"
                        @click="layoutStore.setDefaultViewMode('overview')"
                      >
                        全景协同
                      </button>
                      <button
                        type="button"
                        :class="['seg-pill', { active: layoutStore.defaultViewMode === 'split' }]"
                        @click="layoutStore.setDefaultViewMode('split')"
                      >
                        分屏审查
                      </button>
                    </div>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">默认运行模式</div>
                      <div class="row-desc">Agent 自主读写与测试；Plan 只读架构规划；Ask 只读代码问答。</div>
                    </div>
                    <div class="seg-pill-group">
                      <button
                        type="button"
                        :class="['seg-pill', { active: agentStore.mode === 'agent' }]"
                        @click="agentStore.mode = 'agent'"
                      >
                        Agent
                      </button>
                      <button
                        type="button"
                        :class="['seg-pill', { active: agentStore.mode === 'plan' }]"
                        @click="agentStore.mode = 'plan'"
                      >
                        Plan
                      </button>
                      <button
                        type="button"
                        :class="['seg-pill', { active: agentStore.mode === 'ask' }]"
                        @click="agentStore.mode = 'ask'"
                      >
                        Ask
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </template>

            <!-- 快捷键 -->
            <template v-else-if="appearanceStore.activeSettingsSection === 'shortcuts'">
              <header class="section-header">
                <h2 class="section-title">快捷键</h2>
                <p class="section-subtitle">ERJ Code 桌面工作台核心高频快捷操作。</p>
              </header>
              <div class="settings-group">
                <div class="group-title">全局与编辑器</div>
                <div class="settings-card">
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">打开 / 关闭外观设置</div></div>
                    <span class="token-pill mono-num">Ctrl + ,</span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">工作区文件与代码全文检索</div></div>
                    <span class="token-pill mono-num">Ctrl + K</span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">切换全景协同 / 分屏审查形态</div></div>
                    <span class="token-pill mono-num">Alt + 1 / Alt + 2</span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">展开 / 折叠底部集成终端</div></div>
                    <span class="token-pill mono-num">Ctrl + J</span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">保存当前文件微调</div></div>
                    <span class="token-pill mono-num">Ctrl + S</span>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy"><div class="row-title">在 Agent 输入框中引用文件</div></div>
                    <span class="token-pill mono-num">@filename</span>
                  </div>
                </div>
              </div>
            </template>

            <!-- 模型与自有 Key (BYOK) -->
            <template v-else-if="appearanceStore.activeSettingsSection === 'models'">
              <header class="section-header">
                <h2 class="section-title">模型与自有 Key (BYOK)</h2>
                <p class="section-subtitle">切换 ERJ 云端编码网关节点，或启用自有 OpenAI 兼容 API Key 直连。</p>
              </header>
              <div class="settings-group">
                <div class="group-title">ERJ 云端网关节点</div>
                <div class="settings-card">
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">当前服务地址</div>
                      <div class="row-desc mono-num">{{ authStore.apiBaseUrl }}</div>
                    </div>
                    <div class="seg-pill-group">
                      <button
                        type="button"
                        :class="['seg-pill', { active: authStore.apiBaseUrl === DEFAULT_CLOUD_API_BASE }]"
                        @click="authStore.switchApiBaseUrl(DEFAULT_CLOUD_API_BASE)"
                      >
                        线上云端
                      </button>
                      <button
                        type="button"
                        :class="['seg-pill', { active: authStore.apiBaseUrl === DEFAULT_LOCAL_API_BASE }]"
                        @click="authStore.switchApiBaseUrl(DEFAULT_LOCAL_API_BASE)"
                      >
                        本地 :3000
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div class="settings-group">
                <div class="group-title">自有 API Key 直连 (BYOK · 不消耗云端积分)</div>
                <div class="settings-card">
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">启用自有 Key 推理路由</div>
                      <div class="row-desc">开启后本地 Runtime 将直连您填写的 OpenAI 兼容接口（如 DeepSeek / OpenAI / OpenRouter）。</div>
                    </div>
                    <div class="seg-pill-group">
                      <button
                        type="button"
                        :class="['seg-pill', { active: !layoutStore.byokConfig.enabled }]"
                        @click="layoutStore.updateByokConfig({ enabled: false })"
                      >
                        云端网关
                      </button>
                      <button
                        type="button"
                        :class="['seg-pill', { active: layoutStore.byokConfig.enabled }]"
                        @click="layoutStore.updateByokConfig({ enabled: true })"
                      >
                        BYOK 直连
                      </button>
                    </div>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">接口 Base URL</div>
                      <div class="row-desc">支持标准 /v1 端点，自动拼接 /chat/completions。</div>
                    </div>
                    <input
                      type="text"
                      class="byok-input mono-num"
                      :value="layoutStore.byokConfig.baseUrl"
                      placeholder="https://api.deepseek.com/v1"
                      @input="
                        layoutStore.updateByokConfig({
                          baseUrl: ($event.target as HTMLInputElement).value,
                        })
                      "
                    />
                  </div>
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">API Key</div>
                      <div class="row-desc">仅保存在本机，不会上传至 ERJ 云端。</div>
                    </div>
                    <input
                      type="password"
                      class="byok-input mono-num"
                      :value="layoutStore.byokConfig.apiKey"
                      placeholder="sk-..."
                      @input="
                        layoutStore.updateByokConfig({
                          apiKey: ($event.target as HTMLInputElement).value,
                        })
                      "
                    />
                  </div>
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">自定义模型 ID</div>
                      <div class="row-desc">请求上游接口时透传的 model 字段名称。</div>
                    </div>
                    <input
                      type="text"
                      class="byok-input mono-num"
                      :value="layoutStore.byokConfig.modelId"
                      placeholder="deepseek-chat"
                      @input="
                        layoutStore.updateByokConfig({
                          modelId: ($event.target as HTMLInputElement).value,
                        })
                      "
                    />
                  </div>
                </div>
              </div>
            </template>

            <!-- 终端与安全 -->
            <template v-else>
              <header class="section-header">
                <h2 class="section-title">终端与安全</h2>
                <p class="section-subtitle">控制本地高危操作的人工审批（HITL）策略与终端配色。</p>
              </header>
              <div class="settings-group">
                <div class="group-title">安全审批策略</div>
                <div class="settings-card">
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">文件写入前逐次审批</div>
                      <div class="row-desc">开启后每次 edit_file / write_file 都会先挂起等待确认。</div>
                    </div>
                    <div class="seg-pill-group">
                      <button
                        type="button"
                        :class="['seg-pill', { active: !agentStore.requireEditApproval }]"
                        @click="agentStore.requireEditApproval = false"
                      >
                        自动
                      </button>
                      <button
                        type="button"
                        :class="['seg-pill', { active: agentStore.requireEditApproval }]"
                        @click="agentStore.requireEditApproval = true"
                      >
                        逐次确认
                      </button>
                    </div>
                  </div>
                  <div class="setting-row">
                    <div class="row-copy">
                      <div class="row-title">信任只读校验命令</div>
                      <div class="row-desc">允许 npm test / tsc --noEmit 等只读检查类命令免审批执行。</div>
                    </div>
                    <div class="seg-pill-group">
                      <button
                        type="button"
                        :class="['seg-pill', { active: !agentStore.trustReadonlyCommands }]"
                        @click="agentStore.trustReadonlyCommands = false"
                      >
                        每次审批
                      </button>
                      <button
                        type="button"
                        :class="['seg-pill', { active: agentStore.trustReadonlyCommands }]"
                        @click="agentStore.trustReadonlyCommands = true"
                      >
                        会话信任
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </template>
            </div>
          </div>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  ChevronRight,
  Cpu,
  Folder,
  Keyboard,
  Palette,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-vue-next'
import { DEFAULT_CLOUD_API_BASE, DEFAULT_LOCAL_API_BASE } from '@/api/request'
import ErjBrandLogo from '@/components/ErjBrandLogo.vue'
import ThemeModeSegment from '@/components/ThemeModeSegment.vue'
import { useAgentTaskStore } from '@/stores/agentTask'
import {
  type CodeFontSize,
  DARK_ACCENT_PRESETS,
  LIGHT_ACCENT_PRESETS,
  type UiFontPreset,
  useAppearanceStore,
} from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import ThemeCodePreviewBox from './ThemeCodePreviewBox.vue'

const appearanceStore = useAppearanceStore()
const authStore = useAuthStore()
const agentStore = useAgentTaskStore()
const workspaceStore = useWorkspaceStore()
const layoutStore = useWorkbenchLayoutStore()

const searchKeyword = ref('')
const showLightPreview = ref(false)
const showDarkPreview = ref(false)

const NAV_ITEMS = [
  { key: 'general', label: '通用', icon: SlidersHorizontal },
  { key: 'appearance', label: '外观', icon: Palette },
  { key: 'shortcuts', label: '快捷键', icon: Keyboard },
  { key: 'models', label: '模型与自有 Key', icon: Cpu },
  { key: 'terminal', label: '终端与安全', icon: ShieldCheck },
] as const

const projectLabels = computed(() => {
  const fromRecent = workspaceStore.recentWorkspaces.map(
    (dir) => dir.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || dir,
  )
  const list = [...new Set([workspaceStore.workspaceName, ...fromRecent])].filter(
    (name) => name && name !== '未打开工作区',
  )
  return list.length > 0 ? list.slice(0, 4) : ['aiChatProjects']
})

const matchesFilter = (keywords: string) => {
  const q = searchKeyword.value.trim().toLowerCase()
  if (!q) return true
  return keywords.toLowerCase().includes(q)
}

const handleFontChange = (e: Event) => {
  const value = (e.target as HTMLSelectElement).value as UiFontPreset
  appearanceStore.setUiFontPreset(value)
}

const handleFontSizeChange = (e: Event) => {
  const value = Number((e.target as HTMLSelectElement).value) as CodeFontSize
  appearanceStore.setCodeFontSize(value)
}

const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && appearanceStore.settingsOpen) {
    appearanceStore.closeSettings()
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
.settings-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: var(--erj-modal-backdrop);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px;
}

.settings-window {
  width: min(1040px, 100%);
  height: min(740px, 100%);
  border-radius: 16px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  box-shadow: var(--erj-shadow-modal);
  display: flex;
  overflow: hidden;
}

.settings-rail {
  width: 240px;
  flex-shrink: 0;
  background: var(--erj-rail-bg);
  border-right: 1px solid var(--erj-border);
  display: flex;
  flex-direction: column;
  padding: 14px 12px;
  gap: 10px;
}

.rail-brand {
  padding: 2px 4px 4px;
}

.rail-search {
  height: 32px;
  padding: 0 10px;
  border-radius: 9999px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  display: flex;
  align-items: center;
  gap: 7px;
}

.search-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.search-input {
  width: 100%;
  border: none;
  background: transparent;
  outline: none;
  font-size: 12.5px;
  color: var(--erj-ink-primary);
}

.rail-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rail-group-label {
  padding: 6px 10px 4px;
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-subtle);
}

.rail-group-label.spaced {
  margin-top: 10px;
}

.rail-item {
  height: 32px;
  padding: 0 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 13px;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 9px;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.rail-item:hover {
  background: var(--erj-surface-subtle);
}

.rail-item.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
  font-weight: 600;
}

.rail-project-item {
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  display: flex;
  align-items: center;
  gap: 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rail-footer {
  padding: 8px 10px 2px;
  font-size: 11px;
  color: var(--erj-ink-subtle);
  border-top: 1px solid var(--erj-border-hairline);
}

.settings-main {
  position: relative;
  flex: 1;
  min-width: 0;
  background: var(--erj-stage-bg);
  display: flex;
  flex-direction: column;
}

.close-btn {
  position: absolute;
  top: 14px;
  right: 16px;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 5;
}

.close-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.main-scroll {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  padding: 28px 44px 36px;
}

.main-inner {
  max-width: 660px;
  width: 100%;
}

.section-header {
  margin-bottom: 22px;
}

.section-title {
  margin: 0 0 6px;
  font-family: var(--erj-font-display);
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.section-subtitle {
  margin: 0;
  font-size: 13px;
  color: var(--erj-ink-muted);
}

.settings-group {
  margin-bottom: 22px;
}

.group-title {
  margin-bottom: 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
}

.settings-card {
  border-radius: 12px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  overflow: visible;
}

.setting-row {
  min-height: 50px;
  padding: 10px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  border-bottom: 1px solid var(--erj-border-hairline);
}

.setting-row:last-child {
  border-bottom: none;
}

.row-copy {
  min-width: 0;
}

.row-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.row-desc {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.seg-pill-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  flex-shrink: 0;
}

.seg-pill {
  height: 24px;
  padding: 0 11px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.seg-pill.active {
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  box-shadow: var(--erj-shadow-subtle);
}

:root[data-theme='dark'] .seg-pill.active {
  background: var(--erj-pill-active);
  color: #ffffff;
}

.pill-select {
  height: 28px;
  padding: 0 12px;
  border-radius: 9999px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  font-size: 12px;
  cursor: pointer;
}

.byok-input {
  width: 260px;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.byok-input:focus {
  border-color: var(--erj-accent);
}

.token-pill {
  height: 28px;
  padding: 0 11px;
  border-radius: 9999px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
}

.swatch {
  width: 12px;
  height: 12px;
  border-radius: 4px;
  border: 1px solid transparent;
  display: inline-block;
  flex-shrink: 0;
}

.accent-picker-row {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.accent-dot {
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
  transition: transform 0.14s ease;
}

.accent-dot:hover {
  transform: scale(1.12);
}

.accent-dot.active {
  box-shadow: 0 0 0 2px var(--erj-surface), 0 0 0 3.5px var(--erj-ink-primary);
}

.preview-toggle-row {
  width: 100%;
  height: 40px;
  padding: 0 16px;
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  display: flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}

.preview-toggle-row:hover {
  color: var(--erj-ink-primary);
}

.chevron {
  transition: transform 0.16s ease;
}

.chevron.open {
  transform: rotate(90deg);
}
</style>
