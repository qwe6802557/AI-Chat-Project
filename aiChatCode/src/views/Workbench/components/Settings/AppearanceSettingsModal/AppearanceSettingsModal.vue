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
      <div class="settings-window" @pointerdown="handleWindowPointerDown">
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

            <template v-if="projectItems.length > 0">
              <div class="rail-group-label spaced">项目</div>
              <button
                v-for="proj in projectItems"
                :key="proj.rootPath"
                type="button"
                class="rail-project-item"
                :title="proj.rootPath"
                @click="handleSelectProjectFromRail(proj.rootPath)"
              >
                <span>{{ proj.name }}</span>
              </button>
            </template>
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

                <div class="theme-palettes" :class="{ 'is-dark-first': appearanceStore.isDark }">
                <div v-if="matchesFilter('浅色主题 背景 前景 强调色 预设')" class="settings-group palette-light">
                  <div class="group-title">浅色主题</div>
                  <div class="settings-card">
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">预设</div></div>
                      <span class="token-pill uniform">
                        <span>默认浅色</span>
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
                          <span class="swatch" style="background: #0B1220; border-color: #64748B" />
                          <span>#0B1220</span>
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

                <div v-if="matchesFilter('深色主题 曜石 背景 前景 强调色 预设')" class="settings-group palette-dark">
                  <div class="group-title">深色主题</div>
                  <div class="settings-card">
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">预设</div></div>
                      <span class="token-pill uniform">
                        <span>曜石石墨</span>
                      </span>
                    </div>
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">背景</div></div>
                      <span class="token-pill uniform mono-num">
                        <span class="swatch-pair">
                          <span class="swatch" style="background: #070709; border-color: rgba(255,255,255,0.22)" />
                          <span>#070709</span>
                        </span>
                      </span>
                    </div>
                    <div class="setting-row">
                      <div class="row-copy"><div class="row-title">前景</div></div>
                      <span class="token-pill uniform mono-num">
                        <span class="swatch-pair">
                          <span class="swatch" style="background: #F4F4F6; border-color: rgba(255,255,255,0.28)" />
                          <span>#F4F4F6</span>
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
                </div>
                <div
                  v-if="
                    searchKeyword.trim() &&
                    !matchesFilter('聊天 会话详情 执行详情') &&
                    !matchesFilter('外观 主题 对比度 字体 大小') &&
                    !matchesFilter('浅色主题 背景 前景 强调色 预设') &&
                    !matchesFilter('深色主题 曜石 背景 前景 强调色 预设')
                  "
                  class="empty-filter-hint"
                >
                  当前「外观」分组无匹配设置项，可切换左侧分类或清空搜索词。
                </div>
              </template>

              <!-- 通用设置 -->
              <template v-else-if="appearanceStore.activeSettingsSection === 'general'">
                <header class="section-header">
                  <h2 class="section-title">通用</h2>
                  <p class="section-subtitle">管理工作区常规行为、当前模式与桌面客户端版本。</p>
                </header>
                <div
                  v-if="matchesFilter('通用 布局 启动视图 全景 分屏 运行模式 agent plan ask')"
                  class="settings-group"
                >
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
                        <div class="row-title">当前运行模式</div>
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
                          v-if="updateStore.status === 'downloaded'"
                          type="button"
                          class="token-pill primary clickable"
                          @click="handleInstallUpdate"
                        >
                          立即安装并重启
                        </button>
                        <button
                          v-else-if="updateStore.isDownloading"
                          type="button"
                          class="token-pill clickable"
                          @click="handleCancelUpdateDownload"
                        >
                          取消下载
                        </button>
                        <button
                          v-else-if="updateStore.hasUpdate && updateStore.isDesktopUpdaterReady"
                          type="button"
                          class="token-pill primary clickable"
                          @click="handleStartUpdateDownload"
                        >
                          立即下载更新
                        </button>
                        <button
                          type="button"
                          class="token-pill clickable"
                          :disabled="updateStore.status === 'checking' || updateStore.isDownloading"
                          @click="handleCheckVersion"
                        >
                          {{ updateStore.status === 'checking' ? '检测中...' : '检查更新' }}
                        </button>
                        <button
                          type="button"
                          class="token-pill clickable"
                          @click="handleOpenInstallerDownload"
                        >
                          浏览器下载
                        </button>
                      </div>
                    </div>

                    <div v-if="updateStore.isDownloading" class="update-detail-panel">
                      <div class="update-progress-track">
                        <div
                          class="update-progress-fill"
                          :style="{ width: `${updateStore.downloadPercent}%` }"
                        />
                      </div>
                      <div class="update-progress-meta mono-num">
                        <span>{{ downloadProgressSummary }}</span>
                        <span>{{ updateStore.downloadPercent }}%</span>
                      </div>
                    </div>

                    <div
                      v-else-if="updateStore.status === 'downloaded'"
                      class="update-detail-panel is-ready"
                    >
                      <div class="update-verified-line mono-num">
                        SHA-256 完整性校验已通过
                        <span v-if="updateStore.downloadedSha256">
                          · {{ updateStore.downloadedSha256.slice(0, 12) }}…
                        </span>
                      </div>
                      <div class="update-verified-tip">
                        点击「立即安装并重启」后，将自动释放后台运行时并拉起安装包覆盖升级。
                      </div>
                    </div>

                    <div
                      v-if="updateStore.hasUpdate && updateStore.latestInfo?.releaseNotes?.length"
                      class="update-notes-panel"
                    >
                      <div class="update-notes-head">
                        <span>v{{ updateStore.latestInfo.latestVersion }} 更新内容</span>
                        <span v-if="updateStore.isForceUpdate" class="update-force-tag">
                          建议立即升级
                        </span>
                      </div>
                      <ul class="update-notes-list">
                        <li
                          v-for="(note, idx) in updateStore.latestInfo.releaseNotes"
                          :key="idx"
                        >
                          {{ note }}
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
                <div
                  v-if="
                    searchKeyword.trim() &&
                    !matchesFilter('通用 布局 启动视图 全景 分屏 运行模式 agent plan ask') &&
                    !matchesFilter('通用 版本 更新 安装包 下载 erj code')
                  "
                  class="empty-filter-hint"
                >
                  当前「通用」分组无匹配设置项，可切换左侧分类或清空搜索词。
                </div>
              </template>

              <!-- 快捷键 -->
              <template v-else-if="appearanceStore.activeSettingsSection === 'shortcuts'">
                <header class="section-header">
                  <h2 class="section-title">快捷键</h2>
                  <p class="section-subtitle">ERJ Code 桌面工作台核心高频快捷操作。</p>
                </header>
                <div
                  v-if="matchesFilter('快捷键 全局 编辑器 设置 检索 命令面板 新建会话 打开项目 终端 分屏 缩放 保存 引用')"
                  class="settings-group"
                >
                  <div class="group-title">全局与编辑器</div>
                  <div class="settings-card">
                    <div v-for="sc in SHORTCUT_ITEMS" :key="sc.title" class="setting-row">
                      <div class="row-copy"><div class="row-title">{{ sc.title }}</div></div>
                      <span class="token-pill mono-num">{{ sc.keys }}</span>
                    </div>
                  </div>
                </div>
                <div v-else class="empty-filter-hint">
                  当前「快捷键」分组无匹配设置项，可切换左侧分类或清空搜索词。
                </div>
              </template>

              <!-- 模型与自有 Key (BYOK) -->
              <template v-else-if="appearanceStore.activeSettingsSection === 'models'">
                <header class="section-header">
                  <h2 class="section-title">模型与自有 Key</h2>
                  <p class="section-subtitle">切换 ERJ 云端编码网关节点，或启用自有 OpenAI 兼容 API Key 直连。</p>
                </header>
                <div v-if="matchesFilter('模型 网关 节点 服务地址 云端 本地')" class="settings-group">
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
                          @click="handleSwitchGatewayNode(DEFAULT_CLOUD_API_BASE, '线上云端')"
                        >
                          线上云端
                        </button>
                        <button
                          type="button"
                          :class="['seg-pill', { active: authStore.apiBaseUrl === DEFAULT_LOCAL_API_BASE }]"
                          @click="handleSwitchGatewayNode(DEFAULT_LOCAL_API_BASE, '本地 :3000')"
                        >
                          本地 :3000
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div v-if="matchesFilter('模型 双模型 编排 规划 执行 plan agent')" class="settings-group">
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

                <div v-if="matchesFilter('模型 自有 api key byok base url deepseek openai')" class="settings-group">
                  <div class="group-title">自有 API Key 直连 (BYOK · 不消耗云端积分)</div>
                  <div class="settings-card">
                    <div class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">推理路由</div>
                        <div class="row-desc">开启后本地运行引擎将直连你填写的 OpenAI 兼容接口（外部 Key 不耗云端积分；ERJ <code>sk-erj-*</code> 密钥按账户积分计费）。</div>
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
                    <div class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">ERJ 个人密钥快捷签发</div>
                        <div class="row-desc">使用当前登录 ERJ 账号直接签发个人 sk-erj-* 密钥并自动回填到 BYOK 配置，便于验证开放网关或复制给外部工具。</div>
                      </div>
                      <button
                        type="button"
                        class="token-pill clickable quick-issue-byok-btn"
                        :disabled="issuingByokKey"
                        @click="handleQuickIssueByokKey"
                      >
                        <KeyRound :size="12.5" :stroke-width="1.6" />
                        <span>{{ issuingByokKey ? '签发中...' : '使用当前 ERJ 账号快捷签发' }}</span>
                      </button>
                    </div>
                    <div v-if="issuedByokNotice" ref="issuedBannerRef" class="issued-key-banner">
                      <div class="issued-key-copy">
                        <div class="issued-key-title">
                          已签发密钥 <code>{{ issuedByokNotice.keyPrefix }}</code>（仅显示这一次明文）
                        </div>
                        <code class="issued-key-plain mono-num">{{ issuedByokNotice.plainKey }}</code>
                      </div>
                      <div class="issued-key-actions">
                        <button
                          type="button"
                          class="token-pill clickable"
                          @click="handleCopyIssuedByokKey"
                        >
                          <Copy :size="12" :stroke-width="1.6" />
                          <span>复制</span>
                        </button>
                        <button
                          type="button"
                          class="token-pill clickable"
                          @click="issuedByokNotice = null"
                        >
                          关闭
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                <div
                  v-if="
                    searchKeyword.trim() &&
                    !matchesFilter('模型 网关 节点 服务地址 云端 本地') &&
                    !matchesFilter('模型 双模型 编排 规划 执行 plan agent') &&
                    !matchesFilter('模型 自有 api key byok base url deepseek openai')
                  "
                  class="empty-filter-hint"
                >
                  当前「模型」分组无匹配设置项，可切换左侧分类或清空搜索词。
                </div>
              </template>

              <!-- 终端与安全 -->
              <template v-else>
                <header class="section-header">
                  <h2 class="section-title">终端与安全</h2>
                  <p class="section-subtitle">控制本地高危操作的人工确认策略与终端默认行为。</p>
                </header>
                <div v-if="matchesFilter('终端 安全 诊断 静态 自愈 type-check 语法')" class="settings-group">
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

                <div v-if="matchesFilter('终端 安全 权限 审批 严格 受控 完全访问 写入 只读 命令')" class="settings-group">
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
                          :disabled="agentStore.permissionMode === 'turbo'"
                          :class="['seg-pill', { active: !agentStore.requireEditApproval }]"
                          @click="agentStore.setRequireEditApproval(false)"
                        >
                          自动
                        </button>
                        <button
                          type="button"
                          :disabled="agentStore.permissionMode === 'turbo'"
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
                          :disabled="agentStore.permissionMode === 'turbo'"
                          :class="['seg-pill', { active: !agentStore.trustReadonlyCommands }]"
                          @click="agentStore.setTrustReadonlyCommands(false)"
                        >
                          每次确认
                        </button>
                        <button
                          type="button"
                          :disabled="agentStore.permissionMode === 'turbo'"
                          :class="['seg-pill', { active: agentStore.trustReadonlyCommands }]"
                          @click="agentStore.setTrustReadonlyCommands(true)"
                        >
                          自动放行
                        </button>
                      </div>
                    </div>

                    <div class="setting-row is-column">
                      <div class="row-copy full-width">
                        <div class="row-title">
                          持久化细粒度规则
                          <span class="mono-num rule-path-tag">{{ persistedRules.displayPath }}</span>
                        </div>
                        <div class="row-desc">
                          重启与新会话自动生效；拒绝规则压制一切允许与完全访问模式，Agent 无法篡改此文件。
                        </div>
                      </div>

                      <div class="rule-tags-wrap">
                        <span
                          v-for="rule in persistedRules.allow"
                          :key="`allow-${rule}`"
                          class="perm-rule-chip is-allow mono-num"
                        >
                          <span class="chip-kind">允许</span>
                          <span>{{ rule }}</span>
                          <button
                            type="button"
                            class="chip-del-btn"
                            title="移除该规则"
                            @click="handleRemovePermissionRule('allow', rule)"
                          >
                            ×
                          </button>
                        </span>
                        <span
                          v-for="rule in persistedRules.deny"
                          :key="`deny-${rule}`"
                          class="perm-rule-chip is-deny mono-num"
                        >
                          <span class="chip-kind">拒绝</span>
                          <span>{{ rule }}</span>
                          <button
                            type="button"
                            class="chip-del-btn"
                            title="移除该规则"
                            @click="handleRemovePermissionRule('deny', rule)"
                          >
                            ×
                          </button>
                        </span>
                        <span
                          v-if="persistedRules.allow.length === 0 && persistedRules.deny.length === 0"
                          class="empty-rules-hint"
                        >
                          {{ securityLoading ? '正在加载规则…' : '暂无持久化规则，可在审批卡片点击「始终允许」或在下方手工添加' }}
                        </span>
                      </div>

                      <div class="rule-add-bar">
                        <div class="seg-pill-group">
                          <button
                            type="button"
                            :class="['seg-pill', { active: newRuleList === 'allow' }]"
                            @click="newRuleList = 'allow'"
                          >
                            允许
                          </button>
                          <button
                            type="button"
                            :class="['seg-pill', { active: newRuleList === 'deny' }]"
                            @click="newRuleList = 'deny'"
                          >
                            拒绝
                          </button>
                        </div>
                        <input
                          v-model="newRuleInput"
                          type="text"
                          class="rule-text-input mono-num"
                          placeholder="如 run_command(npx vitest*) 或 run_command(git push --force*)"
                          @keydown.enter="handleAddPermissionRule"
                        />
                        <button
                          type="button"
                          class="token-pill clickable"
                          :disabled="!newRuleInput.trim()"
                          @click="handleAddPermissionRule"
                        >
                          添加
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  v-if="matchesFilter('终端 安全 脱敏 secret 密钥 沙箱 sandbox docker 隔离 离线 网络')"
                  class="settings-group"
                >
                  <div class="group-title">脱敏与执行沙箱</div>
                  <div class="settings-card">
                    <div class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">工具输出 Secret 自动脱敏</div>
                        <div class="row-desc">
                          在流式终端、步骤卡片、溢写落盘、LLM 上下文与浏览器日志出口自动打码私钥、sk-*、ghp_*、Bearer/JWT 与数据库密码。
                        </div>
                      </div>
                      <div class="seg-pill-group">
                        <button
                          type="button"
                          :class="['seg-pill', { active: agentStore.secretRedactionEnabled }]"
                          @click="agentStore.setSecretRedactionEnabled(true)"
                        >
                          开启
                        </button>
                        <button
                          type="button"
                          :class="['seg-pill', { active: !agentStore.secretRedactionEnabled }]"
                          @click="agentStore.setSecretRedactionEnabled(false)"
                        >
                          关闭
                        </button>
                      </div>
                    </div>

                    <div class="setting-row is-column">
                      <div class="setting-row-inline">
                        <div class="row-copy">
                          <div class="row-title">OS 级命令执行沙箱</div>
                          <div class="row-desc">
                            隔离 run_command 子进程环境与写入边界；显式启用但后端不可用时采用 Fail-Closed 拒绝裸机降级。
                          </div>
                        </div>
                        <div class="seg-pill-group">
                          <button
                            type="button"
                            :class="['seg-pill', { active: agentStore.sandboxMode === 'off' }]"
                            @click="agentStore.setSandboxMode('off')"
                          >
                            关闭
                          </button>
                          <button
                            type="button"
                            :class="['seg-pill', { active: agentStore.sandboxMode === 'workspace-write' }]"
                            @click="agentStore.setSandboxMode('workspace-write')"
                          >
                            工作区沙箱
                          </button>
                          <button
                            type="button"
                            :class="['seg-pill', { active: agentStore.sandboxMode === 'docker' }]"
                            @click="agentStore.setSandboxMode('docker')"
                          >
                            Docker 隔离
                          </button>
                        </div>
                      </div>

                      <div v-if="sandboxCapabilities" class="sandbox-probe-box">
                        <div class="sandbox-probe-badges">
                          <span
                            :class="[
                              'probe-pill',
                              sandboxCapabilities.workspaceWriteAvailable ? 'is-ok' : 'is-warn',
                            ]"
                          >
                            本机：{{ sandboxCapabilities.workspaceWriteBackendLabel }}
                          </span>
                          <span
                            :class="[
                              'probe-pill',
                              sandboxCapabilities.dockerAvailable ? 'is-ok' : 'is-muted',
                            ]"
                          >
                            Docker：{{ sandboxCapabilities.dockerAvailable ? '守护进程就绪' : '未运行' }}
                          </span>
                        </div>
                        <p
                          v-for="(note, idx) in sandboxCapabilities.notes"
                          :key="idx"
                          class="sandbox-probe-note"
                        >
                          {{ note }}
                        </p>
                      </div>
                    </div>

                    <div v-if="agentStore.sandboxMode !== 'off'" class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">沙箱内网络访问</div>
                        <div class="row-desc">
                          macOS Seatbelt / Linux bwrap / Docker 模式下可关闭网络彻底阻断数据外发。
                        </div>
                      </div>
                      <div class="seg-pill-group">
                        <button
                          type="button"
                          :class="['seg-pill', { active: agentStore.sandboxAllowNetwork }]"
                          @click="agentStore.setSandboxAllowNetwork(true)"
                        >
                          允许联网
                        </button>
                        <button
                          type="button"
                          :class="['seg-pill', { active: !agentStore.sandboxAllowNetwork }]"
                          @click="agentStore.setSandboxAllowNetwork(false)"
                        >
                          离线隔离
                        </button>
                      </div>
                    </div>

                    <div v-if="agentStore.sandboxMode === 'docker'" class="setting-row">
                      <div class="row-copy">
                        <div class="row-title">Docker 沙箱基础镜像</div>
                        <div class="row-desc">
                          以只挂载当前工作区为 /workspace、2G 内存与 128 PID 上限运行命令。
                        </div>
                      </div>
                      <input
                        :value="agentStore.sandboxDockerImage"
                        type="text"
                        class="rule-text-input mono-num docker-image-input"
                        placeholder="node:22-alpine"
                        @change="agentStore.setSandboxDockerImage(($event.target as HTMLInputElement).value)"
                      />
                    </div>
                  </div>
                </div>
                <div
                  v-if="
                    searchKeyword.trim() &&
                    !matchesFilter('终端 安全 诊断 静态 自愈 type-check 语法') &&
                    !matchesFilter('终端 安全 权限 审批 严格 受控 完全访问 写入 只读 命令') &&
                    !matchesFilter('终端 安全 脱敏 secret 密钥 沙箱 sandbox docker 隔离 离线 网络')
                  "
                  class="empty-filter-hint"
                >
                  当前「终端与安全」分组无匹配设置项，可切换左侧分类或清空搜索词。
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
import { ChevronDown, ChevronRight, Copy, KeyRound, Search, X } from 'lucide-vue-next'
import ThemeModeSegment from '@/components/ThemeModeSegment.vue'
import ThemeCodePreviewBox from '../ThemeCodePreviewBox.vue'
import { useAppearanceSettingsModal } from './AppearanceSettingsModal'

const {
  NAV_ITEMS,
  SHORTCUT_ITEMS,
  UI_FONT_OPTIONS,
  CODE_FONT_SIZES,
  LIGHT_ACCENT_PRESETS,
  DARK_ACCENT_PRESETS,
  PERMISSION_MODE_OPTIONS,
  DEFAULT_CLOUD_API_BASE,
  DEFAULT_LOCAL_API_BASE,
  appearanceStore,
  updateStore,
  authStore,
  agentStore,
  layoutStore,
  searchKeyword,
  showLightPreview,
  showDarkPreview,
  openMenu,
  issuingByokKey,
  issuedByokNotice,
  issuedBannerRef,
  versionStatusText,
  downloadProgressSummary,
  activePermissionLabel,
  activePermissionDesc,
  persistedRules,
  sandboxCapabilities,
  securityLoading,
  newRuleList,
  newRuleInput,
  projectItems,
  cloudModelOptions,
  plannerModelLabel,
  executorModelLabel,
  handleCheckVersion,
  handleStartUpdateDownload,
  handleCancelUpdateDownload,
  handleInstallUpdate,
  handleOpenInstallerDownload,
  pickPermissionMode,
  handleAddPermissionRule,
  handleRemovePermissionRule,
  handleSelectProjectFromRail,
  handleSwitchGatewayNode,
  handleQuickIssueByokKey,
  handleCopyIssuedByokKey,
  handleWindowPointerDown,
  matchesFilter,
  toggleMenu,
  pickAccent,
  pickFont,
  pickFontSize,
  pickDualModel,
} = useAppearanceSettingsModal()
</script>

<style scoped lang="scss" src="./AppearanceSettingsModal.scss"></style>
