<template>
  <div v-if="hasTools" class="tool-execution-container">
    <!-- 高危审批工具独立置顶展开，绝不折叠进聚合胶囊 -->
    <div
      v-for="tool in pendingApprovalTools"
      :key="tool.id"
      class="tool-card is-pending-approval is-expanded"
    >
      <div class="tool-card-header" @click="toggleApprovalExpand(tool.id)">
        <div class="header-left">
          <component :is="getToolIcon(tool.name)" class="tool-icon" />
          <span class="tool-name">{{ getToolTitle(tool) }}</span>
          <span class="status-badge badge-approval">
            <SafetyCertificateOutlined class="status-icon" />
            <span>待审批确认</span>
          </span>
        </div>
        <div class="header-right">
          <DownOutlined :class="['expand-icon', { rotated: isApprovalExpanded(tool.id) }]" />
        </div>
      </div>

      <transition name="expand">
        <div v-if="isApprovalExpanded(tool.id)" class="tool-card-body">
          <div class="approval-panel">
            <div class="approval-info">
              <div class="approval-meta">
                <SafetyCertificateOutlined class="approval-icon" />
                <span class="approval-title">高危操作授权确认</span>
                <span :class="['risk-level-tag', `risk-${tool.riskLevel || 'high'}`]">
                  {{ (tool.riskLevel || 'high').toUpperCase() }} RISK
                </span>
              </div>
              <div class="approval-desc">
                {{ tool.riskReason || '检测到该工具调用可能涉及底层命令执行或系统资源访问，需操作者核准后方可执行。' }}
              </div>
            </div>

            <div v-if="hasArgs(tool)" class="section-block approval-args-block">
              <div class="section-title">待执行参数审查</div>
              <template v-if="getCodeArgPreview(tool)">
                <div class="code-arg-card">
                  <div class="code-arg-header">
                    <span class="code-arg-lang">{{ getCodeArgPreview(tool)!.language }}</span>
                    <button
                      type="button"
                      class="code-copy-btn"
                      @click.stop="handleCopyCode(tool.id, getCodeArgPreview(tool)!.code)"
                    >
                      <CheckOutlined v-if="copiedToolId === tool.id" />
                      <CopyOutlined v-else />
                      <span>{{ copiedToolId === tool.id ? '已复制' : '复制代码' }}</span>
                    </button>
                  </div>
                  <pre class="code-block code-arg-pre"><code>{{ getCodeArgPreview(tool)!.code }}</code></pre>
                </div>
                <pre
                  v-if="getCodeArgPreview(tool)!.extraArgs"
                  class="code-block extra-args-block"
                ><code>{{ formatJson(getCodeArgPreview(tool)!.extraArgs) }}</code></pre>
              </template>
              <pre v-else class="code-block"><code>{{ formatJson(getArgs(tool)) }}</code></pre>
            </div>

            <div class="approval-actions">
              <button
                type="button"
                class="stitch-btn stitch-btn-approve"
                :disabled="isDeciding(tool.approvalId)"
                @click.stop="handleDecision(tool, 'approved')"
              >
                <LoadingOutlined v-if="isDeciding(tool.approvalId, 'approved')" spin />
                <CheckOutlined v-else />
                <span>放行执行</span>
              </button>
              <button
                type="button"
                class="stitch-btn stitch-btn-reject"
                :disabled="isDeciding(tool.approvalId)"
                @click.stop="handleDecision(tool, 'rejected')"
              >
                <LoadingOutlined v-if="isDeciding(tool.approvalId, 'rejected')" spin />
                <CloseOutlined v-else />
                <span>终止调用</span>
              </button>
            </div>
          </div>
        </div>
      </transition>
    </div>

    <!-- 常规工具调用 N 合 1 聚合胶囊（与深度思考胶囊同视觉权重） -->
    <div
      v-if="regularTools.length > 0"
      :class="[
        'tool-group-panel',
        {
          expanded: groupExpanded,
          running: isGroupRunning,
          'has-issue': !isGroupRunning && hasGroupIssue,
        },
      ]"
    >
      <button
        type="button"
        class="tool-group-toggle"
        :aria-expanded="groupExpanded"
        @click="toggleGroup"
      >
        <span class="tool-group-heading">
          <span
            class="tool-group-badge"
            :class="{
              'is-running': isGroupRunning,
              'is-issue': !isGroupRunning && hasGroupIssue,
            }"
          >
            <LoadingOutlined v-if="isGroupRunning" spin />
            <ExclamationCircleFilled v-else-if="hasGroupIssue" />
            <component :is="groupPrimaryIcon" v-else />
          </span>
          <span :class="['tool-group-label', { 'is-shimmer': isGroupRunning }]">
            {{ groupSummaryLabel }}
          </span>
          <span v-if="groupProgressText" class="tool-group-meta">{{ groupProgressText }}</span>
          <span v-else-if="groupDurationText" class="tool-group-meta">{{ groupDurationText }}</span>
        </span>
        <RightOutlined :class="['tool-group-chevron', { rotated: groupExpanded }]" />
      </button>

      <div :class="['tool-group-collapse', { open: groupExpanded }]">
        <div class="tool-group-collapse-inner">
          <div v-if="hasMountedTimeline" class="tool-timeline">
            <div
              v-for="tool in regularTools"
              :key="tool.id"
              :class="[
                'tool-step',
                `status-${getStatus(tool)}`,
                { 'is-step-expanded': isStepExpanded(tool.id) },
              ]"
            >
              <button
                type="button"
                class="tool-step-row"
                :aria-expanded="isStepExpanded(tool.id)"
                @click="toggleStepExpand(tool.id)"
              >
                <span class="step-left">
                  <span class="step-dot">
                    <LoadingOutlined v-if="isRunning(tool)" spin />
                    <CloseCircleFilled v-else-if="isFailed(tool) || isRejected(tool)" />
                    <component :is="getToolIcon(tool.name)" v-else />
                  </span>
                  <span class="step-action">{{ getStepActionVerb(tool) }}</span>
                  <span
                    v-if="getToolArgSummary(tool)"
                    class="step-summary"
                    :title="getToolArgSummary(tool) || undefined"
                  >
                    {{ getToolArgSummary(tool) }}
                  </span>
                </span>

                <span class="step-right">
                  <span
                    v-if="showStepStatusText(tool)"
                    :class="['step-status-text', `is-${getStatus(tool)}`]"
                  >
                    {{ getStatusLabel(tool) }}
                  </span>
                  <span v-if="getDuration(tool) !== null" class="step-duration">
                    {{ formatDuration(getDuration(tool)!) }}
                  </span>
                  <DownOutlined :class="['step-chevron', { rotated: isStepExpanded(tool.id) }]" />
                </span>
              </button>

              <!-- 三级渐进披露：点击具体步骤展开参数与输出 -->
              <div v-if="isStepExpanded(tool.id)" class="tool-step-detail">
                <div v-if="hasArgs(tool)" class="section-block">
                  <div class="section-title">调用参数</div>
                  <template v-if="getCodeArgPreview(tool)">
                    <div class="code-arg-card">
                      <div class="code-arg-header">
                        <span class="code-arg-lang">{{ getCodeArgPreview(tool)!.language }}</span>
                        <button
                          type="button"
                          class="code-copy-btn"
                          @click.stop="handleCopyCode(tool.id, getCodeArgPreview(tool)!.code)"
                        >
                          <CheckOutlined v-if="copiedToolId === tool.id" />
                          <CopyOutlined v-else />
                          <span>{{ copiedToolId === tool.id ? '已复制' : '复制代码' }}</span>
                        </button>
                      </div>
                      <pre class="code-block code-arg-pre"><code>{{ getCodeArgPreview(tool)!.code }}</code></pre>
                    </div>
                    <pre
                      v-if="getCodeArgPreview(tool)!.extraArgs"
                      class="code-block extra-args-block"
                    ><code>{{ formatJson(getCodeArgPreview(tool)!.extraArgs) }}</code></pre>
                  </template>
                  <pre v-else class="code-block"><code>{{ formatJson(getArgs(tool)) }}</code></pre>
                </div>

                <div class="section-block">
                  <div class="section-title">执行输出</div>
                  <div v-if="isRunning(tool)" class="running-indicator">
                    <LoadingOutlined spin />
                    <span>正在等待外部工具执行返回...</span>
                  </div>
                  <div v-else-if="getErrorMessage(tool)" class="error-text">
                    {{ getErrorMessage(tool) }}
                  </div>
                  <pre
                    v-else-if="hasOutput(tool)"
                    class="code-block output-block"
                  ><code>{{ formatOutput(tool) }}</code></pre>
                  <div v-else class="empty-output">(无返回值)</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import {
  CodeOutlined,
  GlobalOutlined,
  CalculatorOutlined,
  CloudOutlined,
  ClockCircleOutlined,
  LinkOutlined,
  TableOutlined,
  BarChartOutlined,
  FilePptOutlined,
  DownOutlined,
  RightOutlined,
  AppstoreOutlined,
  LoadingOutlined,
  CloseCircleFilled,
  ExclamationCircleFilled,
  SafetyCertificateOutlined,
  CheckOutlined,
  CloseOutlined,
  CopyOutlined,
} from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { decideApproval } from '@/api/chat'
import type { ToolCallItem } from '@/interface/chat'

defineOptions({
  name: 'ToolExecutionCard',
})

const props = defineProps<{
  toolCalls?: ToolCallItem[] | null
}>()

type ToolStatus = 'calling' | 'executing' | 'completed' | 'failed' | 'pending_approval' | 'rejected'

interface CodeArgPreview {
  language: string
  code: string
  extraArgs: Record<string, unknown> | null
}

const groupExpanded = ref(false)
const hasMountedTimeline = ref(false)
const stepExpandedMap = ref<Record<string, boolean>>({})
const approvalExpandedMap = ref<Record<string, boolean>>({})
const decidingMap = ref<Record<string, 'approved' | 'rejected'>>({})
const copiedToolId = ref<string | null>(null)
let copyResetTimer: ReturnType<typeof setTimeout> | null = null

const normalizedTools = computed(() => props.toolCalls ?? [])
const hasTools = computed(() => normalizedTools.value.length > 0)

const getStatus = (tool: ToolCallItem): ToolStatus => {
  if (tool.status === 'pending_approval') return 'pending_approval'
  if (tool.status === 'rejected') return 'rejected'
  if (tool.status === 'calling') return 'calling'
  if (tool.status === 'executing') return 'executing'
  if (tool.status === 'completed' || tool.status === 'success') return 'completed'
  if (tool.status === 'failed' || tool.status === 'error') return 'failed'

  if (tool.result) {
    if (typeof tool.result === 'object' && tool.result.status === 'error') {
      return 'failed'
    }
    return 'completed'
  }

  return 'calling'
}

const isPendingApproval = (tool: ToolCallItem): boolean => getStatus(tool) === 'pending_approval'
const isRejected = (tool: ToolCallItem): boolean => getStatus(tool) === 'rejected'
const isCalling = (tool: ToolCallItem): boolean => getStatus(tool) === 'calling'
const isExecuting = (tool: ToolCallItem): boolean => getStatus(tool) === 'executing'
const isRunning = (tool: ToolCallItem): boolean => isCalling(tool) || isExecuting(tool)
const isFailed = (tool: ToolCallItem): boolean => getStatus(tool) === 'failed'

const pendingApprovalTools = computed(() =>
  normalizedTools.value.filter((tool) => isPendingApproval(tool)),
)

const regularTools = computed(() =>
  normalizedTools.value.filter((tool) => !isPendingApproval(tool)),
)

const activeRunningTool = computed(() => {
  const list = regularTools.value
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (isRunning(list[i]!)) {
      return list[i]!
    }
  }
  return null
})

const isGroupRunning = computed(() => activeRunningTool.value !== null)

const issueCount = computed(
  () => regularTools.value.filter((tool) => isFailed(tool) || isRejected(tool)).length,
)

const hasGroupIssue = computed(() => issueCount.value > 0)

const totalDurationMs = computed(() => {
  let sum = 0
  let hasValue = false
  for (const tool of regularTools.value) {
    const duration = getDuration(tool)
    if (duration !== null) {
      sum += duration
      hasValue = true
    }
  }
  return hasValue ? sum : null
})

const formatDuration = (ms: number): string => {
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(ms >= 10000 ? 1 : 2)}s`
  }
  return `${Math.round(ms)}ms`
}

const groupDurationText = computed(() => {
  if (totalDurationMs.value === null) return ''
  return formatDuration(totalDurationMs.value)
})

const groupProgressText = computed(() => {
  if (!isGroupRunning.value || regularTools.value.length <= 1) return ''
  const completedCount = regularTools.value.filter((tool) => !isRunning(tool)).length
  const currentStep = Math.min(regularTools.value.length, completedCount + 1)
  return `${currentStep}/${regularTools.value.length}`
})

const truncateText = (text: string, maxLen = 28): string => {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, maxLen)}…`
}

const getArgs = (tool: ToolCallItem) => {
  return tool.arguments ?? tool.args ?? null
}

/**
 * 按真实插件入参契约提取人类可读的核心摘要（如搜索词、域名、表达式、城市或代码行数）
 */
const getToolArgSummary = (tool: ToolCallItem): string | null => {
  const args = getArgs(tool)
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return typeof args === 'string' && args.trim() ? truncateText(args, 40) : null
  }

  const record = args as Record<string, unknown>

  if (tool.name === 'web_search_v2' || tool.name === 'web_search') {
    if (typeof record.query === 'string' && record.query.trim()) {
      return record.query.trim()
    }
  }

  if (tool.name === 'url_fetcher' && typeof record.url === 'string' && record.url.trim()) {
    try {
      const parsed = new URL(record.url.trim())
      const pathPart = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''
      return `${parsed.hostname.replace(/^www\./, '')}${pathPart}`
    } catch {
      return record.url.trim()
    }
  }

  if (tool.name === 'code_interpreter') {
    const lang =
      typeof record.language === 'string' && record.language.trim()
        ? record.language.trim().toUpperCase()
        : 'CODE'
    if (typeof record.code === 'string' && record.code.trim()) {
      const lineCount = record.code.trim().split(/\r?\n/).length
      return `${lang} · ${lineCount} 行`
    }
    return lang
  }

  if (tool.name === 'calculator' && typeof record.expression === 'string' && record.expression.trim()) {
    return record.expression.trim()
  }

  if (tool.name === 'weather') {
    const city = typeof record.city === 'string' ? record.city : typeof record.location === 'string' ? record.location : ''
    if (city.trim()) return city.trim()
  }

  if (tool.name === 'clock_calendar' && typeof record.timezone === 'string' && record.timezone.trim()) {
    return record.timezone.trim()
  }

  if (tool.name === 'inspect_spreadsheets') {
    return typeof record.fileName === 'string' && record.fileName.trim()
      ? record.fileName.trim()
      : '全部上传表格'
  }

  if (tool.name === 'query_spreadsheets') {
    const src = record.source as Record<string, unknown> | undefined
    const join = record.join as Record<string, unknown> | undefined
    if (src && typeof src.fileName === 'string' && src.fileName.trim()) {
      return join && typeof join.fileName === 'string' && join.fileName.trim()
        ? `${src.fileName.trim()} ⋈ ${join.fileName.trim()}`
        : src.fileName.trim()
    }
  }

  if (tool.name === 'generate_presentation') {
    const spec = record.spec as Record<string, unknown> | undefined
    if (record.mode === 'patch') {
      const patch = record.patch as Record<string, unknown> | undefined
      if (patch && typeof patch.updateTitle === 'string' && patch.updateTitle.trim()) {
        return patch.updateTitle.trim()
      }
      return '局部增量更新'
    }
    if (spec && typeof spec.title === 'string' && spec.title.trim()) {
      const count = Array.isArray(spec.slides) ? spec.slides.length : 0
      return count > 0 ? `${spec.title.trim()} · ${count} 页` : spec.title.trim()
    }
  }

  // 兜底提取任意未知工具的首个短字符串入参
  for (const val of Object.values(record)) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim()
    }
  }
  return null
}

const getToolTitle = (tool: ToolCallItem): string => {
  if (tool.title && tool.title.trim()) return tool.title.trim()

  switch (tool.name) {
    case 'calculator':
      return '计算器'
    case 'clock_calendar':
      return '时钟与日历'
    case 'code_interpreter':
      return '代码沙箱'
    case 'url_fetcher':
      return '网页读取'
    case 'weather':
      return '天气查询'
    case 'web_search':
    case 'web_search_v2':
      return '网络搜索'
    case 'inspect_spreadsheets':
      return '表格结构探查'
    case 'query_spreadsheets':
      return '多表聚合分析'
    case 'generate_presentation':
      return 'PPT 生成引擎'
    default:
      return tool.name
  }
}

const getToolIcon = (name: string) => {
  switch (name) {
    case 'code_interpreter':
      return CodeOutlined
    case 'web_search':
    case 'web_search_v2':
      return GlobalOutlined
    case 'calculator':
      return CalculatorOutlined
    case 'weather':
      return CloudOutlined
    case 'clock_calendar':
      return ClockCircleOutlined
    case 'url_fetcher':
      return LinkOutlined
    case 'inspect_spreadsheets':
      return TableOutlined
    case 'query_spreadsheets':
      return BarChartOutlined
    case 'generate_presentation':
      return FilePptOutlined
    default:
      return AppstoreOutlined
  }
}

const getStepActionVerb = (tool: ToolCallItem): string => {
  switch (tool.name) {
    case 'web_search':
    case 'web_search_v2':
      return '搜索'
    case 'url_fetcher':
      return '读取网页'
    case 'code_interpreter':
      return '运行代码'
    case 'calculator':
      return '计算'
    case 'weather':
      return '查询天气'
    case 'clock_calendar':
      return '获取时间'
    case 'inspect_spreadsheets':
      return '探查表格'
    case 'query_spreadsheets':
      return '聚合分析'
    case 'generate_presentation':
      return '生成演示稿'
    default:
      return getToolTitle(tool)
  }
}

const getSingleToolRunningLabel = (tool: ToolCallItem): string => {
  const prefix = isCalling(tool) ? '准备' : '正在'
  const verb = getStepActionVerb(tool)
  const summary = getToolArgSummary(tool)
  if (summary) {
    return `${prefix}${verb}「${truncateText(summary, 24)}」`
  }
  return `${prefix}调用 ${getToolTitle(tool)}`
}

const getSingleToolFinishedLabel = (tool: ToolCallItem): string => {
  const summary = getToolArgSummary(tool)
  const title = getToolTitle(tool)
  if (isRejected(tool)) {
    return `已终止 ${title}`
  }
  if (isFailed(tool)) {
    return summary ? `${title}失败「${truncateText(summary, 20)}」` : `${title}执行失败`
  }
  const verb = getStepActionVerb(tool)
  return summary ? `已${verb}「${truncateText(summary, 24)}」` : `已完成 ${title}`
}

const groupPrimaryIcon = computed(() => {
  const list = regularTools.value
  if (list.length === 0) return AppstoreOutlined
  const firstName = list[0]!.name
  const allSame = list.every((item) => item.name === firstName)
  return allSame ? getToolIcon(firstName) : AppstoreOutlined
})

const groupSummaryLabel = computed(() => {
  const list = regularTools.value
  if (list.length === 0) return ''

  if (activeRunningTool.value) {
    return getSingleToolRunningLabel(activeRunningTool.value)
  }

  if (list.length === 1) {
    return getSingleToolFinishedLabel(list[0]!)
  }

  const counts = new Map<string, number>()
  for (const item of list) {
    const label = getToolTitle(item)
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }

  const issueSuffix = issueCount.value > 0 ? `（${issueCount.value} 项异常）` : ''

  if (counts.size === 1) {
    const [onlyTitle] = counts.keys()
    return `已完成 ${list.length} 次${onlyTitle}${issueSuffix}`
  }

  const breakdown = Array.from(counts.entries())
    .slice(0, 2)
    .map(([title, count]) => (count > 1 ? `${title} ×${count}` : title))
    .join('、')
  const moreSuffix = counts.size > 2 ? ' 等' : ''

  if (issueCount.value > 0) {
    return `已调用 ${list.length} 项工具（${issueCount.value} 项异常）`
  }
  return `已调用 ${list.length} 项工具（${breakdown}${moreSuffix}）`
})

const toggleGroup = () => {
  const next = !groupExpanded.value
  groupExpanded.value = next
  if (next) {
    hasMountedTimeline.value = true
    // 仅有单条常规工具时，点开一级胶囊直接展开详情，避免二次点击
    if (regularTools.value.length === 1) {
      stepExpandedMap.value[regularTools.value[0]!.id] = true
    }
  }
}

const isStepExpanded = (id: string): boolean => {
  return Boolean(stepExpandedMap.value[id])
}

const toggleStepExpand = (id: string) => {
  stepExpandedMap.value[id] = !stepExpandedMap.value[id]
}

const isApprovalExpanded = (id: string): boolean => {
  if (approvalExpandedMap.value[id] !== undefined) {
    return Boolean(approvalExpandedMap.value[id])
  }
  return true
}

const toggleApprovalExpand = (id: string) => {
  approvalExpandedMap.value[id] = !isApprovalExpanded(id)
}

const showStepStatusText = (tool: ToolCallItem): boolean => {
  return getStatus(tool) !== 'completed'
}

const getStatusLabel = (tool: ToolCallItem): string => {
  switch (getStatus(tool)) {
    case 'pending_approval':
      return '待审批确认'
    case 'rejected':
      return '已终止'
    case 'calling':
      return '准备中'
    case 'executing':
      return '执行中'
    case 'completed':
      return '完成'
    case 'failed':
      return '失败'
  }
}

/**
 * 提取代码执行类工具的多行源码入参，避免 JSON.stringify 将换行符转义为字面量 \n 导致不可读
 */
const getCodeArgPreview = (tool: ToolCallItem): CodeArgPreview | null => {
  const args = getArgs(tool)
  if (!args || typeof args !== 'object' || Array.isArray(args)) return null
  const record = args as Record<string, unknown>
  if (typeof record.code !== 'string' || !record.code.trim()) return null

  const language =
    typeof record.language === 'string' && record.language.trim()
      ? record.language.trim().toUpperCase()
      : 'CODE'
  const extraEntries = Object.entries(record).filter(
    ([key]) => key !== 'code' && key !== 'language',
  )
  return {
    language,
    code: record.code,
    extraArgs: extraEntries.length > 0 ? Object.fromEntries(extraEntries) : null,
  }
}

const handleCopyCode = async (toolId: string, code: string) => {
  try {
    await navigator.clipboard.writeText(code)
    copiedToolId.value = toolId
    if (copyResetTimer) {
      clearTimeout(copyResetTimer)
    }
    copyResetTimer = setTimeout(() => {
      if (copiedToolId.value === toolId) {
        copiedToolId.value = null
      }
      copyResetTimer = null
    }, 1800)
  } catch {
    message.error('复制代码失败')
  }
}

onBeforeUnmount(() => {
  if (copyResetTimer) {
    clearTimeout(copyResetTimer)
    copyResetTimer = null
  }
})

const isDeciding = (approvalId?: string, action?: 'approved' | 'rejected'): boolean => {
  if (!approvalId) return false
  if (!action) return Boolean(decidingMap.value[approvalId])
  return decidingMap.value[approvalId] === action
}

const handleDecision = async (tool: ToolCallItem, decision: 'approved' | 'rejected') => {
  if (!tool.approvalId || isDeciding(tool.approvalId)) return
  decidingMap.value[tool.approvalId] = decision

  try {
    await decideApproval(tool.approvalId, { decision })
    if (decision === 'approved') {
      tool.status = 'executing'
      message.success('已批准执行该工具')
    } else {
      tool.status = 'rejected'
      tool.result = { status: 'error', error: '操作者已终止执行此高危操作' }
      message.info('已终止该高危工具调用')
    }
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : '审批裁决提交失败'
    message.error(errMsg)
  } finally {
    delete decidingMap.value[tool.approvalId]
  }
}

const getDuration = (tool: ToolCallItem): number | null => {
  if (typeof tool.durationMs === 'number') {
    return tool.durationMs
  }
  if (tool.result && typeof tool.result === 'object' && typeof tool.result.durationMs === 'number') {
    return tool.result.durationMs
  }
  return null
}

const hasArgs = (tool: ToolCallItem): boolean => {
  const args = getArgs(tool)
  if (!args) return false
  if (typeof args === 'object') {
    return Object.keys(args).length > 0
  }
  return true
}

const getErrorMessage = (tool: ToolCallItem): string | null => {
  if (tool.result && typeof tool.result === 'object') {
    if (tool.result.error) return String(tool.result.error)
    if (tool.result.status === 'error' && tool.result.message) return String(tool.result.message)
  }
  if (isRejected(tool)) {
    return '该操作未通过操作者安全核准，已被就地终止'
  }
  if (isFailed(tool)) {
    return '工具执行未成功返回结果'
  }
  return null
}

const hasOutput = (tool: ToolCallItem): boolean => {
  return tool.result !== undefined && tool.result !== null
}

const formatOutput = (tool: ToolCallItem): string => {
  const res = tool.result
  if (res && typeof res === 'object') {
    if (res.rawOutput) return String(res.rawOutput)
    if (res.output !== undefined) return formatJson(res.output)
  }
  return formatJson(res)
}

const formatJson = (val: unknown): string => {
  if (typeof val === 'string') return val
  try {
    return JSON.stringify(val, null, 2)
  } catch {
    return String(val)
  }
}
</script>

<style scoped lang="scss">
.tool-execution-container {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 8px;
  width: 100%;
}

/* 常规工具 N 合 1 聚合胶囊（对齐 ChatReasoningPanel 视觉体系） */
.tool-group-panel {
  width: fit-content;
  max-width: 100%;
  border-radius: 10px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  overflow: hidden;
  transition:
    background 0.2s ease,
    border-color 0.2s ease,
    border-radius 0.2s ease,
    box-shadow 0.2s ease;

  &:not(.expanded):hover {
    background: #f1f5f9;
    border-color: var(--erj-border-strong);
  }

  &.expanded {
    width: 100%;
    border-radius: var(--erj-radius-md);
    background: var(--erj-surface);
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.03);
  }

  &.running {
    border-color: var(--erj-accent-border);
    background: rgba(239, 246, 255, 0.55);
  }

  &.has-issue {
    border-color: #fecaca;
    background: rgba(254, 242, 242, 0.65);

    &.expanded {
      background: var(--erj-surface);
    }
  }
}

.tool-group-toggle {
  width: 100%;
  min-height: 32px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 10px 0 8px;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
}

.tool-group-heading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.tool-group-badge {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.06);
  color: var(--erj-ink-secondary);
  flex-shrink: 0;
  transition: all 0.25s ease;

  :deep(.anticon) {
    font-size: 11px;
  }

  &.is-running {
    background: var(--erj-accent-soft);
    color: var(--erj-accent);
    animation: tool-pulse 2s ease-in-out infinite;
  }

  &.is-issue {
    background: var(--erj-coral-soft);
    color: var(--erj-error);
  }
}

@keyframes tool-pulse {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.2);
  }
  50% {
    box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.12);
  }
}

.tool-group-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  line-height: 20px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &.is-shimmer {
    background: linear-gradient(
      90deg,
      var(--erj-ink-primary) 0%,
      var(--erj-accent) 45%,
      var(--erj-ink-primary) 90%
    );
    background-size: 200% auto;
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: label-shimmer 2.2s linear infinite;
  }
}

@keyframes label-shimmer {
  0% {
    background-position: 200% center;
  }
  100% {
    background-position: 0% center;
  }
}

.tool-group-meta {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.tool-group-chevron {
  font-size: 10px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
  transition: transform 0.2s ease;

  &.rotated {
    transform: rotate(90deg);
  }
}

.tool-group-collapse {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 0.22s ease;

  &.open {
    grid-template-rows: 1fr;
  }
}

.tool-group-collapse-inner {
  overflow: hidden;
}

/* 二级极简无边框时间轴 */
.tool-timeline {
  border-top: 1px solid var(--erj-border);
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tool-step {
  position: relative;
  border-radius: 7px;
  transition: background-color 0.15s ease;

  &.is-step-expanded {
    background: var(--erj-surface-subtle);
  }
}

.tool-step-row {
  width: 100%;
  min-height: 30px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 4px 8px;
  border: none;
  border-radius: 7px;
  background: transparent;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.15s ease;

  &:hover {
    background: #f1f5f9;
  }
}

.step-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
}

.step-dot {
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);

  .status-calling &,
  .status-executing & {
    color: var(--erj-accent);
  }

  .status-failed & {
    color: var(--erj-error);
  }

  .status-rejected & {
    color: var(--erj-ink-subtle);
  }
}

.step-action {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  flex-shrink: 0;
}

.step-summary {
  font-size: 12px;
  color: var(--erj-ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.step-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.step-status-text {
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;

  &.is-calling,
  &.is-executing {
    color: var(--erj-accent);
  }

  &.is-failed {
    color: var(--erj-error);
  }

  &.is-rejected {
    color: var(--erj-ink-muted);
  }
}

.step-duration {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.step-chevron {
  font-size: 9px;
  color: var(--erj-ink-subtle);
  transition: transform 0.18s ease;

  &.rotated {
    transform: rotate(180deg);
  }
}

/* 三级单步详情 */
.tool-step-detail {
  padding: 6px 10px 10px 30px;
}

/* 高危审批独立卡片样式 */
.tool-card {
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-md);
  background: var(--erj-surface-subtle);
  overflow: hidden;
  transition: all 0.2s ease;

  &.is-pending-approval {
    border-color: var(--erj-amber);
    background: var(--erj-amber-soft);
    box-shadow: 0 0 0 1px rgba(217, 119, 6, 0.2);

    .tool-card-header {
      background: #fef3c7;

      .tool-icon {
        color: var(--erj-amber);
      }

      .tool-name {
        color: #78350f;
      }
    }
  }

  .tool-card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    cursor: pointer;
    user-select: none;
    transition: background-color 0.15s ease;

    .header-left {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;

      .tool-icon {
        font-size: 14px;
      }

      .tool-name {
        font-family: var(--erj-font-mono);
        font-size: 12.5px;
        font-weight: 600;
      }

      .status-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 11px;
        padding: 2px 8px;
        border-radius: 6px;
        font-weight: 600;

        .status-icon {
          font-size: 11px;
        }

        &.badge-approval {
          color: #92400e;
          background: #fde68a;
          border: 1px solid rgba(217, 119, 6, 0.35);
        }
      }
    }

    .header-right {
      .expand-icon {
        font-size: 10px;
        color: var(--erj-ink-subtle);
        transition: transform 0.2s ease;

        &.rotated {
          transform: rotate(180deg);
        }
      }
    }
  }

  .tool-card-body {
    padding: 10px 12px;
    border-top: 1px solid var(--erj-border);
    background: var(--erj-surface);
  }
}

.approval-panel {
  padding: 12px;
  border-radius: 6px;
  background: #0f172a;
  border: 1px solid #334155;
  color: #f8fafc;

  .approval-info {
    margin-bottom: 12px;

    .approval-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;

      .approval-icon {
        font-size: 15px;
        color: #fbbf24;
      }

      .approval-title {
        font-size: 13px;
        font-weight: 600;
        color: #f8fafc;
        letter-spacing: 0.3px;
      }

      .risk-level-tag {
        font-size: 10px;
        font-family: var(--erj-font-mono);
        font-weight: 700;
        padding: 1px 6px;
        border-radius: 4px;
        letter-spacing: 0.5px;

        &.risk-high {
          background: rgba(239, 68, 68, 0.2);
          color: #f87171;
          border: 1px solid rgba(239, 68, 68, 0.4);
        }

        &.risk-medium {
          background: rgba(245, 158, 11, 0.2);
          color: #fbbf24;
          border: 1px solid rgba(245, 158, 11, 0.4);
        }

        &.risk-low {
          background: rgba(37, 99, 235, 0.2);
          color: #60a5fa;
          border: 1px solid rgba(37, 99, 235, 0.4);
        }
      }
    }

    .approval-desc {
      font-size: 12px;
      line-height: 1.5;
      color: var(--erj-ink-subtle);
    }
  }

  .approval-args-block {
    margin-bottom: 12px;

    .section-title {
      color: var(--erj-ink-subtle);
    }
  }

  .approval-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    padding-top: 10px;
    border-top: 1px solid #1e293b;

    .stitch-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      padding: 6px 16px;
      border-radius: 6px;
      cursor: pointer;
      transition: all 0.15s ease-in-out;
      border: 1px solid transparent;
      user-select: none;

      &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      &.stitch-btn-approve {
        background: var(--erj-surface);
        color: var(--erj-ink-primary);
        border-color: var(--erj-border);

        &:hover:not(:disabled) {
          background: #f1f5f9;
          transform: translateY(-1px);
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.2);
        }

        &:active:not(:disabled) {
          transform: translateY(0);
        }
      }

      &.stitch-btn-reject {
        background: transparent;
        color: var(--erj-ink-subtle);
        border-color: #334155;

        &:hover:not(:disabled) {
          background: rgba(239, 68, 68, 0.12);
          color: #f87171;
          border-color: rgba(239, 68, 68, 0.35);
        }

        &:active:not(:disabled) {
          transform: translateY(0);
        }
      }
    }
  }
}

/* 共用参数与输出区块样式 */
.section-block {
  margin-bottom: 8px;

  &:last-child {
    margin-bottom: 0;
  }

  .section-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--erj-ink-muted);
    margin-bottom: 4px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .code-arg-card {
    border-radius: var(--erj-radius-sm);
    overflow: hidden;
    border: 1px solid #1e293b;
    background: var(--erj-ink-primary);

    .code-arg-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 5px 10px;
      background: #1e293b;
      border-bottom: 1px solid rgba(148, 163, 184, 0.16);

      .code-arg-lang {
        font-family: var(--erj-font-mono);
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.04em;
        color: #cbd5e1;
      }

      .code-copy-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 7px;
        border-radius: 4px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: rgba(255, 255, 255, 0.06);
        color: #cbd5e1;
        font-size: 11px;
        cursor: pointer;
        transition: background-color 0.15s ease, color 0.15s ease;

        &:hover {
          background: rgba(255, 255, 255, 0.14);
          color: #ffffff;
        }
      }
    }

    .code-arg-pre {
      border-radius: 0;
      white-space: pre;
      word-break: normal;
      overflow-x: auto;
    }
  }

  .extra-args-block {
    margin-top: 6px;
  }

  .code-block {
    margin: 0;
    padding: 8px 10px;
    background: var(--erj-ink-primary);
    color: var(--erj-border);
    border-radius: 6px;
    font-family: var(--erj-font-mono);
    font-size: 11px;
    line-height: 1.45;
    overflow-x: auto;
    white-space: pre-wrap;
    word-break: break-all;
    max-height: 240px;
  }

  .running-indicator {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    background: var(--erj-accent-soft);
    color: var(--erj-accent);
    border-radius: 6px;
    font-size: 12px;
  }

  .error-text {
    padding: 8px 10px;
    background: var(--erj-coral-soft);
    color: var(--erj-error);
    border-radius: 6px;
    font-size: 12px;
  }

  .empty-output {
    font-size: 11px;
    color: var(--erj-ink-subtle);
    font-style: italic;
    padding: 4px 0;
  }
}

.expand-enter-active,
.expand-leave-active {
  transition: all 0.2s ease-out;
  max-height: 600px;
  opacity: 1;
  overflow: hidden;
}

.expand-enter-from,
.expand-leave-to {
  max-height: 0;
  opacity: 0;
  padding-top: 0;
  padding-bottom: 0;
  overflow: hidden;
}
</style>
