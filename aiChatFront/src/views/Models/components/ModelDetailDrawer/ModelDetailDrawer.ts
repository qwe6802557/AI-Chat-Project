import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import type { BackendAiModel } from '@/interface/model'
import {
  buildOpenAiCodeSnippet,
  formatCreditBadge,
  formatPricingRuleSummary,
  formatTokenLength,
  resolveCapabilityTags,
  resolveDisplayShortName,
  resolveDisplayVendor,
  resolveModelRouteMeta,
} from '../../utils/modelPlazaFilter'

/** 模型详情抽屉 Props */
export interface ModelDetailDrawerProps {
  open: boolean
  model: BackendAiModel | null
  enabled: boolean
  orderIndex: number
  compared: boolean
  compareFull: boolean
  toggling?: boolean
}

/** 模型详情抽屉事件发射器 */
export interface ModelDetailDrawerEmit {
  (e: 'close'): void
  (e: 'toggle', model: BackendAiModel, nextEnabled: boolean): void
  (e: 'use', model: BackendAiModel): void
  (e: 'toggle-compare', model: BackendAiModel): void
}

const CODE_TABS: Array<{ key: 'curl' | 'python' | 'node'; label: string }> = [
  { key: 'curl', label: 'cURL' },
  { key: 'python', label: 'Python' },
  { key: 'node', label: 'Node' },
]

/** 模型详情抽屉参数派生与接入代码复制逻辑 */
export function useModelDetailDrawer(
  props: ModelDetailDrawerProps,
  emit: ModelDetailDrawerEmit,
) {
  const codeLang = ref<'curl' | 'python' | 'node'>('curl')
  const snippetCopied = ref(false)

  const drawerWidth = computed(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      return '100%'
    }
    return 460
  })

  const shortName = computed(() => (props.model ? resolveDisplayShortName(props.model) : ''))
  const vendorName = computed(() => (props.model ? resolveDisplayVendor(props.model) : ''))
  const isFree = computed(() => Number(props.model?.creditCost ?? 10) === 0)
  const pricingRuleSummary = computed(() =>
    props.model ? formatPricingRuleSummary(props.model) : null,
  )
  const capabilityTags = computed(() =>
    props.model ? resolveCapabilityTags(props.model) : [],
  )
  const routeMeta = computed(() =>
    props.model
      ? resolveModelRouteMeta(props.model, props.enabled)
      : { path: '/chat', primaryLabel: '立即对话', categoryLabel: '文本对话' },
  )
  const codeSnippet = computed(() =>
    props.model ? buildOpenAiCodeSnippet(props.model, codeLang.value) : '',
  )

  const handleToggle = (checked: boolean | string | number) => {
    if (props.model) {
      emit('toggle', props.model, Boolean(checked))
    }
  }

  const handleCopySnippet = async () => {
    if (!codeSnippet.value) return
    try {
      await navigator.clipboard.writeText(codeSnippet.value)
      snippetCopied.value = true
      message.success('接入示例代码已复制')
      window.setTimeout(() => {
        snippetCopied.value = false
      }, 1500)
    } catch {
      message.warning('当前环境不支持自动复制')
    }
  }

  return {
    codeLang,
    snippetCopied,
    codeTabs: CODE_TABS,
    drawerWidth,
    shortName,
    vendorName,
    isFree,
    pricingRuleSummary,
    capabilityTags,
    routeMeta,
    codeSnippet,
    handleToggle,
    handleCopySnippet,
    formatTokenLength,
    formatCreditBadge,
  }
}
