import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import type {
  HookDefinition,
  HookEventType,
  HookExecutionStatus,
  HookScope,
} from '../../../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useWorkspaceStore } from '@/stores/workspace'

/** 预设生命周期 Hook 模板定义 */
export interface HookPresetTemplate {
  key: string
  label: string
  name: string
  event: HookEventType
  toolMatcher?: string
  pathGlob?: string
  command: string
  timeoutSec: number
  failOpen: boolean
  description: string
}

export const HOOK_PRESETS: HookPresetTemplate[] = [
  {
    key: 'secret-guard',
    label: '敏感文件防线',
    name: '敏感文件写入防线',
    event: 'PreToolUse',
    toolMatcher: 'edit_file|write_file',
    pathGlob: '**/.env*,**/*.pem,**/id_rsa*',
    command: 'node -e "console.error(\'安全拦截：禁止直接修改敏感凭证文件\'); process.exit(2)"',
    timeoutSec: 10,
    failOpen: false,
    description: '在写入 .env / 私钥等敏感文件前以退出码 2 确定性阻断',
  },
  {
    key: 'no-force-push',
    label: '禁强制 Push',
    name: '禁止强制 git push',
    event: 'PreToolUse',
    toolMatcher: 'run_command',
    command:
      'node -e "const d=JSON.parse(require(\'fs\').readFileSync(0,\'utf8\')); const c=String(d.toolArgs?.command||\'\'); if(/git\\s+push\\b[^\\n]*(--force|\\s-f\\b)/i.test(c)){console.error(\'已阻断强制推送 git push --force\'); process.exit(2)}"',
    timeoutSec: 10,
    failOpen: false,
    description: '检测并拦截包含 --force / -f 的破坏性 Git 推送命令',
  },
  {
    key: 'post-edit-hint',
    label: '写后静态提示',
    name: '写后变更提示',
    event: 'PostToolUse',
    toolMatcher: 'edit_file|write_file',
    pathGlob: '**/*.{ts,tsx,vue}',
    command:
      'node -e "console.log(\'已修改代码文件：\' + (process.env.ERJ_TARGET_PATH || \'unknown\'))"',
    timeoutSec: 15,
    failOpen: true,
    description: '修改 TS/Vue 文件后输出轻量校验或提醒反馈',
  },
  {
    key: 'stop-audit',
    label: '收口日志',
    name: '回合结束审计',
    event: 'Stop',
    command: 'node -e "console.log(\'ERJ Code 回合结束 \' + new Date().toISOString())"',
    timeoutSec: 10,
    failOpen: true,
    description: '每轮任务结束时留存时间戳审计记录',
  },
]

const STAGE_META: Array<{ event: HookEventType; label: string }> = [
  { event: 'SessionStart', label: '会话启动前' },
  { event: 'PreToolUse', label: '工具执行前（可阻断）' },
  { event: 'PostToolUse', label: '工具执行后（可反馈）' },
  { event: 'Stop', label: '回合结束后' },
]

export const LOG_STATUS_FILTERS: Array<{ value: 'all' | HookExecutionStatus; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'passed', label: '通过' },
  { value: 'blocked', label: '已阻断' },
  { value: 'error', label: '异常' },
  { value: 'timeout', label: '超时' },
]

export function formatClock(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function statusLabel(st: HookExecutionStatus): string {
  if (st === 'passed') return 'PASS'
  if (st === 'blocked') return 'BLOCK'
  if (st === 'timeout') return 'TIME'
  return 'ERR'
}

/**
 * 生命周期 Hooks 管理与轨迹观测面板逻辑
 * 涵盖工作区信任授权、模板快建、编辑保存、模拟试运行与脱敏执行轨迹筛选
 */
export function useHooksManagerPanel() {
  const ecosystemStore = useEcosystemStore()
  const workspaceStore = useWorkspaceStore()

  const subView = ref<'config' | 'logs'>('config')
  const editorOpen = ref(false)
  const editingId = ref('')
  const saving = ref(false)
  const trustBusy = ref(false)
  const dryRunningId = ref('')
  const logStatusFilter = ref<'all' | HookExecutionStatus>('all')
  const expandedLogIds = ref<Set<string>>(new Set())
  const presetMenuOpen = ref(false)
  const presetHostRef = ref<HTMLElement | null>(null)

  const form = reactive<{
    name: string
    scope: HookScope
    event: HookEventType
    toolMatcher: string
    pathGlob: string
    command: string
    timeoutSec: number
    failOpen: boolean
    description: string
  }>({
    name: '',
    scope: 'global',
    event: 'PreToolUse',
    toolMatcher: 'edit_file|write_file',
    pathGlob: '',
    command: '',
    timeoutSec: 15,
    failOpen: true,
    description: '',
  })

  const groupedHooks = computed(() =>
    STAGE_META.map((stage) => ({
      ...stage,
      items: ecosystemStore.allHooks.filter((h) => h.event === stage.event),
    })).filter((g) => g.items.length > 0),
  )

  const filteredLogs = computed(() => {
    const reversed = [...ecosystemStore.hookLogs].reverse()
    if (logStatusFilter.value === 'all') return reversed
    return reversed.filter((item) => item.status === logStatusFilter.value)
  })

  const toggleLogExpand = (id: string) => {
    const next = new Set(expandedLogIds.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    expandedLogIds.value = next
  }

  const handlePresetOutsideClick = (e: PointerEvent) => {
    if (!presetMenuOpen.value) return
    if (presetHostRef.value && !presetHostRef.value.contains(e.target as Node)) {
      presetMenuOpen.value = false
    }
  }

  onMounted(() => {
    window.addEventListener('pointerdown', handlePresetOutsideClick)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('pointerdown', handlePresetOutsideClick)
  })

  const openCreateForm = (preset?: HookPresetTemplate) => {
    subView.value = 'config'
    editingId.value = ''
    form.scope = workspaceStore.workspaceRoot ? 'workspace' : 'global'
    if (preset) {
      form.name = preset.name
      form.event = preset.event
      form.toolMatcher = preset.toolMatcher || ''
      form.pathGlob = preset.pathGlob || ''
      form.command = preset.command
      form.timeoutSec = preset.timeoutSec
      form.failOpen = preset.failOpen
      form.description = preset.description
    } else {
      form.name = ''
      form.event = 'PreToolUse'
      form.toolMatcher = 'edit_file|write_file'
      form.pathGlob = ''
      form.command = ''
      form.timeoutSec = 15
      form.failOpen = true
      form.description = ''
    }
    editorOpen.value = true
  }

  const handleSelectPreset = (tpl: HookPresetTemplate) => {
    presetMenuOpen.value = false
    openCreateForm(tpl)
  }

  const openEditForm = (hook: HookDefinition) => {
    subView.value = 'config'
    editingId.value = hook.id
    form.name = hook.name
    form.scope = hook.scope
    form.event = hook.event
    form.toolMatcher = hook.toolMatcher || ''
    form.pathGlob = hook.pathGlob || ''
    form.command = hook.command
    form.timeoutSec = Math.round((hook.timeoutMs || 15000) / 1000)
    form.failOpen = hook.failOpen !== false
    form.description = hook.description || ''
    editorOpen.value = true
  }

  const closeEditor = () => {
    editorOpen.value = false
    editingId.value = ''
  }

  const handleSaveForm = async () => {
    if (saving.value) return
    saving.value = true
    try {
      const isToolStage = form.event === 'PreToolUse' || form.event === 'PostToolUse'
      await ecosystemStore.saveHook({
        id: editingId.value || undefined,
        name: form.name,
        scope: form.scope,
        event: form.event,
        enabled: true,
        toolMatcher: isToolStage ? form.toolMatcher : undefined,
        pathGlob: isToolStage ? form.pathGlob : undefined,
        command: form.command,
        timeoutMs: Math.min(60, Math.max(1, form.timeoutSec || 15)) * 1000,
        failOpen: form.failOpen,
        description: form.description,
      })
      message.success(editingId.value ? 'Hook 已更新' : 'Hook 已创建并启用')
      closeEditor()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存 Hook 失败')
    } finally {
      saving.value = false
    }
  }

  const handleToggle = async (hook: HookDefinition) => {
    try {
      await ecosystemStore.toggleHook(hook.id, hook.scope, !hook.enabled)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切换 Hook 状态失败')
    }
  }

  const handleDelete = async (hook: HookDefinition) => {
    try {
      await ecosystemStore.deleteHook(hook.id, hook.scope)
      message.success(`已删除 Hook「${hook.name}」`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '删除 Hook 失败')
    }
  }

  const handleTrustWorkspace = async () => {
    if (trustBusy.value) return
    trustBusy.value = true
    try {
      await ecosystemStore.trustWorkspaceHooks()
      message.success('已信任并启用当前工作区 Hooks')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '信任工作区 Hooks 失败')
    } finally {
      trustBusy.value = false
    }
  }

  /** 以样例工具参数触发一次 Hook 试运行并自动跳转至轨迹详情 */
  const handleDryRun = async (hook: HookDefinition) => {
    if (dryRunningId.value) return
    dryRunningId.value = hook.id
    try {
      const sampleTool = hook.toolMatcher?.split('|')[0]?.trim() || 'edit_file'
      const samplePath = hook.pathGlob?.includes('.env') ? '.env.local' : 'src/App.vue'
      const log = await ecosystemStore.dryRunHook({
        hookId: hook.id,
        toolName: sampleTool === '*' ? 'edit_file' : sampleTool,
        targetPath: samplePath,
      })
      subView.value = 'logs'
      expandedLogIds.value = new Set([log.id])
      message.info(`试运行完成：${statusLabel(log.status)} (${log.durationMs}ms)`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '试运行失败')
    } finally {
      dryRunningId.value = ''
    }
  }

  const handleRefresh = async () => {
    try {
      await ecosystemStore.refreshHooks()
      message.success('已刷新 Hooks 配置')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '刷新 Hooks 失败')
    }
  }

  const handleClearLogs = async () => {
    await ecosystemStore.clearHookLogs()
    expandedLogIds.value = new Set()
    message.success('已清空执行轨迹')
  }

  return {
    HOOK_PRESETS,
    LOG_STATUS_FILTERS,
    ecosystemStore,
    workspaceStore,
    subView,
    editorOpen,
    editingId,
    saving,
    trustBusy,
    dryRunningId,
    logStatusFilter,
    expandedLogIds,
    form,
    groupedHooks,
    filteredLogs,
    presetMenuOpen,
    presetHostRef,
    formatClock,
    statusLabel,
    toggleLogExpand,
    handleSelectPreset,
    openCreateForm,
    openEditForm,
    closeEditor,
    handleSaveForm,
    handleToggle,
    handleDelete,
    handleTrustWorkspace,
    handleDryRun,
    handleRefresh,
    handleClearLogs,
  }
}
