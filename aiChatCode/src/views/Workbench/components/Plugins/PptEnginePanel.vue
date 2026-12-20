<template>
  <section class="ppt-panel">
    <header class="ppt-header">
      <div class="head-left">
        <PluginIconTile icon="presentation" size="lg" />
        <div>
          <div class="title-line">
            <h2 class="panel-title">ERJ PPT 引擎</h2>
            <span class="micro-badge">
              <span :class="['micro-dot', isEnabled ? 'dot-ok' : 'dot-off']" />
              <span>{{ isEnabled ? '已启用' : '已停用' }}</span>
            </span>
          </div>
          <p class="panel-sub">
            云端 Slide DSL 双轨渲染原生 .pptx 与 16:9 交互放映 · 新建 30 积分 · 单页重绘 5 积分 · 换肤与编辑 0 积分
          </p>
        </div>
      </div>

      <div class="head-actions">
        <button
          type="button"
          :class="['switch-btn', { on: isEnabled }]"
          role="switch"
          :aria-checked="isEnabled"
          :title="isEnabled ? '停用 PPT 插件工具注入' : '启用 PPT 插件工具注入'"
          @click="toggleEnabled"
        >
          <span :class="['switch-thumb', { on: isEnabled }]" />
        </button>
        <button type="button" class="cta-ghost" @click="presentationStore.openStudio('brand')">
          品牌 Kit
        </button>
        <button type="button" class="cta-primary" @click="showComposer = !showComposer">
          <Plus :size="14" :stroke-width="1.75" />
          <span>新建 PPT</span>
        </button>
      </div>
    </header>

    <!-- 快捷创作参数发起条 -->
    <form v-if="showComposer" class="composer-box" @submit.prevent="submitCreatePrompt">
      <div class="composer-grid">
        <div class="field-group span-2">
          <label class="field-label">演示文稿主题</label>
          <input
            v-model="draftTopic"
            type="text"
            class="field-input"
            placeholder="例如：把当前仓库架构与 ERJ Code 插件中心设计做成技术评审 PPT"
            required
          />
        </div>
        <div class="field-group">
          <label class="field-label">目标受众</label>
          <input
            v-model="draftAudience"
            type="text"
            class="field-input"
            placeholder="如：研发团队 / 管理层"
          />
        </div>
        <div class="field-group">
          <label class="field-label">期望页数</label>
          <select v-model="draftSlideCount" class="field-input mono-num">
            <option :value="6">6 页（精简）</option>
            <option :value="10">10 页（标准）</option>
            <option :value="14">14 页（详尽）</option>
          </select>
        </div>
      </div>
      <div class="composer-foot">
        <span class="composer-hint">将切回对话舞台并带入默认风格偏好，结合工作区源码调用 generate_presentation。</span>
        <div class="composer-btns">
          <button type="button" class="cta-ghost" @click="showComposer = false">取消</button>
          <button type="submit" class="cta-primary" :disabled="!draftTopic.trim() || !isEnabled">
            带入对话生成
          </button>
        </div>
      </div>
    </form>

    <!-- 默认风格偏好（与 Agent 工具调用透传联动） -->
    <section class="section-block">
      <div class="section-head">
        <h3 class="section-title">默认视觉偏好</h3>
        <span class="section-meta mono-num">自动透传至 generate_presentation</span>
      </div>

      <div class="prefs-row">
        <div class="swatch-list">
          <button
            v-for="theme in presentationStore.themes"
            :key="theme.id"
            type="button"
            :class="['theme-chip', { active: stylePref.theme === theme.id }]"
            :title="theme.description"
            @click="updatePref({ theme: theme.id })"
          >
            <span class="theme-dot" :style="{ background: theme.accent }" />
            <span>{{ theme.label }}</span>
          </button>
        </div>

        <div class="pref-selects">
          <label class="mini-field">
            <span>配图档位</span>
            <select
              class="mini-select"
              :value="stylePref.visualMode || 'editorial'"
              @change="(e) => updatePref({ visualMode: (e.target as HTMLSelectElement).value as 'none' | 'editorial' | 'showcase' })"
            >
              <option value="none">纯矢量</option>
              <option value="editorial">精装配图</option>
              <option value="showcase">画报配图</option>
            </select>
          </label>
          <label class="mini-field">
            <span>信息密度</span>
            <select
              class="mini-select"
              :value="stylePref.density || 'executive'"
              @change="(e) => updatePref({ density: (e.target as HTMLSelectElement).value as 'executive' | 'detailed' })"
            >
              <option value="executive">高管精简</option>
              <option value="detailed">深度研报</option>
            </select>
          </label>
        </div>
      </div>
    </section>

    <!-- 我的演示文稿列表 -->
    <section class="section-block">
      <div class="section-head">
        <h3 class="section-title">
          我的演示文稿
          <span class="count-num mono-num">{{ presentationStore.presentations.length }}</span>
        </h3>
        <button type="button" class="text-link" @click="presentationStore.refreshAll()">
          刷新
        </button>
      </div>

      <div v-if="presentationStore.lastError" class="error-banner">
        {{ presentationStore.lastError }}
      </div>

      <div v-if="presentationStore.loadingList" class="skel-stack">
        <div v-for="n in 3" :key="n" class="skel-row" />
      </div>

      <div v-else-if="presentationStore.presentations.length > 0" class="deck-list">
        <article
          v-for="item in presentationStore.presentations"
          :key="item.presentationId"
          class="deck-row"
        >
          <div class="deck-copy">
            <div class="deck-title-line">
              <span class="deck-title">{{ item.title }}</span>
              <span class="micro-badge mono-num">v{{ item.version }}</span>
              <span class="deck-meta mono-num">
                <span class="theme-dot" :style="{ background: item.accentColor || '#2563EB' }" />
                {{ item.themeLabel || item.theme }} · {{ item.slideCount }} 页 · {{ formatTime(item.updatedAt || item.createdAt) }}
              </span>
            </div>
            <p v-if="item.subtitle" class="deck-sub">{{ item.subtitle }}</p>
          </div>

          <div class="deck-actions">
            <button type="button" class="row-btn" @click="presentationStore.openStudio('preview', item)">
              预览
            </button>
            <button
              v-if="item.downloadUrl"
              type="button"
              class="row-btn"
              @click="handleDownload(item.downloadUrl)"
            >
              下载
            </button>
            <button type="button" class="row-btn" @click="presentationStore.openStudio('retheme', item)">
              换肤
            </button>
            <button type="button" class="row-btn" @click="presentationStore.openStudio('edit', item)">
              微调
            </button>
            <button type="button" class="row-btn" @click="presentationStore.openStudio('revisual', item)">
              配图
            </button>
            <button type="button" class="row-btn" @click="handleAgentPatch(item)">
              改页
            </button>
            <span class="action-sep" aria-hidden="true" />
            <button
              type="button"
              class="row-btn danger"
              @click="handleDelete(item)"
            >
              删除
            </button>
          </div>
        </article>
      </div>

      <div v-else class="empty-state">
        <Presentation :size="22" :stroke-width="1.45" class="empty-icon" />
        <p class="empty-title">还没有生成的演示文稿</p>
        <p class="empty-sub">点击右上角「新建 PPT」发起创作，或在对话中直接说明需要汇报的主题。</p>
      </div>
    </section>

    <PptStudioDrawer />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Plus, Presentation } from 'lucide-vue-next'
import type {
  SharedPptStylePreference,
  SharedPresentationSummary,
} from '../../../../../electron/ipc/protocol'
import { usePluginsStore } from '@/stores/plugins'
import { usePresentationStore } from '@/stores/presentation'
import PluginIconTile from './PluginIconTile.vue'
import PptStudioDrawer from './PptStudioDrawer.vue'

const emit = defineEmits<{
  'apply-skill': [prompt: string]
}>()

const pluginsStore = usePluginsStore()
const presentationStore = usePresentationStore()

const showComposer = ref(false)
const draftTopic = ref('')
const draftAudience = ref('产品与研发团队')
const draftSlideCount = ref(10)

const isEnabled = computed(() => pluginsStore.isPluginEnabled('erj-ppt'))
const stylePref = computed(() => pluginsStore.pptStylePref)

const toggleEnabled = async () => {
  try {
    await pluginsStore.setPluginEnabled('erj-ppt', !isEnabled.value)
    message.success(!isEnabled.value ? '已停用 ERJ PPT 引擎工具注入' : '已启用 ERJ PPT 引擎')
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '更新状态失败')
  }
}

const updatePref = async (patch: Partial<SharedPptStylePreference>) => {
  try {
    await pluginsStore.updatePptStylePref(patch)
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '保存默认偏好失败')
  }
}

const submitCreatePrompt = () => {
  const topic = draftTopic.value.trim()
  if (!topic) return
  const theme = presentationStore.themes.find((t) => t.id === stylePref.value.theme)
  const prompt = [
    `请使用 generate_presentation 工具为我生成一份 ${draftSlideCount.value} 页原生 PPT 演示文稿：`,
    `- 主题：${topic}`,
    draftAudience.value.trim() ? `- 目标受众：${draftAudience.value.trim()}` : '',
    `- 视觉主题：${theme?.label || '建筑画廊蓝'}（${stylePref.value.theme || 'editorial_cobalt'}）`,
    `- 配图档位：${stylePref.value.visualMode || 'editorial'} · 密度：${stylePref.value.density || 'executive'}`,
    '请先结合当前工作区内容提炼结构化大纲与真实数据（严禁捏造），再调用 mode="create" 生成并汇报下载链接。',
  ]
    .filter(Boolean)
    .join('\n')
  showComposer.value = false
  draftTopic.value = ''
  emit('apply-skill', prompt)
}

const handleAgentPatch = (item: SharedPresentationSummary) => {
  emit(
    'apply-skill',
    `请基于已有演示文稿《${item.title}》（basePresentationId="${item.presentationId}"，当前 v${item.version}，共 ${item.slideCount} 页），使用 generate_presentation 的 mode="patch" 按我的要求进行局部修订：`,
  )
}

const handleDownload = async (rawUrl: string) => {
  const url = presentationStore.resolveAbsoluteUrl(rawUrl)
  if (!url) return
  if (window.erjCodeAPI?.openExternalUrl) {
    await window.erjCodeAPI.openExternalUrl(url)
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

const handleDelete = async (item: SharedPresentationSummary) => {
  try {
    await presentationStore.deletePresentation(item.presentationId)
    message.success(`已删除「${item.title}」`)
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '删除失败')
  }
}

const formatTime = (iso?: string): string => {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const d = new Date(ts)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${min}`
}

onMounted(() => {
  void presentationStore.refreshAll()
})
</script>

<style scoped>
.ppt-panel {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.ppt-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--erj-border-hairline);
}

.head-left {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.title-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.panel-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.panel-sub {
  margin: 3px 0 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.switch-btn {
  width: 32px;
  height: 18px;
  border-radius: 999px;
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-bg-well);
  position: relative;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.switch-btn.on {
  background: var(--erj-cta-bg);
  border-color: var(--erj-cta-bg);
}

.switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--erj-ink-muted);
  transition: transform 0.14s ease, background-color 0.14s ease;
}

.switch-thumb.on {
  transform: translateX(14px);
  background: var(--erj-cta-ink);
}

.composer-box {
  padding: 16px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-well);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.composer-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.span-2 {
  grid-column: span 2;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  font-size: 11.5px;
  font-weight: 550;
  color: var(--erj-ink-secondary);
}

.field-input {
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  font-size: 12.5px;
}

.composer-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.composer-hint {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.composer-btns {
  display: flex;
  gap: 8px;
}

.section-block {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.section-meta,
.count-num {
  font-size: 11.5px;
  font-weight: 450;
  color: var(--erj-ink-muted);
}

.prefs-row {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.swatch-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.theme-chip {
  height: 28px;
  padding: 0 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.theme-chip:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.theme-chip.active {
  border-color: var(--erj-cta-bg);
  background: var(--erj-bg-active);
  color: var(--erj-ink-primary);
  font-weight: 550;
}

.theme-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

.pref-selects {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.mini-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.mini-select {
  height: 28px;
  padding: 0 26px 0 9px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background-color: var(--erj-bg-well);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238A94A6' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 8px center;
  appearance: none;
  color: var(--erj-ink-primary);
  font-size: 12px;
  cursor: pointer;
}

select.field-input {
  padding-right: 28px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238A94A6' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 10px center;
  appearance: none;
  cursor: pointer;
}

.deck-list {
  border-top: 1px solid var(--erj-border-hairline);
}

.deck-row {
  padding: 12px 2px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.deck-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.deck-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.deck-title {
  font-size: 13.5px;
  font-weight: 550;
  color: var(--erj-ink-primary);
}

.deck-meta {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.deck-sub {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.deck-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.row-btn {
  height: 26px;
  padding: 0 8px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  cursor: pointer;
}

.row-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.row-btn.danger {
  color: var(--erj-ink-muted);
}

.row-btn.danger:hover {
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
}

.action-sep {
  width: 1px;
  height: 12px;
  background: var(--erj-border-default);
  margin: 0 2px;
}

.micro-badge {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.micro-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
}

.dot-ok {
  background: var(--erj-mint);
}

.dot-off {
  background: var(--erj-ink-subtle);
}

.cta-primary {
  height: 32px;
  padding: 0 13px;
  border: 1px solid var(--erj-cta-bg);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
  font-size: 12.5px;
  font-weight: 550;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}

.cta-primary:disabled {
  background: var(--erj-cta-disabled-bg);
  border-color: transparent;
  color: var(--erj-cta-disabled-ink);
  cursor: not-allowed;
}

.cta-ghost {
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  cursor: pointer;
}

.cta-ghost:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.text-link {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  cursor: pointer;
}

.text-link:hover {
  color: var(--erj-ink-primary);
}

.error-banner {
  padding: 10px 12px;
  border: 1px solid var(--erj-coral-border);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
  font-size: 12.5px;
}

.skel-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skel-row {
  height: 48px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-bg-hover);
}

.empty-state {
  padding: 40px 16px;
  border-top: 1px solid var(--erj-border-hairline);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-align: center;
}

.empty-icon {
  color: var(--erj-ink-subtle);
}

.empty-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 550;
  color: var(--erj-ink-primary);
}

.empty-sub {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

@media (max-width: 768px) {
  .ppt-header,
  .deck-row {
    flex-direction: column;
    align-items: flex-start;
  }

  .composer-grid {
    grid-template-columns: 1fr;
  }

  .span-2 {
    grid-column: span 1;
  }
}
</style>
