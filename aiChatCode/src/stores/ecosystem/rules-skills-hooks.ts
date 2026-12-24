import type { ComputedRef, Ref } from 'vue'
import type {
  DiscoveredRuleSummary,
  DiscoveredSkillSummary,
  HookCatalogSnapshot,
  HookDefinition,
  HookDiagnostic,
  HookDryRunInput,
  HookExecutionLogEntry,
  HookSaveInput,
  HookScope,
  RuleCatalogSnapshot,
  RuleDetailResult,
  RuleDiagnostic,
  RuleSaveInput,
  SkillCatalogSnapshot,
  SkillDetailResult,
  SkillDiagnostic,
  WorkspaceHookTrustState,
} from '../../../electron/ipc/protocol'
import { matchAnyGlob } from '../../../electron/runtime/rules/glob-matcher'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from '../auth'
import { PREVIEW_RULES, PREVIEW_SKILLS } from './preview-fixtures'

export interface GovernanceEcosystemRefs {
  workspaceSkills: Ref<DiscoveredSkillSummary[]>
  skillDiagnostics: Ref<SkillDiagnostic[]>
  inspectedSkill: Ref<SkillDetailResult | null>
  rules: Ref<DiscoveredRuleSummary[]>
  ruleDiagnostics: Ref<RuleDiagnostic[]>
  totalEnabledAlwaysRuleChars: Ref<number>
  manualActiveRuleIds: Ref<string[]>
  inspectedRule: Ref<RuleDetailResult | null>
  globalHooks: Ref<HookDefinition[]>
  workspaceHooks: Ref<HookDefinition[]>
  allHooks: ComputedRef<HookDefinition[]>
  workspaceHookTrust: Ref<WorkspaceHookTrustState>
  hookDiagnostics: Ref<HookDiagnostic[]>
  hookLogs: Ref<HookExecutionLogEntry[]>
  loading: Ref<boolean>
}

/**
 * 构建 Skills、Rules 与 Hooks 工程治理动作集
 */
export function createGovernanceEcosystemActions(refs: GovernanceEcosystemRefs) {
  const {
    workspaceSkills,
    skillDiagnostics,
    inspectedSkill,
    rules,
    ruleDiagnostics,
    totalEnabledAlwaysRuleChars,
    manualActiveRuleIds,
    inspectedRule,
    globalHooks,
    workspaceHooks,
    allHooks,
    workspaceHookTrust,
    hookDiagnostics,
    hookLogs,
    loading,
  } = refs

  const applyRuleCatalog = (catalog: RuleCatalogSnapshot) => {
    rules.value = catalog.rules
    ruleDiagnostics.value = catalog.diagnostics
    totalEnabledAlwaysRuleChars.value = catalog.totalEnabledAlwaysChars
    const validIds = new Set(catalog.rules.map((r) => r.id))
    manualActiveRuleIds.value = manualActiveRuleIds.value.filter((id) => validIds.has(id))
    if (inspectedRule.value && !validIds.has(inspectedRule.value.summary.id)) {
      inspectedRule.value = null
    }
  }

  const applyHookCatalog = (catalog: HookCatalogSnapshot) => {
    globalHooks.value = catalog.globalHooks
    workspaceHooks.value = catalog.workspaceHooks
    workspaceHookTrust.value = catalog.trustState
    hookDiagnostics.value = catalog.diagnostics
  }

  const refreshSkills = async (): Promise<SkillCatalogSnapshot | null> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return null
    }
    loading.value = true
    try {
      const catalog = await runtimeBridge.invoke<SkillCatalogSnapshot>({
        type: 'skills:refresh',
      })
      workspaceSkills.value = catalog.skills
      skillDiagnostics.value = catalog.diagnostics
      return catalog
    } finally {
      loading.value = false
    }
  }

  const inspectSkill = async (name: string): Promise<SkillDetailResult> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const hit = workspaceSkills.value.find((s) => s.name === name)
      const detail: SkillDetailResult = {
        summary: hit || PREVIEW_SKILLS[0],
        body: '# 预览示例技能\n\n- 修改前先核实真实源码与调用链\n- 严格清理未使用的导入变量，禁止静默兜底代码',
        resourceFiles: hit?.resourceFiles || [],
      }
      inspectedSkill.value = detail
      return detail
    }
    const detail = await runtimeBridge.invoke<SkillDetailResult>({
      type: 'skills:read',
      name,
    })
    inspectedSkill.value = detail
    return detail
  }

  const clearInspectedSkill = () => {
    inspectedSkill.value = null
  }

  const refreshRules = async (): Promise<RuleCatalogSnapshot | null> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return null
    }
    loading.value = true
    try {
      const catalog = await runtimeBridge.invoke<RuleCatalogSnapshot>({
        type: 'rules:refresh',
      })
      applyRuleCatalog(catalog)
      return catalog
    } finally {
      loading.value = false
    }
  }

  const readRuleDetail = async (ruleId: string): Promise<RuleDetailResult> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const hit = rules.value.find((r) => r.id === ruleId) || PREVIEW_RULES[0]
      const body = `# ${hit.title}\n\n- ${hit.description}\n- 所有改动须保持最小变更面并清理未使用导入`
      const detail: RuleDetailResult = {
        summary: { ...hit },
        body,
        rawContent: body,
      }
      inspectedRule.value = detail
      return detail
    }
    const detail = await runtimeBridge.invoke<RuleDetailResult>({
      type: 'rules:read',
      ruleId,
    })
    inspectedRule.value = detail
    return detail
  }

  const clearInspectedRule = () => {
    inspectedRule.value = null
  }

  const toggleRule = async (ruleId: string, enabled: boolean): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      rules.value = rules.value.map((r) => (r.id === ruleId ? { ...r, enabled } : r))
      totalEnabledAlwaysRuleChars.value = rules.value
        .filter((r) => r.enabled && r.trigger === 'always_on')
        .reduce((sum, r) => sum + r.charCount, 0)
      return
    }
    const catalog = await runtimeBridge.invoke<RuleCatalogSnapshot>({
      type: 'rules:toggle',
      ruleId,
      enabled,
    })
    applyRuleCatalog(catalog)
  }

  const toggleManualRuleForSession = (ruleId: string) => {
    if (manualActiveRuleIds.value.includes(ruleId)) {
      manualActiveRuleIds.value = manualActiveRuleIds.value.filter((id) => id !== ruleId)
    } else {
      manualActiveRuleIds.value = [...manualActiveRuleIds.value, ruleId]
    }
  }

  const saveRule = async (input: RuleSaveInput): Promise<DiscoveredRuleSummary> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const cleanName = input.fileName.trim().replace(/\.md$/i, '') || 'custom-rule'
      const relPath =
        input.scope === 'workspace'
          ? `.agents/rules/${cleanName}.md`
          : `~/.erj-code/rules/${cleanName}.md`
      const created: DiscoveredRuleSummary = {
        id: `${input.scope}:${relPath}`,
        name: cleanName,
        title: input.title.trim(),
        description: input.description.trim() || input.title.trim(),
        scope: input.scope,
        trigger: input.trigger,
        globs: input.trigger === 'glob' ? (input.globs || []).filter(Boolean) : [],
        relativePath: relPath,
        enabled: true,
        readonly: false,
        charCount: input.body.trim().length,
      }
      const next = rules.value.filter((r) => r.id !== (input.id || created.id))
      rules.value = [created, ...next]
      return created
    }
    const res = await runtimeBridge.invoke<{
      catalog: RuleCatalogSnapshot
      savedRule: DiscoveredRuleSummary
    }>({
      type: 'rules:save',
      input,
    })
    applyRuleCatalog(res.catalog)
    return res.savedRule
  }

  const deleteRule = async (ruleId: string): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      rules.value = rules.value.filter((r) => r.id !== ruleId)
      return
    }
    const catalog = await runtimeBridge.invoke<RuleCatalogSnapshot>({
      type: 'rules:delete',
      ruleId,
    })
    applyRuleCatalog(catalog)
  }

  const testRuleGlob = async (patterns: string[], samplePath: string): Promise<boolean> => {
    const cleanPath = samplePath.trim().replace(/\\/g, '/').replace(/^\.\/+/, '')
    const cleanPatterns = patterns.map((p) => p.trim()).filter(Boolean)
    if (!cleanPath || cleanPatterns.length === 0) return false
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return matchAnyGlob(cleanPath, cleanPatterns)
    }
    const res = await runtimeBridge.invoke<{ matched: boolean }>({
      type: 'rules:test-glob',
      patterns: cleanPatterns,
      samplePath: cleanPath,
    })
    return Boolean(res?.matched)
  }

  const refreshHooks = async (): Promise<HookCatalogSnapshot | null> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return null
    }
    loading.value = true
    try {
      const catalog = await runtimeBridge.invoke<HookCatalogSnapshot>({
        type: 'hooks:refresh',
      })
      applyHookCatalog(catalog)
      return catalog
    } finally {
      loading.value = false
    }
  }

  const saveHook = async (input: HookSaveInput): Promise<HookDefinition> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const created: HookDefinition = {
        ...input,
        id: input.id || `preview_hk_${Date.now().toString(36)}`,
        enabled: input.enabled !== false,
      }
      if (created.scope === 'workspace') {
        const idx = workspaceHooks.value.findIndex((h) => h.id === created.id)
        if (idx >= 0) {
          const cloned = [...workspaceHooks.value]
          cloned[idx] = created
          workspaceHooks.value = cloned
        } else {
          workspaceHooks.value = [...workspaceHooks.value, created]
        }
        workspaceHookTrust.value = {
          ...workspaceHookTrust.value,
          hasWorkspaceHooks: workspaceHooks.value.length > 0,
          trusted: true,
          pendingHooks: [],
        }
      } else {
        const idx = globalHooks.value.findIndex((h) => h.id === created.id)
        if (idx >= 0) {
          const cloned = [...globalHooks.value]
          cloned[idx] = created
          globalHooks.value = cloned
        } else {
          globalHooks.value = [...globalHooks.value, created]
        }
      }
      return created
    }
    const res = await runtimeBridge.invoke<{
      catalog: HookCatalogSnapshot
      savedHook: HookDefinition
    }>({
      type: 'hooks:save',
      input,
    })
    applyHookCatalog(res.catalog)
    return res.savedHook
  }

  const toggleHook = async (
    hookId: string,
    scope: HookScope,
    enabled: boolean,
  ): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      if (scope === 'workspace') {
        workspaceHooks.value = workspaceHooks.value.map((h) =>
          h.id === hookId ? { ...h, enabled } : h,
        )
      } else {
        globalHooks.value = globalHooks.value.map((h) =>
          h.id === hookId ? { ...h, enabled } : h,
        )
      }
      return
    }
    const catalog = await runtimeBridge.invoke<HookCatalogSnapshot>({
      type: 'hooks:toggle',
      hookId,
      scope,
      enabled,
    })
    applyHookCatalog(catalog)
  }

  const deleteHook = async (hookId: string, scope: HookScope): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      if (scope === 'workspace') {
        workspaceHooks.value = workspaceHooks.value.filter((h) => h.id !== hookId)
      } else {
        globalHooks.value = globalHooks.value.filter((h) => h.id !== hookId)
      }
      return
    }
    const catalog = await runtimeBridge.invoke<HookCatalogSnapshot>({
      type: 'hooks:delete',
      hookId,
      scope,
    })
    applyHookCatalog(catalog)
  }

  const trustWorkspaceHooks = async (): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      workspaceHookTrust.value = {
        ...workspaceHookTrust.value,
        trusted: true,
        pendingHooks: [],
      }
      return
    }
    const catalog = await runtimeBridge.invoke<HookCatalogSnapshot>({
      type: 'hooks:trust-workspace',
    })
    applyHookCatalog(catalog)
  }

  const dryRunHook = async (input: HookDryRunInput): Promise<HookExecutionLogEntry> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const target = allHooks.value.find((h) => h.id === input.hookId)
      const entry: HookExecutionLogEntry = {
        id: `preview-dry-${Date.now()}`,
        timestamp: Date.now(),
        event: target?.event || 'PreToolUse',
        hookId: input.hookId,
        hookName: target?.name || '预览 Hook',
        scope: target?.scope || 'global',
        toolName: input.toolName || 'edit_file',
        targetPath: input.targetPath || 'src/App.vue',
        status: 'passed',
        exitCode: 0,
        durationMs: 24,
        stdout: '离线预览模拟试运行通过',
      }
      hookLogs.value = [...hookLogs.value, entry]
      return entry
    }
    return runtimeBridge.invoke<HookExecutionLogEntry>({
      type: 'hooks:dry-run',
      input,
    })
  }

  const clearHookLogs = async (): Promise<void> => {
    const authStore = useAuthStore()
    if (!authStore.isUiPreviewMode && runtimeBridge.isElectronRuntimeAvailable()) {
      await runtimeBridge.invoke({ type: 'hooks:clear-logs' })
    }
    hookLogs.value = []
  }

  return {
    applyRuleCatalog,
    applyHookCatalog,
    refreshSkills,
    inspectSkill,
    clearInspectedSkill,
    refreshRules,
    readRuleDetail,
    clearInspectedRule,
    toggleRule,
    toggleManualRuleForSession,
    saveRule,
    deleteRule,
    testRuleGlob,
    refreshHooks,
    saveHook,
    toggleHook,
    deleteHook,
    trustWorkspaceHooks,
    dryRunHook,
    clearHookLogs,
  }
}
