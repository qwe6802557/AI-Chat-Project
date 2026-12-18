<template>
  <section class="panel-root">
    <header class="section-header">
      <div class="header-copy">
        <h2 class="section-title">工程技能</h2>
        <p class="section-subtitle">
          按需加载 .agents/skills 与全局技能，不污染基础上下文。
        </p>
      </div>
      <button
        type="button"
        class="ghost-btn"
        :disabled="ecosystemStore.loading"
        @click="handleRefresh"
      >
        <RefreshCw :size="13" :stroke-width="1.6" />
        <span>重新扫描</span>
      </button>
    </header>

    <!-- Frontmatter 语法或路径越权诊断提示（零静默吞错） -->
    <div v-if="ecosystemStore.skillDiagnostics.length > 0" class="diag-list">
      <div
        v-for="diag in ecosystemStore.skillDiagnostics"
        :key="`${diag.scope}:${diag.relativePath}`"
        class="diag-row"
      >
        <span class="diag-path mono-num">{{ diag.relativePath }}</span>
        <span class="diag-reason">{{ diag.reason }}</span>
      </div>
    </div>

    <!-- 工作区 & 全局已发现的 SKILL.md 列表 -->
    <div class="group-block">
      <div class="group-head">
        <span class="group-title">已发现 SKILL.md（{{ ecosystemStore.workspaceSkills.length }}）</span>
      </div>

      <div v-if="ecosystemStore.workspaceSkills.length > 0" class="rows-list">
        <div
          v-for="skill in ecosystemStore.workspaceSkills"
          :key="`${skill.scope}:${skill.name}`"
          class="skill-block"
        >
          <div class="skill-row">
            <div class="skill-copy">
              <div class="skill-head">
                <span class="skill-cmd mono-num">/{{ skill.name }}</span>
                <span class="scope-tag">{{ skill.scope === 'workspace' ? '工作区' : '全局' }}</span>
                <span v-if="skill.mode" class="mode-tag mono-num">
                  {{ skill.mode.toUpperCase() }}
                </span>
                <span v-if="skill.resourceFiles.length > 0" class="meta-count mono-num">
                  {{ skill.resourceFiles.length }} 参考文件
                </span>
              </div>
              <p class="skill-desc">{{ skill.description }}</p>
              <div class="skill-path mono-num">{{ skill.relativePath }}</div>
            </div>

            <div class="skill-actions">
              <button
                type="button"
                class="row-btn"
                @click="toggleInspect(skill.name)"
              >
                {{ inspectedName === skill.name ? '收起' : '查看正文' }}
              </button>
              <button
                type="button"
                class="apply-btn"
                @click="handleApplyDiscoveredSkill(skill)"
              >
                填入输入框
              </button>
            </div>
          </div>

          <div
            v-if="inspectedName === skill.name && ecosystemStore.inspectedSkill"
            class="skill-preview"
          >
            <div
              v-if="ecosystemStore.inspectedSkill.resourceFiles.length > 0"
              class="resource-strip mono-num"
            >
              <span>附属文件：</span>
              <span>{{ ecosystemStore.inspectedSkill.resourceFiles.join(' · ') }}</span>
            </div>
            <pre class="preview-pre mono-num">{{ ecosystemStore.inspectedSkill.body || '(空正文)' }}</pre>
          </div>
        </div>
      </div>

      <div v-else class="empty-state">
        <div class="empty-top">
          <span class="empty-title">当前工作区未发现 .agents/skills/*/SKILL.md</span>
          <button type="button" class="row-btn" @click="copyTemplate">
            <Copy :size="11.5" :stroke-width="1.6" />
            <span>复制模板</span>
          </button>
        </div>
        <pre class="template-pre mono-num">{{ SKILL_TEMPLATE }}</pre>
      </div>
    </div>

    <!-- 内置快捷斜杠指令 -->
    <div class="group-block">
      <div class="group-head">
        <span class="group-title">内置快捷指令（{{ BUILTIN_SLASH_SKILLS.length }}）</span>
      </div>
      <div class="rows-list">
        <div
          v-for="skill in BUILTIN_SLASH_SKILLS"
          :key="skill.command"
          class="skill-block"
        >
          <div class="skill-row">
            <div class="skill-copy">
              <div class="skill-head">
                <span class="skill-cmd mono-num">{{ skill.command }}</span>
                <span class="builtin-title">{{ skill.title }}</span>
                <span v-if="skill.recommendedMode" class="mode-tag mono-num">
                  {{ skill.recommendedMode.toUpperCase() }}
                </span>
              </div>
              <p class="skill-desc">{{ skill.description }}</p>
            </div>

            <button
              type="button"
              class="apply-btn"
              @click="emit('apply-builtin-skill', skill)"
            >
              填入输入框
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { message } from 'ant-design-vue'
import { Copy, RefreshCw } from 'lucide-vue-next'
import type { DiscoveredSkillSummary } from '../../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'
import {
  BUILTIN_SLASH_SKILLS,
  type SlashSkillItem,
} from '@/stores/workbenchLayout'

const SKILL_TEMPLATE = `---
name: my-skill
description: 简明说明此技能的触发场景与目标
mode: plan
---

# 执行规范
- 修改前先核实相关源码
- 完成后运行单元测试验证`

const emit = defineEmits<{
  'apply-builtin-skill': [skill: SlashSkillItem]
  'apply-discovered-skill': [skill: DiscoveredSkillSummary]
}>()

const ecosystemStore = useEcosystemStore()
const inspectedName = ref<string | null>(null)

const handleRefresh = async () => {
  try {
    const catalog = await ecosystemStore.refreshSkills()
    if (catalog) {
      message.success(`扫描完成：发现 ${catalog.skills.length} 项可用技能`)
    } else {
      message.info('当前处于离线预览模式，使用内置示例技能清单')
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '扫描工作区技能失败')
  }
}

const toggleInspect = async (name: string) => {
  if (inspectedName.value === name) {
    inspectedName.value = null
    ecosystemStore.clearInspectedSkill()
    return
  }
  try {
    await ecosystemStore.inspectSkill(name)
    inspectedName.value = name
  } catch (err) {
    message.error(err instanceof Error ? err.message : '读取技能正文失败')
  }
}

const handleApplyDiscoveredSkill = (skill: DiscoveredSkillSummary) => {
  emit('apply-discovered-skill', skill)
}

const copyTemplate = async () => {
  try {
    await navigator.clipboard.writeText(SKILL_TEMPLATE)
    message.success('已复制 SKILL.md 模板')
  } catch {
    message.info('请手动复制下方 SKILL.md 模板')
  }
}
</script>

<style scoped>
.panel-root {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.header-copy {
  min-width: 0;
}

.section-title {
  margin: 0 0 4px;
  font-family: var(--erj-font-display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.section-subtitle {
  margin: 0;
  font-size: var(--erj-font-size-sm, 12.5px);
  color: var(--erj-ink-muted);
}

.ghost-btn {
  height: 30px;
  padding: 0 11px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}

.ghost-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.diag-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.diag-row {
  padding: 8px 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-coral-border);
  background: var(--erj-coral-soft);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.diag-path {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-coral);
}

.diag-reason {
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
}

.group-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.group-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
}

.rows-list {
  border-top: 1px solid var(--erj-border-hairline);
}

.skill-block {
  border-bottom: 1px solid var(--erj-border-hairline);
}

.skill-row {
  padding: 11px 2px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.skill-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.skill-head {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.skill-cmd {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.builtin-title {
  font-size: 12.5px;
  font-weight: 450;
  color: var(--erj-ink-secondary);
}

.scope-tag,
.mode-tag {
  font-size: 10.5px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
}

.meta-count {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.skill-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
  line-height: 1.5;
}

.skill-path {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.skill-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.row-btn,
.apply-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  white-space: nowrap;
}

.row-btn {
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
}

.row-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.apply-btn {
  border: 1px solid var(--erj-border-default);
  background: transparent;
  color: var(--erj-ink-secondary);
  transition: background-color 0.11s var(--erj-ease-fast), border-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.apply-btn:hover {
  border-color: var(--erj-border-strong);
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.skill-preview {
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-code);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.resource-strip {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.preview-pre,
.template-pre {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--erj-ink-secondary);
  white-space: pre-wrap;
  max-height: 220px;
  overflow-y: auto;
}

.empty-state {
  padding: 14px 16px;
  border-radius: 9px;
  border: 1px dashed var(--erj-border);
  background: var(--erj-rail-bg);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.empty-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.empty-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}
</style>
