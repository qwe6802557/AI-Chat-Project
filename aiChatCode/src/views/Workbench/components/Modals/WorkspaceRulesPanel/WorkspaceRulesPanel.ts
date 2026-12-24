import { computed, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import type {
  DiscoveredRuleSummary,
  RuleScope,
  RuleTriggerMode,
} from '../../../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useWorkspaceStore } from '@/stores/workspace'

/** 规则触发模式筛选键 */
export type RuleFilterValue = 'all' | RuleTriggerMode

export const TRIGGER_FILTERS: Array<{ value: RuleFilterValue; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'always_on', label: '常驻' },
  { value: 'glob', label: '路径匹配' },
  { value: 'manual', label: '手动' },
]

export const TRIGGER_OPTIONS: Array<{ value: RuleTriggerMode; label: string; hint: string }> = [
  { value: 'always_on', label: '常驻生效', hint: '每轮自动注入系统提示词' },
  { value: 'glob', label: '路径 Glob', hint: '读写或引用命中文件时按需激活' },
  { value: 'manual', label: '手动勾选', hint: '仅在当前会话手动开启后生效' },
]

export function triggerLabel(trigger: RuleTriggerMode): string {
  if (trigger === 'always_on') return 'ALWAYS'
  if (trigger === 'glob') return 'GLOB'
  return 'MANUAL'
}

export function formatCompactChars(count: number): string {
  if (count >= 1000) return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}K`
  return `${count}`
}

/**
 * 作用域规则管理面板逻辑
 * 涵盖规则筛选、常驻字符预算、Glob 命中实时测试与增删改启停操作
 */
export function useWorkspaceRulesPanel() {
  const ecosystemStore = useEcosystemStore()
  const workspaceStore = useWorkspaceStore()

  const activeFilter = ref<RuleFilterValue>('all')
  const inspectedId = ref<string>('')
  const editorOpen = ref(false)
  const editingRuleId = ref<string>('')
  const saving = ref(false)
  const globTestPath = ref('')
  const globTestMatched = ref(false)

  const form = reactive<{
    scope: RuleScope
    fileName: string
    title: string
    description: string
    trigger: RuleTriggerMode
    globsText: string
    body: string
  }>({
    scope: 'workspace',
    fileName: '',
    title: '',
    description: '',
    trigger: 'glob',
    globsText: '',
    body: '',
  })

  const filteredRules = computed(() => {
    if (activeFilter.value === 'all') return ecosystemStore.rules
    return ecosystemStore.rules.filter((r) => r.trigger === activeFilter.value)
  })

  const countByFilter = (filter: RuleFilterValue): number => {
    if (filter === 'all') return ecosystemStore.rules.length
    return ecosystemStore.rules.filter((r) => r.trigger === filter).length
  }

  const parseGlobsInput = (): string[] =>
    form.globsText
      .split(/[\r\n,]+/)
      .map((line) => line.trim())
      .filter(Boolean)

  /** 调用后端 Glob 引擎实时验证样例路径是否命中 */
  const runGlobTest = async () => {
    const sample = globTestPath.value.trim()
    if (!sample) {
      globTestMatched.value = false
      return
    }
    globTestMatched.value = await ecosystemStore.testRuleGlob(parseGlobsInput(), sample)
  }

  const openCreateForm = () => {
    editingRuleId.value = ''
    form.scope = workspaceStore.workspaceRoot ? 'workspace' : 'global'
    form.fileName = ''
    form.title = ''
    form.description = ''
    form.trigger = workspaceStore.workspaceRoot ? 'glob' : 'always_on'
    form.globsText = workspaceStore.workspaceRoot ? 'src/**/*.vue' : ''
    form.body = ''
    globTestPath.value = ''
    globTestMatched.value = false
    editorOpen.value = true
  }

  const openEditForm = async (rule: DiscoveredRuleSummary) => {
    try {
      const detail = await ecosystemStore.readRuleDetail(rule.id)
      editingRuleId.value = rule.id
      form.scope = rule.scope
      form.fileName = rule.name
      form.title = rule.title
      form.description = rule.description
      form.trigger = rule.trigger
      form.globsText = rule.globs.join('\n')
      form.body = detail.body
      globTestPath.value = ''
      globTestMatched.value = false
      editorOpen.value = true
    } catch (err) {
      message.error(err instanceof Error ? err.message : '读取规则正文失败')
    }
  }

  const closeEditor = () => {
    editorOpen.value = false
    editingRuleId.value = ''
  }

  const handleSaveForm = async () => {
    if (saving.value) return
    const globs = parseGlobsInput()
    if (form.trigger === 'glob' && globs.length === 0) {
      message.warning('路径匹配模式至少需要填写一条 Glob 规则')
      return
    }
    saving.value = true
    try {
      await ecosystemStore.saveRule({
        id: editingRuleId.value || undefined,
        scope: form.scope,
        fileName: form.fileName,
        title: form.title,
        description: form.description,
        trigger: form.trigger,
        globs: form.trigger === 'glob' ? globs : [],
        body: form.body,
      })
      message.success(editingRuleId.value ? '规则已更新' : '规则已创建并生效')
      closeEditor()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存规则失败')
    } finally {
      saving.value = false
    }
  }

  const handleToggle = async (rule: DiscoveredRuleSummary) => {
    try {
      await ecosystemStore.toggleRule(rule.id, !rule.enabled)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切换规则状态失败')
    }
  }

  const handleDelete = async (rule: DiscoveredRuleSummary) => {
    try {
      await ecosystemStore.deleteRule(rule.id)
      if (inspectedId.value === rule.id) {
        inspectedId.value = ''
        ecosystemStore.clearInspectedRule()
      }
      message.success(`已删除规则「${rule.title}」`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '删除规则失败')
    }
  }

  const toggleInspect = async (ruleId: string) => {
    if (inspectedId.value === ruleId) {
      inspectedId.value = ''
      ecosystemStore.clearInspectedRule()
      return
    }
    try {
      await ecosystemStore.readRuleDetail(ruleId)
      inspectedId.value = ruleId
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载规则详情失败')
    }
  }

  const handleRefresh = async () => {
    try {
      await ecosystemStore.refreshRules()
      message.success('已完成规则重新扫描')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '重新扫描规则失败')
    }
  }

  return {
    TRIGGER_FILTERS,
    TRIGGER_OPTIONS,
    ecosystemStore,
    workspaceStore,
    activeFilter,
    inspectedId,
    editorOpen,
    editingRuleId,
    saving,
    globTestPath,
    globTestMatched,
    form,
    filteredRules,
    countByFilter,
    triggerLabel,
    formatCompactChars,
    runGlobTest,
    openCreateForm,
    openEditForm,
    closeEditor,
    handleSaveForm,
    handleToggle,
    handleDelete,
    toggleInspect,
    handleRefresh,
  }
}
