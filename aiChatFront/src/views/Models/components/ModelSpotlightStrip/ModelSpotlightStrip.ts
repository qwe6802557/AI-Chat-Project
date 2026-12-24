import { computed } from 'vue'
import type { BackendAiModel } from '@/interface/model'
import {
  formatCompactCreditTag,
  formatTokenLength,
  resolveDisplayShortName,
} from '../../utils/modelPlazaFilter'

/** 模型广场精选双卡条 Props */
export interface ModelSpotlightStripProps {
  models: BackendAiModel[]
  enabledChatModels: BackendAiModel[]
}

const PREFERRED_FREE_MODEL_IDS = [
  'qiniu/conatus-free',
  'nvidia/nemotron-3-ultra-550b-a55b0-free',
]

/** 模型广场精选免费双引擎与默认主力清单派生逻辑 */
export function useModelSpotlightStrip(props: ModelSpotlightStripProps) {
  const freeFeaturedModels = computed(() => {
    const matched = PREFERRED_FREE_MODEL_IDS.map((id) =>
      props.models.find((m) => m.modelId === id),
    ).filter((m): m is BackendAiModel => Boolean(m))
    if (matched.length > 0) return matched
    return props.models
      .filter((m) => (m.category || 'chat') === 'chat' && Number(m.creditCost ?? 10) === 0)
      .slice(0, 2)
  })

  const primaryFreeModel = computed(
    () => freeFeaturedModels.value[0] || props.enabledChatModels[0] || null,
  )
  const enabledChatCount = computed(() => props.enabledChatModels.length)
  const enabledPreviewModels = computed(() => props.enabledChatModels.slice(0, 3))

  return {
    primaryFreeModel,
    enabledChatCount,
    enabledPreviewModels,
    formatCompactCreditTag,
    formatTokenLength,
    resolveDisplayShortName,
  }
}
