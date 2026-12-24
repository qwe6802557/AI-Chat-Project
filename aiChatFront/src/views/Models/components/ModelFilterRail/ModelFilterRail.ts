import { computed, ref } from 'vue'
import {
  PLAZA_CAPABILITY_OPTIONS,
  PLAZA_CATEGORY_LABELS,
  type PlazaCapabilityKey,
  type PlazaCategoryFilter,
  type PlazaEnabledFilter,
  type PlazaScope,
} from '../../utils/modelPlazaFilter'

/** 模型多维筛选侧栏 Props */
export interface ModelFilterRailProps {
  scope: PlazaScope
  enabledFilter: PlazaEnabledFilter
  category: PlazaCategoryFilter
  capabilities: PlazaCapabilityKey[]
  vendors: string[]
  totalCount: number
  enabledTotalCount: number
  disabledTotalCount: number
  categoryCounts: Record<PlazaCategoryFilter, number>
  vendorCounts: Array<{ vendor: string; count: number }>
  hasActiveFilters: boolean
  saving?: boolean
}

/** 模型多维筛选侧栏事件发射器 */
export interface ModelFilterRailEmit {
  (e: 'update:enabledFilter', value: PlazaEnabledFilter): void
  (e: 'update:category', value: PlazaCategoryFilter): void
  (e: 'update:capabilities', value: PlazaCapabilityKey[]): void
  (e: 'update:vendors', value: string[]): void
  (e: 'reset-filters'): void
  (e: 'reset-default-preferences'): void
}

const CATEGORY_ORDER: PlazaCategoryFilter[] = ['all', 'chat', 'image', 'video', 'voice']

/** 模型广场左侧筛选条件构建与多选切换逻辑 */
export function useModelFilterRail(
  props: ModelFilterRailProps,
  emit: ModelFilterRailEmit,
) {
  const showAllVendors = ref(false)

  const enabledOptions = computed<
    Array<{ value: PlazaEnabledFilter; label: string; count: number }>
  >(() => [
    { value: 'all', label: '全部模型', count: props.totalCount },
    { value: 'enabled', label: '我已开启', count: props.enabledTotalCount },
    { value: 'disabled', label: '尚未开启', count: props.disabledTotalCount },
  ])

  const categoryOptions = computed<
    Array<{ value: PlazaCategoryFilter; label: string; count: number }>
  >(() =>
    CATEGORY_ORDER.map((key) => ({
      value: key,
      label: PLAZA_CATEGORY_LABELS[key],
      count: props.categoryCounts[key] ?? 0,
    })),
  )

  const visibleVendorItems = computed(() =>
    showAllVendors.value ? props.vendorCounts : props.vendorCounts.slice(0, 8),
  )

  const toggleCapability = (key: PlazaCapabilityKey) => {
    const next = props.capabilities.includes(key)
      ? props.capabilities.filter((item) => item !== key)
      : [...props.capabilities, key]
    emit('update:capabilities', next)
  }

  const toggleVendor = (vendor: string) => {
    const next = props.vendors.includes(vendor)
      ? props.vendors.filter((item) => item !== vendor)
      : [...props.vendors, vendor]
    emit('update:vendors', next)
  }

  return {
    showAllVendors,
    enabledOptions,
    categoryOptions,
    visibleVendorItems,
    capabilityOptions: PLAZA_CAPABILITY_OPTIONS,
    toggleCapability,
    toggleVendor,
  }
}
