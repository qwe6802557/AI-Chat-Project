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
          <div class="rail-search">
            <Search :size="13" :stroke-width="1.55" class="search-icon" />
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
              <span>{{ item.label }}</span>
            </button>

            <div class="rail-group-label spaced">项目</div>
            <div
              v-for="proj in projectLabels"
              :key="proj"
              class="rail-project-item"
              :title="proj"
            >
              <span>{{ proj }}</span>
            </div>
          </div>
        </aside>

        <section class="settings-main">
          <button
            type="button"
            class="close-btn"
            title="关闭设置 (Esc)"
            @click="appearanceStore.closeSettings()"
          >
            <X :size="15.5" :stroke-width="1.55" />
          </button>

          <div class="main-scroll">
            <div class="main-inner">
              <!-- 外观设置主视图（1:1 对齐 Antigravity 外观面板规范） -->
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
                      <div class="popover-host">
                        <button
                          type="button"
                          class="token-pill uniform clickable"
                          @click="toggleMenu('font')"
                        >
                          <span class="pill-value">{{ appearanceStore.uiFontPreset }}</span>
                          <ChevronDown :size="12.5" :stroke-width="1.55" class="pill-caret" />
                        </button>
                        <div v-if="openMenu === 'font'" class="menu-popover">
                          <button
                            v-for="preset in UI_FONT_OPTIONS"
                            :key="preset"
                            type="button"
                            :class="['menu-opt', { active: appearanceStore.uiFontPreset === preset }]"
                            @click="pickFont(preset)"
                          >
                            {{ preset }}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">字体大小</div>
                      </div>
                      <div class="popover-host">
                        <button
                          type="button"
                          class="token-pill uniform clickable mono-num"
                          @click="toggleMenu('fontSize')"
                        >
                          <span class="pill-value">{{ appearanceStore.codeFontSize }}px</span>
                          <ChevronDown :size="12.5" :stroke-width="1.55" class="pill-caret" />
                        </button>
                        <div v-if="openMenu === 'fontSize'" class="menu-popover">
                          <button
                            v-for="sz in CODE_FONT_SIZES"
                            :key="sz"
                            type="button"
                            :class="['menu-opt', 'mono-num', { active: appearanceStore.codeFontSize === sz }]"
                            @click="pickFontSize(sz)"
                          >
                            {{ sz }}px
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div v-if="matchesFilter('浅色主题 背景 前景 强调色 预设')" class="settings-group">
                  <div class="group-title">浅色主题</div>
                  <div class="settings-card">
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">预设</div></div>
                      <span class="token-pill uniform">
                        <span>默认浅色</span>
                        <ChevronDown :size="12.5" :stroke-width="1.55" class="pill-caret" />
                      </span>
                    </div>
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">背景</div></div>
                      <span class="token-pill uniform mono-num">
                        <span class="swatch-pair">
                          <span class="swatch" style="background: #FFFFFF; border-color: #CBD5E1" />
                          <span>#FFFFFF</span>
                        </span>
                      </span>
                    </div>
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">前景</div></div>
                      <span class="token-pill uniform mono-num">
                        <span class="swatch-pair">
                          <span class="swatch" style="background: #0A0A0C" />
                          <span>#0A0A0C</span>
                        </span>
                      </span>
                    </div>
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">强调色</div></div>
                      <div class="popover-host">
                        <button
                          type="button"
                          class="token-pill uniform clickable mono-num"
                          title="点击切换浅色强调色预设"
                          @click="toggleMenu('lightAccent')"
                        >
                          <span class="swatch-pair">
                            <span class="swatch" :style="{ background: appearanceStore.lightAccent }" />
                            <span>{{ appearanceStore.lightAccent }}</span>
                          </span>
                          <ChevronDown :size="12" :stroke-width="1.55" class="pill-caret" />
                        </button>
                        <div v-if="openMenu === 'lightAccent'" class="accent-popover">
                          <button
                            v-for="hex in LIGHT_ACCENT_PRESETS"
                            :key="hex"
                            type="button"
                            :class="['accent-dot', { active: appearanceStore.lightAccent === hex }]"
                            :style="{ background: hex }"
                            :title="hex"
                            @click="pickAccent('light', hex)"
                          />
                        </div>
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
                      <span class="token-pill uniform">
                        <span>默认深色</span>
                        <ChevronDown :size="12.5" :stroke-width="1.55" class="pill-caret" />
                      </span>
                    </div>
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">背景</div></div>
                      <span class="token-pill uniform mono-num">
                        <span class="swatch-pair">
                          <span class="swatch" style="background: #070708; border-color: #323238" />
                          <span>#070708</span>
                        </span>
                      </span>
                    </div>
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">前景</div></div>
                      <span class="token-pill uniform mono-num">
                        <span class="swatch-pair">
                          <span class="swatch" style="background: #FFFFFF; border-color: #CBD5E1" />
                          <span>#FFFFFF</span>
                        </span>
                      </span>
                    </div>
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">强调色</div></div>
                      <div class="popover-host">
                        <button
                          type="button"
                          class="token-pill uniform clickable mono-num"
                          title="点击切换深色强调色预设"
                          @click="toggleMenu('darkAccent')"
                        >
                          <span class="swatch-pair">
                            <span class="swatch" :style="{ background: appearanceStore.darkAccent }" />
                            <span>{{ appearanceStore.darkAccent }}</span>
                          </span>
                          <ChevronDown :size="12" :stroke-width="1.55" class="pill-caret" />
                        </button>
                        <div v-if="openMenu === 'darkAccent'" class="accent-popover">
                          <button
                            v-for="hex in DARK_ACCENT_PRESETS"
                            :key="hex"
                            type="button"
                            :class="['accent-dot', { active: appearanceStore.darkAccent === hex }]"
                            :style="{ background: hex }"
                            :title="hex"
                            @click="pickAccent('dark', hex)"
                          />
                        </div>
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
                        <div class="row-desc">全景视图聚焦对话流与右侧概览；分屏视图适合代码 Diff 与 Git 提交。</div>
                      </div>
                      <div class="seg-pill-group">
                        <button
                          type="button"
                          :class="['seg-pill', { active: layoutStore.defaultViewMode === 'overview' }]"
                          @click="layoutStore.setDefaultViewMode('overview')"
                        >
                          全景视图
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

                <div v-if="matchesFilter('通用 版本 更新 安装包 下载 erj code')" class="settings-group">
                  <div class="group-title">应用版本与更新</div>
                  <div class="settings-card">
                    <div class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">当前客户端版本</div>
                        <div class="row-desc mono-num">{{ versionStatusText }}</div>
                      </div>
                      <div class="version-actions">
                        <button
                          type="button"
                          class="token-pill clickable"
                          :disabled="checkingVersion"
                          @click="handleCheckVersion"
                        >
                          {{ checkingVersion ? '检测中...' : '检查更新' }}
                        </button>
                        <button
                          type="button"
                          class="token-pill clickable"
                          @click="handleOpenInstallerDownload"
                        >
                          下载安装包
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
                      <div class="row-copy"><div class="row-title">切换全景视图 / 分屏审查</div></div>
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
                      <div class="row-copy"><div class="row-title">在输入框中引用文件</div></div>
                      <span class="token-pill mono-num">@filename</span>
                    </div>
                  </div>
                </div>
              </template>

              <!-- 模型与自有 Key (BYOK) -->
              <template v-else-if="appearanceStore.activeSettingsSection === 'models'">
                <header class="section-header">
                  <h2 class="section-title">模型与自有 Key</h2>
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
                  <div class="group-title">Plan / Agent 双模型编排</div>
                  <div class="settings-card">
                    <div class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">按执行模式自动切换模型</div>
                        <div class="row-desc">开启后 Plan 架构规划自动选用高推理模型，批准转入 Agent 执行时自动切换至高速编码模型。</div>
                      </div>
                      <div class="seg-pill-group">
                        <button
                          type="button"
                          :class="['seg-pill', { active: !layoutStore.dualModelConfig.enabled }]"
                          @click="layoutStore.updateDualModelConfig({ enabled: false })"
                        >
                          单模型
                        </button>
                        <button
                          type="button"
                          :class="['seg-pill', { active: layoutStore.dualModelConfig.enabled }]"
                          @click="layoutStore.updateDualModelConfig({ enabled: true })"
                        >
                          双模型联动
                        </button>
                      </div>
                    </div>

                    <div v-if="layoutStore.dualModelConfig.enabled" class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">规划模型（Plan）</div>
                        <div class="row-desc">负责只读代码检索与结构化架构蓝图设计。</div>
                      </div>
                      <div class="popover-host">
                        <button
                          type="button"
                          class="token-pill uniform clickable"
                          @click="toggleMenu('plannerModel')"
                        >
                          <span class="pill-value">{{ plannerModelLabel }}</span>
                          <ChevronDown :size="12.5" :stroke-width="1.55" class="pill-caret" />
                        </button>
                        <div v-if="openMenu === 'plannerModel'" class="menu-popover model-pop-scroll">
                          <button
                            v-for="m in cloudModelOptions"
                            :key="`plan-${m.value}`"
                            type="button"
                            :class="[
                              'menu-opt',
                              { active: layoutStore.dualModelConfig.plannerModelId === m.value },
                            ]"
                            @click="pickDualModel('planner', m.value)"
                          >
                            {{ m.label }}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div v-if="layoutStore.dualModelConfig.enabled" class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">执行模型（Agent / Ask）</div>
                        <div class="row-desc">负责按蓝图精准改码、执行工具与诊断自愈。</div>
                      </div>
                      <div class="popover-host">
                        <button
                          type="button"
                          class="token-pill uniform clickable"
                          @click="toggleMenu('executorModel')"
                        >
                          <span class="pill-value">{{ executorModelLabel }}</span>
                          <ChevronDown :size="12.5" :stroke-width="1.55" class="pill-caret" />
                        </button>
                        <div v-if="openMenu === 'executorModel'" class="menu-popover model-pop-scroll">
                          <button
                            v-for="m in cloudModelOptions"
                            :key="`exec-${m.value}`"
                            type="button"
                            :class="[
                              'menu-opt',
                              { active: layoutStore.dualModelConfig.executorModelId === m.value },
                            ]"
                            @click="pickDualModel('executor', m.value)"
                          >
                            {{ m.label }}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="settings-group">
                  <div class="group-title">自有 API Key 直连 (BYOK · 不消耗云端积分)</div>
                  <div class="settings-card">
                    <div class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">推理路由</div>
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
                  <p class="section-subtitle">控制本地高危操作的人工确认策略与终端默认行为。</p>
                </header>
                <div class="settings-group">
                  <div class="group-title">写后静态诊断与自愈门禁</div>
                  <div class="settings-card">
                    <div class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">自动类型与语法诊断自愈</div>
                        <div class="row-desc">Agent 改写代码收尾前自动运行最近子包 type-check / 语法校验，报错时最多自动修复 2 轮。</div>
                      </div>
                      <div class="seg-pill-group">
                        <button
                          type="button"
                          :class="['seg-pill', { active: layoutStore.postEditDiagnosticsEnabled }]"
                          @click="layoutStore.setPostEditDiagnosticsEnabled(true)"
                        >
                          开启
                        </button>
                        <button
                          type="button"
                          :class="['seg-pill', { active: !layoutStore.postEditDiagnosticsEnabled }]"
                          @click="layoutStore.setPostEditDiagnosticsEnabled(false)"
                        >
                          关闭
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="settings-group">
                  <div class="group-title">权限</div>
                  <div class="settings-card">
                    <div class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">本机执行权限</div>
                        <div class="row-desc">{{ activePermissionDesc }}</div>
                      </div>
                      <div class="popover-host">
                        <button
                          type="button"
                          class="token-pill uniform clickable"
                          @click="toggleMenu('permissionMode')"
                        >
                          <span class="pill-value">{{ activePermissionLabel }}</span>
                          <ChevronDown :size="12.5" :stroke-width="1.55" class="pill-caret" />
                        </button>
                        <div v-if="openMenu === 'permissionMode'" class="menu-popover perm-popover">
                          <button
                            v-for="opt in PERMISSION_MODE_OPTIONS"
                            :key="opt.value"
                            type="button"
                            :class="['menu-opt', 'perm-opt', { active: agentStore.permissionMode === opt.value }]"
                            @click="pickPermissionMode(opt.value)"
                          >
                            <span class="perm-opt-title">{{ opt.label }}</span>
                            <span class="perm-opt-desc">{{ opt.shortDesc }}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div
                      class="setting-row"
                      :class="{ 'is-overridden': agentStore.permissionMode === 'turbo' }"
                    >
                      <div class="row-copy">
                        <div class="row-title">文件写入前逐次确认</div>
                        <div class="row-desc">
                          {{
                            agentStore.permissionMode === 'turbo'
                              ? '完全访问模式已接管，文件改写自动放行并保留 Checkpoint 回滚。'
                              : '开启后每次 edit_file / write_file 都会先挂起等待确认。'
                          }}
                        </div>
                      </div>
                      <div class="seg-pill-group">
                        <button
                          type="button"
                          :class="['seg-pill', { active: !agentStore.requireEditApproval }]"
                          @click="agentStore.setRequireEditApproval(false)"
                        >
                          自动
                        </button>
                        <button
                          type="button"
                          :class="['seg-pill', { active: agentStore.requireEditApproval }]"
                          @click="agentStore.setRequireEditApproval(true)"
                        >
                          逐次确认
                        </button>
                      </div>
                    </div>

                    <div
                      class="setting-row"
                      :class="{ 'is-overridden': agentStore.permissionMode === 'turbo' }"
                    >
                      <div class="row-copy">
                        <div class="row-title">信任只读校验命令</div>
                        <div class="row-desc">
                          {{
                            agentStore.permissionMode === 'turbo'
                              ? '完全访问模式已自动允许全部常规终端命令与 MCP 工具调用。'
                              : '在受控审批下允许 git / npm test / dir / ls 等只读命令免确认执行。'
                          }}
                        </div>
                      </div>
                      <div class="seg-pill-group">
                        <button
                          type="button"
                          :class="['seg-pill', { active: !agentStore.trustReadonlyCommands }]"
                          @click="agentStore.setTrustReadonlyCommands(false)"
                        >
                          每次确认
                        </button>
                        <button
                          type="button"
                          :class="['seg-pill', { active: agentStore.trustReadonlyCommands }]"
                          @click="agentStore.setTrustReadonlyCommands(true)"
                        >
                          自动放行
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
import { ChevronDown, ChevronRight, Search, X } from 'lucide-vue-next'
import type { ExecutionPermissionMode } from '../../../../../electron/ipc/protocol'
import { DEFAULT_CLOUD_API_BASE, DEFAULT_LOCAL_API_BASE } from '@/api/request'
import {
  type AppVersionCheckResult,
  CURRENT_APP_VERSION,
  checkDesktopVersion,
} from '@/api/version'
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

type SettingsPopoverKey =
  | 'font'
  | 'fontSize'
  | 'lightAccent'
  | 'darkAccent'
  | 'plannerModel'
  | 'executorModel'
  | 'permissionMode'

const searchKeyword = ref('')
const showLightPreview = ref(false)
const showDarkPreview = ref(false)
const openMenu = ref<SettingsPopoverKey | null>(null)
const checkingVersion = ref(false)
const versionCheckError = ref('')
const latestVersionInfo = ref<AppVersionCheckResult | null>(null)

const versionStatusText = computed(() => {
  if (versionCheckError.value) {
    return `ERJ Code v${CURRENT_APP_VERSION} · 检测失败：${versionCheckError.value}`
  }
  if (!latestVersionInfo.value) {
    return `ERJ Code v${CURRENT_APP_VERSION} · Windows x64 桌面编码智能体`
  }
  const info = latestVersionInfo.value
  if (info.hasUpdate) {
    return `发现新版本 v${info.latestVersion}（当前 v${info.currentVersion} · ${info.packageSize}）`
  }
  return `当前已是最新版本 v${info.latestVersion}（${info.packageSize}）`
})

const handleCheckVersion = async () => {
  if (checkingVersion.value) return
  checkingVersion.value = true
  versionCheckError.value = ''
  try {
    latestVersionInfo.value = await checkDesktopVersion()
  } catch (err) {
    versionCheckError.value = err instanceof Error ? err.message : '网络异常'
  } finally {
    checkingVersion.value = false
  }
}

const handleOpenInstallerDownload = () => {
  const url =
    latestVersionInfo.value?.downloadUrl ||
    `${authStore.apiBaseUrl}/downloads/ERJ-Code-latest-Setup.exe`
  window.open(url, '_blank', 'noopener,noreferrer')
}

const UI_FONT_OPTIONS: UiFontPreset[] = ['Instrument Sans', 'Plus Jakarta Sans', 'System UI']
const CODE_FONT_SIZES: CodeFontSize[] = [12, 14, 16]

const PERMISSION_MODE_OPTIONS: Array<{
  value: ExecutionPermissionMode
  label: string
  shortDesc: string
  detailDesc: string
}> = [
  {
    value: 'strict',
    label: '严格确认',
    shortDesc: '写文件、终端命令与 MCP 工具均逐次人工审批',
    detailDesc: '严格确认：除工作区只读检索外，文件改写、所有终端命令与 MCP 工具调用均须人工确认。',
  },
  {
    value: 'balanced',
    label: '受控审批',
    shortDesc: '文件改写与只读检查自动放行，其余命令审批',
    detailDesc: '受控审批：工作区内文件写入与只读检查自动放行，其余命令与外部 MCP 工具需审批。',
  },
  {
    value: 'turbo',
    label: '完全访问',
    shortDesc: '自动执行不再询问',
    detailDesc: '完全访问：自动执行不再询问，自动允许文件写入、常规终端命令与 MCP 工具（仅拦截磁盘格式化/关机等极端毁灭命令）。',
  },
]

const activePermissionOption = computed(
  () =>
    PERMISSION_MODE_OPTIONS.find((item) => item.value === agentStore.permissionMode) ||
    PERMISSION_MODE_OPTIONS[1],
)
const activePermissionLabel = computed(() => activePermissionOption.value.label)
const activePermissionDesc = computed(() => activePermissionOption.value.detailDesc)

const pickPermissionMode = (mode: ExecutionPermissionMode) => {
  agentStore.setPermissionMode(mode)
  openMenu.value = null
}

const NAV_ITEMS = [
  { key: 'general', label: '通用' },
  { key: 'appearance', label: '外观' },
  { key: 'shortcuts', label: '快捷键' },
  { key: 'models', label: '模型' },
  { key: 'terminal', label: '终端与安全' },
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

const toggleMenu = (key: SettingsPopoverKey) => {
  openMenu.value = openMenu.value === key ? null : key
}

const pickAccent = (mode: 'light' | 'dark', hex: string) => {
  appearanceStore.setAccentColor(mode, hex)
  openMenu.value = null
}

const pickFont = (preset: UiFontPreset) => {
  appearanceStore.setUiFontPreset(preset)
  openMenu.value = null
}

const pickFontSize = (size: CodeFontSize) => {
  appearanceStore.setCodeFontSize(size)
  openMenu.value = null
}

const cloudModelOptions = computed(() =>
  agentStore.models.map((m) => ({
    label: m.plazaMeta?.shortName || m.modelName || m.modelId,
    value: m.modelId,
  })),
)

const plannerModelLabel = computed(() => {
  const id = layoutStore.dualModelConfig.plannerModelId
  const hit = cloudModelOptions.value.find((m) => m.value === id)
  return hit?.label || id || '自动选择'
})

const executorModelLabel = computed(() => {
  const id = layoutStore.dualModelConfig.executorModelId
  const hit = cloudModelOptions.value.find((m) => m.value === id)
  return hit?.label || id || '自动选择'
})

const pickDualModel = (role: 'planner' | 'executor', modelId: string) => {
  if (role === 'planner') {
    layoutStore.updateDualModelConfig({ plannerModelId: modelId })
  } else {
    layoutStore.updateDualModelConfig({ executorModelId: modelId })
  }
  openMenu.value = null
}

const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && appearanceStore.settingsOpen) {
    if (openMenu.value) {
      openMenu.value = null
    } else {
      appearanceStore.closeSettings()
    }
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
  padding: 24px;
}

.settings-window {
  width: min(1120px, 100%);
  height: min(760px, 100%);
  border-radius: 12px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  box-shadow: var(--erj-shadow-modal);
  display: flex;
  overflow: hidden;
}

.settings-rail {
  width: 224px;
  flex-shrink: 0;
  background: var(--erj-rail-bg);
  border-right: none;
  display: flex;
  flex-direction: column;
  padding: 14px 0 12px;
  gap: 12px;
}

:root[data-theme='dark'] .settings-rail {
  border-right: 1px solid var(--erj-border-hairline);
}

.rail-search {
  margin: 0 12px;
  height: 32px;
  padding: 0 11px;
  border-radius: 9999px;
  border: 1px solid transparent;
  background: var(--erj-surface-subtle);
  display: flex;
  align-items: center;
  gap: 7px;
  flex-shrink: 0;
}

.rail-search:focus-within {
  border-color: var(--erj-border);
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
  width: 100%;
  overflow-y: auto;
  padding: 0 12px;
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
  min-height: 31px;
  padding: 4px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: calc(var(--erj-font-size, 14px) - 0.5px);
  font-weight: 400;
  display: flex;
  align-items: center;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.rail-item:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.rail-item.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.rail-project-item {
  height: 29px;
  padding: 0 10px;
  border-radius: 7px;
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  display: flex;
  align-items: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
  right: 18px;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 7px;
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
  padding: 32px 44px 44px;
}

.main-scroll::-webkit-scrollbar-track {
  margin-block: 8px;
}

.main-inner {
  max-width: 600px;
  width: 100%;
  margin: 0 auto;
}

.section-header {
  margin-bottom: 22px;
}

.section-title {
  margin: 0 0 6px;
  font-family: var(--erj-font-display);
  font-size: 21px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.section-subtitle {
  margin: 0;
  font-size: var(--erj-font-size-sm, 12.5px);
  color: var(--erj-ink-muted);
}

.settings-group {
  margin-bottom: 22px;
}

.group-title {
  margin-bottom: 8px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
}

.settings-card {
  border-radius: 12px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  overflow: visible;
}

.setting-row {
  min-height: 48px;
  padding: 9px 16px;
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
  font-size: var(--erj-font-size, 14px);
  font-weight: 400;
  color: var(--erj-ink-primary);
}

.row-desc {
  margin-top: 2px;
  font-size: calc(var(--erj-font-size-sm, 12.5px) - 0.5px);
  color: var(--erj-ink-muted);
}

.seg-pill-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border-hairline);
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

.popover-host {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

.menu-popover {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  min-width: 152px;
  padding: 4px;
  border-radius: 10px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  box-shadow: var(--erj-shadow-floating);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 30;
}

.model-pop-scroll {
  max-height: 240px;
  overflow-y: auto;
}

.menu-opt {
  height: 28px;
  padding: 0 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}

.menu-opt:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.menu-opt.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.perm-popover {
  min-width: 268px;
}

.perm-opt {
  height: auto;
  padding: 7px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  white-space: normal;
}

.perm-opt-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.perm-opt-desc {
  font-size: 11px;
  line-height: 1.4;
  color: var(--erj-ink-muted);
}

.setting-row.is-overridden {
  opacity: 0.62;
}

.pill-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
  flex-shrink: 0;
}

.token-pill.uniform {
  width: 152px;
  justify-content: space-between;
}

.token-pill.clickable {
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.token-pill.clickable:hover {
  border-color: var(--erj-border);
}

.token-pill.clickable:disabled {
  opacity: 0.6;
  cursor: wait;
}

.version-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.swatch-pair {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.pill-caret {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.swatch {
  width: 12px;
  height: 12px;
  border-radius: 3.5px;
  border: 1px solid transparent;
  display: inline-block;
  flex-shrink: 0;
}

.accent-popover {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  padding: 7px 9px;
  border-radius: 10px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  box-shadow: var(--erj-shadow-floating);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  z-index: 30;
}

.accent-dot {
  width: 18px;
  height: 18px;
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
  height: 38px;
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
