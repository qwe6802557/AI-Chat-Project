import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  DiscoveredRuleSummary,
  DiscoveredSkillSummary,
  HookCatalogSnapshot,
  HookDefinition,
  HookDiagnostic,
  HookExecutionLogEntry,
  McpLogEntry,
  McpPromptDescriptor,
  McpResourceDescriptor,
  McpResourceTemplateDescriptor,
  McpServerRuntimeState,
  RuleCatalogSnapshot,
  RuleDetailResult,
  RuleDiagnostic,
  RuntimeEvent,
  SkillCatalogSnapshot,
  SkillDetailResult,
  SkillDiagnostic,
  WorkspaceHookTrustState,
} from '../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from './auth'
import { createMcpEcosystemActions } from './ecosystem/mcp-actions'
import {
  MAX_CLIENT_LOG_ENTRIES,
  PREVIEW_HOOKS_GLOBAL,
  PREVIEW_HOOKS_WORKSPACE,
  PREVIEW_HOOK_LOGS,
  PREVIEW_MCP_LOGS,
  PREVIEW_MCP_SERVERS,
  PREVIEW_RULES,
  PREVIEW_SKILLS,
  createEmptyTrustState,
} from './ecosystem/preview-fixtures'
import { createGovernanceEcosystemActions } from './ecosystem/rules-skills-hooks'

/**
 * 开放工具生态与工程治理状态
 * - MCP 服务生命周期、Resources/Prompts、运行日志
 * - .agents/skills 渐进式技能目录
 * - 分层作用域规则引擎（Rules）与工具生命周期 Hooks 引擎
 */
export const useEcosystemStore = defineStore('ecosystem', () => {
  const mcpServers = ref<McpServerRuntimeState[]>([])
  const mcpLogs = ref<McpLogEntry[]>([])
  const workspaceSkills = ref<DiscoveredSkillSummary[]>([])
  const skillDiagnostics = ref<SkillDiagnostic[]>([])
  const inspectedSkill = ref<SkillDetailResult | null>(null)
  const rules = ref<DiscoveredRuleSummary[]>([])
  const ruleDiagnostics = ref<RuleDiagnostic[]>([])
  const totalEnabledAlwaysRuleChars = ref(0)
  const manualActiveRuleIds = ref<string[]>([])
  const inspectedRule = ref<RuleDetailResult | null>(null)
  const globalHooks = ref<HookDefinition[]>([])
  const workspaceHooks = ref<HookDefinition[]>([])
  const workspaceHookTrust = ref<WorkspaceHookTrustState>(createEmptyTrustState())
  const hookDiagnostics = ref<HookDiagnostic[]>([])
  const hookLogs = ref<HookExecutionLogEntry[]>([])
  const loading = ref(false)
  const busyServerIds = ref<string[]>([])

  const connectedServerCount = computed(
    () => mcpServers.value.filter((srv) => srv.status === 'connected').length,
  )

  const connectedMcpToolCount = computed(() =>
    mcpServers.value
      .filter((srv) => srv.status === 'connected')
      .reduce((sum, srv) => sum + srv.tools.length, 0),
  )

  const allMcpResources = computed<McpResourceDescriptor[]>(() =>
    mcpServers.value
      .filter((srv) => srv.status === 'connected')
      .flatMap((srv) => srv.resources || []),
  )

  const allMcpResourceTemplates = computed<McpResourceTemplateDescriptor[]>(() =>
    mcpServers.value
      .filter((srv) => srv.status === 'connected')
      .flatMap((srv) => srv.resourceTemplates || []),
  )

  const allMcpPrompts = computed<McpPromptDescriptor[]>(() =>
    mcpServers.value
      .filter((srv) => srv.status === 'connected')
      .flatMap((srv) => srv.prompts || []),
  )

  const connectedMcpResourceCount = computed(
    () => allMcpResources.value.length + allMcpResourceTemplates.value.length,
  )

  const connectedMcpPromptCount = computed(() => allMcpPrompts.value.length)

  const mcpErrorLogCount = computed(
    () => mcpLogs.value.filter((entry) => entry.level === 'error').length,
  )

  const enabledRuleCount = computed(() => rules.value.filter((r) => r.enabled).length)

  const allHooks = computed<HookDefinition[]>(() => [
    ...globalHooks.value,
    ...workspaceHooks.value,
  ])

  const enabledHookCount = computed(() => {
    const activeGlobal = globalHooks.value.filter((h) => h.enabled).length
    const activeWorkspace = workspaceHookTrust.value.trusted
      ? workspaceHooks.value.filter((h) => h.enabled).length
      : 0
    return activeGlobal + activeWorkspace
  })

  const hasUntrustedWorkspaceHooks = computed(
    () => workspaceHookTrust.value.hasWorkspaceHooks && !workspaceHookTrust.value.trusted,
  )

  const activeEcosystemCount = computed(
    () =>
      connectedMcpToolCount.value +
      workspaceSkills.value.length +
      enabledRuleCount.value +
      enabledHookCount.value,
  )

  const mcpActions = createMcpEcosystemActions({
    mcpServers,
    mcpLogs,
    loading,
    busyServerIds,
  })

  const governanceActions = createGovernanceEcosystemActions({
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
  })

  const syncAll = async () => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return
    }
    loading.value = true
    try {
      let servers = await runtimeBridge.invoke<McpServerRuntimeState[]>({
        type: 'mcp:list-servers',
      })
      if (servers.length === 0) {
        await mcpActions.migrateLegacyLocalStorageOnce()
        servers = await runtimeBridge.invoke<McpServerRuntimeState[]>({
          type: 'mcp:list-servers',
        })
      }
      mcpServers.value = servers

      const logs = await runtimeBridge
        .invoke<McpLogEntry[]>({
          type: 'mcp:list-logs',
          limit: MAX_CLIENT_LOG_ENTRIES,
        })
        .catch(() => null)
      if (Array.isArray(logs)) {
        mcpLogs.value = logs
      }

      const catalog = await runtimeBridge.invoke<SkillCatalogSnapshot>({
        type: 'skills:list',
      })
      workspaceSkills.value = catalog.skills
      skillDiagnostics.value = catalog.diagnostics

      const [ruleCatalog, hookCatalog, recentHookLogs] = await Promise.all([
        runtimeBridge
          .invoke<RuleCatalogSnapshot>({ type: 'rules:list' })
          .catch(() => null),
        runtimeBridge
          .invoke<HookCatalogSnapshot>({ type: 'hooks:list' })
          .catch(() => null),
        runtimeBridge
          .invoke<HookExecutionLogEntry[]>({
            type: 'hooks:list-logs',
            limit: 300,
          })
          .catch(() => null),
      ])
      if (ruleCatalog) governanceActions.applyRuleCatalog(ruleCatalog)
      if (hookCatalog) governanceActions.applyHookCatalog(hookCatalog)
      if (Array.isArray(recentHookLogs)) hookLogs.value = recentHookLogs
    } finally {
      loading.value = false
    }
  }

  const hydratePreviewEcosystem = () => {
    mcpServers.value = PREVIEW_MCP_SERVERS.map((srv) => ({
      ...srv,
      config: { ...srv.config },
      capabilities: srv.capabilities ? { ...srv.capabilities } : undefined,
      tools: srv.tools.map((t) => ({ ...t })),
      resources: srv.resources.map((r) => ({ ...r })),
      resourceTemplates: srv.resourceTemplates.map((rt) => ({ ...rt })),
      prompts: srv.prompts.map((p) => ({
        ...p,
        arguments: p.arguments.map((a) => ({ ...a })),
      })),
    }))
    mcpLogs.value = PREVIEW_MCP_LOGS.map((item) => ({ ...item }))
    workspaceSkills.value = PREVIEW_SKILLS.map((s) => ({ ...s }))
    skillDiagnostics.value = []
    inspectedSkill.value = null
    rules.value = PREVIEW_RULES.map((r) => ({ ...r, globs: [...r.globs] }))
    ruleDiagnostics.value = []
    totalEnabledAlwaysRuleChars.value = PREVIEW_RULES.filter(
      (r) => r.enabled && r.trigger === 'always_on',
    ).reduce((sum, r) => sum + r.charCount, 0)
    manualActiveRuleIds.value = []
    inspectedRule.value = null
    globalHooks.value = PREVIEW_HOOKS_GLOBAL.map((h) => ({ ...h }))
    workspaceHooks.value = PREVIEW_HOOKS_WORKSPACE.map((h) => ({ ...h }))
    workspaceHookTrust.value = {
      workspaceRoot: 'D:/webstormProjects/aiChatProjects',
      hasWorkspaceHooks: true,
      trusted: true,
      configHash: 'preview-hash',
      pendingHooks: [],
    }
    hookDiagnostics.value = []
    hookLogs.value = PREVIEW_HOOK_LOGS.map((l) => ({ ...l }))
  }

  const resetPreviewEcosystem = () => {
    mcpServers.value = []
    mcpLogs.value = []
    workspaceSkills.value = []
    skillDiagnostics.value = []
    inspectedSkill.value = null
    rules.value = []
    ruleDiagnostics.value = []
    totalEnabledAlwaysRuleChars.value = 0
    manualActiveRuleIds.value = []
    inspectedRule.value = null
    globalHooks.value = []
    workspaceHooks.value = []
    workspaceHookTrust.value = createEmptyTrustState()
    hookDiagnostics.value = []
    hookLogs.value = []
  }

  const handleRuntimeEvent = (event: RuntimeEvent) => {
    if (event.type === 'mcp:state-changed') {
      mcpServers.value = event.servers
      return
    }
    if (event.type === 'mcp:logs-appended') {
      if (event.entries.length === 0) return
      const merged = [...mcpLogs.value, ...event.entries]
      mcpLogs.value =
        merged.length > MAX_CLIENT_LOG_ENTRIES
          ? merged.slice(-MAX_CLIENT_LOG_ENTRIES)
          : merged
      return
    }
    if (event.type === 'skills:catalog-changed') {
      workspaceSkills.value = event.catalog.skills
      skillDiagnostics.value = event.catalog.diagnostics
      if (
        inspectedSkill.value &&
        !event.catalog.skills.some((s) => s.name === inspectedSkill.value?.summary.name)
      ) {
        inspectedSkill.value = null
      }
      return
    }
    if (event.type === 'rules:catalog-changed') {
      governanceActions.applyRuleCatalog(event.catalog)
      return
    }
    if (event.type === 'hooks:catalog-changed') {
      governanceActions.applyHookCatalog(event.catalog)
      return
    }
    if (event.type === 'hooks:logs-appended') {
      if (event.entries.length === 0) return
      const merged = [...hookLogs.value, ...event.entries]
      hookLogs.value = merged.length > 300 ? merged.slice(-300) : merged
    }
  }

  return {
    mcpServers,
    mcpLogs,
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
    connectedServerCount,
    connectedMcpToolCount,
    connectedMcpResourceCount,
    connectedMcpPromptCount,
    allMcpResources,
    allMcpResourceTemplates,
    allMcpPrompts,
    mcpErrorLogCount,
    enabledRuleCount,
    enabledHookCount,
    hasUntrustedWorkspaceHooks,
    activeEcosystemCount,
    syncAll,
    isServerBusy: mcpActions.isServerBusy,
    saveMcpServer: mcpActions.saveMcpServer,
    importMcpJson: mcpActions.importMcpJson,
    toggleMcpServer: mcpActions.toggleMcpServer,
    reconnectMcpServer: mcpActions.reconnectMcpServer,
    removeMcpServer: mcpActions.removeMcpServer,
    refreshMcpCapabilities: mcpActions.refreshMcpCapabilities,
    readMcpResource: mcpActions.readMcpResource,
    renderMcpPrompt: mcpActions.renderMcpPrompt,
    fetchMcpLogs: mcpActions.fetchMcpLogs,
    clearMcpLogs: mcpActions.clearMcpLogs,
    exportMcpLogs: mcpActions.exportMcpLogs,
    refreshSkills: governanceActions.refreshSkills,
    inspectSkill: governanceActions.inspectSkill,
    clearInspectedSkill: governanceActions.clearInspectedSkill,
    refreshRules: governanceActions.refreshRules,
    readRuleDetail: governanceActions.readRuleDetail,
    clearInspectedRule: governanceActions.clearInspectedRule,
    toggleRule: governanceActions.toggleRule,
    toggleManualRuleForSession: governanceActions.toggleManualRuleForSession,
    saveRule: governanceActions.saveRule,
    deleteRule: governanceActions.deleteRule,
    testRuleGlob: governanceActions.testRuleGlob,
    refreshHooks: governanceActions.refreshHooks,
    saveHook: governanceActions.saveHook,
    toggleHook: governanceActions.toggleHook,
    deleteHook: governanceActions.deleteHook,
    trustWorkspaceHooks: governanceActions.trustWorkspaceHooks,
    dryRunHook: governanceActions.dryRunHook,
    clearHookLogs: governanceActions.clearHookLogs,
    hydratePreviewEcosystem,
    resetPreviewEcosystem,
    handleRuntimeEvent,
  }
})
